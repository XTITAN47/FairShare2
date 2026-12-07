import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NotificationsService } from '../src/notifications/notifications.service';
import { PushService } from '../src/notifications/push.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './helpers/app';
import { makeUser, type TestUser } from './helpers/users';

const serviceAccount = JSON.stringify({ project_id: 'fairshare-test', client_email: 'push@fairshare-test.iam.gserviceaccount.com', private_key: 'not-used' });

let app: INestApplication;
let ben: TestUser;
const fetchMock = vi.fn<typeof fetch>();
const api = () => request(app.getHttpServer());
const deviceToken = 'fcm-token-for-bens-phone-0001';

beforeAll(async () => {
    ({ app } = await createTestApp({ FCM_SERVICE_ACCOUNT: Buffer.from(serviceAccount).toString('base64') }));
    vi.spyOn(PushService.prototype as unknown as { accessToken: () => Promise<string> }, 'accessToken').mockResolvedValue('test-bearer');
    vi.stubGlobal('fetch', fetchMock);
    ben = await makeUser(app, 'Ben');
});

afterAll(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await app?.close();
});

async function flush() {
    // notify() fires the push without awaiting it.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
}

describe('push notifications', () => {
    it('registers a device and validates the body', async () => {
        await api().post('/api/v1/notifications/devices').set(ben.auth).send({ platform: 'android', token: deviceToken }).expect(204);
        await api().post('/api/v1/notifications/devices').set(ben.auth).send({ platform: 'android', token: deviceToken }).expect(204);
        await api().post('/api/v1/notifications/devices').set(ben.auth).send({ platform: 'ios', token: deviceToken }).expect(400);
        await api().post('/api/v1/notifications/devices').send({ platform: 'android', token: deviceToken }).expect(401);
        expect(await app.get(PrismaService).pushSubscription.count({ where: { userId: ben.id } })).toBe(1);
    });

    it('sends an FCM message when someone is notified', async () => {
        fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }));
        await app.get(NotificationsService).notify([ben.id], { type: 'payment', title: 'Asha paid you', body: '₹500', data: { groupId: 'g1', amount: 50000 } });
        await flush();

        const [url, init] = fetchMock.mock.calls[0]!;
        expect(url).toBe('https://fcm.googleapis.com/v1/projects/fairshare-test/messages:send');
        expect((init!.headers as Record<string, string>).authorization).toBe('Bearer test-bearer');
        const msg = JSON.parse(init!.body as string).message;
        expect(msg.token).toBe(deviceToken);
        expect(msg.notification).toEqual({ title: 'Asha paid you', body: '₹500' });
        expect(msg.data).toEqual({ type: 'payment', groupId: 'g1', amount: '50000' });
    });

    it('forgets a token FCM no longer knows', async () => {
        fetchMock.mockReset();
        fetchMock.mockResolvedValueOnce(new Response('{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}', { status: 404 }));
        await app.get(NotificationsService).notify([ben.id], { type: 'expense', title: 'New expense', body: 'Dinner' });
        await flush();
        await vi.waitFor(async () => expect(await app.get(PrismaService).pushSubscription.count()).toBe(0));
    });

    it('removes a device on sign-out', async () => {
        await api().post('/api/v1/notifications/devices').set(ben.auth).send({ platform: 'android', token: deviceToken }).expect(204);
        await api().delete('/api/v1/notifications/devices').set(ben.auth).send({ token: deviceToken }).expect(204);
        expect(await app.get(PrismaService).pushSubscription.count()).toBe(0);
    });
});
