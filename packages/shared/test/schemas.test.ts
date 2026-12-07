import { describe, expect, it } from 'vitest';
import { createPaymentSchema, expenseInputSchema, phoneSchema, registerSchema, resolveShares } from '../src';

const base = {
    description: 'Dinner',
    amount: 10000,
    payers: [{ memberId: 'a', amount: 10000 }],
    splitType: 'EQUAL' as const,
    participants: [{ memberId: 'a' }, { memberId: 'b' }, { memberId: 'c' }]
};

describe('expenseInputSchema', () => {
    it('accepts an equal split', () => {
        const parsed = expenseInputSchema.parse(base);
        expect(parsed.category).toBe('OTHER');
    });

    it.each([
        ['payers not adding up', { payers: [{ memberId: 'a', amount: 5000 }] }],
        ['duplicate participants', { participants: [{ memberId: 'a' }, { memberId: 'a' }] }],
        ['bad exact split', { splitType: 'EXACT', participants: [{ memberId: 'a', value: 100 }] }],
        ['percent not 100', { splitType: 'PERCENT', participants: [{ memberId: 'a', value: 5000 }] }],
        ['float amount', { amount: 100.5 }],
        ['empty description', { description: '   ' }]
    ])('rejects %s', (_label, override) => {
        expect(expenseInputSchema.safeParse({ ...base, ...override }).success).toBe(false);
    });
});

describe('resolveShares', () => {
    it('handles every split type exactly', () => {
        expect(resolveShares(10000, 'EQUAL', base.participants)).toEqual({
            shares: [
                { memberId: 'a', amount: 3334 },
                { memberId: 'b', amount: 3333 },
                { memberId: 'c', amount: 3333 }
            ]
        });
        expect(resolveShares(1000, 'SHARES', [{ memberId: 'a', value: 2 }, { memberId: 'b', value: 1 }, { memberId: 'c', value: 1 }]))
            .toEqual({ shares: [{ memberId: 'a', amount: 500 }, { memberId: 'b', amount: 250 }, { memberId: 'c', amount: 250 }] });
        expect(resolveShares(999, 'PERCENT', [{ memberId: 'a', value: 5000 }, { memberId: 'b', value: 5000 }]))
            .toEqual({ shares: [{ memberId: 'a', amount: 500 }, { memberId: 'b', amount: 499 }] });
        expect(resolveShares(300, 'EXACT', [{ memberId: 'a', value: 300 }, { memberId: 'b', value: 0 }]))
            .toEqual({ shares: [{ memberId: 'a', amount: 300 }] });
    });
});

describe('field schemas', () => {
    it('normalises Indian phone numbers', () => {
        expect(phoneSchema.parse('98765 43210')).toBe('+919876543210');
        expect(phoneSchema.parse('+1 (415) 555-0100')).toBe('+14155550100');
        expect(phoneSchema.safeParse('12').success).toBe(false);
    });

    it('lowercases emails and enforces password length', () => {
        expect(registerSchema.parse({ name: 'A', email: ' A@B.CO ', password: 'longenough' }).email).toBe('a@b.co');
        expect(registerSchema.safeParse({ name: 'A', email: 'a@b.co', password: 'short' }).success).toBe(false);
    });

    it('blocks paying yourself', () => {
        expect(createPaymentSchema.safeParse({ fromMemberId: 'a', toMemberId: 'a', amount: 10 }).success).toBe(false);
    });
});
