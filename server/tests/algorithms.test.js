const { computeNetBalances, settleBalances } = require('../algorithms/graphAlgorithms');
const { validateExpenseInput } = require('../utils/validation');

const expense = (payer, splits) => ({
    paidBy: { user: payer },
    splitAmong: Object.entries(splits).map(([user, amount]) => ({ user, amount, settled: false }))
});

describe('computeNetBalances', () => {
    test('nets debts in both directions', () => {
        const balances = computeNetBalances([
            expense('a', { a: 50, b: 50 }),
            expense('b', { a: 50, b: 50 })
        ]);
        expect(balances.a).toBe(0);
        expect(balances.b).toBe(0);
    });

    test('ignores settled splits and the payer own share', () => {
        const e = expense('a', { a: 10, b: 10, c: 10 });
        e.splitAmong[1].settled = true;
        const balances = computeNetBalances([e]);
        expect(balances).toEqual({ a: 1000, c: -1000 });
    });
});

describe('settleBalances', () => {
    test('a cycle collapses to nothing', () => {
        const balances = computeNetBalances([
            expense('a', { b: 30 }),
            expense('b', { c: 30 }),
            expense('c', { a: 30 })
        ]);
        expect(settleBalances(balances)).toEqual([]);
    });

    test('three-way split is exact in paise', () => {
        const balances = computeNetBalances([expense('a', { a: 33.34, b: 33.33, c: 33.33 })]);
        const plan = settleBalances(balances);
        expect(plan).toHaveLength(2);
        expect(plan.reduce((sum, t) => sum + Math.round(t.amount * 100), 0)).toBe(6666);
    });

    test('random groups always settle to zero with at most n-1 transfers', () => {
        const people = ['a', 'b', 'c', 'd', 'e', 'f'];
        for (let run = 0; run < 500; run++) {
            const expenses = [];
            for (let k = 0; k < 8; k++) {
                const payer = people[Math.floor(Math.random() * people.length)];
                const splits = {};
                people.forEach((p) => {
                    if (Math.random() < 0.6) splits[p] = Math.round(Math.random() * 100000) / 100;
                });
                expenses.push(expense(payer, splits));
            }
            const balances = computeNetBalances(expenses);
            const plan = settleBalances(balances);

            const after = { ...balances };
            plan.forEach(({ from, to, amount }) => {
                const paise = Math.round(amount * 100);
                expect(paise).toBeGreaterThan(0);
                after[from] += paise;
                after[to] -= paise;
            });
            Object.values(after).forEach((v) => expect(v).toBe(0));
            const nonZero = Object.values(balances).filter((v) => v !== 0).length;
            expect(plan.length).toBeLessThanOrEqual(Math.max(nonZero - 1, 0));
        }
    });
});

describe('validateExpenseInput', () => {
    const group = {
        members: [
            { user: { toString: () => 'u1' }, name: 'One' },
            { user: { toString: () => 'u2' }, name: 'Two' },
            { user: { toString: () => 'u3' }, name: 'Three' }
        ]
    };
    const base = {
        description: 'Dinner',
        amount: 100,
        splitAmong: [{ userId: 'u1', amount: 33.34 }, { userId: 'u2', amount: 33.33 }, { userId: 'u3', amount: 33.33 }]
    };

    test('accepts a valid split', () => {
        const { error, value } = validateExpenseInput(base, group, 'u1');
        expect(error).toBeUndefined();
        expect(value.paidBy).toEqual({ user: 'u1', name: 'One' });
        expect(value.splitAmong.map((s) => s.name)).toEqual(['One', 'Two', 'Three']);
    });

    test('absorbs a rounding paisa', () => {
        const { value } = validateExpenseInput({
            ...base,
            splitAmong: [{ userId: 'u1', amount: 33.33 }, { userId: 'u2', amount: 33.33 }, { userId: 'u3', amount: 33.33 }]
        }, group, 'u1');
        const total = value.splitAmong.reduce((s, x) => s + Math.round(x.amount * 100), 0);
        expect(total).toBe(10000);
    });

    test.each([
        ['splits that do not add up', { splitAmong: [{ userId: 'u1', amount: 10 }] }],
        ['non-members', { splitAmong: [{ userId: 'zz', amount: 100 }] }],
        ['duplicate members', { splitAmong: [{ userId: 'u1', amount: 50 }, { userId: 'u1', amount: 50 }] }],
        ['negative amount', { amount: -5 }],
        ['missing description', { description: '  ' }],
        ['missing splits', { splitAmong: undefined }],
        ['payer outside the group', { paidBy: 'zz' }]
    ])('rejects %s', (_label, override) => {
        const { error } = validateExpenseInput({ ...base, ...override }, group, 'u1');
        expect(error).toEqual(expect.any(String));
    });
});
