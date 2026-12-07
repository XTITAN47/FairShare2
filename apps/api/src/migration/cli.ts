/*
 * Usage (from apps/api, after `npm run build`):
 *
 *   MONGO_URI=mongodb+srv://... DATABASE_URL=postgresql://... node dist/migration/cli.js --dry-run
 *   MONGO_URI=... DATABASE_URL=... node dist/migration/cli.js --report import-report.json
 *
 * --dry-run does the whole import inside a transaction, prints the report and rolls back.
 * Exits with code 2 if any group's balances would change.
 */
import { writeFileSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { MongoClient, ObjectId } from 'mongodb';
import { loadEnvFiles } from '../config/load-env-files';
import { PrismaClient } from '../generated/prisma/client';
import { importLegacy, type LegacyData } from './legacy-import';

/** ObjectIds become strings so the importer works on plain data. */
function plain<T>(doc: unknown): T {
    if (doc instanceof ObjectId) return doc.toHexString() as T;
    if (doc instanceof Date) return doc as T;
    if (Array.isArray(doc)) return doc.map((d) => plain(d)) as T;
    if (doc && typeof doc === 'object') return Object.fromEntries(Object.entries(doc).map(([k, v]) => [k, plain(v)])) as T;
    return doc as T;
}

async function main() {
    loadEnvFiles();
    const args = process.argv.slice(2);
    const dryRun = args.includes('--dry-run');
    const reportIdx = args.indexOf('--report');
    const reportPath = reportIdx >= 0 ? args[reportIdx + 1] : undefined;
    const mongoUri = process.env.MONGO_URI;
    const databaseUrl = process.env.DATABASE_URL;
    if (!mongoUri || !databaseUrl) throw new Error('Set MONGO_URI (v1 MongoDB) and DATABASE_URL (v2 Postgres)');

    const mongo = new MongoClient(mongoUri);
    await mongo.connect();
    const db = mongo.db();
    const [users, groups, expenses] = await Promise.all([
        db.collection('users').find({}).toArray(),
        db.collection('groups').find({}).toArray(),
        db.collection('expenses').find({}).toArray()
    ]);
    await mongo.close();
    const data: LegacyData = { users: plain(users), groups: plain(groups), expenses: plain(expenses) };
    console.log(`Read ${users.length} users, ${groups.length} groups, ${expenses.length} expenses from MongoDB`);

    const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
    try {
        const report = await importLegacy(prisma, data, { dryRun });
        if (reportPath) writeFileSync(reportPath, JSON.stringify(report, null, 2));

        const r = report;
        console.log(`
${dryRun ? 'DRY RUN (rolled back)' : 'IMPORTED'}
  users       ${r.users.created} new, ${r.users.linked} linked to v2 sign-ups, ${r.users.existing} already imported
  groups      ${r.groups.created} new, ${r.groups.skippedExisting} already imported
  members     ${r.members.active} active, ${r.members.former} former, ${r.members.placeholders} without an account
  invites     ${r.invites} pending
  expenses    ${r.expenses.imported} imported, ${r.expenses.skippedEmpty} empty, ${r.expenses.orphaned} orphaned
  payments    ${r.payments.confirmed} confirmed, ${r.payments.pending} pending
  adjusted    ${r.adjustments.length}${r.adjustments.length ? '\n    - ' + r.adjustments.slice(0, 20).join('\n    - ') : ''}
  warnings    ${r.warnings.length}${r.warnings.length ? '\n    - ' + r.warnings.slice(0, 20).join('\n    - ') : ''}
  reconciled  ${r.reconciliation.groupsChecked} groups, ${r.reconciliation.mismatches.length} balance mismatches`);

        if (r.reconciliation.mismatches.length) {
            console.error(r.reconciliation.mismatches.slice(0, 20));
            process.exitCode = 2;
        }
    } finally {
        await prisma.$disconnect();
    }
}

main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
});
