import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env';
import { createTestApp } from './helpers/app';

describe('app foundation', () => {
    let app: INestApplication;

    beforeAll(async () => {
        ({ app } = await createTestApp());
    });

    afterAll(async () => {
        await app?.close();
    });

    it('reports healthy with a working database', async () => {
        const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
        expect(res.body).toMatchObject({ status: 'ok', db: 'ok' });
    });

    it('answers liveness and app config without signing in', async () => {
        await request(app.getHttpServer()).get('/api/v1/health/live').expect(200, { status: 'ok' });
        const res = await request(app.getHttpServer()).get('/api/v1/config').expect(200);
        expect(res.body).toEqual({ minAppVersion: '2.0.0', features: [] });
    });

    it('turns unexpected errors into a 500 without leaking details', async () => {
        const { AllExceptionsFilter } = await import('../src/common/all-exceptions.filter');
        const captured: unknown[] = [];
        const filter = new AllExceptionsFilter({ capture: (e: unknown) => captured.push(e) } as never);
        let status = 0;
        let body: unknown;
        const res = { status: (s: number) => ((status = s), { json: (b: unknown) => (body = b) }) };
        filter.catch(new Error('db password is hunter2'), { switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ method: 'GET' }) }) } as never);
        expect(status).toBe(500);
        expect(JSON.stringify(body)).not.toContain('hunter2');
        expect(captured).toHaveLength(1);
    });

    it('sends security headers and JSON 404s', async () => {
        const res = await request(app.getHttpServer()).get('/api/v1/nope').expect(404);
        expect(res.headers['x-content-type-options']).toBe('nosniff');
        expect(res.headers['x-powered-by']).toBeUndefined();
        expect(res.body.code).toBeDefined();
    });

    it('refuses weak or unsafe production config', () => {
        expect(() => loadEnv({ JWT_ACCESS_SECRET: 'short', JWT_REFRESH_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
        expect(() =>
            loadEnv({
                NODE_ENV: 'production',
                JWT_ACCESS_SECRET: 'x'.repeat(40),
                JWT_REFRESH_SECRET: 'y'.repeat(40)
            })
        ).toThrow(/DATABASE_URL[\s\S]*SMS_PROVIDER/);
    });
});
