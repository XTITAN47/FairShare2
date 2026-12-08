import { Controller, Get, Inject, Req, ServiceUnavailableException } from '@nestjs/common';
import type { Request } from 'express';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/current-user';
import { ENV, Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';

@Public()
@SkipThrottle()
@Controller()
export class HealthController {
    constructor(
        private readonly prisma: PrismaService,
        @Inject(ENV) private readonly env: Env
    ) {}

    /** Readiness: the instance can serve requests (database reachable). */
    @Get('health')
    async check() {
        const started = Date.now();
        try {
            await this.prisma.$queryRaw`SELECT 1`;
        } catch {
            throw new ServiceUnavailableException({ code: 'DB_UNAVAILABLE', message: 'Database unreachable' });
        }
        return { status: 'ok', db: 'ok', dbLatencyMs: Date.now() - started, uptimeSeconds: Math.round(process.uptime()), release: this.env.RELEASE };
    }

    /** Liveness: the process is up. Doesn't touch the database, so a DB blip doesn't restart every instance. */
    @Get('health/live')
    live(@Req() req: Request) {
        // The caller's own address as the API sees it: used to check the proxy settings.
        const h = (k: string) => req.headers[k] as string | undefined;
        return {
            status: 'ok',
            ip: req.ip,
            // Temporary: forwarding headers, to set up client-IP detection behind Render/Vercel.
            chain: { xff: h('x-forwarded-for'), cf: h('cf-connecting-ip'), trueClient: h('true-client-ip'), real: h('x-real-ip'), vercel: h('x-vercel-forwarded-for'), vercelId: !!h('x-vercel-id') }
        };
    }

    /** What the apps need before signing in: minimum native version and feature flags. */
    @Get('config')
    config() {
        return { minAppVersion: this.env.MIN_APP_VERSION, features: this.env.FEATURES };
    }
}
