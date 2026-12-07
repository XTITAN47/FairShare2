import { defineConfig } from 'prisma/config';
import { directDatabaseUrl, loadEnvFiles } from './src/config/load-env-files';

loadEnvFiles();

// A database URL is only needed for commands that talk to a database
// (migrate deploy/dev). `generate` and `migrate diff` work without it.
// Migrations use Neon's direct (unpooled) connection when there is one.
export default defineConfig({
    schema: 'prisma/schema.prisma',
    migrations: {
        path: 'prisma/migrations'
    },
    datasource: {
        url: directDatabaseUrl() ?? 'postgresql://localhost:5432/fairshare'
    }
});
