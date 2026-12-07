import { Injectable } from '@nestjs/common';
import { SERVER_EVENTS, formatMoney, type CreatePaymentInput } from '@fairshare/shared';
import { ActivityService } from '../activity/activity.service';
import { BalancesService } from '../balances/balances.service';
import { badRequest, forbidden, notFound } from '../common/errors';
import { PaymentStatus } from '../generated/prisma/client';
import { GroupsService } from '../groups/groups.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

const memberSelect = { select: { id: true, userId: true, displayName: true, user: { select: { name: true } } } } as const;

@Injectable()
export class PaymentsService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly groups: GroupsService,
        private readonly balances: BalancesService,
        private readonly activity: ActivityService,
        private readonly notifications: NotificationsService,
        private readonly realtime: RealtimeGateway
    ) {}

    async list(groupId: string, userId: string, status?: PaymentStatus) {
        await this.groups.requireMember(groupId, userId);
        const rows = await this.prisma.payment.findMany({
            where: { groupId, ...(status ? { status } : {}) },
            orderBy: { createdAt: 'desc' },
            take: 100,
            include: { fromMember: memberSelect, toMember: memberSelect }
        });
        return rows.map((p) => this.toDto(p, userId));
    }

    /** Balances, the suggested plan, and payments waiting for confirmation. */
    async summary(groupId: string, userId: string) {
        const ctx = await this.groups.requireMember(groupId, userId);
        const [balances, plan, pending] = await Promise.all([
            this.balances.groupBalances(groupId),
            this.balances.settlementPlan(groupId, ctx.group.simplifyDebts),
            this.list(groupId, userId, 'PENDING')
        ]);
        return {
            simplifyDebts: ctx.group.simplifyDebts,
            currency: ctx.group.currency,
            myMemberId: ctx.memberId,
            balances: Object.entries(balances).map(([memberId, amount]) => ({ memberId, amount })),
            plan: plan.map((t) => ({ fromMemberId: t.fromUserId, toMemberId: t.toUserId, amount: t.amount })),
            pending
        };
    }

    async create(groupId: string, userId: string, input: CreatePaymentInput) {
        const ctx = await this.groups.requireMember(groupId, userId);
        if (ctx.group.archivedAt) throw badRequest('GROUP_ARCHIVED', 'This group is archived');

        const members = await this.prisma.groupMember.findMany({
            where: { id: { in: [input.fromMemberId, input.toMemberId] }, groupId, leftAt: null },
            select: { id: true, userId: true }
        });
        const from = members.find((m) => m.id === input.fromMemberId);
        const to = members.find((m) => m.id === input.toMemberId);
        if (!from || !to) throw badRequest('UNKNOWN_MEMBER', 'Both people must be current group members');

        let status: PaymentStatus;
        if (ctx.memberId === to.id) status = 'CONFIRMED'; // the receiver says they got it
        else if (ctx.memberId === from.id) status = to.userId ? 'PENDING' : 'CONFIRMED'; // placeholders can't confirm
        else if (ctx.role !== 'MEMBER') status = 'CONFIRMED'; // an admin recording on someone's behalf
        else throw forbidden('You can only record payments you sent or received');

        const payment = await this.prisma.$transaction(async (tx) => {
            const created = await tx.payment.create({
                data: {
                    groupId,
                    fromMemberId: from.id,
                    toMemberId: to.id,
                    amount: input.amount,
                    currency: ctx.group.currency,
                    method: input.method,
                    note: input.note || null,
                    status,
                    createdByUserId: userId,
                    respondedAt: status === 'CONFIRMED' ? new Date() : null
                },
                include: { fromMember: memberSelect, toMember: memberSelect }
            });
            await this.activity.record(tx, {
                groupId,
                actorUserId: userId,
                type: status === 'CONFIRMED' ? 'payment.confirmed' : 'payment.created',
                entityId: created.id,
                data: { amount: created.amount, from: this.name(created.fromMember), to: this.name(created.toMember) }
            });
            await tx.group.update({ where: { id: groupId }, data: { updatedAt: new Date() } });
            return created;
        });

        const dto = this.toDto(payment, userId);
        this.realtime.toGroup(groupId, SERVER_EVENTS.paymentCreated, { actorUserId: userId, entityId: payment.id, payment: dto });

        const money = formatMoney(payment.amount, payment.currency);
        if (status === 'PENDING') {
            await this.notifications.notify([to.userId], {
                type: 'payment.pending',
                title: ctx.group.name,
                body: `${this.name(payment.fromMember)} says they paid you ${money}. Please confirm.`,
                data: { groupId, paymentId: payment.id }
            });
        } else {
            await this.notifications.notify([from.userId, to.userId].filter((u) => u !== userId), {
                type: 'payment.confirmed',
                title: ctx.group.name,
                body: `${this.name(payment.fromMember)} paid ${this.name(payment.toMember)} ${money}.`,
                data: { groupId, paymentId: payment.id }
            });
        }
        return dto;
    }

    async act(groupId: string, paymentId: string, userId: string, action: 'CONFIRM' | 'REJECT' | 'CANCEL') {
        const ctx = await this.groups.requireMember(groupId, userId);
        const payment = await this.prisma.payment.findFirst({
            where: { id: paymentId, groupId },
            include: { fromMember: memberSelect, toMember: memberSelect }
        });
        if (!payment) throw notFound('Payment');
        if (payment.status !== 'PENDING') throw badRequest('NOT_PENDING', `This payment is already ${payment.status.toLowerCase()}`);

        const isReceiver = payment.toMember.userId === userId;
        const isSender = payment.fromMember.userId === userId || payment.createdByUserId === userId;
        const isAdmin = ctx.role !== 'MEMBER';

        let status: PaymentStatus;
        if (action === 'CANCEL') {
            if (!isSender) throw forbidden('Only the sender can cancel this payment');
            status = 'CANCELLED';
        } else {
            if (!isReceiver && !(isAdmin && !payment.toMember.userId)) throw forbidden('Only the person who received the money can respond');
            status = action === 'CONFIRM' ? 'CONFIRMED' : 'REJECTED';
        }

        const updated = await this.prisma.$transaction(async (tx) => {
            // Guard against double-processing: only move out of PENDING once.
            const res = await tx.payment.updateMany({ where: { id: paymentId, status: 'PENDING' }, data: { status, respondedAt: new Date() } });
            if (res.count !== 1) throw badRequest('NOT_PENDING', 'This payment was already handled');
            await this.activity.record(tx, {
                groupId,
                actorUserId: userId,
                type: `payment.${status.toLowerCase()}` as 'payment.confirmed' | 'payment.rejected' | 'payment.cancelled',
                entityId: paymentId,
                data: { amount: payment.amount, from: this.name(payment.fromMember), to: this.name(payment.toMember) }
            });
            return tx.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { fromMember: memberSelect, toMember: memberSelect } });
        });

        const dto = this.toDto(updated, userId);
        this.realtime.toGroup(groupId, SERVER_EVENTS.paymentUpdated, { actorUserId: userId, entityId: paymentId, payment: dto });
        if (action !== 'CANCEL') {
            await this.notifications.notify([payment.fromMember.userId], {
                type: `payment.${status.toLowerCase()}`,
                title: ctx.group.name,
                body:
                    status === 'CONFIRMED'
                        ? `${this.name(payment.toMember)} confirmed your payment of ${formatMoney(payment.amount, payment.currency)}.`
                        : `${this.name(payment.toMember)} hasn't received your payment of ${formatMoney(payment.amount, payment.currency)} yet.`,
                data: { groupId, paymentId }
            });
        }
        return dto;
    }

    private name(m: { displayName: string; user: { name: string } | null }) {
        return m.user?.name ?? m.displayName;
    }

    private toDto(
        p: {
            id: string;
            groupId: string;
            amount: number;
            currency: string;
            method: string;
            note: string | null;
            status: PaymentStatus;
            createdAt: Date;
            respondedAt: Date | null;
            createdByUserId: string | null;
            fromMember: { id: string; userId: string | null; displayName: string; user: { name: string } | null };
            toMember: { id: string; userId: string | null; displayName: string; user: { name: string } | null };
        },
        viewerUserId: string
    ) {
        return {
            id: p.id,
            groupId: p.groupId,
            amount: p.amount,
            currency: p.currency,
            method: p.method,
            note: p.note,
            status: p.status,
            createdAt: p.createdAt,
            respondedAt: p.respondedAt,
            from: { memberId: p.fromMember.id, name: this.name(p.fromMember) },
            to: { memberId: p.toMember.id, name: this.name(p.toMember) },
            canRespond: p.status === 'PENDING' && p.toMember.userId === viewerUserId,
            canCancel: p.status === 'PENDING' && (p.fromMember.userId === viewerUserId || p.createdByUserId === viewerUserId)
        };
    }
}
