import { Inject, Injectable, Logger } from '@nestjs/common';
import { GoogleAuth } from 'google-auth-library';
import { ENV, Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';

export type PushPlatform = 'android' | 'windows' | 'web';

export interface PushMessage {
    title: string;
    body: string;
    data?: Record<string, unknown>;
}

interface ServiceAccount {
    project_id: string;
    client_email: string;
    private_key: string;
}

/**
 * Phone notifications through Firebase Cloud Messaging (HTTP v1). Optional: without
 * FCM_SERVICE_ACCOUNT the app still gets live in-app notifications over the socket.
 */
@Injectable()
export class PushService {
    private readonly log = new Logger(PushService.name);
    private readonly account: ServiceAccount | null;
    private readonly auth: GoogleAuth | null;

    constructor(
        private readonly prisma: PrismaService,
        @Inject(ENV) env: Env
    ) {
        this.account = parseServiceAccount(env.FCM_SERVICE_ACCOUNT);
        this.auth = this.account
            ? new GoogleAuth({
                  credentials: { client_email: this.account.client_email, private_key: this.account.private_key },
                  scopes: ['https://www.googleapis.com/auth/firebase.messaging']
              })
            : null;
    }

    get enabled() {
        return !!this.account;
    }

    /** A device token belongs to whoever signed in on that device last. */
    async register(userId: string, platform: PushPlatform, token: string) {
        await this.prisma.pushSubscription.upsert({
            where: { endpoint: token },
            create: { userId, platform, endpoint: token },
            update: { userId, platform }
        });
    }

    async unregister(userId: string, token: string) {
        await this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint: token } });
    }

    /** Overridable in tests. */
    protected async accessToken(): Promise<string> {
        const token = await this.auth!.getAccessToken();
        if (!token) throw new Error('no FCM access token');
        return token;
    }

    async send(userIds: string[], msg: PushMessage) {
        if (!this.enabled || userIds.length === 0) return;
        const subs = await this.prisma.pushSubscription.findMany({ where: { userId: { in: userIds }, platform: 'android' } });
        if (subs.length === 0) return;

        const bearer = await this.accessToken();
        // FCM data values must be strings.
        const data = Object.fromEntries(Object.entries(msg.data ?? {}).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
        await Promise.all(
            subs.map(async (s) => {
                const res = await fetch(`https://fcm.googleapis.com/v1/projects/${this.account!.project_id}/messages:send`, {
                    method: 'POST',
                    headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
                    body: JSON.stringify({
                        message: {
                            token: s.endpoint,
                            notification: { title: msg.title, body: msg.body },
                            data,
                            android: { priority: 'high', notification: { channel_id: 'activity' } }
                        }
                    }),
                    signal: AbortSignal.timeout(10_000)
                }).catch((err: Error) => ({ ok: false, status: 0, text: async () => err.message }) as const);

                if (res.ok) return;
                const body = await res.text();
                // The app was uninstalled or the token rotated: forget it.
                if (res.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(body)) {
                    await this.prisma.pushSubscription.deleteMany({ where: { id: s.id } });
                } else {
                    this.log.warn(`FCM ${res.status}: ${body.slice(0, 200)}`);
                }
            })
        );
    }
}

function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
    if (!raw) return null;
    const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const json = JSON.parse(text) as ServiceAccount;
    if (!json.project_id || !json.client_email || !json.private_key) throw new Error('FCM_SERVICE_ACCOUNT is missing project_id, client_email or private_key');
    return json;
}
