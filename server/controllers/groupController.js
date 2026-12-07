const mongoose = require('mongoose');
const Group = require('../models/Group');
const User = require('../models/User');
const Expense = require('../models/Expense');
const realtime = require('../realtime');
const { computeNetBalances } = require('../algorithms/graphAlgorithms');
const { isObjectId, isNonEmptyString, isMember } = require('../utils/validation');

// A member may leave / be removed once their net balance in the group is zero,
// even if individual shares in both directions are still open.
const getNetBalancePaise = async (userId, groupId) => {
    const expenses = await Expense.find({
        group: groupId,
        $or: [{ 'paidBy.user': userId }, { 'splitAmong.user': userId }]
    }).select('paidBy.user splitAmong.user splitAmong.amount splitAmong.settled').lean();

    return computeNetBalances(expenses)[String(userId)] || 0;
};

const outstandingMessage = (paise, self) => {
    const amount = (Math.abs(paise) / 100).toFixed(2);
    if (self) {
        return paise < 0
            ? `You still owe Rs. ${amount} in this group. Settle up before leaving.`
            : `Others still owe you Rs. ${amount} in this group. Settle up before leaving.`;
    }
    return `This member has an outstanding balance of Rs. ${amount}. They must settle up before being removed.`;
};

// Create a new group
exports.createGroup = async (req, res) => {
    try {
        const { name, description } = req.body || {};

        if (!isNonEmptyString(name) || name.trim().length > 80) {
            return res.status(400).json({ message: 'Group name is required (max 80 characters)' });
        }
        if (description !== undefined && (typeof description !== 'string' || description.length > 500)) {
            return res.status(400).json({ message: 'Description must be at most 500 characters' });
        }

        const user = await User.findById(req.user.id).select('name email phone');
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        const group = await Group.create({
            name: name.trim(),
            description: description ? description.trim() : '',
            members: [{
                user: req.user.id,
                name: user.name,
                email: user.email,
                phone: user.phone
            }],
            createdBy: req.user.id
        });

        await User.updateOne({ _id: req.user.id }, { $addToSet: { groups: group._id } });
        realtime.addUserToGroupRoom(req.user.id, group._id);

        res.status(201).json(group);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Get all groups for a user, with per-user totals computed in the database
// (replaces one /expenses/group/:id request per group on the dashboard).
exports.getUserGroups = async (req, res) => {
    try {
        const userId = new mongoose.Types.ObjectId(req.user.id);

        const groups = await Group.find({ 'members.user': userId })
            .select('-expenses -invitations')
            .sort({ createdAt: -1 })
            .lean();

        const totals = await Expense.aggregate([
            { $match: { group: { $in: groups.map((g) => g._id) } } },
            {
                $project: {
                    group: 1,
                    amount: 1,
                    paid: { $cond: [{ $eq: ['$paidBy.user', userId] }, '$amount', 0] },
                    share: {
                        $sum: {
                            $map: {
                                input: { $filter: { input: '$splitAmong', cond: { $eq: ['$$this.user', userId] } } },
                                in: '$$this.amount'
                            }
                        }
                    },
                    // Still outstanding: others' unsettled shares of what I paid,
                    // minus my unsettled share of what others paid.
                    outstanding: {
                        $cond: [
                            { $eq: ['$paidBy.user', userId] },
                            {
                                $sum: {
                                    $map: {
                                        input: {
                                            $filter: {
                                                input: '$splitAmong',
                                                cond: { $and: [{ $ne: ['$$this.user', userId] }, { $ne: ['$$this.settled', true] }] }
                                            }
                                        },
                                        in: '$$this.amount'
                                    }
                                }
                            },
                            {
                                $multiply: [-1, {
                                    $sum: {
                                        $map: {
                                            input: {
                                                $filter: {
                                                    input: '$splitAmong',
                                                    cond: { $and: [{ $eq: ['$$this.user', userId] }, { $ne: ['$$this.settled', true] }] }
                                                }
                                            },
                                            in: '$$this.amount'
                                        }
                                    }
                                }]
                            }
                        ]
                    }
                }
            },
            {
                $group: {
                    _id: '$group',
                    total: { $sum: '$amount' },
                    paid: { $sum: '$paid' },
                    share: { $sum: '$share' },
                    outstanding: { $sum: '$outstanding' },
                    expenseCount: { $sum: 1 }
                }
            }
        ]);

        const totalsByGroup = new Map(totals.map((t) => [String(t._id), t]));

        res.json(groups.map((group) => {
            const t = totalsByGroup.get(String(group._id));
            return {
                ...group,
                expenseTotals: {
                    total: t ? t.total : 0,
                    paid: t ? t.paid : 0,
                    share: t ? t.share : 0,
                    balance: t ? Math.round(t.outstanding * 100) / 100 : 0,
                    count: t ? t.expenseCount : 0
                }
            };
        }));
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Get a single group by ID (expenses are served by /expenses/group/:id)
exports.getGroupById = async (req, res) => {
    try {
        if (!isObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid group ID' });
        }

        const group = await Group.findById(req.params.id).select('-expenses').lean();

        if (!group) {
            return res.status(404).json({ message: 'Group not found' });
        }

        if (!isMember(group, req.user.id)) {
            return res.status(403).json({ message: 'Not authorized to access this group' });
        }

        res.json(group);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Invite a user to a group (caller must be a member)
exports.inviteMember = async (req, res) => {
    try {
        const { email, phone } = req.body || {};

        if (!isNonEmptyString(email) && !isNonEmptyString(phone)) {
            return res.status(400).json({ message: 'Email or phone number is required' });
        }
        if (!isObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid group ID' });
        }

        const group = await Group.findById(req.params.id);
        if (!group) {
            return res.status(404).json({ message: 'Group not found' });
        }

        if (!isMember(group, req.user.id)) {
            return res.status(403).json({ message: 'Only group members can invite people' });
        }

        const invitedVia = isNonEmptyString(email) ? 'email' : 'phone';
        const user = invitedVia === 'email'
            ? await User.findOne({ email: email.trim().toLowerCase() })
            : await User.findOne({ phone: { $in: [phone.trim().replace(/[\s-]/g, ''), phone.trim()] } });

        if (!user) {
            return res.status(404).json({ message: 'No FairShare account uses that ' + (invitedVia === 'email' ? 'email' : 'phone number') });
        }

        if (isMember(group, user._id)) {
            return res.status(400).json({ message: 'User is already a member of this group' });
        }

        const invitationExists = group.invitations.some(
            (invite) => invite.user.toString() === user._id.toString() && invite.status === 'pending'
        );

        if (invitationExists) {
            return res.status(400).json({ message: 'Invitation already sent to this user' });
        }

        const inviter = group.members.find((m) => m.user.toString() === req.user.id);

        group.invitations.push({
            user: user._id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            invitedVia,
            status: 'pending'
        });

        user.groupInvitations.push({
            group: group._id,
            groupName: group.name,
            invitedBy: req.user.id,
            inviterName: inviter.name,
            status: 'pending'
        });

        await Promise.all([group.save(), user.save()]);

        realtime.emitToUser(user._id, 'invitation_received', {
            groupId: String(group._id),
            groupName: group.name,
            inviterName: inviter.name
        });

        const response = group.toObject();
        delete response.expenses;

        res.json({ message: 'Invitation sent successfully', group: response });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Process invitation response (accept/reject)
exports.respondToInvitation = async (req, res) => {
    try {
        const { groupId } = req.params;
        const { response } = req.body || {};

        if (response !== 'accept' && response !== 'reject') {
            return res.status(400).json({ message: 'Invalid response type' });
        }
        if (!isObjectId(groupId)) {
            return res.status(400).json({ message: 'Invalid group ID' });
        }

        const [user, group] = await Promise.all([
            User.findById(req.user.id),
            Group.findById(groupId)
        ]);

        if (!group) {
            return res.status(404).json({ message: 'Group not found' });
        }

        const userInvite = user.groupInvitations.find(
            (invite) => invite.group.toString() === groupId && invite.status === 'pending'
        );
        const groupInvite = group.invitations.find(
            (invite) => invite.user.toString() === req.user.id && invite.status === 'pending'
        );

        if (!userInvite || !groupInvite) {
            return res.status(404).json({ message: 'No pending invitation found' });
        }

        const status = response === 'accept' ? 'accepted' : 'rejected';
        userInvite.status = status;
        groupInvite.status = status;

        if (response === 'accept' && !isMember(group, req.user.id)) {
            group.members.push({
                user: req.user.id,
                name: user.name,
                email: user.email,
                phone: user.phone
            });
            if (!user.groups.some((g) => g.toString() === groupId)) {
                user.groups.push(group._id);
            }
        }

        await Promise.all([user.save(), group.save()]);

        const payload = {
            groupId,
            groupName: group.name,
            userId: req.user.id,
            userName: user.name,
            status
        };
        realtime.emitToGroup(groupId, 'invitation_response', payload);
        if (response === 'accept') {
            realtime.addUserToGroupRoom(req.user.id, groupId);
            realtime.emitToGroup(groupId, 'member_added', payload);
        }

        const groupResponse = group.toObject();
        delete groupResponse.expenses;

        res.json({
            message: `Invitation ${status} successfully`,
            group: groupResponse,
            user: { id: user._id, name: user.name, email: user.email }
        });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Get all pending invitations for current user
exports.getUserInvitations = async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select('groupInvitations').lean();
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        res.json(user.groupInvitations.filter((inv) => inv.status === 'pending'));
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Remove a member from a group (owner only)
exports.removeMember = async (req, res) => {
    try {
        const { id, userId } = req.params;
        if (!isObjectId(id) || !isObjectId(userId)) {
            return res.status(400).json({ message: 'Invalid ID' });
        }

        const group = await Group.findById(id).select('members createdBy name');
        if (!group) {
            return res.status(404).json({ message: 'Group not found' });
        }

        if (group.createdBy.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Not authorized to remove members' });
        }
        if (userId === req.user.id) {
            return res.status(400).json({ message: 'The owner cannot remove themselves. Delete the group instead.' });
        }
        if (!isMember(group, userId)) {
            return res.status(404).json({ message: 'That user is not a member of this group' });
        }

        const balance = await getNetBalancePaise(userId, id);
        if (balance !== 0) {
            return res.status(400).json({ message: outstandingMessage(balance, false) });
        }

        await Promise.all([
            Group.updateOne({ _id: id }, { $pull: { members: { user: userId } } }),
            User.updateOne({ _id: userId }, { $pull: { groups: group._id } })
        ]);

        const payload = { groupId: id, groupName: group.name, userId, actorId: req.user.id };
        realtime.emitToGroup(id, 'member_removed', payload);
        realtime.removeUserFromGroupRoom(userId, id);

        const updated = await Group.findById(id).select('-expenses').lean();
        res.json(updated);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Delete a group (owner only)
exports.deleteGroup = async (req, res) => {
    try {
        if (!isObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid group ID' });
        }

        const group = await Group.findById(req.params.id).select('createdBy members name').lean();
        if (!group) {
            return res.status(404).json({ message: 'Group not found' });
        }

        if (group.createdBy.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Not authorized to delete this group' });
        }

        const memberIds = group.members.map((m) => m.user);
        const session = await mongoose.startSession();
        try {
            await session.withTransaction(async () => {
                await User.updateMany(
                    { _id: { $in: memberIds } },
                    { $pull: { groups: group._id } },
                    { session }
                );
                await User.updateMany(
                    { 'groupInvitations.group': group._id },
                    { $pull: { groupInvitations: { group: group._id, status: 'pending' } } },
                    { session }
                );
                await Expense.deleteMany({ group: group._id }, { session });
                await Group.deleteOne({ _id: group._id }, { session });
            });
        } finally {
            await session.endSession();
        }

        realtime.emitToGroup(group._id, 'group_deleted', {
            groupId: String(group._id),
            groupName: group.name,
            actorId: req.user.id
        });
        realtime.closeGroupRoom(group._id);

        res.json({ message: 'Group deleted successfully' });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Leave a group (for non-owners)
exports.leaveGroup = async (req, res) => {
    try {
        if (!isObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid group ID' });
        }

        const group = await Group.findById(req.params.id).select('members createdBy name').lean();
        if (!group) {
            return res.status(404).json({ message: 'Group not found' });
        }

        if (group.createdBy.toString() === req.user.id) {
            return res.status(403).json({ message: 'Group owner cannot leave the group. You can delete the group instead.' });
        }
        if (!isMember(group, req.user.id)) {
            return res.status(400).json({ message: 'You are not a member of this group.' });
        }

        const balance = await getNetBalancePaise(req.user.id, group._id);
        if (balance !== 0) {
            return res.status(400).json({ message: outstandingMessage(balance, true) });
        }

        await Promise.all([
            Group.updateOne({ _id: group._id }, { $pull: { members: { user: req.user.id } } }),
            User.updateOne({ _id: req.user.id }, { $pull: { groups: group._id } })
        ]);

        realtime.emitToGroup(group._id, 'member_removed', {
            groupId: String(group._id),
            groupName: group.name,
            userId: req.user.id,
            actorId: req.user.id
        });
        realtime.removeUserFromGroupRoom(req.user.id, group._id);

        res.json({ message: 'Left group successfully', groupId: group._id });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};
