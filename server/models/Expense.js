const mongoose = require('mongoose');

const ExpenseSchema = new mongoose.Schema({
    description: {
        type: String,
        required: true
    },
    amount: {
        type: Number,
        required: true
    },
    paidBy: {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true
        },
        name: String
    }, splitAmong: [{
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        },
        name: String,
        amount: Number,
        pendingSettlement: {
            type: Boolean,
            default: false
        },
        settled: {
            type: Boolean,
            default: false
        }
    }],
    group: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Group',
        required: true
    },
    // Who recorded the expense (may differ from the payer). Missing on older rows.
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    date: {
        type: Date,
        default: Date.now
    },
    category: {
        type: String,
        default: 'Other'
    }
});

ExpenseSchema.index({ group: 1, date: -1 });

module.exports = mongoose.model('Expense', ExpenseSchema); 