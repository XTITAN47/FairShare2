import type { INestApplication } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importLegacy, legacyBalances, type LegacyData } from '../src/migration/legacy-import';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './helpers/app';

let app: INestApplication;
let prisma: PrismaService;
const api = () => request(app.getHttpServer());

// ids look like v1 ObjectIds
const id = (n: number) => n.toString(16).padStart(24, '0');
const [U_ANU, U_BEN, U_CHE, U_DEV, U_GONE, U_DUP] = [1, 2, 3, 4, 5, 6].map(id);
const [G_TRIP, G_FLAT] = [101, 102].map(id);

function legacyData(passwordHash: string): LegacyData {
    return {
        users: [
            { _id: U_ANU, name: 'Anu', email: 'Anu@Example.com', phone: '9876500001', password: passwordHash, role: 'admin', createdAt: '2025-01-02T00:00:00Z' },
            { _id: U_BEN, name: 'Ben', email: 'ben@example.com', phone: 'not a phone', password: passwordHash },
            { _id: U_CHE, name: 'Che', email: 'che@example.com', phone: '9876500003', password: passwordHash },
            // Already signed up on v2 with the same email before the import.
            { _id: U_DEV, name: 'Dev', email: 'dev@example.com', phone: '9876500004', password: passwordHash },
            // Duplicate email in v1 data (case differs).
            { _id: U_DUP, name: 'Anu again', email: 'anu@example.com', phone: '9876500006', password: passwordHash }
            // U_GONE was deleted from v1 but is still in old expenses.
        ],
        groups: [
            {
                _id: G_TRIP,
                name: 'Manali trip',
                createdBy: U_ANU,
                // Dev left the group after the trip.
                members: [
                    { user: U_ANU, name: 'Anu' },
                    { user: U_BEN, name: 'Ben' },
                    { user: U_CHE, name: 'Che' }
                ],
                invitations: [{ user: U_DUP, email: 'anu@example.com', status: 'pending' }, { email: 'old@example.com', status: 'rejected' }],
                createdAt: '2025-02-01T00:00:00Z'
            },
            { _id: G_FLAT, name: 'Flat', createdBy: U_BEN, members: [{ user: U_BEN }, { user: U_CHE }] }
        ],
        expenses: [
            // 1000 split three ways the v1 way: 333.33 + 333.33 + 333.34, Ben has settled.
            {
                _id: id(1001),
                description: 'Hotel',
                amount: 1000,
                paidBy: { user: U_ANU, name: 'Anu' },
                splitAmong: [
                    { user: U_ANU, amount: 333.34 },
                    { user: U_BEN, amount: 333.33, settled: true },
                    { user: U_CHE, amount: 333.33, pendingSettlement: true }
                ],
                group: G_TRIP,
                category: 'Travel',
                date: '2025-02-03T10:00:00Z'
            },
            // Float drift: 100 / 3 stored as 33.33 each and the payer not in the split.
            {
                _id: id(1002),
                description: 'Taxi',
                amount: 100,
                paidBy: { user: U_BEN, name: 'Ben' },
                splitAmong: [
                    { user: U_ANU, amount: 33.33 },
                    { user: U_CHE, amount: 33.33 },
                    { user: U_DEV, name: 'Dev', amount: 33.33 }
                ],
                group: G_TRIP,
                category: 'Transportation'
            },
            // Paid by someone whose account is gone.
            {
                _id: id(1003),
                description: 'Snacks',
                amount: 90,
                paidBy: { user: U_GONE, name: 'Gaurav' },
                splitAmong: [
                    { user: U_GONE, amount: 30 },
                    { user: U_ANU, amount: 30 },
                    { user: U_CHE, amount: 30, settled: true }
                ],
                group: G_TRIP,
                category: 'Snacks?'
            },
            // Duplicate split rows for one person (allowed by very old v1 code).
            {
                _id: id(1004),
                description: 'Rent',
                amount: 20000,
                paidBy: { user: U_BEN },
                splitAmong: [
                    { user: U_BEN, amount: 10000 },
                    { user: U_CHE, amount: 6000 },
                    { user: U_CHE, amount: 4000, settled: true }
                ],
                group: G_FLAT,
                category: 'Housing'
            },
            // Belongs to a deleted group.
            { _id: id(1005), description: 'Orphan', amount: 10, paidBy: { user: U_ANU }, splitAmong: [{ user: U_BEN, amount: 10 }], group: id(999) }
        ]
    };
}

let data: LegacyData;

beforeAll(async () => {
    ({ app } = await createTestApp());
    prisma = app.get(PrismaService);
    data = legacyData(await bcrypt.hash('old password 1', 4));
    // A v2 sign-up that happened before the import.
    await prisma.user.create({ data: { name: 'Dev (v2)', email: 'dev@example.com' } });
});

afterAll(async () => {
    await app?.close();
});

describe('v1 → v2 import', () => {
    it('dry-runs without writing anything', async () => {
        const report = await importLegacy(prisma, data, { dryRun: true });
        expect(report.dryRun).toBe(true);
        expect(report.groups.created).toBe(2);
        expect(report.reconciliation.mismatches).toEqual([]);
        expect(await prisma.group.count()).toBe(0);
        expect(await prisma.user.count()).toBe(1);
    });

    it('imports everything with balances identical to v1', async () => {
        const report = await importLegacy(prisma, data);
        expect(report.users).toEqual({ created: 4, linked: 1, existing: 0 });
        expect(report.groups).toEqual({ created: 2, skippedExisting: 0 });
        expect(report.members).toEqual({ active: 5, former: 2, placeholders: 0 });
        expect(report.expenses).toEqual({ imported: 4, skippedEmpty: 0, orphaned: 1 });
        expect(report.payments).toEqual({ confirmed: 3, pending: 1 });
        expect(report.invites).toBe(1);
        expect(report.reconciliation.groupsChecked).toBe(2);
        expect(report.reconciliation.mismatches).toEqual([]);
        expect(report.adjustments.some((a) => a.includes('"Taxi"') && a.includes('10000 → 9999'))).toBe(true);
        expect(report.adjustments.some((a) => a.includes('not a valid number'))).toBe(true);
        expect(report.warnings.some((w) => w.includes('duplicate email'))).toBe(true);

        const anu = await prisma.user.findUniqueOrThrow({ where: { legacyId: U_ANU } });
        expect(anu).toMatchObject({ email: 'anu@example.com', phone: '+919876500001', role: 'ADMIN', emailVerifiedAt: null });
        const dev = await prisma.user.findUniqueOrThrow({ where: { email: 'dev@example.com' } });
        expect(dev).toMatchObject({ name: 'Dev (v2)', legacyId: U_DEV });

        const trip = await prisma.group.findUniqueOrThrow({ where: { legacyId: G_TRIP }, include: { members: true } });
        const byName = Object.fromEntries(trip.members.map((m) => [m.displayName, m]));
        expect(byName.Anu!.role).toBe('OWNER');
        expect(byName['Dev (v2)'] ?? byName.Dev).toMatchObject({ userId: dev.id });
        expect(byName.Gaurav).toMatchObject({ userId: null });
        expect(byName.Gaurav!.leftAt).not.toBeNull();

        const taxi = await prisma.expense.findUniqueOrThrow({ where: { legacyId: id(1002) }, include: { shares: true } });
        expect(taxi).toMatchObject({ amount: 9999, category: 'TRANSPORT', splitType: 'EXACT' });
        const rent = await prisma.expense.findUniqueOrThrow({ where: { legacyId: id(1004) }, include: { shares: true } });
        expect(rent.shares.map((s) => s.amount).sort()).toEqual([1000000, 1000000]);
    });

    it('serves the same numbers through the API, and v1 passwords still work', async () => {
        const login = await api().post('/api/v1/auth/login').send({ email: 'che@example.com', password: 'old password 1' }).expect(200);
        const che = await prisma.user.findUniqueOrThrow({ where: { legacyId: U_CHE } });
        expect(che.passwordHash).toMatch(/^\$argon2id\$/);

        const trip = await prisma.group.findUniqueOrThrow({ where: { legacyId: G_TRIP } });
        const res = await api().get(`/api/v1/groups/${trip.id}/balances`).set({ Authorization: `Bearer ${login.body.accessToken}` }).expect(200);
        const v1 = legacyBalances(data.expenses.filter((e) => e.group === G_TRIP));
        const members = await prisma.groupMember.findMany({ where: { groupId: trip.id }, include: { user: true } });
        const v1ByMember = Object.fromEntries(
            members.map((m) => [m.id, v1.get(m.user?.legacyId ?? (m.displayName === 'Gaurav' ? U_GONE : '')) ?? 0])
        );
        for (const b of res.body.balances as { memberId: string; amount: number }[]) expect(b.amount).toBe(v1ByMember[b.memberId]);
        expect(res.body.pending).toHaveLength(1);

        // Che (pending 333.33 to Anu) sees the invite list etc. as a normal v2 user.
        await api().get('/api/v1/me/summary').set({ Authorization: `Bearer ${login.body.accessToken}` }).expect(200);
    });

    it('is safe to run again', async () => {
        const again = await importLegacy(prisma, data);
        expect(again.users).toEqual({ created: 0, linked: 0, existing: 5 });
        expect(again.groups).toEqual({ created: 0, skippedExisting: 2 });
        expect(await prisma.expense.count()).toBe(4);
    });
});
