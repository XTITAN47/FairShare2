import { EXPENSE_CATEGORIES, phoneSchema } from '@fairshare/shared';
import type { PrismaClient } from '../generated/prisma/client';

/*
 * One-way import from the v1 MongoDB data into Postgres.
 *
 * v1 kept repayments as `settled` flags on each expense split. Here every expense keeps
 * its full shares and each settled split becomes a CONFIRMED payment (a split waiting for
 * confirmation becomes a PENDING one), so the history survives and balances come out the
 * same. The import runs in one transaction and finishes with a reconciliation: every
 * group's balances are recomputed both ways and must match to the paisa.
 */

export interface LegacyUser {
    _id: string;
    name: string;
    email: string;
    phone?: string | null;
    password?: string | null;
    role?: string;
    paymentQRCode?: string | null;
    createdAt?: Date | string;
}

export interface LegacyGroup {
    _id: string;
    name: string;
    description?: string | null;
    members?: { user?: string | null; name?: string; email?: string; phone?: string }[];
    invitations?: { user?: string | null; name?: string; email?: string; phone?: string; status?: string; sentAt?: Date | string }[];
    createdBy?: string | null;
    createdAt?: Date | string;
}

export interface LegacyExpense {
    _id: string;
    description: string;
    amount: number;
    paidBy: { user: string; name?: string };
    splitAmong: { user: string; name?: string; amount: number; pendingSettlement?: boolean; settled?: boolean }[];
    group: string;
    createdBy?: string | null;
    date?: Date | string;
    category?: string;
}

export interface LegacyData {
    users: LegacyUser[];
    groups: LegacyGroup[];
    expenses: LegacyExpense[];
}

export interface Mismatch {
    groupId: string;
    groupName: string;
    legacyUserId: string;
    legacy: number;
    imported: number;
}

export interface ImportReport {
    dryRun: boolean;
    users: { created: number; linked: number; existing: number };
    groups: { created: number; skippedExisting: number };
    members: { active: number; former: number; placeholders: number };
    invites: number;
    expenses: { imported: number; skippedEmpty: number; orphaned: number };
    payments: { confirmed: number; pending: number };
    /** Data that had to be changed to fit the new rules (each one is listed). */
    adjustments: string[];
    warnings: string[];
    reconciliation: { groupsChecked: number; mismatches: Mismatch[] };
}

class DryRunRollback extends Error {}

const toPaise = (rupees: number) => Math.round(Number(rupees || 0) * 100);
const asDate = (v: Date | string | undefined | null) => (v ? new Date(v) : undefined);

const CATEGORY_MAP: Record<string, string> = { TRANSPORTATION: 'TRANSPORT' };
function mapCategory(c?: string) {
    const upper = (c ?? 'Other').trim().toUpperCase();
    const mapped = CATEGORY_MAP[upper] ?? upper;
    return (EXPENSE_CATEGORIES as readonly string[]).includes(mapped) ? mapped : 'OTHER';
}

/** v1 balances exactly as the old server computed them, keyed by v1 user id. */
export function legacyBalances(expenses: LegacyExpense[]): Map<string, number> {
    const b = new Map<string, number>();
    for (const e of expenses) {
        const payer = String(e.paidBy.user);
        for (const s of e.splitAmong) {
            const u = String(s.user);
            if (u === payer || s.settled) continue;
            const p = toPaise(s.amount);
            b.set(u, (b.get(u) ?? 0) - p);
            b.set(payer, (b.get(payer) ?? 0) + p);
        }
    }
    return b;
}

type Tx = Omit<PrismaClient, '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'>;

export async function importLegacy(prisma: PrismaClient, data: LegacyData, opts: { dryRun?: boolean } = {}): Promise<ImportReport> {
    const report: ImportReport = {
        dryRun: !!opts.dryRun,
        users: { created: 0, linked: 0, existing: 0 },
        groups: { created: 0, skippedExisting: 0 },
        members: { active: 0, former: 0, placeholders: 0 },
        invites: 0,
        expenses: { imported: 0, skippedEmpty: 0, orphaned: 0 },
        payments: { confirmed: 0, pending: 0 },
        adjustments: [],
        warnings: [],
        reconciliation: { groupsChecked: 0, mismatches: [] }
    };

    try {
        await prisma.$transaction(
            async (tx) => {
                const userIds = await importUsers(tx, data.users, report);
                const groupIds = new Set(data.groups.map((g) => String(g._id)));
                report.expenses.orphaned = data.expenses.filter((e) => !groupIds.has(String(e.group))).length;
                if (report.expenses.orphaned) report.warnings.push(`${report.expenses.orphaned} expenses point at groups that no longer exist and were skipped`);

                const byGroup = new Map<string, LegacyExpense[]>();
                for (const e of data.expenses) {
                    const k = String(e.group);
                    if (!byGroup.has(k)) byGroup.set(k, []);
                    byGroup.get(k)!.push(e);
                }
                for (const g of data.groups) {
                    await importGroup(tx, g, byGroup.get(String(g._id)) ?? [], userIds, report);
                }
                if (opts.dryRun) throw new DryRunRollback();
            },
            { timeout: 30 * 60_000, maxWait: 60_000 }
        );
    } catch (err) {
        if (!(err instanceof DryRunRollback)) throw err;
    }
    return report;
}

async function importUsers(tx: Tx, users: LegacyUser[], report: ImportReport) {
    const ids = new Map<string, string>(); // v1 id -> new id
    const seenEmails = new Set<string>();

    for (const u of users) {
        const legacyId = String(u._id);
        const existing = await tx.user.findUnique({ where: { legacyId }, select: { id: true } });
        if (existing) {
            ids.set(legacyId, existing.id);
            report.users.existing++;
            continue;
        }

        const email = u.email?.trim().toLowerCase() || null;
        if (email && seenEmails.has(email)) {
            report.warnings.push(`User ${legacyId}: duplicate email ${email} in v1 data, imported without email`);
        }
        const emailOk = email && !seenEmails.has(email) ? email : null;
        if (emailOk) seenEmails.add(emailOk);

        // Someone already signed up on v2 with this email: attach the v1 history to that account.
        if (emailOk) {
            const v2 = await tx.user.findUnique({ where: { email: emailOk }, select: { id: true, legacyId: true } });
            if (v2 && !v2.legacyId) {
                await tx.user.update({ where: { id: v2.id }, data: { legacyId } });
                ids.set(legacyId, v2.id);
                report.users.linked++;
                continue;
            }
        }

        let phone: string | null = null;
        if (u.phone) {
            const parsed = phoneSchema.safeParse(u.phone);
            if (!parsed.success) report.adjustments.push(`User ${legacyId}: phone "${u.phone}" is not a valid number, dropped`);
            else if (await tx.user.findUnique({ where: { phone: parsed.data }, select: { id: true } })) {
                report.adjustments.push(`User ${legacyId}: phone ${parsed.data} already belongs to another account, dropped`);
            } else phone = parsed.data;
        }

        const created = await tx.user.create({
            data: {
                legacyId,
                name: u.name?.trim() || 'FairShare user',
                email: emailOk,
                phone,
                // bcrypt hash from v1; replaced with argon2 on the first successful login.
                passwordHash: u.password || null,
                role: u.role === 'admin' ? 'ADMIN' : 'USER',
                paymentQrUrl: u.paymentQRCode || null,
                createdAt: asDate(u.createdAt)
            },
            select: { id: true }
        });
        ids.set(legacyId, created.id);
        report.users.created++;
    }
    return ids;
}

async function importGroup(tx: Tx, g: LegacyGroup, expenses: LegacyExpense[], userIds: Map<string, string>, report: ImportReport) {
    const legacyId = String(g._id);
    if (await tx.group.findUnique({ where: { legacyId }, select: { id: true } })) {
        report.groups.skippedExisting++;
        return;
    }

    const createdBy = g.createdBy ? String(g.createdBy) : null;
    const group = await tx.group.create({
        data: {
            legacyId,
            name: g.name?.trim() || 'Untitled group',
            description: g.description || null,
            createdById: createdBy ? (userIds.get(createdBy) ?? null) : null,
            createdAt: asDate(g.createdAt)
        }
    });
    report.groups.created++;

    // v1 user id -> member id. Covers current members, people who left and deleted accounts.
    const members = new Map<string, string>();
    const names = new Map<string, string>();
    for (const e of expenses) {
        names.set(String(e.paidBy.user), e.paidBy.name ?? '');
        for (const s of e.splitAmong) if (s.name) names.set(String(s.user), s.name);
    }

    const active = (g.members ?? []).filter((m) => m.user);
    const ownerLegacy = createdBy && active.some((m) => String(m.user) === createdBy) ? createdBy : active.find((m) => userIds.has(String(m.user)))?.user;
    for (const m of active) {
        const lu = String(m.user);
        if (members.has(lu)) continue;
        const userId = userIds.get(lu) ?? null;
        const member = await tx.groupMember.create({
            data: {
                groupId: group.id,
                userId,
                displayName: m.name?.trim() || names.get(lu) || 'Former member',
                role: lu === String(ownerLegacy) ? 'OWNER' : 'MEMBER',
                joinedAt: asDate(g.createdAt)
            }
        });
        members.set(lu, member.id);
        if (userId) report.members.active++;
        else report.members.placeholders++;
    }
    if (!ownerLegacy) report.warnings.push(`Group ${legacyId} (${group.name}): no registered member to own it`);

    const memberFor = async (lu: string, fallbackName?: string) => {
        const found = members.get(lu);
        if (found) return found;
        // In the ledger but no longer in the group: keep them as a former member.
        const userId = userIds.get(lu) ?? null;
        const m = await tx.groupMember.create({
            data: { groupId: group.id, userId, displayName: fallbackName?.trim() || names.get(lu) || 'Former member', leftAt: new Date() }
        });
        members.set(lu, m.id);
        report.members.former++;
        return m.id;
    };

    // Pending invitations
    for (const inv of g.invitations ?? []) {
        if ((inv.status ?? 'pending') !== 'pending') continue;
        const inviter = (createdBy && userIds.get(createdBy)) || (ownerLegacy && userIds.get(String(ownerLegacy)));
        const invitee = inv.user ? userIds.get(String(inv.user)) : undefined;
        if (!inviter || (!invitee && !inv.email && !inv.phone)) continue;
        if (inv.user && members.has(String(inv.user))) continue;
        const phone = inv.phone ? phoneSchema.safeParse(inv.phone) : null;
        await tx.invite.create({
            data: {
                groupId: group.id,
                invitedById: inviter,
                userId: invitee ?? null,
                email: inv.email?.toLowerCase() || null,
                phone: phone?.success ? phone.data : null,
                createdAt: asDate(inv.sentAt)
            }
        });
        report.invites++;
    }

    for (const e of expenses) {
        const payerLegacy = String(e.paidBy.user);
        // Merge duplicate rows for the same person (older v1 data allowed them).
        const shares = new Map<string, { amount: number; settled: number; pending: number; name?: string }>();
        for (const s of e.splitAmong) {
            const lu = String(s.user);
            const row = shares.get(lu) ?? { amount: 0, settled: 0, pending: 0, name: s.name };
            const p = toPaise(s.amount);
            row.amount += p;
            if (s.settled) row.settled += p;
            else if (s.pendingSettlement) row.pending += p;
            shares.set(lu, row);
        }

        const others = [...shares.entries()].filter(([lu]) => lu !== payerLegacy);
        const othersTotal = others.reduce((sum, [, r]) => sum + r.amount, 0);
        let total = toPaise(e.amount);
        let payerShare = shares.has(payerLegacy) ? total - othersTotal : 0;

        // Shares must add up to what was paid. Keep what each person owes (that is what v1
        // balances used) and fix the total or the payer's own share around it.
        if (!shares.has(payerLegacy) && othersTotal !== total) {
            report.adjustments.push(`Expense ${e._id} "${e.description}": total ${total} → ${othersTotal} paise to match the shares`);
            total = othersTotal;
        } else if (payerShare < 0) {
            report.adjustments.push(`Expense ${e._id} "${e.description}": shares exceeded the total; total ${total} → ${othersTotal} paise`);
            total = othersTotal;
            payerShare = 0;
        }
        if (total <= 0) {
            report.expenses.skippedEmpty++;
            continue;
        }

        const payerMember = await memberFor(payerLegacy, e.paidBy.name);
        const shareRows: { memberId: string; amount: number; splitValue: number }[] = [];
        if (payerShare > 0) shareRows.push({ memberId: payerMember, amount: payerShare, splitValue: payerShare / 100 });
        for (const [lu, r] of others) {
            if (r.amount <= 0) continue;
            shareRows.push({ memberId: await memberFor(lu, r.name), amount: r.amount, splitValue: r.amount / 100 });
        }

        const createdByLegacy = e.createdBy ? String(e.createdBy) : payerLegacy;
        const date = asDate(e.date) ?? new Date();
        await tx.expense.create({
            data: {
                legacyId: String(e._id),
                groupId: group.id,
                description: e.description?.trim() || 'Expense',
                amount: total,
                category: mapCategory(e.category),
                splitType: 'EXACT',
                date,
                createdAt: date,
                createdByUserId: userIds.get(createdByLegacy) ?? null,
                payers: { create: [{ memberId: payerMember, amount: total }] },
                shares: { create: shareRows }
            }
        });
        report.expenses.imported++;

        for (const [lu, r] of others) {
            for (const [status, amount] of [
                ['CONFIRMED', r.settled],
                ['PENDING', r.pending]
            ] as const) {
                if (amount <= 0) continue;
                await tx.payment.create({
                    data: {
                        legacyId: `${e._id}:${lu}:${status}`,
                        groupId: group.id,
                        fromMemberId: await memberFor(lu, r.name),
                        toMemberId: payerMember,
                        amount,
                        method: 'OTHER',
                        note: `Settled "${e.description}" in FairShare v1`,
                        status,
                        createdByUserId: userIds.get(lu) ?? null,
                        respondedAt: status === 'CONFIRMED' ? date : null,
                        createdAt: date
                    }
                });
                report.payments[status === 'CONFIRMED' ? 'confirmed' : 'pending']++;
            }
        }
    }

    await tx.activity.create({
        data: { groupId: group.id, type: 'group.imported', data: { expenses: expenses.length, source: 'FairShare v1' } }
    });

    await reconcile(tx, group, expenses, members, report);
}

async function reconcile(tx: Tx, group: { id: string; name: string }, expenses: LegacyExpense[], members: Map<string, string>, report: ImportReport) {
    const legacy = legacyBalances(expenses);
    const memberIds = [...members.values()];
    const [paid, owed, sent, received] = await Promise.all([
        tx.expensePayer.groupBy({ by: ['memberId'], where: { memberId: { in: memberIds }, expense: { deletedAt: null } }, _sum: { amount: true } }),
        tx.expenseShare.groupBy({ by: ['memberId'], where: { memberId: { in: memberIds }, expense: { deletedAt: null } }, _sum: { amount: true } }),
        tx.payment.groupBy({ by: ['fromMemberId'], where: { groupId: group.id, status: 'CONFIRMED' }, _sum: { amount: true } }),
        tx.payment.groupBy({ by: ['toMemberId'], where: { groupId: group.id, status: 'CONFIRMED' }, _sum: { amount: true } })
    ]);
    const now = new Map<string, number>();
    const add = (id: string, v: number | null) => now.set(id, (now.get(id) ?? 0) + (v ?? 0));
    paid.forEach((r) => add(r.memberId, r._sum.amount));
    owed.forEach((r) => add(r.memberId, -(r._sum.amount ?? 0)));
    sent.forEach((r) => add(r.fromMemberId, r._sum.amount));
    received.forEach((r) => add(r.toMemberId, -(r._sum.amount ?? 0)));

    const people = new Set([...legacy.keys(), ...members.keys()]);
    for (const lu of people) {
        const before = legacy.get(lu) ?? 0;
        const memberId = members.get(lu);
        const after = memberId ? (now.get(memberId) ?? 0) : 0;
        if (before !== after) report.reconciliation.mismatches.push({ groupId: group.id, groupName: group.name, legacyUserId: lu, legacy: before, imported: after });
    }
    report.reconciliation.groupsChecked++;
}
