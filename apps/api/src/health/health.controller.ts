import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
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
    live() {
        return { status: 'ok' };
    }

    /** What the apps need before signing in: minimum native version and feature flags. */
    @Get('config')
    config() {
        return { minAppVersion: this.env.MIN_APP_VERSION, features: this.env.FEATURES };
    }
}
