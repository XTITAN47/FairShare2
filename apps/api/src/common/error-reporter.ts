import { Logger } from '@nestjs/common';
import type { Env } from '../config/env';

type Sentry = typeof import('@sentry/node');

/**
 * Sends unexpected (500) errors to Sentry when SENTRY_DSN is set; otherwise only logs.
 * Request bodies, cookies and auth headers are never sent.
 */
export class ErrorReporter {
    private sentry: Sentry | null = null;
    private readonly logger = new Logger('Errors');

    async init(env: Env) {
        if (!env.SENTRY_DSN) return this;
        const Sentry = await import('@sentry/node');
        Sentry.init({
            dsn: env.SENTRY_DSN,
            environment: env.NODE_ENV,
            release: env.RELEASE,
            tracesSampleRate: env.SENTRY_TRACES_SAMPLE_RATE,
            beforeSend(event) {
                if (event.request) {
                    delete event.request.cookies;
                    delete event.request.data;
                    if (event.request.headers) {
                        delete event.request.headers.authorization;
                        delete event.request.headers.cookie;
                    }
                }
                return event;
            }
        });
        this.sentry = Sentry;
        this.logger.log('error reporting to Sentry is on');
        return this;
    }

    capture(err: unknown, context: { method?: string; route?: string; userId?: string } = {}) {
        this.logger.error(err instanceof Error ? err.stack : String(err));
        this.sentry?.withScope((scope) => {
            if (context.userId) scope.setUser({ id: context.userId });
            if (context.method) scope.setTag('method', context.method);
            if (context.route) scope.setTag('route', context.route);
            this.sentry!.captureException(err);
        });
    }

    async flush() {
        await this.sentry?.flush(2000);
    }
}
