import { Injectable } from '@nestjs/common';
import { SERVER_EVENTS, formatMoney, resolveShares, type ExpenseInput } from '@fairshare/shared';
import { ActivityService } from '../activity/activity.service';
import { badRequest, conflict, forbidden, notFound } from '../common/errors';
import { Prisma } from '../generated/prisma/client';
import { GroupsService, type MemberContext } from '../groups/groups.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

const expenseInclude = {
    payers: { select: { memberId: true, amount: true } },
    shares: { select: { memberId: true, amount: true, splitValue: true } },
    _count: { select: { comments: { where: { deletedAt: null } } } }
} satisfies Prisma.ExpenseInclude;

type ExpenseRow = Prisma.ExpenseGetPayload<{ include: typeof expenseInclude }>;

const toDto = (e: ExpenseRow) => ({
    id: e.id,
    groupId: e.groupId,
    description: e.description,
    amount: e.amount,
    currency: e.currency,
    category: e.category,
    splitType: e.splitType,
    date: e.date,
    notes: e.notes,
    receiptUrl: e.receiptUrl,
    createdByUserId: e.createdByUserId,
    version: e.version,
    deletedAt: e.deletedAt,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    payers: e.payers,
    shares: e.shares,
    commentCount: e._count.comments
});

@Injectable()
export class ExpensesService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly groups: GroupsService,
        private readonly activity: ActivityService,
        private readonly notifications: NotificationsService,
        private readonly realtime: RealtimeGateway
    ) {}

    async list(groupId: string, userId: string, q: { cursor?: string; limit: number; q?: string; category?: string }) {
        await this.groups.requireMember(groupId, userId);
        const rows = await this.prisma.expense.findMany({
            where: {
                groupId,
                deletedAt: null,
                ...(q.q ? { description: { contains: q.q, mode: 'insensitive' as const } } : {}),
                ...(q.category ? { category: q.category } : {})
            },
            include: expenseInclude,
            orderBy: [{ date: 'desc' }, { id: 'desc' }],
            take: q.limit + 1,
            ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {})
        });
        return {
            items: rows.slice(0, q.limit).map(toDto),
            nextCursor: rows.length > q.limit ? rows[q.limit - 1]!.id : null
        };
    }

    async get(groupId: string, expenseId: string, userId: string) {
        await this.groups.requireMember(groupId, userId);
        const expense = await this.prisma.expense.findFirst({ where: { id: expenseId, groupId }, include: expenseInclude });
        if (!expense) throw notFound('Expense');
        return toDto(expense);
    }

    async create(groupId: string, userId: string, input: ExpenseInput) {
        const ctx = await this.groups.requireMember(groupId, userId);
        this.assertWritable(ctx);
        const shares = await this.prepare(groupId, input);

        const expense = await this.prisma.$transaction(async (tx) => {
            const created = await tx.expense.create({
                data: {
                    groupId,
                    description: input.description,
                    amount: input.amount,
                    currency: ctx.group.currency,
                    category: input.category,
                    splitType: input.splitType,
                    date: input.date ?? new Date(),
                    notes: input.notes || null,
                    createdByUserId: userId,
                    payers: { createMany: { data: input.payers.map((p) => ({ memberId: p.memberId, amount: p.amount })) } },
                    shares: { createMany: { data: shares } }
                },
                include: expenseInclude
            });
            await tx.group.update({ where: { id: groupId }, data: { updatedAt: new Date() } });
            await this.activity.record(tx, {
                groupId,
                actorUserId: userId,
                type: 'expense.created',
                entityId: created.id,
                data: { description: created.description, amount: created.amount }
            });
            return created;
        });

        const dto = toDto(expense);
        this.realtime.toGroup(groupId, SERVER_EVENTS.expenseCreated, { actorUserId: userId, entityId: dto.id, expense: dto });
        await this.notifyParticipants(groupId, userId, dto, 'added');
        return dto;
    }

    async update(groupId: string, expenseId: string, userId: string, input: ExpenseInput, version: number) {
        const ctx = await this.groups.requireMember(groupId, userId);
        this.assertWritable(ctx);
        const existing = await this.loadEditable(groupId, expenseId, userId, ctx);
        if (existing.version !== version) {
            throw conflict('STALE_VERSION', 'Someone else changed this expense. Reload and try again.');
        }
        const shares = await this.prepare(groupId, input);

        const expense = await this.prisma.$transaction(async (tx) => {
            // Optimistic lock: only succeeds if nobody bumped the version meanwhile.
            const bumped = await tx.expense.updateMany({
                where: { id: expenseId, version },
                data: {
                    description: input.description,
                    amount: input.amount,
                    category: input.category,
                    splitType: input.splitType,
                    date: input.date ?? existing.date,
                    notes: input.notes || null,
                    version: { increment: 1 }
                }
            });
            if (bumped.count !== 1) throw conflict('STALE_VERSION', 'Someone else changed this expense. Reload and try again.');
            await tx.expensePayer.deleteMany({ where: { expenseId } });
            await tx.expenseShare.deleteMany({ where: { expenseId } });
            await tx.expensePayer.createMany({ data: input.payers.map((p) => ({ expenseId, memberId: p.memberId, amount: p.amount })) });
            await tx.expenseShare.createMany({ data: shares.map((s) => ({ ...s, expenseId })) });
            await this.activity.record(tx, {
                groupId,
                actorUserId: userId,
                type: 'expense.updated',
                entityId: expenseId,
                data: {
                    description: input.description,
                    before: { description: existing.description, amount: existing.amount },
                    after: { description: input.description, amount: input.amount }
                }
            });
            return tx.expense.findUniqueOrThrow({ where: { id: expenseId }, include: expenseInclude });
        });

        const dto = toDto(expense);
        this.realtime.toGroup(groupId, SERVER_EVENTS.expenseUpdated, { actorUserId: userId, entityId: dto.id, expense: dto });
        await this.notifyParticipants(groupId, userId, dto, 'updated');
        return dto;
    }

    /** Soft delete; balances ignore it immediately and it can be restored. */
    async remove(groupId: string, expenseId: string, userId: string) {
        const ctx = await this.groups.requireMember(groupId, userId);
        this.assertWritable(ctx);
        const existing = await this.loadEditable(groupId, expenseId, userId, ctx);
        await this.prisma.$transaction(async (tx) => {
            await tx.expense.update({ where: { id: expenseId }, data: { deletedAt: new Date(), version: { increment: 1 } } });
            await this.activity.record(tx, {
                groupId,
                actorUserId: userId,
                type: 'expense.deleted',
                entityId: expenseId,
                data: { description: existing.description, amount: existing.amount }
            });
        });
        this.realtime.toGroup(groupId, SERVER_EVENTS.expenseDeleted, { actorUserId: userId, entityId: expenseId });
        return { deleted: true };
    }

    async restore(groupId: string, expenseId: string, userId: string) {
        const ctx = await this.groups.requireMember(groupId, userId);
        this.assertWritable(ctx);
        const existing = await this.prisma.expense.findFirst({ where: { id: expenseId, groupId, deletedAt: { not: null } } });
        if (!existing) throw notFound('Deleted expense');
        this.assertCanEdit(existing.createdByUserId, userId, ctx);
        const restored = await this.prisma.$transaction(async (tx) => {
            const row = await tx.expense.update({
                where: { id: expenseId },
                data: { deletedAt: null, version: { increment: 1 } },
                include: expenseInclude
            });
            await this.activity.record(tx, { groupId, actorUserId: userId, type: 'expense.restored', entityId: expenseId, data: { description: row.description } });
            return row;
        });
        const dto = toDto(restored);
        this.realtime.toGroup(groupId, SERVER_EVENTS.expenseCreated, { actorUserId: userId, entityId: dto.id, expense: dto });
        return dto;
    }

    // ---------- comments ----------

    async listComments(groupId: string, expenseId: string, userId: string) {
        await this.groups.requireMember(groupId, userId);
        await this.mustExist(groupId, expenseId);
        const rows = await this.prisma.comment.findMany({
            where: { expenseId, deletedAt: null },
            orderBy: { createdAt: 'asc' },
            include: { author: { select: { id: true, name: true, avatarUrl: true } } }
        });
        return rows.map((c) => ({ id: c.id, body: c.body, createdAt: c.createdAt, author: c.author, isMine: c.authorUserId === userId }));
    }

    async addComment(groupId: string, expenseId: string, userId: string, body: string) {
        await this.groups.requireMember(groupId, userId);
        const expense = await this.mustExist(groupId, expenseId);
        const comment = await this.prisma.$transaction(async (tx) => {
            const created = await tx.comment.create({
                data: { expenseId, authorUserId: userId, body },
                include: { author: { select: { id: true, name: true, avatarUrl: true } } }
            });
            await this.activity.record(tx, { groupId, actorUserId: userId, type: 'comment.created', entityId: expenseId, data: { description: expense.description } });
            return created;
        });
        this.realtime.toGroup(groupId, SERVER_EVENTS.expenseUpdated, { actorUserId: userId, entityId: expenseId });
        return { id: comment.id, body: comment.body, createdAt: comment.createdAt, author: comment.author, isMine: true };
    }

    async deleteComment(groupId: string, expenseId: string, commentId: string, userId: string) {
        await this.groups.requireMember(groupId, userId);
        const res = await this.prisma.comment.updateMany({
            where: { id: commentId, expenseId, authorUserId: userId, deletedAt: null },
            data: { deletedAt: new Date() }
        });
        if (res.count === 0) throw notFound('Comment');
        return { deleted: true };
    }

    // ---------- helpers ----------

    private assertWritable(ctx: MemberContext) {
        if (ctx.group.archivedAt) throw badRequest('GROUP_ARCHIVED', 'This group is archived. Unarchive it to make changes.');
    }

    private assertCanEdit(createdByUserId: string | null, userId: string, ctx: MemberContext) {
        if (createdByUserId !== userId && ctx.role === 'MEMBER') {
            throw forbidden('Only the person who added this expense or a group admin can change it');
        }
    }

    private async loadEditable(groupId: string, expenseId: string, userId: string, ctx: MemberContext) {
        const existing = await this.prisma.expense.findFirst({ where: { id: expenseId, groupId, deletedAt: null } });
        if (!existing) throw notFound('Expense');
        this.assertCanEdit(existing.createdByUserId, userId, ctx);
        return existing;
    }

    private async mustExist(groupId: string, expenseId: string) {
        const expense = await this.prisma.expense.findFirst({ where: { id: expenseId, groupId, deletedAt: null }, select: { id: true, description: true } });
        if (!expense) throw notFound('Expense');
        return expense;
    }

    /** Checks every referenced member is active in the group and resolves exact shares. */
    private async prepare(groupId: string, input: ExpenseInput, db: PrismaService | Tx = this.prisma) {
        const ids = [...new Set([...input.payers.map((p) => p.memberId), ...input.participants.map((p) => p.memberId)])];
        const found = await db.groupMember.count({ where: { id: { in: ids }, groupId, leftAt: null } });
        if (found !== ids.length) throw badRequest('UNKNOWN_MEMBER', 'Everyone in the expense must be a current group member');

        const resolved = resolveShares(input.amount, input.splitType, input.participants);
        if ('error' in resolved) throw badRequest('INVALID_SPLIT', resolved.error);
        const valueById = new Map(input.participants.map((p) => [p.memberId, p.value ?? null]));
        return resolved.shares.map((s) => ({ memberId: s.memberId, amount: s.amount, splitValue: valueById.get(s.memberId) ?? null }));
    }

    private async notifyParticipants(groupId: string, actorUserId: string, dto: ReturnType<typeof toDto>, verb: 'added' | 'updated') {
        const memberIds = [...new Set([...dto.shares.map((s) => s.memberId), ...dto.payers.map((p) => p.memberId)])];
        const members = await this.prisma.groupMember.findMany({
            where: { id: { in: memberIds }, userId: { not: null } },
            select: { id: true, userId: true, group: { select: { name: true, currency: true } } }
        });
        const actor = await this.prisma.user.findUnique({ where: { id: actorUserId }, select: { name: true } });
        for (const m of members) {
            if (!m.userId || m.userId === actorUserId) continue;
            const share = dto.shares.find((s) => s.memberId === m.id)?.amount ?? 0;
            await this.notifications.notify([m.userId], {
                type: `expense.${verb}`,
                title: m.group.name,
                body: `${actor?.name ?? 'Someone'} ${verb} "${dto.description}" (${formatMoney(dto.amount, m.group.currency)})${share ? `. Your share: ${formatMoney(share, m.group.currency)}` : ''}`,
                data: { groupId, expenseId: dto.id }
            });
        }
    }
}
