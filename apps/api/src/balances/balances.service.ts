import { Injectable } from '@nestjs/common';
import { pairwiseDebts, simplifyDebts, type Balances, type Transfer } from '@fairshare/shared';
import { PrismaService, Tx } from '../prisma/prisma.service';

type Db = PrismaService | Tx;

@Injectable()
export class BalancesService {
    constructor(private readonly prisma: PrismaService) {}

    /**
     * Net balance per member id (positive = is owed), computed with four SQL
     * aggregates instead of loading every expense.
     */
    async balancesByMember(memberIds: string[], db: Db = this.prisma): Promise<Balances> {
        if (memberIds.length === 0) return {};
        const [paid, owed, sent, received] = await Promise.all([
            db.expensePayer.groupBy({
                by: ['memberId'],
                where: { memberId: { in: memberIds }, expense: { deletedAt: null } },
                _sum: { amount: true }
            }),
            db.expenseShare.groupBy({
                by: ['memberId'],
                where: { memberId: { in: memberIds }, expense: { deletedAt: null } },
                _sum: { amount: true }
            }),
            db.payment.groupBy({
                by: ['fromMemberId'],
                where: { fromMemberId: { in: memberIds }, status: 'CONFIRMED' },
                _sum: { amount: true }
            }),
            db.payment.groupBy({
                by: ['toMemberId'],
                where: { toMemberId: { in: memberIds }, status: 'CONFIRMED' },
                _sum: { amount: true }
            })
        ]);

        const balances: Balances = Object.fromEntries(memberIds.map((id) => [id, 0]));
        for (const row of paid) balances[row.memberId] += Number(row._sum.amount ?? 0);
        for (const row of owed) balances[row.memberId] -= Number(row._sum.amount ?? 0);
        for (const row of sent) balances[row.fromMemberId] += Number(row._sum.amount ?? 0);
        for (const row of received) balances[row.toMemberId] -= Number(row._sum.amount ?? 0);
        return balances;
    }

    async groupBalances(groupId: string, db: Db = this.prisma): Promise<Balances> {
        const members = await db.groupMember.findMany({ where: { groupId }, select: { id: true } });
        return this.balancesByMember(members.map((m) => m.id), db);
    }

    async memberBalance(memberId: string, db: Db = this.prisma): Promise<number> {
        return (await this.balancesByMember([memberId], db))[memberId] ?? 0;
    }

    /** Who should pay whom. Uses member ids in the from/to fields. */
    async settlementPlan(groupId: string, simplify: boolean): Promise<Transfer[]> {
        if (simplify) {
            return simplifyDebts(await this.groupBalances(groupId));
        }
        const [expenses, payments] = await Promise.all([
            this.prisma.expense.findMany({
                where: { groupId, deletedAt: null },
                select: { payers: { select: { memberId: true, amount: true } }, shares: { select: { memberId: true, amount: true } } }
            }),
            this.prisma.payment.findMany({
                where: { groupId, status: 'CONFIRMED' },
                select: { fromMemberId: true, toMemberId: true, amount: true }
            })
        ]);
        return pairwiseDebts(
            expenses.map((e) => ({
                payers: e.payers.map((p) => ({ userId: p.memberId, amount: p.amount })),
                shares: e.shares.map((s) => ({ userId: s.memberId, amount: s.amount }))
            })),
            payments.map((p) => ({ fromUserId: p.fromMemberId, toUserId: p.toMemberId, amount: p.amount }))
        );
    }
}
