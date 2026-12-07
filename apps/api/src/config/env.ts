import { z } from 'zod';

const list = z
    .string()
    .default('')
    .transform((v) => v.split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean));

const envSchema = z
    .object({
        NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
        PORT: z.coerce.number().int().default(4000),
        DATABASE_URL: z.string().optional(),
        CORS_ORIGINS: list,
        APP_URL: z.string().url().default('http://localhost:5174'),
        JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
        JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
        ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().default(15 * 60),
        REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().default(30),
        /** 'none' when the web app and the API live on different sites (needs HTTPS). */
        AUTH_COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
        GOOGLE_CLIENT_IDS: list,
        SMS_PROVIDER: z.enum(['console', 'msg91', 'twilio']).default('console'),
        MSG91_AUTH_KEY: z.string().optional(),
        MSG91_TEMPLATE_ID: z.string().optional(),
        TWILIO_ACCOUNT_SID: z.string().optional(),
        TWILIO_AUTH_TOKEN: z.string().optional(),
        TWILIO_FROM: z.string().optional(),
        EMAIL_PROVIDER: z.enum(['console', 'resend']).default('console'),
        RESEND_API_KEY: z.string().optional(),
        EMAIL_FROM: z.string().default('FairShare <no-reply@example.com>'),
        /** Firebase service account JSON (raw or base64) for Android push. Optional. */
        FCM_SERVICE_ACCOUNT: z.string().optional(),
        LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional()
    })
    .superRefine((env, ctx) => {
        if (env.NODE_ENV === 'production') {
            if (!env.DATABASE_URL) ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'required in production' });
            if (env.DATABASE_URL?.startsWith('pglite:')) ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'the embedded pglite database is for local development only' });
            if (env.SMS_PROVIDER === 'console') ctx.addIssue({ code: 'custom', path: ['SMS_PROVIDER'], message: 'console SMS is not allowed in production' });
            if (env.EMAIL_PROVIDER === 'console') ctx.addIssue({ code: 'custom', path: ['EMAIL_PROVIDER'], message: 'console email is not allowed in production' });
        }
        if (env.SMS_PROVIDER === 'msg91' && (!env.MSG91_AUTH_KEY || !env.MSG91_TEMPLATE_ID)) {
            ctx.addIssue({ code: 'custom', path: ['MSG91_AUTH_KEY'], message: 'MSG91_AUTH_KEY and MSG91_TEMPLATE_ID are required' });
        }
        if (env.SMS_PROVIDER === 'twilio' && (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_FROM)) {
            ctx.addIssue({ code: 'custom', path: ['TWILIO_ACCOUNT_SID'], message: 'Twilio SID, token and from-number are required' });
        }
        if (env.EMAIL_PROVIDER === 'resend' && !env.RESEND_API_KEY) {
            ctx.addIssue({ code: 'custom', path: ['RESEND_API_KEY'], message: 'required for the resend provider' });
        }
    });

export type Env = z.infer<typeof envSchema>;

export const ENV = Symbol('ENV');

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
    const parsed = envSchema.safeParse(source);
    if (!parsed.success) {
        const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
        throw new Error(`Invalid environment configuration:\n${lines}`);
    }
    return parsed.data;
}
