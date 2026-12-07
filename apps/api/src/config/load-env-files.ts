import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Local development only: real deployments set variables in the environment, and those always win
 * (process.loadEnvFile never overwrites a variable that is already set). The first file found for a
 * variable wins, so `.env.local` (written by `neon deploy`) beats the hand-written `.env`.
 */
export function loadEnvFiles(apiDir = process.cwd()) {
    const repoRoot = join(apiDir, '..', '..');
    for (const file of [join(apiDir, '.env.local'), join(repoRoot, '.env.local'), join(apiDir, '.env')]) {
        if (existsSync(file)) process.loadEnvFile(file);
    }
    // Neon's pooled URL is right for the app; migrations need a direct connection.
    process.env.DATABASE_URL ??= process.env.POSTGRES_URL;
}

/** The connection Prisma migrations should use: unpooled when Neon provides one. */
export const directDatabaseUrl = () =>
    process.env.DATABASE_URL_UNPOOLED ?? process.env.POSTGRES_URL_NON_POOLING ?? process.env.DIRECT_URL ?? process.env.DATABASE_URL;
