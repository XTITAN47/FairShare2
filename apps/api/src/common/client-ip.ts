import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.split(',')[0]?.trim() || undefined;

/**
 * The person's IP address behind the hosting proxies.
 *
 * - Through the Vercel rewrite (the web app): Vercel puts the visitor in x-vercel-forwarded-for.
 *   A direct caller could fake that header, which is why sign-in also has a per-account limit.
 * - Direct to Render (native apps): Render's Cloudflare edge sets cf-connecting-ip and overwrites
 *   whatever the caller sent.
 * - Locally and in tests neither exists, and Express's req.ip is right.
 */
export function clientIp(req: Request): string {
    if (req.headers['x-vercel-id']) {
        const viaVercel = first(req.headers['x-vercel-forwarded-for']);
        if (viaVercel) return viaVercel;
    }
    return first(req.headers['cf-connecting-ip']) ?? req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

/** Rate limits per person, not per proxy (every request reaches the app from an internal address). */
@Injectable()
export class ClientIpThrottlerGuard extends ThrottlerGuard {
    protected override async getTracker(req: Record<string, unknown>): Promise<string> {
        return clientIp(req as unknown as Request);
    }
}
