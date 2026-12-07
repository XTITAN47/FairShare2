# FairShare

Split shared expenses with friends, flatmates and trips, and settle up over UPI with as few payments as possible.
Runs on the web, as an installable PWA, on Android and on Windows.

> FairShare 2.0 is the TypeScript rewrite in `apps/` and `packages/`. The original MERN app in `client/` and `server/` keeps running until the cut-over described in [docs/OPERATIONS.md](docs/OPERATIONS.md). The plan and what each phase delivered: [docs/MODERNIZATION_PLAN.md](docs/MODERNIZATION_PLAN.md).

## What it does

- Sign in with email + password, Google, or a phone number (SMS code). Sessions per device, sign out everywhere.
- Groups with owners/admins, invite by link, email or phone, placeholder members who can claim their spot later.
- Expenses with one or several payers, split equally, by amounts, by percentage or by shares, accurate to the paisa; comments, edit conflicts detected, undo delete.
- Balances from a ledger, simplified debts, settle up with a one-tap UPI link, payments confirmed by the person paid.
- Live updates across devices, in-app and Android push notifications, activity feed, dark mode, works offline.

## Repository layout

| Path | What it is |
|---|---|
| `apps/api` | API: NestJS + PostgreSQL (Prisma 7), Socket.io, FCM push |
| `apps/web` | Web app and PWA: React 19, Vite, Tailwind, TanStack Query |
| `apps/mobile` | Android app: the web app in a Capacitor shell |
| `apps/desktop` | Windows app: the web app in a Tauri shell |
| `packages/shared` | Zod schemas, money helpers and settlement logic shared by API and apps |
| `load/` | k6 load test |
| `client/`, `server/` | Legacy v1 (React + Express/MongoDB) |

## Working on it

Needs Node 24. No database install needed for development.

```bash
npm install
npm run build -w @fairshare/shared
cp apps/api/.env.example apps/api/.env   # DATABASE_URL=pglite:./.data/dev runs an embedded Postgres
npm run build -w @fairshare/api && npm start -w @fairshare/api   # http://localhost:4000/api/v1
npm run dev -w @fairshare/web                                     # http://localhost:5174
```

`npm test`, `npm run lint` and `npm run typecheck` at the root run every workspace. API tests use an in-process Postgres (PGlite). For a production-like stack with real Postgres: `docker compose up --build`.

Android and Windows builds: see [apps/mobile/README.md](apps/mobile/README.md) and [apps/desktop/README.md](apps/desktop/README.md). Deploying, backups and the v1 cut-over: [docs/OPERATIONS.md](docs/OPERATIONS.md).

---

## Legacy app (MERN)

A full-stack expense sharing application built with the MERN stack (MongoDB, Express, React, Node.js) that uses graph algorithms to optimize expense settlements.

## Features

- User authentication and authorization
- Create and manage expense groups
- Add expenses with different splitting options (equal, percentage, custom)
- Visualize debt relationships using graph algorithms
- Generate optimal settlement plans to minimize the number of transactions
- Real-time updates using Socket.io
- Expense analytics with charts and visualizations
- Access on local network for sharing with friends

## Graph Algorithms Used

This project implements several graph algorithms for expense management:

1. **Debt Graph Construction**: Creates a directed weighted graph where nodes represent users and edges represent debts.

2. **Cycle Elimination**: Uses a modified Depth-First Search (DFS) algorithm to find and eliminate cycles in the debt graph, reducing the number of transactions.

3. **Optimal Settlement Plan**: Implements a greedy algorithm to find the minimum number of transactions needed to settle all debts.

4. **Graph Visualization**: Uses D3.js to create interactive visualizations of the debt graph.

## Technology Stack

### Backend

- Node.js
- Express.js
- MongoDB with Mongoose
- Socket.io for real-time updates
- JWT for authentication

### Frontend

- React (with Vite)
- React Router for navigation
- Axios for API requests
- D3.js and Recharts for data visualization
- Socket.io-client for real-time updates

## Setup and Installation

### Prerequisites

- Node.js (v14 or higher)
- MongoDB (local or Atlas)

### Backend Setup

1. Navigate to the server directory:

   ```
   cd expense-sharing-daa/server
   ```

2. Install dependencies:

   ```
   npm install
   ```

3. Create a `.env` file with the following variables:

   ```
   PORT=5000
   MONGO_URI=mongodb://localhost:27017/expense-sharing-daa
   CLIENT_URL=http://localhost:5173
   JWT_SECRET=your_jwt_secret_key
   ```

4. Start the server:
   ```
   npm run dev
   ```

### Frontend Setup

1. Navigate to the client directory:

   ```
   cd expense-sharing-daa/client
   ```

2. Install dependencies:

   ```
   npm install
   ```

3. Start the development server:

   ```
   npm run dev
   ```

4. Open your browser and navigate to `http://localhost:5173`

For a deployed frontend, set these Vite variables before building:

```
VITE_API_URL=https://your-api-host.example.com/api
VITE_SOCKET_URL=https://your-api-host.example.com
```

The frontend falls back to the current host on port `5000` when these variables
are not set, so local and local-network development continue to work.

### Production Deployment

Deploy the `server` directory as a Node.js web service and the `client`
directory as a Vite static site. Configure the server with `MONGO_URI`,
`JWT_SECRET`, the three Cloudinary variables, and:

```
CLIENT_URL=https://your-frontend-host.example.com
BASE_URL=https://your-api-host.example.com
```

Configure the frontend build with `VITE_API_URL` and `VITE_SOCKET_URL` using
the deployed backend URL. Do not commit `.env` files or production secrets.

## Accessing on Local Network

The application is configured to be accessible on your local network, allowing you to share it with friends connected to the same WiFi network:

1. Start both the server and client applications as described above
2. When the server starts, it will display your local IP addresses in the terminal
3. Share these links with others on your network:
   - Server URL: `http://<your-local-ip>:5000`
   - Client URL: `http://<your-local-ip>:5173`
4. Others can access the application by entering these URLs in their browsers
5. All users on the same network can now interact with the application simultaneously

> Note: Make sure your firewall or antivirus software is not blocking the ports (5000 for server, 5173 for client).

## Project Structure

```
expense-sharing-daa/
├── client/                 # React frontend
│   ├── public/             # Static files
│   └── src/                # Source files
│       ├── components/     # React components
│       ├── context/        # Context API
│       └── App.jsx         # Main App component
│
└── server/                 # Node.js backend
    ├── algorithms/         # Graph algorithms
    ├── controllers/        # Route controllers
    ├── middleware/         # Custom middleware
    ├── models/             # Mongoose models
    ├── routes/             # API routes
    └── index.js            # Entry point
```

## Algorithm Complexity Analysis

- **Debt Graph Construction**: O(n) time complexity, where n is the number of expenses.
- **Cycle Elimination**: O(V + E) time complexity, where V is the number of users and E is the number of debts.
- **Optimal Settlement Plan**: O(n log n) time complexity, where n is the number of users.

## Future Enhancements

- Implement more advanced graph algorithms for debt simplification
- Add support for recurring expenses
- Implement currency conversion
- Add mobile app support

## License

This project is licensed under the MIT License.
"# FairShare"
"# FairShare"
