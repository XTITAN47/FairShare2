/**
 * Ledger maths. Every amount is an integer in minor units.
 *
 * Balance convention: positive = the member is owed money,
 * negative = the member owes money. Balances in a group always sum to 0.
 */

export interface LedgerExpense {
    payers: { userId: string; amount: number }[];
    shares: { userId: string; amount: number }[];
}

export interface LedgerPayment {
    fromUserId: string;
    toUserId: string;
    amount: number;
}

export interface Transfer {
    fromUserId: string;
    toUserId: string;
    amount: number;
}

export type Balances = Record<string, number>;

const add = (balances: Balances, userId: string, amount: number) => {
    balances[userId] = (balances[userId] ?? 0) + amount;
};

/** Net balance per member from expenses and confirmed payments. */
export function computeBalances(expenses: LedgerExpense[], payments: LedgerPayment[] = []): Balances {
    const balances: Balances = {};

    for (const expense of expenses) {
        for (const payer of expense.payers) add(balances, payer.userId, payer.amount);
        for (const share of expense.shares) add(balances, share.userId, -share.amount);
    }

    // Paying someone back raises your balance and lowers theirs.
    for (const payment of payments) {
        add(balances, payment.fromUserId, payment.amount);
        add(balances, payment.toUserId, -payment.amount);
    }

    for (const userId of Object.keys(balances)) {
        if (balances[userId] === 0) delete balances[userId];
    }
    return balances;
}

/**
 * "Simplify debts": greedily match the largest creditor with the largest debtor.
 * Produces at most n - 1 transfers and moves exactly the net amounts.
 */
export function simplifyDebts(balances: Balances): Transfer[] {
    const creditors: { userId: string; amount: number }[] = [];
    const debtors: { userId: string; amount: number }[] = [];

    for (const [userId, amount] of Object.entries(balances)) {
        if (amount > 0) creditors.push({ userId, amount });
        else if (amount < 0) debtors.push({ userId, amount: -amount });
    }

    const byAmountThenId = (a: { userId: string; amount: number }, b: { userId: string; amount: number }) =>
        b.amount - a.amount || a.userId.localeCompare(b.userId);
    creditors.sort(byAmountThenId);
    debtors.sort(byAmountThenId);

    const transfers: Transfer[] = [];
    let i = 0;
    let j = 0;
    while (i < creditors.length && j < debtors.length) {
        const creditor = creditors[i]!;
        const debtor = debtors[j]!;
        const amount = Math.min(creditor.amount, debtor.amount);
        transfers.push({ fromUserId: debtor.userId, toUserId: creditor.userId, amount });
        creditor.amount -= amount;
        debtor.amount -= amount;
        if (creditor.amount === 0) i++;
        if (debtor.amount === 0) j++;
    }
    return transfers;
}

/**
 * Without simplification: who owes whom directly, netted per pair.
 * Each expense's shares are owed to its payers in proportion to what they paid.
 */
export function pairwiseDebts(expenses: LedgerExpense[], payments: LedgerPayment[] = []): Transfer[] {
    const owed = new Map<string, number>(); // "debtor|creditor" -> amount
    const bump = (from: string, to: string, amount: number) => {
        if (from === to || amount === 0) return;
        const key = `${from}|${to}`;
        owed.set(key, (owed.get(key) ?? 0) + amount);
    };

    for (const expense of expenses) {
        const paidTotal = expense.payers.reduce((s, p) => s + p.amount, 0);
        if (paidTotal === 0) continue;
        for (const share of expense.shares) {
            // Split this share across payers by largest remainder to stay exact.
            let remaining = share.amount;
            expense.payers.forEach((payer, idx) => {
                const portion = idx === expense.payers.length - 1
                    ? remaining
                    : Math.round((share.amount * payer.amount) / paidTotal);
                remaining -= portion;
                bump(share.userId, payer.userId, portion);
            });
        }
    }
    for (const payment of payments) bump(payment.toUserId, payment.fromUserId, payment.amount);

    const result: Transfer[] = [];
    const seen = new Set<string>();
    for (const [key, amount] of owed) {
        const [a, b] = key.split('|') as [string, string];
        const pair = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (seen.has(pair)) continue;
        seen.add(pair);
        const net = amount - (owed.get(`${b}|${a}`) ?? 0);
        if (net > 0) result.push({ fromUserId: a, toUserId: b, amount: net });
        else if (net < 0) result.push({ fromUserId: b, toUserId: a, amount: -net });
    }
    return result.sort((x, y) => y.amount - x.amount);
}

export function settlementPlan(
    expenses: LedgerExpense[],
    payments: LedgerPayment[],
    simplify: boolean
): Transfer[] {
    return simplify ? simplifyDebts(computeBalances(expenses, payments)) : pairwiseDebts(expenses, payments);
}
