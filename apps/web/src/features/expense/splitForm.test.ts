import { describe, expect, it } from 'vitest';
import type { Expense } from '../../lib/types';
import { draftFromExpense, emptyDraft, evaluate, type ExpenseDraft } from './splitForm';

const ids = ['a', 'b', 'c'];
const base = (patch: Partial<ExpenseDraft> = {}): ExpenseDraft => ({ ...emptyDraft(ids, 'a', '2026-12-01'), description: 'Dinner', amountText: '100', ...patch });
const rows = (texts: (string | null)[]) => ids.map((memberId, i) => ({ memberId, included: texts[i] !== null, text: texts[i] ?? '' }));

describe('evaluate', () => {
    it('splits equally to the paisa', () => {
        const ev = evaluate(base());
        expect(ev.error).toBeNull();
        expect(ev.shares.map((s) => s.amount)).toEqual([3334, 3333, 3333]);
        expect(ev.payers).toEqual([{ memberId: 'a', amount: 10000 }]);
    });

    it('explains what is missing, in order', () => {
        expect(evaluate(base({ description: ' ' })).error).toBe('Add a description');
        expect(evaluate(base({ amountText: 'abc' })).error).toBe('Enter an amount');
        expect(evaluate(base({ rows: rows([null, null, null]) })).error).toBe('Pick at least one person to split with');
    });

    it('tracks what is left for exact amounts', () => {
        const ev = evaluate(base({ splitType: 'EXACT', rows: rows(['50', '20', '']) }));
        expect(ev.remaining).toBe(3000);
        expect(ev.error).toMatch(/adds up to 70.00/);
        const ok = evaluate(base({ splitType: 'EXACT', rows: rows(['50', '20', '30']) }));
        expect(ok.error).toBeNull();
        expect(ok.participants).toEqual([
            { memberId: 'a', value: 5000 },
            { memberId: 'b', value: 2000 },
            { memberId: 'c', value: 3000 }
        ]);
    });

    it('turns percentages into basis points', () => {
        const ev = evaluate(base({ splitType: 'PERCENT', rows: rows(['50', '25.5', '24.5']) }));
        expect(ev.error).toBeNull();
        expect(ev.participants.map((p) => p.value)).toEqual([5000, 2550, 2450]);
        expect(ev.shares.map((s) => s.amount)).toEqual([5000, 2550, 2450]);
        expect(evaluate(base({ splitType: 'PERCENT', rows: rows(['50', '25', null]) })).remaining).toBe(2500);
    });

    it('splits by shares and skips people left out', () => {
        const ev = evaluate(base({ amountText: '90', splitType: 'SHARES', rows: rows(['2', '1', null]) }));
        expect(ev.shares).toEqual([
            { memberId: 'a', amount: 6000 },
            { memberId: 'b', amount: 3000 }
        ]);
    });

    it('requires several payers to add up to the total', () => {
        const ev = evaluate(base({ payerMode: 'multi', payerTexts: { a: '60', b: '30' } }));
        expect(ev.error).toBe('Payers add up to 90, not 100');
        expect(evaluate(base({ payerMode: 'multi', payerTexts: { a: '60', b: '40' } })).error).toBeNull();
    });

    it('rejects nonsense in the split boxes', () => {
        expect(evaluate(base({ splitType: 'SHARES', rows: rows(['x', '1', '1']) })).error).toBe('Check the numbers in the split');
    });
});

describe('draftFromExpense', () => {
    it('reopens a percentage split with the typed values', () => {
        const e = {
            description: 'Cab',
            amount: 10000,
            category: 'TRANSPORT',
            date: '2026-11-03T12:00:00.000Z',
            notes: null,
            splitType: 'PERCENT',
            payers: [{ memberId: 'b', amount: 10000 }],
            shares: [
                { memberId: 'a', amount: 7000, splitValue: 7000 },
                { memberId: 'b', amount: 3000, splitValue: 3000 }
            ]
        } as unknown as Expense;
        const d = draftFromExpense(e, ids, '2026-12-01');
        expect(d).toMatchObject({ description: 'Cab', amountText: '100', payerId: 'b', date: '2026-11-03', splitType: 'PERCENT' });
        expect(d.rows).toEqual([
            { memberId: 'a', included: true, text: '70' },
            { memberId: 'b', included: true, text: '30' },
            { memberId: 'c', included: false, text: '' }
        ]);
        expect(evaluate(d).error).toBeNull();
    });
});
