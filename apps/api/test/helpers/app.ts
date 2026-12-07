import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { loadEnv } from '../../src/config/env';
import { PRISMA_ADAPTER } from '../../src/prisma/prisma.service';

export const testEnv = (overrides: Record<string, string> = {}) =>
    loadEnv({
        NODE_ENV: 'test',
        JWT_ACCESS_SECRET: 'test-access-secret-test-access-secret-0001',
        JWT_REFRESH_SECRET: 'test-refresh-secret-test-refresh-secret-01',
        APP_URL: 'http://localhost:5174',
        ...overrides
    });

/** Applies every migration in order to a fresh in-memory Postgres. */
export async function createTestDb(): Promise<PGlite> {
    const db = new PGlite();
    const dir = join(__dirname, '..', '..', 'prisma', 'migrations');
    const migrations = readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort();
    for (const name of migrations) {
        await db.exec(readFileSync(join(dir, name, 'migration.sql'), 'utf8'));
    }
    return db;
}

export async function createTestApp(
    envOverrides: Record<string, string> = {},
    customize: (builder: TestingModuleBuilder) => TestingModuleBuilder = (b) => b
): Promise<{ app: INestApplication; db: PGlite }> {
    const db = await createTestDb();
    const builder = Test.createTestingModule({ imports: [AppModule.register(testEnv(envOverrides))] })
        .overrideProvider(PRISMA_ADAPTER)
        .useValue(new PrismaPGlite(db));
    const moduleRef = await customize(builder).compile();

    const app = moduleRef.createNestApplication({ bufferLogs: true });
    configureApp(app);
    await app.init();

    // PGlite holds a large WebAssembly heap; free it as soon as the suite is done.
    const close = app.close.bind(app);
    app.close = async () => {
        await close();
        await db.close();
    };
    return { app, db };
}
