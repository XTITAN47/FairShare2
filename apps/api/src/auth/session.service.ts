import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { createHmac, randomBytes } from 'node:crypto';
import { AppError, notFound, unauthorized } from '../common/errors';
import { ENV, Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { TokenService } from './token.service';

export interface ClientMeta {
    userAgent?: string;
    ip?: string;
}

export interface IssuedTokens {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    sessionId: string;
    userId: string;
}

/** Two requests refreshing with the same token this close together are a race, not theft. */
const RACE_WINDOW_MS = 20_000;

/**
 * One row per signed-in device. Refresh tokens are opaque random strings; only an HMAC
 * is stored. Each refresh rotates the token in place and remembers the previous hash, so
 * an old token showing up again (outside the race window) revokes the session.
 */
@Injectable()
export class SessionService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly tokens: TokenService,
        @Inject(ENV) private readonly env: Env
    ) {}

    private hash(token: string) {
        return createHmac('sha256', this.env.JWT_REFRESH_SECRET).update(token).digest('base64url');
    }

    private expiry() {
        return new Date(Date.now() + this.env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
    }

    async start(userId: string, meta: ClientMeta): Promise<IssuedTokens> {
        const refreshToken = randomBytes(32).toString('base64url');
        const session = await this.prisma.session.create({
            data: { userId, refreshTokenHash: this.hash(refreshToken), userAgent: meta.userAgent?.slice(0, 300), ip: meta.ip, expiresAt: this.expiry() }
        });
        // Opportunistic clean-up of this user's dead sessions.
        await this.prisma.session.deleteMany({ where: { userId, OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { lt: new Date(Date.now() - 7 * 86_400_000) } }] } });
        const access = this.tokens.signAccess(userId, session.id);
        return { accessToken: access.token, expiresIn: access.expiresIn, refreshToken, sessionId: session.id, userId };
    }

    async refresh(refreshToken: string, meta: ClientMeta): Promise<IssuedTokens> {
        const hash = this.hash(refreshToken);
        const session = await this.prisma.session.findUnique({ where: { refreshTokenHash: hash } });

        if (!session) {
            const replayed = await this.prisma.session.findUnique({ where: { previousTokenHash: hash } });
            if (replayed && !replayed.revokedAt) {
                if (replayed.rotatedAt && Date.now() - replayed.rotatedAt.getTime() < RACE_WINDOW_MS) {
                    throw new AppError(HttpStatus.CONFLICT, 'REFRESH_RACE', 'This session was just refreshed by another request');
                }
                await this.prisma.session.update({ where: { id: replayed.id }, data: { revokedAt: new Date() } });
            }
            throw unauthorized('Your session has expired. Please sign in again.');
        }
        if (session.revokedAt || session.expiresAt < new Date()) throw unauthorized('Your session has expired. Please sign in again.');

        const next = randomBytes(32).toString('base64url');
        const now = new Date();
        // Compare-and-swap so two concurrent refreshes can't both succeed.
        const swapped = await this.prisma.session.updateMany({
            where: { id: session.id, refreshTokenHash: hash, revokedAt: null },
            data: {
                refreshTokenHash: this.hash(next),
                previousTokenHash: hash,
                rotatedAt: now,
                lastUsedAt: now,
                expiresAt: this.expiry(),
                ...(meta.userAgent ? { userAgent: meta.userAgent.slice(0, 300) } : {}),
                ...(meta.ip ? { ip: meta.ip } : {})
            }
        });
        if (swapped.count === 0) throw new AppError(HttpStatus.CONFLICT, 'REFRESH_RACE', 'This session was just refreshed by another request');

        const access = this.tokens.signAccess(session.userId, session.id);
        return { accessToken: access.token, expiresIn: access.expiresIn, refreshToken: next, sessionId: session.id, userId: session.userId };
    }

    /** Logout with a refresh token; unknown tokens are ignored so logout always succeeds. */
    async endByToken(refreshToken: string) {
        await this.prisma.session.updateMany({ where: { refreshTokenHash: this.hash(refreshToken), revokedAt: null }, data: { revokedAt: new Date() } });
    }

    async end(userId: string, sessionId: string) {
        const res = await this.prisma.session.updateMany({ where: { id: sessionId, userId, revokedAt: null }, data: { revokedAt: new Date() } });
        if (res.count === 0) throw notFound('Session');
    }

    /** Signs out everywhere, optionally keeping the current device. */
    async endAll(userId: string, exceptSessionId?: string) {
        const res = await this.prisma.session.updateMany({
            where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
            data: { revokedAt: new Date() }
        });
        return res.count;
    }

    async isActive(sessionId: string) {
        const s = await this.prisma.session.findUnique({ where: { id: sessionId }, select: { revokedAt: true, expiresAt: true } });
        return !!s && !s.revokedAt && s.expiresAt > new Date();
    }

    async list(userId: string, currentSessionId: string) {
        const sessions = await this.prisma.session.findMany({
            where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
            orderBy: { lastUsedAt: 'desc' },
            select: { id: true, userAgent: true, ip: true, createdAt: true, lastUsedAt: true }
        });
        return sessions.map((s) => ({ ...s, current: s.id === currentSessionId }));
    }
}
