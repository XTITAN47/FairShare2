const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const userRoutes = require('./routes/users');
const groupRoutes = require('./routes/groups');
const expenseRoutes = require('./routes/expenses');

const configuredClientOrigins = (process.env.CLIENT_URL || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);

const corsOrigin = configuredClientOrigins.length > 0
    ? (origin, callback) => {
        if (!origin || configuredClientOrigins.includes(origin)) {
            return callback(null, true);
        }
        return callback(new Error('Origin is not allowed by CORS'));
    }
    : true;

const isTest = process.env.NODE_ENV === 'test';

// Brute-force protection on credential endpoints only.
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: isTest ? 1000 : 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { message: 'Too many attempts. Please try again in a few minutes.' }
});

const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: isTest ? 10000 : 300,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { message: 'Too many requests. Slow down a little.' }
});

function createApp() {
    const app = express();

    app.set('trust proxy', 1);
    app.use(helmet());
    app.use(cors({ origin: corsOrigin, credentials: true }));
    app.use(express.json({ limit: '100kb' }));

    app.use('/api', (req, res, next) => {
        if (mongoose.connection.readyState !== 1) {
            return res.status(503).json({ message: 'Database unavailable. Check MONGO_URI and MongoDB network access.' });
        }
        next();
    });

    app.use('/api', apiLimiter);
    app.use(['/api/users/login', '/api/users/register', '/api/users/password'], authLimiter);

    app.use('/api/users', userRoutes);
    app.use('/api/groups', groupRoutes);
    app.use('/api/expenses', expenseRoutes);

    app.get('/', (req, res) => {
        res.send('FairShare API is running');
    });

    app.use('/api', (req, res) => {
        res.status(404).json({ message: 'Not found' });
    });

    // Last-resort handler so every error leaves as JSON.
    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => {
        if (err.type === 'entity.parse.failed') {
            return res.status(400).json({ message: 'Malformed JSON body' });
        }
        if (err.message === 'Origin is not allowed by CORS') {
            return res.status(403).json({ message: err.message });
        }
        if (err.name === 'MulterError' || /Only image files/.test(err.message)) {
            return res.status(400).json({ message: err.message });
        }
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    });

    return app;
}

module.exports = { createApp, corsOrigin };
