process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.CLIENT_URL = '';

const http = require('http');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { io: ioClient } = require('socket.io-client');
const { createApp, corsOrigin } = require('../app');
const realtime = require('../realtime');
const User = require('../models/User');

let replSet;
let server;
let app;
let baseUrl;

const users = {};

async function register(key, phone) {
    const res = await request(app).post('/api/users/register').send({
        name: key,
        email: `${key}@test.dev`,
        phone,
        password: 'password123'
    });
    expect(res.status).toBe(200);
    users[key] = { id: res.body._id, token: res.body.token };
}

const as = (key) => ({ 'x-auth-token': users[key].token });

function connectSocket(key) {
    return new Promise((resolve, reject) => {
        const socket = ioClient(baseUrl, { auth: { token: users[key] && users[key].token }, transports: ['websocket'], reconnection: false });
        socket.on('connect', () => resolve(socket));
        socket.on('connect_error', (err) => { socket.close(); reject(err); });
    });
}

const nextEvent = (socket, event, ms = 3000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), ms);
    socket.once(event, (data) => { clearTimeout(timer); resolve(data); });
});

beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri());
    await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));

    app = createApp();
    server = http.createServer(app);
    realtime.init(server, corsOrigin);
    await new Promise((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    await register('alice', '9000000001');
    await register('bob', '9000000002');
    await register('carol', '9000000003');
    await register('mallory', '9000000004');
});

afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await replSet.stop();
});

describe('auth', () => {
    test('rejects a short password and a malformed email', async () => {
        const res1 = await request(app).post('/api/users/register')
            .send({ name: 'x', email: 'x@test.dev', phone: '9111111111', password: 'short' });
        expect(res1.status).toBe(400);
        const res2 = await request(app).post('/api/users/register')
            .send({ name: 'x', email: 'not-an-email', phone: '9111111111', password: 'password123' });
        expect(res2.status).toBe(400);
    });

    test('logs in by email and by phone', async () => {
        const byEmail = await request(app).post('/api/users/login').send({ email: 'ALICE@test.dev', password: 'password123' });
        expect(byEmail.status).toBe(200);
        const byPhone = await request(app).post('/api/users/login').send({ phone: '90000 00001', password: 'password123' });
        expect(byPhone.status).toBe(200);
    });

    test('returns JSON for malformed bodies and unknown routes', async () => {
        const bad = await request(app).post('/api/users/login').set('Content-Type', 'application/json').send('{oops');
        expect(bad.status).toBe(400);
        expect(bad.body.message).toBeDefined();
        const missing = await request(app).get('/api/nope');
        expect(missing.status).toBe(404);
    });

    test('sets security headers', async () => {
        const res = await request(app).get('/');
        expect(res.headers['x-content-type-options']).toBe('nosniff');
    });
});

describe('groups, expenses and settlement', () => {
    let groupId;

    test('alice creates a group, invites bob and carol, they accept', async () => {
        const created = await request(app).post('/api/groups').set(as('alice')).send({ name: 'Goa trip' });
        expect(created.status).toBe(201);
        groupId = created.body._id;

        for (const key of ['bob', 'carol']) {
            const invite = await request(app).post(`/api/groups/${groupId}/invitations`).set(as('alice')).send({ email: `${key}@test.dev` });
            expect(invite.status).toBe(200);
            const accept = await request(app).post(`/api/groups/${groupId}/invitations/respond`).set(as(key)).send({ response: 'accept' });
            expect(accept.status).toBe(200);
        }

        const group = await request(app).get(`/api/groups/${groupId}`).set(as('bob'));
        expect(group.body.members).toHaveLength(3);
        expect(group.body.expenses).toBeUndefined();
    });

    test('a non-member cannot invite into the group', async () => {
        const res = await request(app).post(`/api/groups/${groupId}/invitations`).set(as('mallory')).send({ email: 'mallory@test.dev' });
        expect(res.status).toBe(403);
    });

    test('the user directory is admin-only and profiles need a shared group', async () => {
        expect((await request(app).get('/api/users').set(as('mallory'))).status).toBe(403);
        expect((await request(app).get(`/api/users/${users.alice.id}`).set(as('mallory'))).status).toBe(404);

        const res = await request(app).get(`/api/users/${users.alice.id}`).set(as('bob'));
        expect(res.status).toBe(200);
        expect(Object.keys(res.body).sort()).toEqual(['_id', 'name', 'paymentQRCode']);

        await User.updateOne({ _id: users.mallory.id }, { role: 'admin' });
        expect((await request(app).get('/api/users').set(as('mallory'))).status).toBe(200);
    });

    test('rejects invalid expenses', async () => {
        const split = (amounts) => Object.entries(amounts).map(([k, amount]) => ({ userId: users[k].id, amount }));

        const wrongSum = await request(app).post('/api/expenses').set(as('alice'))
            .send({ groupId, description: 'Hotel', amount: 300, splitAmong: split({ alice: 100, bob: 100 }) });
        expect(wrongSum.status).toBe(400);

        const outsider = await request(app).post('/api/expenses').set(as('alice'))
            .send({ groupId, description: 'Hotel', amount: 300, splitAmong: split({ alice: 150, mallory: 150 }) });
        expect(outsider.status).toBe(400);

        const notMember = await request(app).post('/api/expenses').set(as('mallory'))
            .send({ groupId, description: 'Hotel', amount: 300, splitAmong: split({ alice: 300 }) });
        expect(notMember.status).toBe(403);

        const noSplits = await request(app).post('/api/expenses').set(as('alice')).send({ groupId, description: 'x', amount: 5 });
        expect(noSplits.status).toBe(400);
    });

    test('live updates go to group members only, and are server-sent', async () => {
        const bobSocket = await connectSocket('bob');
        const mallorySocket = await connectSocket('mallory');
        let malloryGotIt = false;
        mallorySocket.on('expense_added', () => { malloryGotIt = true; });

        // Clients can no longer broadcast fake events.
        bobSocket.emit('expense_added', { groupId, expense: { description: 'fake' } });

        const received = nextEvent(bobSocket, 'expense_added');
        const res = await request(app).post('/api/expenses').set(as('alice')).send({
            groupId,
            description: 'Hotel',
            amount: 300,
            splitAmong: [users.alice, users.bob, users.carol].map((u) => ({ userId: u.id, amount: 100 }))
        });
        expect(res.status).toBe(201);

        const event = await received;
        expect(event.expense.description).toBe('Hotel');
        expect(event.actorId).toBe(users.alice.id);
        await new Promise((r) => setTimeout(r, 200));
        expect(malloryGotIt).toBe(false);

        bobSocket.close();
        mallorySocket.close();
    });

    test('sockets without a valid token are refused', async () => {
        await expect(connectSocket('nobody')).rejects.toThrow('unauthorized');
    });

    test('dashboard gets per-group totals in one request', async () => {
        const res = await request(app).get('/api/groups').set(as('bob'));
        expect(res.status).toBe(200);
        expect(res.body[0].expenseTotals).toEqual({ total: 300, paid: 0, share: 100, balance: -100, count: 1 });
    });

    test('settlement plan, bulk settle, and leaving on zero balance', async () => {
        // Bob pays 300 back to the group so alice and bob cancel out for him.
        await request(app).post('/api/expenses').set(as('bob')).send({
            groupId,
            description: 'Scooters',
            amount: 100,
            splitAmong: [{ userId: users.alice.id, amount: 100 }]
        }).expect(201);

        const plan = await request(app).get(`/api/expenses/settlement/${groupId}`).set(as('carol'));
        expect(plan.body).toEqual([
            { from: { id: users.carol.id, name: 'carol' }, to: { id: users.alice.id, name: 'alice' }, amount: 100 }
        ]);

        // Bob owes 100 on Hotel and is owed 100 on Scooters: net zero, so he may leave.
        const bobLeaves = await request(app).post(`/api/groups/${groupId}/leave`).set(as('bob'));
        expect(bobLeaves.status).toBe(200);

        // Carol owes 100 and cannot leave yet.
        const carolBlocked = await request(app).post(`/api/groups/${groupId}/leave`).set(as('carol'));
        expect(carolBlocked.status).toBe(400);
        expect(carolBlocked.body.message).toMatch(/owe/);

        const requested = await request(app).post(`/api/expenses/group/${groupId}/settle`).set(as('carol'))
            .send({ action: 'request', userId: users.alice.id });
        expect(requested.status).toBe(200);
        expect(requested.body.updated).toBe(1);

        const wrongSide = await request(app).post(`/api/expenses/group/${groupId}/settle`).set(as('carol'))
            .send({ action: 'confirm', userId: users.alice.id });
        expect(wrongSide.status).toBe(400);

        const confirmed = await request(app).post(`/api/expenses/group/${groupId}/settle`).set(as('alice'))
            .send({ action: 'confirm', userId: users.carol.id });
        expect(confirmed.status).toBe(200);

        const after = await request(app).get(`/api/expenses/settlement/${groupId}`).set(as('carol'));
        expect(after.body).toEqual([]);

        // Hotel now has a confirmed repayment, so it can't be deleted silently.
        const expenses = await request(app).get(`/api/expenses/group/${groupId}`).set(as('alice'));
        const hotel = expenses.body.find((e) => e.description === 'Hotel');
        expect((await request(app).delete(`/api/expenses/${hotel._id}`).set(as('alice'))).status).toBe(409);

        expect((await request(app).post(`/api/groups/${groupId}/leave`).set(as('carol'))).status).toBe(200);
    });

    test('analysis never returns NaN for an empty group', async () => {
        const created = await request(app).post('/api/groups').set(as('alice')).send({ name: 'Empty' });
        const res = await request(app).get(`/api/expenses/analysis/${created.body._id}`).set(as('alice'));
        expect(res.status).toBe(200);
        expect(res.body.totalAmount).toBe(0);
    });

    test('only the owner can delete, and deletion cascades', async () => {
        expect((await request(app).delete(`/api/groups/${groupId}`).set(as('mallory'))).status).toBe(403);
        expect((await request(app).delete(`/api/groups/${groupId}`).set(as('alice'))).status).toBe(200);
        expect((await request(app).get(`/api/expenses/group/${groupId}`).set(as('alice'))).status).toBe(404);
    });
});
