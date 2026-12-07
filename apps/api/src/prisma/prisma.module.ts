import { Global, Logger, Module } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENV, Env } from '../config/env';
import { PRISMA_ADAPTER, PrismaService } from './prisma.service';

/**
 * Local development without installing Postgres: DATABASE_URL=pglite:./.data/dev runs an
 * embedded Postgres (PGlite) stored in that folder and applies pending migrations on start.
 * Refused in production by the env check.
 */
async function pgliteAdapter(dataDir: string) {
    const { PGlite } = await import('@electric-sql/pglite');
    const { PrismaPGlite } = await import('pglite-prisma-adapter');
    if (dataDir) mkdirSync(dataDir, { recursive: true });
    const db = new PGlite(dataDir || undefined);
    await db.exec('CREATE TABLE IF NOT EXISTS "_local_migrations" (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT now())');
    const applied = new Set((await db.query<{ name: string }>('SELECT name FROM "_local_migrations"')).rows.map((r) => r.name));

    const dir = [join(__dirname, '..', '..', 'prisma', 'migrations'), join(process.cwd(), 'prisma', 'migrations')].find(existsSync);
    if (!dir) throw new Error('prisma/migrations not found');
    const log = new Logger('PGlite');
    for (const name of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
        if (applied.has(name)) continue;
        await db.transaction(async (tx) => {
            await tx.exec(readFileSync(join(dir, name, 'migration.sql'), 'utf8'));
            await tx.query('INSERT INTO "_local_migrations" (name) VALUES ($1)', [name]);
        });
        log.log(`applied ${name}`);
    }
    log.log(`embedded Postgres at ${dataDir || '(memory)'}`);
    return new PrismaPGlite(db);
}

@Global()
@Module({
    providers: [
        {
            provide: PRISMA_ADAPTER,
            inject: [ENV],
            useFactory: async (env: Env) => {
                if (!env.DATABASE_URL) {
                    throw new Error('DATABASE_URL is not set');
                }
                if (env.DATABASE_URL.startsWith('pglite:')) return pgliteAdapter(env.DATABASE_URL.slice('pglite:'.length));
                return new PrismaPg({ connectionString: env.DATABASE_URL, max: env.DATABASE_POOL_SIZE, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
            }
        },
        PrismaService
    ],
    exports: [PrismaService]
})
export class PrismaModule {}
