const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const Group = require('./models/Group');

// Rooms: `user:<id>` for personal events, `group:<id>` for everything inside a group.
// Clients never broadcast; only the server emits, after a successful write.
let io = null;

const userRoom = (userId) => `user:${userId}`;
const groupRoom = (groupId) => `group:${groupId}`;

function init(server, corsOrigin) {
    io = new Server(server, {
        cors: { origin: corsOrigin, methods: ['GET', 'POST'], credentials: true },
        pingTimeout: 60000
    });

    io.use((socket, next) => {
        const token = socket.handshake.auth && socket.handshake.auth.token;
        if (!token) return next(new Error('unauthorized'));
        try {
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            socket.data.userId = decoded.user.id;
            next();
        } catch (err) {
            next(new Error('unauthorized'));
        }
    });

    io.on('connection', async (socket) => {
        const { userId } = socket.data;
        socket.join(userRoom(userId));
        try {
            const groups = await Group.find({ 'members.user': userId }).select('_id').lean();
            groups.forEach((g) => socket.join(groupRoom(g._id)));
        } catch (err) {
            console.error('Socket room join failed:', err.message);
        }
    });

    return io;
}

function emitToGroup(groupId, event, payload) {
    if (io) io.to(groupRoom(groupId)).emit(event, payload);
}

function emitToUser(userId, event, payload) {
    if (io) io.to(userRoom(userId)).emit(event, payload);
}

// Keep a user's open sockets in step with membership changes.
function addUserToGroupRoom(userId, groupId) {
    if (io) io.in(userRoom(userId)).socketsJoin(groupRoom(groupId));
}

function removeUserFromGroupRoom(userId, groupId) {
    if (io) io.in(userRoom(userId)).socketsLeave(groupRoom(groupId));
}

function closeGroupRoom(groupId) {
    if (io) io.in(groupRoom(groupId)).socketsLeave(groupRoom(groupId));
}

module.exports = {
    init,
    emitToGroup,
    emitToUser,
    addUserToGroupRoom,
    removeUserFromGroupRoom,
    closeGroupRoom
};
