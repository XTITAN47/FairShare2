import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { ENV, Env } from './config/env';

/** Shared by main.ts and the e2e tests so both run the same pipeline. */
export function configureApp(app: INestApplication) {
    const env = app.get<Env>(ENV);
    const express = app as NestExpressApplication;

    express.useLogger(app.get(Logger));
    express.set('trust proxy', 1);
    express.disable('x-powered-by');
    express.useBodyParser('json', { limit: '200kb' });

    app.use(helmet());
    app.use(cookieParser());
    app.enableCors({
        origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
            // Native apps (Capacitor/Tauri) and curl send no Origin or their own scheme.
            const nativeOrigins = ['capacitor://localhost', 'http://localhost', 'https://localhost', 'tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'];
            if (!origin || env.CORS_ORIGINS.includes(origin) || nativeOrigins.includes(origin)) return cb(null, true);
            if (env.NODE_ENV !== 'production' && env.CORS_ORIGINS.length === 0) return cb(null, true);
            return cb(new Error('Origin not allowed'), false);
        },
        credentials: true
    });
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    app.enableShutdownHooks();
    return app;
}
