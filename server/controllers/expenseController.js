const mongoose = require('mongoose');
const Expense = require('../models/Expense');
const Group = require('../models/Group');
const realtime = require('../realtime');
const {
    computeNetBalances,
    settleBalances,
    analyzeExpenseDistribution
} = require('../algorithms/graphAlgorithms');
const { isObjectId, isMember, validateExpenseInput } = require('../utils/validation');

const SETTLE_ACTIONS = ['request', 'confirm', 'reject', 'cancel'];

// Loads the group and checks membership. Sends the error response itself and returns null on failure.
async function loadGroupForMember(groupId, userId, res, projection = 'name members createdBy') {
    if (!isObjectId(groupId)) {
        res.status(400).json({ message: 'Invalid group ID' });
        return null;
    }
    const group = await Group.findById(groupId).select(projection).lean();
    if (!group) {
        res.status(404).json({ message: 'Group not found' });
        return null;
    }
    if (!isMember(group, userId)) {
        res.status(403).json({ message: 'You are not a member of this group' });
        return null;
    }
    return group;
}

function memberNameMap(group) {
    const names = {};
    group.members.forEach((member) => {
        names[member.user.toString()] = member.name;
    });
    return names;
}

// Add a new expense
exports.addExpense = async (req, res) => {
    try {
        const group = await loadGroupForMember(req.body && req.body.groupId, req.user.id, res);
        if (!group) return;

        const { error, value } = validateExpenseInput(req.body, group, req.user.id);
        if (error) {
            return res.status(400).json({ message: error });
        }

        const session = await mongoose.startSession();
        let expense;
        try {
            await session.withTransaction(async () => {
                const [createdExpense] = await Expense.create([{
                    ...value,
                    group: group._id,
                    createdBy: req.user.id
                }], { session });

                const groupUpdate = await Group.updateOne(
                    { _id: group._id },
                    { $push: { expenses: createdExpense._id } },
                    { session }
                );

                if (groupUpdate.matchedCount !== 1) {
                    throw new Error('Group disappeared during expense creation');
                }

                expense = createdExpense;
            });
        } finally {
            await session.endSession();
        }

        realtime.emitToGroup(group._id, 'expense_added', {
            groupId: String(group._id),
            groupName: group.name,
            actorId: req.user.id,
            expense
        });

        res.status(201).json(expense);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Get all expenses for a group (newest first)
exports.getGroupExpenses = async (req, res) => {
    try {
        const group = await loadGroupForMember(req.params.groupId, req.user.id, res);
        if (!group) return;

        const expenses = await Expense.find({ group: group._id }).sort({ date: -1 }).lean();
        res.json(expenses);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Get settlement plan for a group
exports.getSettlementPlan = async (req, res) => {
    try {
        const group = await loadGroupForMember(req.params.groupId, req.user.id, res);
        if (!group) return;

        const expenses = await Expense.find({ group: group._id })
            .select('paidBy.user splitAmong.user splitAmong.amount splitAmong.settled')
            .lean();

        // Net balances already cancel out every cycle in the debt graph, so the
        // greedy matcher can run on them directly.
        const plan = settleBalances(computeNetBalances(expenses));
        const names = memberNameMap(group);

        res.json(plan.map((settlement) => ({
            from: { id: settlement.from, name: names[settlement.from] || 'Former member' },
            to: { id: settlement.to, name: names[settlement.to] || 'Former member' },
            amount: settlement.amount
        })));
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Apply one settlement action to a single expense document (mutates it).
// Returns an error string, or null on success.
function applySettleAction(expense, action, actorId, counterpartyId) {
    const payerId = expense.paidBy.user.toString();

    if (action === 'request' || action === 'cancel') {
        const split = expense.splitAmong.find((s) => s.user.toString() === actorId);
        if (!split) return 'You are not part of this expense';
        if (payerId === actorId) return 'You cannot settle an expense you paid for';
        if (action === 'request') {
            if (split.settled) return 'This share is already settled';
            split.pendingSettlement = true;
        } else {
            if (!split.pendingSettlement) return 'No pending settlement request to cancel';
            split.pendingSettlement = false;
        }
        return null;
    }

    // confirm / reject: only the payer, for a specific member's pending split
    if (payerId !== actorId) return 'Only the person who paid can confirm or reject settlement';
    if (!counterpartyId) return 'User ID is required';
    const split = expense.splitAmong.find((s) => s.user.toString() === String(counterpartyId));
    if (!split) return 'User not found in expense split';
    if (!split.pendingSettlement) return 'This user has not requested settlement yet';
    split.pendingSettlement = false;
    split.settled = action === 'confirm';
    return null;
}

// Handle the two-step settlement process for one expense
exports.settleExpense = async (req, res) => {
    try {
        const { expenseId } = req.params;
        const { action, userId } = req.body || {};

        if (!SETTLE_ACTIONS.includes(action)) {
            return res.status(400).json({ message: 'Invalid action. Must be "request", "confirm", "reject", or "cancel"' });
        }
        if (!isObjectId(expenseId)) {
            return res.status(400).json({ message: 'Invalid expense ID' });
        }

        const expense = await Expense.findById(expenseId);
        if (!expense) {
            return res.status(404).json({ message: 'Expense not found' });
        }

        const error = applySettleAction(expense, action, req.user.id, userId);
        if (error) {
            return res.status(error.startsWith('Only') || error.startsWith('You are not') ? 403 : 400).json({ message: error });
        }

        await expense.save();

        realtime.emitToGroup(expense.group, 'settlement_update', {
            groupId: String(expense.group),
            actorId: req.user.id,
            action,
            expenseId: String(expense._id),
            expense
        });

        res.json(expense);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Settle every matching expense between the caller and one other member in one request.
// request/cancel: counterparty is the person the caller owes (the payer).
// confirm/reject: counterparty is the person who paid the caller back.
exports.settleWithMember = async (req, res) => {
    try {
        const { groupId } = req.params;
        const { action, userId } = req.body || {};

        if (!SETTLE_ACTIONS.includes(action)) {
            return res.status(400).json({ message: 'Invalid action. Must be "request", "confirm", "reject", or "cancel"' });
        }
        if (!isObjectId(userId)) {
            return res.status(400).json({ message: 'A valid userId is required' });
        }

        const group = await loadGroupForMember(groupId, req.user.id, res);
        if (!group) return;

        const actorId = req.user.id;
        const debtorSide = action === 'request' || action === 'cancel';
        const payerId = debtorSide ? userId : actorId;
        const debtorId = debtorSide ? actorId : userId;

        const splitFilter = { user: debtorId, settled: false };
        if (action !== 'request') splitFilter.pendingSettlement = true;
        else splitFilter.pendingSettlement = { $ne: true };

        const expenses = await Expense.find({
            group: group._id,
            'paidBy.user': payerId,
            splitAmong: { $elemMatch: splitFilter }
        });

        if (expenses.length === 0) {
            return res.status(400).json({ message: 'No expenses found that match this settlement' });
        }

        const session = await mongoose.startSession();
        try {
            await session.withTransaction(async () => {
                for (const expense of expenses) {
                    const error = applySettleAction(expense, action, actorId, debtorSide ? null : debtorId);
                    if (error) throw Object.assign(new Error(error), { status: 400 });
                    await expense.save({ session });
                }
            });
        } finally {
            await session.endSession();
        }

        realtime.emitToGroup(group._id, 'settlement_update', {
            groupId: String(group._id),
            actorId,
            action,
            fromUserId: debtorId,
            toUserId: payerId,
            fromName: memberNameMap(group)[debtorId],
            toName: memberNameMap(group)[payerId],
            expenseIds: expenses.map((e) => String(e._id))
        });

        res.json({ updated: expenses.length, expenses });
    } catch (err) {
        if (err.status === 400) {
            return res.status(400).json({ message: err.message });
        }
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Get expense analysis for a group
exports.getExpenseAnalysis = async (req, res) => {
    try {
        const group = await loadGroupForMember(req.params.groupId, req.user.id, res);
        if (!group) return;

        const expenses = await Expense.find({ group: group._id }).select('paidBy.user amount category').lean();
        const analysis = analyzeExpenseDistribution(expenses);
        const names = memberNameMap(group);
        const pct = (amount) => (analysis.totalAmount > 0 ? (amount / analysis.totalAmount) * 100 : 0);

        res.json({
            userExpenses: Object.entries(analysis.userExpenses).map(([userId, amount]) => ({
                userId,
                name: names[userId] || 'Former member',
                amount,
                percentage: pct(amount)
            })),
            categoryExpenses: Object.entries(analysis.categoryExpenses).map(([category, amount]) => ({
                category,
                amount,
                percentage: pct(amount)
            })),
            totalAmount: analysis.totalAmount
        });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Delete an expense
exports.deleteExpense = async (req, res) => {
    try {
        const { expenseId } = req.params;
        if (!isObjectId(expenseId)) {
            return res.status(400).json({ message: 'Invalid expense ID' });
        }

        const expense = await Expense.findById(expenseId);
        if (!expense) {
            return res.status(404).json({ message: 'Expense not found' });
        }

        const ownerId = (expense.createdBy || expense.paidBy.user).toString();
        if (ownerId !== req.user.id && expense.paidBy.user.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Not authorized to delete this expense' });
        }

        // Deleting would silently erase confirmed repayments.
        const hasSettledShares = expense.splitAmong.some((split) =>
            split.settled && split.user.toString() !== expense.paidBy.user.toString()
        );
        if (hasSettledShares) {
            return res.status(409).json({ message: 'This expense already has confirmed repayments and cannot be deleted' });
        }

        const session = await mongoose.startSession();
        try {
            await session.withTransaction(async () => {
                await Group.updateOne(
                    { _id: expense.group },
                    { $pull: { expenses: expense._id } },
                    { session }
                );

                const expenseDelete = await Expense.deleteOne({ _id: expenseId }, { session });
                if (expenseDelete.deletedCount !== 1) {
                    throw new Error('Expense was not deleted');
                }
            });
        } finally {
            await session.endSession();
        }

        realtime.emitToGroup(expense.group, 'expense_deleted', {
            groupId: String(expense.group),
            actorId: req.user.id,
            expenseId: String(expense._id),
            description: expense.description
        });

        res.json({ message: 'Expense deleted successfully' });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};
