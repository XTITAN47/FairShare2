import { z } from 'zod';
import { splitByWeights } from '../money';
import { amountSchema, idSchema } from './common';

export const EXPENSE_CATEGORIES = [
    'FOOD',
    'GROCERIES',
    'TRANSPORT',
    'TRAVEL',
    'HOUSING',
    'UTILITIES',
    'ENTERTAINMENT',
    'SHOPPING',
    'HEALTH',
    'EDUCATION',
    'OTHER'
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const SPLIT_TYPES = ['EQUAL', 'EXACT', 'PERCENT', 'SHARES'] as const;
export type SplitType = (typeof SPLIT_TYPES)[number];

/**
 * `value` meaning by split type:
 * - EQUAL: ignored
 * - EXACT: amount in minor units
 * - PERCENT: basis points (12.5% = 1250); must add up to 10000
 * - SHARES: positive weight (2 = two shares)
 */
export const splitParticipantSchema = z.object({
    memberId: idSchema,
    value: z.number().nonnegative().optional()
});

export const expenseInputSchema = z
    .object({
        description: z.string().trim().min(1, 'Description is required').max(200),
        amount: amountSchema,
        category: z.enum(EXPENSE_CATEGORIES).default('OTHER'),
        date: z.coerce.date().optional(),
        notes: z.string().trim().max(1000).optional(),
        payers: z
            .array(z.object({ memberId: idSchema, amount: amountSchema }))
            .min(1, 'Who paid?'),
        splitType: z.enum(SPLIT_TYPES),
        participants: z.array(splitParticipantSchema).min(1, 'Pick at least one person to split with')
    })
    .superRefine((input, ctx) => {
        const paid = input.payers.reduce((s, p) => s + p.amount, 0);
        if (paid !== input.amount) {
            ctx.addIssue({ code: 'custom', path: ['payers'], message: 'Amounts paid must add up to the total' });
        }
        const dupes = (ids: string[]) => new Set(ids).size !== ids.length;
        if (dupes(input.payers.map((p) => p.memberId))) {
            ctx.addIssue({ code: 'custom', path: ['payers'], message: 'A person is listed twice as payer' });
        }
        if (dupes(input.participants.map((p) => p.memberId))) {
            ctx.addIssue({ code: 'custom', path: ['participants'], message: 'A person is listed twice in the split' });
        }
        const result = resolveShares(input.amount, input.splitType, input.participants);
        if ('error' in result) {
            ctx.addIssue({ code: 'custom', path: ['participants'], message: result.error });
        }
    });
export type ExpenseInput = z.infer<typeof expenseInputSchema>;

export type ResolvedShare = { memberId: string; amount: number };

/** Turns a split description into exact per-member amounts that sum to `amount`. */
export function resolveShares(
    amount: number,
    splitType: SplitType,
    participants: { memberId: string; value?: number | undefined }[]
): { shares: ResolvedShare[] } | { error: string } {
    if (participants.length === 0) return { error: 'Pick at least one person to split with' };
    const ids = participants.map((p) => p.memberId);
    const values = participants.map((p) => p.value ?? 0);

    const build = (amounts: number[]) => ({
        shares: ids.map((memberId, i) => ({ memberId, amount: amounts[i]! })).filter((s) => s.amount > 0)
    });

    switch (splitType) {
        case 'EQUAL':
            return build(splitByWeights(amount, ids.map(() => 1)));
        case 'EXACT': {
            if (values.some((v) => !Number.isInteger(v))) return { error: 'Exact amounts must be whole paise' };
            const sum = values.reduce((a, b) => a + b, 0);
            if (sum !== amount) {
                return { error: `Split adds up to ${(sum / 100).toFixed(2)} but the total is ${(amount / 100).toFixed(2)}` };
            }
            return build(values);
        }
        case 'PERCENT': {
            const sum = values.reduce((a, b) => a + b, 0);
            if (Math.round(sum) !== 10000) return { error: `Percentages add up to ${(sum / 100).toFixed(2)}%, not 100%` };
            return build(splitByWeights(amount, values));
        }
        case 'SHARES': {
            if (values.every((v) => v === 0)) return { error: 'Give at least one person a share' };
            return build(splitByWeights(amount, values));
        }
        default:
            return { error: 'Unknown split type' };
    }
}

export const listExpensesQuerySchema = z.object({
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
    q: z.string().trim().max(100).optional(),
    category: z.enum(EXPENSE_CATEGORIES).optional()
});

export const commentSchema = z.object({
    body: z.string().trim().min(1).max(1000)
});
