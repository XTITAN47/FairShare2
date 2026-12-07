const mongoose = require('mongoose');

const isObjectId = (value) =>
    typeof value === 'string' && mongoose.Types.ObjectId.isValid(value) && /^[a-f\d]{24}$/i.test(value);

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;

const toPaise = (amount) => Math.round(Number(amount) * 100);

const isMember = (group, userId) =>
    group.members.some((member) => member.user && member.user.toString() === String(userId));

const EXPENSE_CATEGORIES = ['Food', 'Transportation', 'Housing', 'Utilities', 'Entertainment', 'Shopping', 'Travel', 'Health', 'Education', 'Other'];

/**
 * Validates an add-expense payload against the group.
 * Returns { error } or { value } with amounts rounded to 2 decimals.
 */
function validateExpenseInput(body, group, currentUserId) {
    const { description, amount, splitAmong, category, paidBy } = body || {};

    if (!isNonEmptyString(description) || description.trim().length > 200) {
        return { error: 'Description is required (max 200 characters)' };
    }

    const amountPaise = toPaise(amount);
    if (!Number.isFinite(amountPaise) || amountPaise <= 0 || amountPaise > 100000000 * 100) {
        return { error: 'Amount must be a positive number' };
    }

    if (!Array.isArray(splitAmong) || splitAmong.length === 0) {
        return { error: 'At least one person must share the expense' };
    }

    const payerId = paidBy ? String(paidBy) : String(currentUserId);
    if (!isMember(group, payerId)) {
        return { error: 'Payer must be a member of the group' };
    }

    const seen = new Set();
    const splits = [];
    let totalPaise = 0;

    for (const split of splitAmong) {
        const userId = split && (split.userId || split.user);
        if (!userId || !isMember(group, userId)) {
            return { error: 'Every split must belong to a group member' };
        }
        if (seen.has(String(userId))) {
            return { error: 'A member appears more than once in the split' };
        }
        seen.add(String(userId));

        const splitPaise = toPaise(split.amount);
        if (!Number.isFinite(splitPaise) || splitPaise < 0) {
            return { error: 'Split amounts must be zero or more' };
        }
        totalPaise += splitPaise;

        const member = group.members.find((m) => m.user.toString() === String(userId));
        splits.push({ user: String(userId), name: member.name, amount: splitPaise / 100, settled: false });
    }

    // Allow at most 1 paisa of rounding per person (e.g. 100 / 3).
    if (Math.abs(totalPaise - amountPaise) > splits.length) {
        return { error: `Splits add up to ${(totalPaise / 100).toFixed(2)} but the expense is ${(amountPaise / 100).toFixed(2)}` };
    }

    // Absorb leftover paise into the first split so the ledger is exact.
    const drift = amountPaise - totalPaise;
    if (drift !== 0) {
        splits[0].amount = (toPaise(splits[0].amount) + drift) / 100;
    }

    const payer = group.members.find((m) => m.user.toString() === payerId);
    const normalizedCategory = EXPENSE_CATEGORIES.includes(category) ? category : 'Other';

    return {
        value: {
            description: description.trim(),
            amount: amountPaise / 100,
            paidBy: { user: payerId, name: payer.name },
            splitAmong: splits,
            category: normalizedCategory
        }
    };
}

module.exports = {
    isObjectId,
    isNonEmptyString,
    isMember,
    toPaise,
    validateExpenseInput,
    EXPENSE_CATEGORIES
};
