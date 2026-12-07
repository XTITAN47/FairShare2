const dotenv = require('dotenv');
const http = require('http');
const dns = require('dns');
const mongoose = require('mongoose');

// Load environment variables before importing modules that may use them.
dotenv.config();

if (!process.env.JWT_SECRET) {
    console.error('JWT_SECRET is not set. Refusing to start.');
    process.exit(1);
}

// Some ISP resolvers fail on Atlas SRV lookups; allow overriding the resolver.
const mongoDnsServers = (process.env.MONGO_DNS_SERVERS || '8.8.8.8,8.8.4.4')
    .split(',')
    .map((serverAddress) => serverAddress.trim())
    .filter(Boolean);

if (mongoDnsServers.length > 0) {
    dns.setServers(mongoDnsServers);
}

const { createApp, corsOrigin } = require('./app');
const realtime = require('./realtime');

const app = createApp();
const server = http.createServer(app);
realtime.init(server, corsOrigin);

const connectToMongoDB = async () => {
    const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/expense-sharing-daa';

    try {
        await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
        console.log('MongoDB connected');
    } catch (err) {
        console.error(`MongoDB connection error: ${err.message}`);
        console.error('Retrying MongoDB connection in 5 seconds...');
        setTimeout(connectToMongoDB, 5000);
    }
};

connectToMongoDB();

const PORT = process.env.PORT || 5000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
    require('./showLocalIp');
});
