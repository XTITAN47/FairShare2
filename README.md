# FairShare

Split shared expenses with friends, flatmates and trips, and settle up over UPI with as few payments as possible.
Runs on the web, as an installable PWA, on Android and on Windows.

> FairShare 2.0 is a TypeScript rewrite of the original MERN app, which is kept in git under the `v1-legacy` tag. The plan and what each phase delivered: [docs/MODERNIZATION_PLAN.md](docs/MODERNIZATION_PLAN.md).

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

## Working on it

Needs Node 24. No database install needed for development.

```bash
npm install
npm run build -w @fairshare/shared
cp apps/api/.env.example apps/api/.env   # DATABASE_URL=pglite:./.data/dev runs an embedded Postgres
npm run dev                 # API on http://localhost:4000/api/v1, web on http://localhost:5174
```

`npm test`, `npm run lint` and `npm run typecheck` at the root run every workspace. API tests use an in-process Postgres (PGlite). For a production-like stack with real Postgres: `docker compose up --build`.

Android and Windows builds: see [apps/mobile/README.md](apps/mobile/README.md) and [apps/desktop/README.md](apps/desktop/README.md). Deploying, backups and the v1 cut-over: [docs/OPERATIONS.md](docs/OPERATIONS.md).

