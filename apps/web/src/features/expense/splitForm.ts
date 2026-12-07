import { resolveShares, type ResolvedShare, type SplitType } from '@fairshare/shared';
import { amountInput, parseAmount } from '../../lib/format';
import type { Expense } from '../../lib/types';

/** Form state for one person in the split. `text` is what they typed (amount, %, or shares). */
export interface SplitRow {
    memberId: string;
    included: boolean;
    text: string;
}

export interface ExpenseDraft {
    description: string;
    amountText: string;
    category: string;
    date: string;
    notes: string;
    /** One payer (the common case) or several with their amounts. */
    payerMode: 'single' | 'multi';
    payerId: string;
    payerTexts: Record<string, string>;
    splitType: SplitType;
    rows: SplitRow[];
}

export function emptyDraft(memberIds: string[], me: string, today: string): ExpenseDraft {
    return {
        description: '',
        amountText: '',
        category: 'OTHER',
        date: today,
        notes: '',
        payerMode: 'single',
        payerId: me,
        payerTexts: {},
        splitType: 'EQUAL',
        rows: memberIds.map((memberId) => ({ memberId, included: true, text: '' }))
    };
}

/** Re-opens an existing expense with the values that were typed originally. */
export function draftFromExpense(e: Expense, memberIds: string[], today: string): ExpenseDraft {
    const shareOf = new Map(e.shares.map((s) => [s.memberId, s]));
    const ids = [...new Set([...memberIds, ...e.shares.map((s) => s.memberId)])];
    const valueText = (memberId: string) => {
        const s = shareOf.get(memberId);
        if (!s) return '';
        switch (e.splitType) {
            case 'EXACT':
                return amountInput(s.amount);
            case 'PERCENT':
                return s.splitValue != null ? String(s.splitValue / 100) : '';
            case 'SHARES':
                return s.splitValue != null ? String(s.splitValue) : '1';
            default:
                return '';
        }
    };
    return {
        description: e.description,
        amountText: amountInput(e.amount),
        category: e.category,
        date: e.date ? e.date.slice(0, 10) : today,
        notes: e.notes ?? '',
        payerMode: e.payers.length > 1 ? 'multi' : 'single',
        payerId: e.payers[0]?.memberId ?? '',
        payerTexts: Object.fromEntries(e.payers.map((p) => [p.memberId, amountInput(p.amount)])),
        splitType: e.splitType,
        rows: ids.map((memberId) => ({ memberId, included: shareOf.has(memberId), text: valueText(memberId) }))
    };
}

/** Turns what was typed into an API value: paise for EXACT, basis points for PERCENT, weight for SHARES. */
function rowValue(type: SplitType, text: string): number | undefined {
    const t = text.trim();
    if (type === 'EQUAL') return undefined;
    if (type === 'EXACT') return t ? (parseAmount(t) ?? NaN) : 0;
    const n = t === '' ? 0 : Number(t.replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) return NaN;
    return type === 'PERCENT' ? Math.round(n * 100) : n;
}

export interface Evaluated {
    amount: number | null;
    payers: { memberId: string; amount: number }[];
    participants: { memberId: string; value?: number }[];
    shares: ResolvedShare[];
    /** First thing that stops the form from being saved, in plain words. */
    error: string | null;
    /** What is left to assign (EXACT: paise, PERCENT: basis points), for the live hint. */
    remaining: number | null;
}

export function evaluate(d: ExpenseDraft): Evaluated {
    const amount = parseAmount(d.amountText);
    const included = d.rows.filter((r) => r.included);
    const participants = included.map((r) => {
        const value = rowValue(d.splitType, r.text);
        return value === undefined ? { memberId: r.memberId } : { memberId: r.memberId, value };
    });
    const payers =
        d.payerMode === 'single'
            ? amount && d.payerId
                ? [{ memberId: d.payerId, amount }]
                : []
            : Object.entries(d.payerTexts)
                  .map(([memberId, t]) => ({ memberId, amount: parseAmount(t) ?? 0 }))
                  .filter((p) => p.amount > 0);

    const base = { amount, payers, participants, shares: [] as ResolvedShare[] };
    const values = participants.map((p) => p.value ?? 0);
    const remaining =
        amount && d.splitType === 'EXACT' ? amount - values.reduce((a, b) => a + (Number.isNaN(b) ? 0 : b), 0) : d.splitType === 'PERCENT' ? 10000 - values.reduce((a, b) => a + (Number.isNaN(b) ? 0 : b), 0) : null;

    if (!d.description.trim()) return { ...base, error: 'Add a description', remaining };
    if (!amount) return { ...base, error: 'Enter an amount', remaining };
    if (payers.length === 0) return { ...base, error: 'Who paid?', remaining };
    const paid = payers.reduce((s, p) => s + p.amount, 0);
    if (paid !== amount) return { ...base, error: `Payers add up to ${amountInput(paid)}, not ${amountInput(amount)}`, remaining };
    if (included.length === 0) return { ...base, error: 'Pick at least one person to split with', remaining };
    if (values.some((v) => Number.isNaN(v))) return { ...base, error: 'Check the numbers in the split', remaining };

    const result = resolveShares(amount, d.splitType, participants);
    if ('error' in result) return { ...base, error: result.error, remaining };
    return { ...base, shares: result.shares, error: null, remaining };
}
