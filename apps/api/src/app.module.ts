import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { setAuthRateLimit } from './auth/auth.controller';
import { AuthModule } from './auth/auth.module';
import { ClientIpThrottlerGuard } from './common/client-ip';
import { ConfigModule } from './config/config.module';
import { Env, loadEnv } from './config/env';
import { FeaturesModule } from './features.module';
import { HealthController } from './health/health.controller';
import { MessagingModule } from './messaging/messaging';
import { PrismaModule } from './prisma/prisma.module';

@Module({})
export class AppModule {
    static register(envOverride?: Env): DynamicModule {
        const env = envOverride ?? loadEnv();
        const isTest = env.NODE_ENV === 'test';
        setAuthRateLimit(env.AUTH_RATE_LIMIT_PER_MINUTE);

        return {
            module: AppModule,
            imports: [
                ConfigModule.forRoot(env),
                LoggerModule.forRoot({
                    pinoHttp: {
                        level: env.LOG_LEVEL ?? (isTest ? 'silent' : env.NODE_ENV === 'production' ? 'info' : 'debug'),
                        transport: env.NODE_ENV === 'development' ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
                        redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
                        autoLogging: { ignore: (req) => req.url?.startsWith('/api/v1/health') ?? false }
                    }
                }),
                ThrottlerModule.forRoot({
                    throttlers: [{ name: 'default', ttl: 60_000, limit: env.RATE_LIMIT_PER_MINUTE }],
                    // Tests sign in far more often than a person would.
                    skipIf: () => isTest
                }),
                PrismaModule,
                MessagingModule,
                AuthModule,
                FeaturesModule
            ],
            controllers: [HealthController],
            providers: [{ provide: APP_GUARD, useClass: ClientIpThrottlerGuard }]
        };
    }
}
