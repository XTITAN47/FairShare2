import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/current-user';
import { PrismaService } from '../prisma/prisma.service';

@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
    constructor(private readonly prisma: PrismaService) {}

    @Get()
    async check() {
        const started = Date.now();
        await this.prisma.$queryRaw`SELECT 1`;
        return { status: 'ok', db: 'ok', dbLatencyMs: Date.now() - started, uptimeSeconds: Math.round(process.uptime()) };
    }
}
