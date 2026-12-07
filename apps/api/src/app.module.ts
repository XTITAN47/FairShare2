import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { ConfigModule } from './config/config.module';
import { Env, loadEnv } from './config/env';
import { FeaturesModule } from './features.module';
import { HealthController } from './health/health.controller';
import { PrismaModule } from './prisma/prisma.module';

@Module({})
export class AppModule {
    static register(envOverride?: Env): DynamicModule {
        const env = envOverride ?? loadEnv();
        const isTest = env.NODE_ENV === 'test';

        return {
            module: AppModule,
            imports: [
                ConfigModule.forRoot(env),
                LoggerModule.forRoot({
                    pinoHttp: {
                        level: env.LOG_LEVEL ?? (isTest ? 'silent' : env.NODE_ENV === 'production' ? 'info' : 'debug'),
                        transport: env.NODE_ENV === 'development' ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
                        redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
                        autoLogging: { ignore: (req) => req.url === '/api/v1/health' }
                    }
                }),
                ThrottlerModule.forRoot([
                    { name: 'default', ttl: 60_000, limit: isTest ? 10_000 : 300 }
                ]),
                PrismaModule,
                FeaturesModule
            ],
            controllers: [HealthController],
            providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }]
        };
    }
}
