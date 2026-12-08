import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GoogleVerifier, type GoogleIdentity } from '../src/auth/google.verifier';
import { unauthorized } from '../src/common/errors';
import { ConsoleEmailSender, ConsoleSmsSender, EmailSender, SmsSender } from '../src/messaging/messaging';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './helpers/app';
import { makeUser } from './helpers/users';

/** Fake Google: the "ID token" is JSON describing the identity. */
class FakeGoogle {
    async verify(idToken: string): Promise<GoogleIdentity> {
        try {
            return JSON.parse(idToken.replace(/^fake-google-token:/, '')) as GoogleIdentity;
        } catch {
            throw unauthorized('Google sign-in failed. Please try again.');
        }
    }
}
const googleToken = (id: GoogleIdentity) => `fake-google-token:${JSON.stringify(id)}`;

let app: INestApplication;
let prisma: PrismaService;
let sms: ConsoleSmsSender;
let mail: ConsoleEmailSender;
const api = () => request(app.getHttpServer());
const native = { 'x-fairshare-client': 'android' };

const lastCode = (phone: string) => [...sms.outbox].reverse().find((m) => m.phone === phone)!.code;
const lastLink = (to: string, path: string) => {
    const msg = [...mail.outbox].reverse().find((m) => m.to === to)!;
    return new URL(msg.text.match(new RegExp(`https?://\\S+${path}\\S+`))![0]).searchParams.get('token')!;
};
const cookieOf = (res: request.Response) => {
    const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    return raw.find((c) => c.startsWith('fs_rt='));
};
const ageOtp = (phone: string) => prisma.otpCode.updateMany({ where: { phone }, data: { createdAt: new Date(Date.now() - 60_000) } });

beforeAll(async () => {
    ({ app } = await createTestApp({}, (b) => b.overrideProvider(GoogleVerifier).useClass(FakeGoogle)));
    prisma = app.get(PrismaService);
    sms = app.get(SmsSender);
    mail = app.get(EmailSender);
});

afterAll(async () => {
    await app?.close();
});

describe('email and password', () => {
    it('registers, sets the refresh cookie for browsers and sends a verification email', async () => {
        const res = await api().post('/api/v1/auth/register').send({ name: 'Asha', email: 'Asha@Example.com', password: 'correct horse 1' }).expect(201);
        expect(res.body.refreshToken).toBeUndefined();
        expect(res.body.user).toMatchObject({ name: 'Asha', email: 'asha@example.com', hasPassword: true, emailVerifiedAt: null });
        expect(res.body.isNewUser).toBe(true);
        const cookie = cookieOf(res)!;
        expect(cookie).toMatch(/HttpOnly/i);
        expect(cookie).toMatch(/Path=\/api\/v1\/auth/);

        await api().get('/api/v1/me').set({ Authorization: `Bearer ${res.body.accessToken}` }).expect(200);

        const token = lastLink('asha@example.com', '/verify-email');
        await api().post('/api/v1/auth/email/verify').send({ token }).expect(200);
        const me = await api().get('/api/v1/me').set({ Authorization: `Bearer ${res.body.accessToken}` }).expect(200);
        expect(me.body.emailVerifiedAt).not.toBeNull();
        await api().post('/api/v1/auth/email/verify').send({ token: 'x'.repeat(40) }).expect(400);
    });

    it('rejects duplicates and weak passwords', async () => {
        const dup = await api().post('/api/v1/auth/register').send({ name: 'Asha 2', email: 'asha@example.com', password: 'another pass 1' }).expect(409);
        expect(dup.body.code).toBe('EMAIL_TAKEN');
        await api().post('/api/v1/auth/register').send({ name: 'Weak', email: 'weak@example.com', password: 'short' }).expect(400);
    });

    it('logs in with the same error for unknown email and wrong password', async () => {
        const a = await api().post('/api/v1/auth/login').send({ email: 'asha@example.com', password: 'nope nope nope' }).expect(401);
        const b = await api().post('/api/v1/auth/login').send({ email: 'nobody@example.com', password: 'nope nope nope' }).expect(401);
        expect(a.body.message).toBe(b.body.message);
        await api().post('/api/v1/auth/login').send({ email: 'ASHA@example.com', password: 'correct horse 1' }).expect(200);
    });

    it('locks an account after 10 wrong passwords, whatever IP they come from', async () => {
        const email = 'locked@example.com';
        await api().post('/api/v1/auth/register').send({ name: 'Lock', email, password: 'right password 1' }).expect(201);
        for (let i = 0; i < 10; i++) {
            await api()
                .post('/api/v1/auth/login')
                .set('cf-connecting-ip', `198.51.100.${i}`)
                .send({ email, password: 'wrong password 1' })
                .expect(401);
        }
        const blocked = await api().post('/api/v1/auth/login').send({ email, password: 'right password 1' }).expect(429);
        expect(blocked.body.code).toBe('TOO_MANY_ATTEMPTS');
        // Other accounts are unaffected.
        await api().post('/api/v1/auth/login').send({ email: 'asha@example.com', password: 'correct horse 1' }).expect(200);
    });
});

describe('client IP behind proxies', () => {
    it('uses the visitor address from Vercel or Cloudflare, not the proxy', async () => {
        const live = (headers: Record<string, string>) => api().get('/api/v1/health/live').set(headers).expect(200).then((r) => r.body.ip as string);
        expect(await live({ 'x-vercel-id': 'bom1::abc', 'x-vercel-forwarded-for': '203.0.113.9', 'cf-connecting-ip': '43.205.111.203' })).toBe('203.0.113.9');
        expect(await live({ 'cf-connecting-ip': '203.0.113.10', 'x-forwarded-for': '1.2.3.4, 203.0.113.10' })).toBe('203.0.113.10');
        // Without x-vercel-id the Vercel header is ignored.
        expect(await live({ 'x-vercel-forwarded-for': '6.6.6.6', 'cf-connecting-ip': '203.0.113.11' })).toBe('203.0.113.11');
    });
});

describe('sessions and refresh tokens', () => {
    it('gives native apps the refresh token in the body and rotates it', async () => {
        const login = await api().post('/api/v1/auth/login').set(native).send({ email: 'asha@example.com', password: 'correct horse 1' }).expect(200);
        expect(cookieOf(login)).toBeUndefined();
        const first = login.body.refreshToken as string;
        expect(first).toBeTruthy();

        const r1 = await api().post('/api/v1/auth/refresh').set(native).send({ refreshToken: first }).expect(200);
        expect(r1.body.refreshToken).not.toBe(first);

        // Replaying the old token right away looks like two tabs racing: refused, session kept.
        const race = await api().post('/api/v1/auth/refresh').set(native).send({ refreshToken: first }).expect(409);
        expect(race.body.code).toBe('REFRESH_RACE');
        const r2 = await api().post('/api/v1/auth/refresh').set(native).send({ refreshToken: r1.body.refreshToken }).expect(200);

        // Replaying it later means it leaked: the whole session is killed.
        await prisma.session.updateMany({ where: { rotatedAt: { not: null } }, data: { rotatedAt: new Date(Date.now() - 60_000) } });
        await api().post('/api/v1/auth/refresh').set(native).send({ refreshToken: r1.body.refreshToken }).expect(401);
        await api().post('/api/v1/auth/refresh').set(native).send({ refreshToken: r2.body.refreshToken }).expect(401);
    });

    it('refreshes browsers from the cookie and logs out', async () => {
        const login = await api().post('/api/v1/auth/login').send({ email: 'asha@example.com', password: 'correct horse 1' }).expect(200);
        const cookie = cookieOf(login)!.split(';')[0]!;
        const refreshed = await api().post('/api/v1/auth/refresh').set('Cookie', cookie).send({}).expect(200);
        const next = cookieOf(refreshed)!.split(';')[0]!;
        expect(next).not.toBe(cookie);

        await api().post('/api/v1/auth/logout').set('Cookie', next).send({}).expect(200);
        await api().post('/api/v1/auth/refresh').set('Cookie', next).send({}).expect(401);
        await api().post('/api/v1/auth/refresh').send({}).expect(401);
    });

    it('lists devices and signs one out', async () => {
        const a = await api().post('/api/v1/auth/login').set(native).set('User-Agent', 'FairShare Android').send({ email: 'asha@example.com', password: 'correct horse 1' });
        const b = await api().post('/api/v1/auth/login').set(native).set('User-Agent', 'FairShare Windows').send({ email: 'asha@example.com', password: 'correct horse 1' });
        const list = await api().get('/api/v1/auth/sessions').set({ Authorization: `Bearer ${a.body.accessToken}` }).expect(200);
        const current = list.body.find((s: { current: boolean }) => s.current);
        expect(current.userAgent).toBe('FairShare Android');
        const other = list.body.find((s: { userAgent: string }) => s.userAgent === 'FairShare Windows');

        await api().delete(`/api/v1/auth/sessions/${other.id}`).set({ Authorization: `Bearer ${a.body.accessToken}` }).expect(200);
        await api().post('/api/v1/auth/refresh').set(native).send({ refreshToken: b.body.refreshToken }).expect(401);
        await api().post('/api/v1/auth/refresh').set(native).send({ refreshToken: a.body.refreshToken }).expect(200);

        await api().post('/api/v1/auth/logout-all').set({ Authorization: `Bearer ${a.body.accessToken}` }).expect(200);
        const after = await api().get('/api/v1/auth/sessions').set({ Authorization: `Bearer ${a.body.accessToken}` }).expect(200);
        expect(after.body).toEqual([]);
    });
});

describe('phone OTP', () => {
    const phone = '+919812345678';

    it('sends codes with a cooldown', async () => {
        const res = await api().post('/api/v1/auth/otp/request').send({ phone: '98123 45678' }).expect(200);
        expect(res.body).toEqual({ expiresIn: 600, resendAfter: 30 });
        const again = await api().post('/api/v1/auth/otp/request').send({ phone }).expect(429);
        expect(again.body.code).toBe('OTP_COOLDOWN');
    });

    it('asks for a name for new numbers without using up the code', async () => {
        const code = lastCode(phone);
        const wrong = await api().post('/api/v1/auth/otp/verify').send({ phone, code: code === '000000' ? '111111' : '000000' }).expect(400);
        expect(wrong.body.code).toBe('OTP_INVALID');
        const needName = await api().post('/api/v1/auth/otp/verify').send({ phone, code }).expect(400);
        expect(needName.body.code).toBe('NAME_REQUIRED');
        const ok = await api().post('/api/v1/auth/otp/verify').set(native).send({ phone, code, name: 'Ravi' }).expect(200);
        expect(ok.body.isNewUser).toBe(true);
        expect(ok.body.user).toMatchObject({ name: 'Ravi', phone, hasPassword: false });
        await api().post('/api/v1/auth/otp/verify').send({ phone, code }).expect(400);
    });

    it('signs existing users in and locks a code after five wrong tries', async () => {
        await ageOtp(phone);
        await api().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
        const code = lastCode(phone);
        const bad = code === '000000' ? '111111' : '000000';
        for (let i = 0; i < 5; i++) await api().post('/api/v1/auth/otp/verify').send({ phone, code: bad }).expect(400);
        const locked = await api().post('/api/v1/auth/otp/verify').send({ phone, code }).expect(429);
        expect(locked.body.code).toBe('OTP_ATTEMPTS');

        await ageOtp(phone);
        await api().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
        const ok = await api().post('/api/v1/auth/otp/verify').send({ phone, code: lastCode(phone) }).expect(200);
        expect(ok.body.isNewUser).toBe(false);
        expect(ok.body.user.name).toBe('Ravi');
    });

    it('gives an unverified number to whoever proves they own it', async () => {
        const squatter = await api().post('/api/v1/auth/register').send({ name: 'Squatter', email: 'squat@example.com', phone: '9800000001', password: 'squatting 123' }).expect(201);
        expect(squatter.body.user.phoneVerifiedAt).toBeNull();

        await api().post('/api/v1/auth/otp/request').send({ phone: '+919800000001' }).expect(200);
        const owner = await api().post('/api/v1/auth/otp/verify').send({ phone: '+919800000001', code: lastCode('+919800000001'), name: 'Real Owner' }).expect(200);
        expect(owner.body.user).toMatchObject({ name: 'Real Owner', phone: '+919800000001' });
        const me = await api().get('/api/v1/me').set({ Authorization: `Bearer ${squatter.body.accessToken}` }).expect(200);
        expect(me.body.phone).toBeNull();
    });

    it('adds a verified phone to a signed-in account', async () => {
        const login = await api().post('/api/v1/auth/login').send({ email: 'asha@example.com', password: 'correct horse 1' }).expect(200);
        const auth = { Authorization: `Bearer ${login.body.accessToken}` };
        await api().post('/api/v1/auth/otp/request').send({ phone: '+919811111111' }).expect(200);
        const res = await api().post('/api/v1/auth/phone/verify').set(auth).send({ phone: '+919811111111', code: lastCode('+919811111111') }).expect(200);
        expect(res.body.phone).toBe('+919811111111');
        expect(res.body.phoneVerifiedAt).not.toBeNull();

        await ageOtp(phone);
        await api().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
        const taken = await api().post('/api/v1/auth/phone/verify').set(auth).send({ phone, code: lastCode(phone) }).expect(409);
        expect(taken.body.code).toBe('PHONE_TAKEN');
    });
});

describe('Google sign-in', () => {
    it('creates an account the first time and reuses it after', async () => {
        const id = { sub: 'g-1', email: 'gita@gmail.com', name: 'Gita' };
        const first = await api().post('/api/v1/auth/google').send({ idToken: googleToken(id) }).expect(200);
        expect(first.body.isNewUser).toBe(true);
        expect(first.body.user).toMatchObject({ email: 'gita@gmail.com', hasGoogle: true, hasPassword: false });
        expect(first.body.user.emailVerifiedAt).not.toBeNull();
        const second = await api().post('/api/v1/auth/google').send({ idToken: googleToken(id) }).expect(200);
        expect(second.body.isNewUser).toBe(false);
        expect(second.body.user.id).toBe(first.body.user.id);
        await api().post('/api/v1/auth/google').send({ idToken: 'garbage-garbage-garbage' }).expect(401);
    });

    it('links to a verified email account', async () => {
        const res = await api().post('/api/v1/auth/google').send({ idToken: googleToken({ sub: 'g-2', email: 'asha@example.com', name: 'Asha G' }) }).expect(200);
        expect(res.body.user).toMatchObject({ name: 'Asha', hasGoogle: true, hasPassword: true });
    });

    it('takes over an unverified email account by wiping the squatter password', async () => {
        await api().post('/api/v1/auth/register').send({ name: 'Pre-hijacker', email: 'victim@gmail.com', password: 'i got here first' }).expect(201);
        const res = await api().post('/api/v1/auth/google').send({ idToken: googleToken({ sub: 'g-3', email: 'victim@gmail.com', name: 'Victim' }) }).expect(200);
        expect(res.body.user.hasPassword).toBe(false);
        await api().post('/api/v1/auth/login').send({ email: 'victim@gmail.com', password: 'i got here first' }).expect(401);
    });
});

describe('passwords', () => {
    it('resets by email link, once, and signs out everywhere', async () => {
        const before = await api().post('/api/v1/auth/login').set(native).send({ email: 'asha@example.com', password: 'correct horse 1' }).expect(200);
        const forgot = await api().post('/api/v1/auth/password/forgot').send({ email: 'asha@example.com' }).expect(200);
        const unknown = await api().post('/api/v1/auth/password/forgot').send({ email: 'ghost@example.com' }).expect(200);
        expect(unknown.body).toEqual(forgot.body);

        const token = lastLink('asha@example.com', '/reset-password');
        await api().post('/api/v1/auth/password/reset').send({ token, password: 'brand new pass 2' }).expect(200);
        await api().post('/api/v1/auth/password/reset').send({ token, password: 'another new pass 3' }).expect(400);
        await api().post('/api/v1/auth/refresh').set(native).send({ refreshToken: before.body.refreshToken }).expect(401);
        await api().post('/api/v1/auth/login').send({ email: 'asha@example.com', password: 'correct horse 1' }).expect(401);
        await api().post('/api/v1/auth/login').send({ email: 'asha@example.com', password: 'brand new pass 2' }).expect(200);
    });

    it('changes the password and signs out other devices only', async () => {
        const here = await api().post('/api/v1/auth/login').set(native).send({ email: 'asha@example.com', password: 'brand new pass 2' }).expect(200);
        const there = await api().post('/api/v1/auth/login').set(native).send({ email: 'asha@example.com', password: 'brand new pass 2' }).expect(200);
        const auth = { Authorization: `Bearer ${here.body.accessToken}` };
        const wrong = await api().post('/api/v1/auth/password/change').set(auth).send({ currentPassword: 'not it', newPassword: 'third pass 3333' }).expect(400);
        expect(wrong.body.code).toBe('WRONG_PASSWORD');
        const ok = await api().post('/api/v1/auth/password/change').set(auth).send({ currentPassword: 'brand new pass 2', newPassword: 'third pass 3333' }).expect(200);
        expect(ok.body.signedOutDevices).toBeGreaterThanOrEqual(1);
        await api().post('/api/v1/auth/refresh').set(native).send({ refreshToken: there.body.refreshToken }).expect(401);
        await api().post('/api/v1/auth/refresh').set(native).send({ refreshToken: here.body.refreshToken }).expect(200);
    });

    it('lets Google accounts set a first password', async () => {
        const g = await api().post('/api/v1/auth/google').send({ idToken: googleToken({ sub: 'g-1', email: 'gita@gmail.com', name: 'Gita' }) }).expect(200);
        await api().post('/api/v1/auth/password/change').set({ Authorization: `Bearer ${g.body.accessToken}` }).send({ newPassword: 'gita sets one 1' }).expect(200);
        await api().post('/api/v1/auth/login').send({ email: 'gita@gmail.com', password: 'gita sets one 1' }).expect(200);
    });
});

describe('invites need a verified address', () => {
    it("doesn't hand an email invite to someone who only typed that email", async () => {
        const owner = await makeUser(app, 'Owner');
        const group = await api().post('/api/v1/groups').set(owner.auth).send({ name: 'Flat' }).expect(201);
        await api().post(`/api/v1/groups/${group.body.id}/invites`).set(owner.auth).send({ email: 'newbie@example.com' }).expect(201);

        const reg = await api().post('/api/v1/auth/register').send({ name: 'Newbie', email: 'newbie@example.com', password: 'newbie pass 1' }).expect(201);
        const auth = { Authorization: `Bearer ${reg.body.accessToken}` };
        expect((await api().get('/api/v1/invites').set(auth).expect(200)).body).toEqual([]);

        await api().post('/api/v1/auth/email/verify').send({ token: lastLink('newbie@example.com', '/verify-email') }).expect(200);
        const invites = await api().get('/api/v1/invites').set(auth).expect(200);
        expect(invites.body.map((i: { groupName: string }) => i.groupName)).toEqual(['Flat']);
    });
});
