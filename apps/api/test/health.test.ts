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
        const live = await request(app.getHttpServer()).get('/api/v1/health/live').set('X-Forwarded-For', '203.0.113.7').expect(200);
        expect(live.body).toMatchObject({ status: 'ok', ip: '203.0.113.7' });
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

    it('blocks unknown origins with no CORS headers instead of a server error', async () => {
        const prod = await createTestApp({ CORS_ORIGINS: 'https://fairshare.example' });
        try {
            const blocked = await request(prod.app.getHttpServer()).get('/api/v1/health/live').set('Origin', 'https://evil.example').expect(200);
            expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
            const allowed = await request(prod.app.getHttpServer()).get('/api/v1/health/live').set('Origin', 'https://fairshare.example').expect(200);
            expect(allowed.headers['access-control-allow-origin']).toBe('https://fairshare.example');
            const localVite = await request(prod.app.getHttpServer()).get('/api/v1/health/live').set('Origin', 'http://localhost:5175').expect(200);
            expect(localVite.headers['access-control-allow-origin']).toBe('http://localhost:5175');
        } finally {
            await prod.app.close();
        }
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
