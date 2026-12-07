import { defineConfig } from 'prisma/config';

// DATABASE_URL is only needed for commands that talk to a database
// (migrate deploy/dev). `generate` and `migrate diff` work without it.
export default defineConfig({
    schema: 'prisma/schema.prisma',
    migrations: {
        path: 'prisma/migrations'
    },
    datasource: {
        url: process.env.DATABASE_URL ?? 'postgresql://localhost:5432/fairshare'
    }
});
