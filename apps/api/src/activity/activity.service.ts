import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService, Tx } from '../prisma/prisma.service';

export type ActivityType =
    | 'group.created'
    | 'group.updated'
    | 'member.joined'
    | 'member.added'
    | 'member.left'
    | 'member.removed'
    | 'member.role'
    | 'expense.created'
    | 'expense.updated'
    | 'expense.deleted'
    | 'expense.restored'
    | 'payment.created'
    | 'payment.confirmed'
    | 'payment.rejected'
    | 'payment.cancelled'
    | 'comment.created';

@Injectable()
export class ActivityService {
    constructor(private readonly prisma: PrismaService) {}

    record(
        db: Tx | PrismaService,
        entry: { groupId: string; actorUserId: string | null; type: ActivityType; entityId?: string; data?: Record<string, unknown> }
    ) {
        return db.activity.create({
            data: {
                groupId: entry.groupId,
                actorUserId: entry.actorUserId,
                type: entry.type,
                entityId: entry.entityId ?? null,
                data: (entry.data ?? undefined) as Prisma.InputJsonValue | undefined
            }
        });
    }

    /** Feed across every group the user is in (or one group). Newest first, cursor = activity id. */
    async list(userId: string, opts: { groupId?: string; cursor?: string; limit: number }) {
        const memberships = await this.prisma.groupMember.findMany({
            where: { userId, ...(opts.groupId ? { groupId: opts.groupId } : {}) },
            select: { groupId: true, leftAt: true }
        });
        const groupIds = memberships.map((m) => m.groupId);
        if (groupIds.length === 0) return { items: [], nextCursor: null };

        const rows = await this.prisma.activity.findMany({
            where: { groupId: { in: groupIds } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: opts.limit + 1,
            ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
            include: { group: { select: { name: true } } }
        });

        const actorIds = [...new Set(rows.map((r) => r.actorUserId).filter((x): x is string => !!x))];
        const actors = await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } });
        const names = new Map(actors.map((a) => [a.id, a.name]));

        const items = rows.slice(0, opts.limit).map((r) => ({
            id: r.id,
            groupId: r.groupId,
            groupName: r.group.name,
            type: r.type,
            entityId: r.entityId,
            actor: r.actorUserId ? { id: r.actorUserId, name: names.get(r.actorUserId) ?? 'Someone' } : null,
            isMine: r.actorUserId === userId,
            data: r.data,
            createdAt: r.createdAt
        }));
        return { items, nextCursor: rows.length > opts.limit ? rows[opts.limit - 1]!.id : null };
    }
}
