import { describe, expect, it } from 'vitest';
import { computeBalances, pairwiseDebts, settlementPlan, simplifyDebts, type LedgerExpense } from '../src';

const exp = (payer: string, amount: number, shares: Record<string, number>): LedgerExpense => ({
    payers: [{ userId: payer, amount }],
    shares: Object.entries(shares).map(([userId, a]) => ({ userId, amount: a }))
});

describe('computeBalances', () => {
    it('payments reduce what is owed', () => {
        const balances = computeBalances(
            [exp('a', 9000, { a: 3000, b: 3000, c: 3000 })],
            [{ fromUserId: 'b', toUserId: 'a', amount: 3000 }]
        );
        expect(balances).toEqual({ a: 3000, c: -3000 });
    });

    it('a cycle cancels out', () => {
        const balances = computeBalances([
            exp('a', 100, { b: 100 }),
            exp('b', 100, { c: 100 }),
            exp('c', 100, { a: 100 })
        ]);
        expect(balances).toEqual({});
        expect(simplifyDebts(balances)).toEqual([]);
    });
});

describe('simplifyDebts', () => {
    it('settles random ledgers exactly in at most n-1 transfers', () => {
        const people = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
        for (let run = 0; run < 500; run++) {
            const expenses: LedgerExpense[] = [];
            for (let k = 0; k < 10; k++) {
                const payer = people[Math.floor(Math.random() * people.length)]!;
                const shares: Record<string, number> = {};
                let total = 0;
                for (const p of people) {
                    if (Math.random() < 0.5) {
                        const amt = Math.floor(Math.random() * 100000);
                        shares[p] = amt;
                        total += amt;
                    }
                }
                expenses.push(exp(payer, total, shares));
            }
            const balances = computeBalances(expenses);
            const plan = simplifyDebts(balances);
            const after: Record<string, number> = { ...balances };
            for (const t of plan) {
                expect(t.amount).toBeGreaterThan(0);
                after[t.fromUserId] = (after[t.fromUserId] ?? 0) + t.amount;
                after[t.toUserId] = (after[t.toUserId] ?? 0) - t.amount;
            }
            Object.values(after).forEach((v) => expect(v).toBe(0));
            expect(plan.length).toBeLessThanOrEqual(Math.max(Object.keys(balances).length - 1, 0));
        }
    });
});

describe('pairwiseDebts', () => {
    it('keeps debts between the people involved', () => {
        const plan = pairwiseDebts([exp('a', 100, { b: 100 }), exp('b', 100, { c: 100 })]);
        expect(plan).toEqual(
            expect.arrayContaining([
                { fromUserId: 'b', toUserId: 'a', amount: 100 },
                { fromUserId: 'c', toUserId: 'b', amount: 100 }
            ])
        );
        expect(settlementPlan([exp('a', 100, { b: 100 }), exp('b', 100, { c: 100 })], [], true)).toEqual([
            { fromUserId: 'c', toUserId: 'a', amount: 100 }
        ]);
    });

    it('nets opposite debts and handles multiple payers', () => {
        const plan = pairwiseDebts([
            { payers: [{ userId: 'a', amount: 60 }, { userId: 'b', amount: 40 }], shares: [{ userId: 'c', amount: 100 }] },
            exp('c', 30, { a: 30 })
        ]);
        expect(plan).toEqual(
            expect.arrayContaining([
                { fromUserId: 'c', toUserId: 'b', amount: 40 },
                { fromUserId: 'c', toUserId: 'a', amount: 30 }
            ])
        );
    });

    it('subtracts payments', () => {
        expect(pairwiseDebts([exp('a', 100, { b: 100 })], [{ fromUserId: 'b', toUserId: 'a', amount: 100 }])).toEqual([]);
    });
});
