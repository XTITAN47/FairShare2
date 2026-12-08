import { Logger as NestLogger, type INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { ErrorReporter } from './common/error-reporter';
import { ENV, Env } from './config/env';

/** Shared by main.ts and the e2e tests so both run the same pipeline. */
export function configureApp(app: INestApplication, reporter = new ErrorReporter()) {
    const env = app.get<Env>(ENV);
    const express = app as NestExpressApplication;

    express.useLogger(app.get(Logger));
    // Rate limits key on req.ip, so it must be the person's address, not a proxy's.
    express.set('trust proxy', env.TRUST_PROXY_HOPS);
    express.disable('x-powered-by');
    express.useBodyParser('json', { limit: '200kb' });

    app.use(helmet());
    // Lists of expenses and activity compress ~5x; small responses are left alone.
    app.use(compression({ threshold: 1024 }));
    app.use(cookieParser());
    // Native apps (Capacitor/Tauri) and curl send no Origin or their own scheme.
    const nativeOrigins = ['capacitor://localhost', 'http://localhost', 'https://localhost', 'tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'];
    const localDev = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
    const warned = new Set<string>();
    app.enableCors({
        origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
            if (!origin || env.CORS_ORIGINS.includes(origin) || nativeOrigins.includes(origin)) return cb(null, true);
            // Any local port in development (Vite picks another one when 5174 is busy).
            if (env.NODE_ENV !== 'production' && (env.CORS_ORIGINS.length === 0 || localDev.test(origin))) return cb(null, true);
            // Not an error: answer without CORS headers and let the browser block it.
            if (!warned.has(origin) && warned.size < 50) {
                warned.add(origin);
                new NestLogger('CORS').warn(`blocked origin ${origin}; add it to CORS_ORIGINS if it is yours`);
            }
            return cb(null, false);
        },
        credentials: true
    });
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter(reporter));
    app.enableShutdownHooks();
    return app;
}
