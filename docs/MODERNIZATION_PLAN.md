# FairShare 2.0 — Modernization Plan

Owner: Vimarsh · Status: **IMPROVE (all phases delivered)** · Date: 2026-12-07
Process: **STUDY → PLAN → REQUEST → EXECUTE → TEST → IMPROVE** (repeated per phase)

---

## 1. STUDY — What the app does today

**Stack:** React 19 + Vite SPA (Vercel) · Express 4 + Mongoose 7 + Socket.io (single Node process) · MongoDB · Cloudinary (QR images) · JWT in `localStorage` via `x-auth-token`.

| Area | Current functionality |
|---|---|
| Auth | Register (name/email/phone/password), login by email *or* phone, 24h JWT, change password, edit name, admin seed script |
| Groups | Create, list, view, delete (owner), leave (non-owner), remove member (owner); invite by email/phone → accept/reject |
| Expenses | Add (equal / percentage / custom split, category), list, delete (payer only) |
| Settlement | Net-balance greedy plan + D3 debt graph; per-expense two-step settle: request → confirm/reject/cancel |
| Analytics | Totals by payer and by category (Recharts) |
| Payments | Upload/delete a payment QR image (Cloudinary); view a member's QR |
| Realtime | Socket.io rooms per group + 10–30 s polling fallback on every screen |

### 1.1 Defects found (ranked)

**Security (fix first)**
1. `POST /groups/:id/invitations` never checks the caller is a member → anyone logged in can invite people into any group.
2. `GET /api/users` returns **every user's** name, email, phone to any logged-in user; `GET /users/:id` returns any user's groups and invitations.
3. Sockets are unauthenticated and the **server re-broadcasts whatever clients emit**. `invitation_sent`, `group_deleted`, `member_added` go to *every* connected user → data leak + spoofable events.
4. JWT kept in `localStorage` (XSS-stealable), 24h, no refresh, no revocation, no rate limit on login, no `helmet`, so brute-forcing passwords is easy.
5. Request bodies aren't checked against a schema; a missing `splitAmong` crashes into a 500.

**Business-logic bugs**
6. **Settlement model is split-brained.** The plan says "A pays C ₹X" (simplified across expenses), but the only way to record a payment is per-expense-split. Users can't actually follow the plan they're shown. You need a real `Payment` ledger.
7. `addExpense` does not verify: amount > 0, splits sum to amount, split users are group members, no duplicate users. Payer is always the caller (can't log "Rahul paid").
8. Money stored as JS floats → rounding drift (`33.33 × 3 ≠ 100`).
9. Leave/remove blocks on "any unsettled split" instead of **net balance ≠ 0**, so a user whose debts cancel out is stuck.
10. Deleting an expense after partial settlement silently erases payment history. There's no edit and no audit trail.
11. `simplifyTransactions` (DFS cycle removal) does nothing to the output, because the greedy step only uses net balances, which cycles don't change. Analysis returns `NaN%` when the total is 0.
12. Client login enforces min 6 chars, server 8.

**Performance / request management**
13. Dashboard N+1: `GET /groups` then one `GET /expenses/group/:id` **per group**.
14. `GET /groups/:id` populates *all* expenses, and GroupDetail *also* calls `/expenses/group/:id` → the same data is downloaded twice, then re-fetched **every 10 s** on top of socket events.
15. `Group.expenses` is an unbounded array (Mongo anti-pattern); no index on `Expense.group`; balances recomputed from every expense on every request.
16. Transactions need a replica set (fine on Atlas, breaks local Mongo); `dns.setServers` overrides DNS process-wide.
17. Free-tier cold starts + Vercel can't host websockets → the multi-second delays you see on first login.

**UI / platform**
18. 5 600+ lines of CSS across 20 files with overrides; `GroupDetail.jsx` is 910 lines with inline settle handlers duplicated 4×.
19. No PWA manifest/service worker, no offline support, no native shell for Android/Windows, no dark mode, no i18n/a11y pass.

---

## 2. What a good expense-sharing app should provide (target feature set)

**Core (v2.0 must-have)**
- Accounts: email+password **and** Google sign-in, email OTP / magic link, password reset, sessions list + logout everywhere.
- Groups: roles (owner/admin/member), invite **link/QR code** + email, non-registered placeholder members ("Mom") claimable later, archive group, group currency.
- Expenses: any payer (or multiple payers), splits = equal / exact / percentage / **shares**, itemized bills, notes, receipt photo, date, category, **edit with history**, soft-delete + undo.
- Balances: per-group and cross-group "you owe / you are owed" computed from a ledger, in integer minor units.
- Settle up: record payment (full/partial) against a person, not an expense; UPI deep link + QR; payee confirms; simplify-debts toggle per group.
- Activity feed + in-app & push notifications; comments on expenses.
- Search/filter, CSV/PDF export, dark mode, responsive + installable on Android and Windows, offline add-expense with sync.

**Next (v2.x)**: recurring expenses, multi-currency with FX snapshot, friends (1-to-1 non-group balances), monthly spend insights/budgets, reminders, receipt OCR.

---

## 3. PLAN — Target architecture

```
 Android (Capacitor) ─┐
 Windows (Tauri)  ────┼─> one React+TS codebase (PWA) ──HTTPS──> API (Fastify + TS)
 Browser (PWA)    ────┘          TanStack Query cache            │   Zod validation, rate limits
                                  ⇅ WebSocket (auth'd)           │   Domain services (ledger)
                                                                 ├─> PostgreSQL (Prisma)  ← money = BIGINT minor units
                                                                 ├─> Redis (sessions, rate limit, socket adapter, jobs)
                                                                 └─> Object storage (receipts/QR), Push (FCM/WebPush)
```

| Concern | Decision (recommended) | Why |
|---|---|---|
| Backend | **Node 22 + TypeScript + Fastify**, modular monolith (`auth`, `groups`, `ledger`, `notify`) | Reuses your JS skills; 2–3× Express throughput; schemas double as OpenAPI docs |
| Database | **PostgreSQL + Prisma** | A ledger is relational: FK integrity, real transactions, `SUM()` balances, no replica-set caveat |
| Money | `BIGINT` minor units + currency code; largest-remainder rounding | Kills float drift |
| Balances | `ledger_entries` (expense shares + payments) → balances via SQL aggregate, cached per group, invalidated on write | O(1) dashboard instead of N+1 |
| Auth | Short-lived access JWT (15 min, memory) + rotating **refresh token in httpOnly cookie** (web) / secure storage (native); argon2id; Google OAuth; email OTP; rate-limited | Fixes XSS token theft, enables revoke/logout-all |
| Realtime | Socket.io with JWT handshake, **server-emitted events only**, rooms `user:<id>` and `group:<id>`; Redis adapter | Closes spoofing/leaks, scales horizontally |
| Requests | TanStack Query (dedupe, cache, optimistic updates, retry); **remove all polling**; cursor pagination; ETag/gzip; one `GET /groups/:id/summary` | Cuts request volume ~80 %, perceived latency near-zero |
| Client | React 19 + **TypeScript**, Tailwind + Radix/shadcn design system, dark mode, React Router data APIs | Kills CSS sprawl, accessible components |
| Android | **Capacitor** wrapper (same build) + FCM push, UPI intent, camera | One codebase, native store build |
| Windows | **Tauri 2** wrapper (small installer, MSIX) + PWA install as zero-cost option | Native window, tray, notifications |
| Hosting | API on Render/Railway/Fly (always-on, websockets), Postgres on Neon/Supabase, Redis on Upstash, web on Vercel | Fixes cold-start + websocket limits |
| Quality | Vitest + Supertest + Testcontainers (API), Playwright (web), GitHub Actions CI, Sentry, pino logs | TEST/IMPROVE loop is automated |

### 3.1 Settlement algorithm (corrected)
1. Net balance per member = Σ paid − Σ owed + Σ payments sent − Σ payments received (integers).
2. If group `simplifyDebts = true`: greedy max-creditor/max-debtor matching (≤ n−1 transfers). Optionally exact minimum via subset-zero-sum DP for n ≤ 15.
3. If false: pairwise net debts only (who actually owes whom).
4. "Settle" records a `Payment(from,to,amount)`; balances update automatically, with no per-split flags.

### 3.2 Core schema (Postgres)
`users` · `auth_identities` (password/google) · `sessions` (refresh tokens) · `groups` (currency, simplify_debts) · `group_members` (role, placeholder, joined/left) · `invites` (token, expires) · `expenses` (payer(s), amount, currency, category, date, deleted_at, version) · `expense_shares` (user, amount) · `payments` (from, to, amount, status pending/confirmed) · `activity` (audit/feed) · `comments` · `attachments` · `push_subscriptions`.

---

### 3.3 Decisions recorded (REQUEST round 1, 2026-12-07)
- **Backend:** NestJS + TypeScript + PostgreSQL (Prisma). Modules: `auth`, `users`, `groups`, `ledger`, `notifications`. This replaces the Fastify recommendation above.
- **Auth methods:** email + password, Google sign-in, **phone OTP** (needs an SMS provider such as MSG91 or Twilio Verify, with OTP throttling per number and IP). Email OTP/magic link is not in scope; password reset still goes by email.
- **Execution order:** Phase 0 hotfixes on the current app first.
- **Platforms:** *open*. Still recommended: PWA + Capacitor (Android) + Tauri (Windows). Needed before Phase 6.

## 4. Execution phases (each = PLAN→REQUEST→EXECUTE→TEST→IMPROVE)

| # | Phase | Deliverables | Exit tests |
|---|---|---|---|
| **0** | **Hotfix current app** (1–2 days) | Fix bugs 1–3, 5, 7, 9, 12; add helmet + login rate limit; remove polling, fix N+1 with a summary endpoint; add Jest/Supertest | Security regression tests pass; dashboard = 2 requests |
| **1** | Monorepo + TS foundation | `apps/api`, `apps/web`, `packages/shared` (Zod schemas + types), pnpm/turbo, CI, lint | CI green |
| **2** | New backend + DB | Fastify API, Prisma schema, ledger service, settlement algorithm w/ property tests, OpenAPI | 90 %+ coverage on ledger; balances sum to 0 for 10k random groups |
| **3** | New auth | argon2, access/refresh rotation, Google OAuth, email OTP, reset, sessions page | Auth e2e; token-theft/replay tests |
| **4** | Data migration | Script Mongo → Postgres (users, groups, expenses, settled splits → payments); dry-run + reconciliation report | Every group's balances identical pre/post |
| **5** | New UI | Design system, dark mode, rebuilt Dashboard / Group / Add Expense / Settle / Activity / Profile, TanStack Query, optimistic UI | Playwright flows; Lighthouse ≥ 90 mobile |
| **6** | Android + Windows | PWA (manifest, SW, offline queue), Capacitor Android (FCM, UPI intent), Tauri Windows (MSIX) | Install & smoke test on device/emulator + Win11 |
| **7** | Hardening & launch | Load test (k6), Sentry, backups, feature flags, cut-over | p95 API < 150 ms at 200 rps |

---

### Phase 0 status — done (branch `phase0-hotfixes`)
| Defect | Fix |
|---|---|
| 1 Invite into any group | Caller must be a member (403 otherwise) |
| 2 User directory leak | `GET /users` admin-only; `GET /users/:id` returns only name + QR, and only to people who share a group |
| 3 Spoofable sockets | JWT handshake; server joins `user:` / `group:` rooms; only the server emits, after a successful write |
| 4 (partial) | `helmet`, 20 req / 15 min on login/register/password, 300 req/min per IP on the API, 100 kB body cap, JSON errors everywhere. The refresh-token rework is Phase 3 |
| 5, 7 Expense validation | Positive amount, splits sum to the total (±1 paisa per person, absorbed), members only, no duplicates, optional `paidBy` member, category allow-list |
| 8 Float drift | Balances and settlement plan computed in integer paise |
| 9 Leave/remove | Blocked only when the **net** balance ≠ 0, with the amount in the message |
| 10 History loss | Expenses with confirmed repayments can't be deleted (409) |
| 11 NaN / redundant DFS | Plan runs straight on net balances; analysis returns 0 % for empty groups |
| 12 Password length | Client min length 8, matching the server |
| 13 Dashboard N+1 | `GET /groups` returns per-user totals from one aggregation |
| 14 Duplicate payloads + polling | `GET /groups/:id` no longer embeds expenses; every `setInterval` poll removed; group screens load in parallel |
| — Settle loops | New `POST /expenses/group/:groupId/settle` settles all matching expenses with one member in one transaction (was N sequential requests) |
| — Listener wipe | `socket.off('event')` without a handler removed other screens' listeners; replaced with `useSocketEvents` hook |
| 15 Indexes | `Expense {group, date}`, `Group {members.user}` |

Tests: `cd server && npm test` (Jest + Supertest + in-memory Mongo replica set), 28 tests.
Still open from 1.1 → bug 6 (the payment ledger) in Phase 2, and the full auth rework in Phase 3.

### Phase 1 status: done
- npm workspaces: `apps/*`, `packages/*`. The legacy `client/` and `server/` stay outside them with their own lockfiles, so current deploys are unaffected (root `vercel.json` now installs only `client/`).
- `packages/shared`: Zod 4 schemas (auth, groups, expenses, payments), integer-paise money helpers with largest-remainder splitting, settlement (simplified and pairwise), UPI deep links. 23 tests, including randomized ledger checks.
- `apps/api`: NestJS 12, Prisma 7 (driver adapters: `pg` in production, PGlite in tests), Zod-validated env that refuses unsafe production config, helmet, throttling, pino logs with secrets redacted, JSON error shape `{ code, message }`, `/api/v1/health`.
- Full Postgres schema and initial migration (users, sessions, OTP, reset tokens, groups, members incl. placeholders, invites, expenses with multiple payers, shares, payments, activity, comments, notifications, push subscriptions).
- GitHub Actions CI: TypeScript workspaces, legacy server tests, legacy client lint + build.

### Phase 2 status: done
- REST API under `/api/v1`, every route behind an access-token guard (`@Public()` opts out). Non-members get 404, not 403, so group ids can't be probed.
- **Groups:** create, rename, archive, simplify on/off, delete (owner only, all balances zero), roles (owner / admin / member), transfer ownership, leave/remove only at zero net balance.
- **Invites:** by email or phone, including people who haven't signed up yet (they see the invite when they register), a shareable join link with reset, and **placeholder members** ("Carol, no app yet") that the real person can claim on joining, keeping their history.
- **Expenses:** multiple payers; equal / exact / percent / shares splits resolved in paise; optimistic locking (`version`, 409 `STALE_VERSION`); soft delete + restore; search and category filter with cursor pagination; comments.
- **Payments ledger** (bug 6): a repayment is its own record, `PENDING` until the receiver confirms (or `CONFIRMED` straight away when the receiver records it, the receiver is a placeholder, or an admin records it). Confirm / reject / cancel are race-safe. Expenses are never mutated to mark them "settled".
- **Balances:** four `groupBy` queries per group, no per-expense loops; settlement plan simplified (≤ n−1 transfers) or pairwise.
- **Realtime:** socket.io with JWT handshake; the server joins `user:` and `group:` rooms and emits only after a successful write.
- **Activity feed and notifications** stored in Postgres (unread count, mark read); `GET /me/summary` gives the home screen in one request.
- Tests: `apps/api/test/ledger.test.ts` drives the whole flow against an in-process Postgres (PGlite) including sockets: 18 API tests.

### Phase 3 status: done
- **Email + password:** argon2id (19 MiB, t=2), constant-time login (unknown emails are checked against a dummy hash), transparent rehash when parameters change, verification email (signed link, bound to the current address).
- **Google sign-in:** ID token verified against `GOOGLE_CLIENT_IDS` (web + Android client ids). Links to an existing account by email; if that email was never verified, the squatter's password and sessions are wiped first (pre-account-takeover).
- **Phone OTP:** 6-digit codes, HMAC-stored, 10 min expiry, 30 s resend cooldown, 5 codes/hour, 5 wrong tries per code; providers `console` / `msg91` / `twilio`. New numbers are asked for a name without burning the code. Signed-in users can add a verified phone, and an unverified number typed at sign-up goes to whoever proves they own it.
- **Sessions:** 15-minute access JWT + 30-day opaque refresh token, one row per device. The token rotates on every refresh (compare-and-swap); replaying an old token within 20 s is reported as a race, later it revokes the device. Browsers get an `httpOnly` cookie scoped to `/api/v1/auth`; the Android/Windows apps send `X-FairShare-Client` and keep the token in secure storage. Device list, sign out one / all.
- **Passwords:** reset link (30 min, single use, 3/hour, same response for unknown emails) signs out every device and proves the email; change password signs out the other devices; Google/phone accounts can set a first password.
- **Invites now need proof:** an email or phone invite only matches an account that has verified that address.
- Per-route rate limits on every unauthenticated auth endpoint. 18 new tests (36 API tests in total).

### Phase 4 status: done
- `apps/api/src/migration/legacy-import.ts` imports v1 users, groups, members, pending invitations and expenses into Postgres in **one transaction**, then reconciles: every group's balances are recomputed the v1 way (from Mongo) and the v2 way (from Postgres) and must match to the paisa.
- Settled splits become `CONFIRMED` payments and splits waiting for confirmation become `PENDING` ones, so the full history is kept instead of being folded into the expense.
- Real-world v1 data is handled and every change is listed in the report: float drift (`33.33 × 3 ≠ 100`), duplicate split rows, invalid or duplicate phone numbers, duplicate emails, deleted accounts and members who left (kept as former members), expenses of deleted groups.
- v1 accounts keep their passwords: bcrypt hashes are accepted once and upgraded to argon2id on the first sign-in. A v1 account whose email already signed up on v2 is attached to that v2 account. Emails stay unverified until confirmed, so invites still need proof.
- Idempotent (keyed on `legacyId`), safe to re-run before cut-over.
- Run it: `npm run build -w @fairshare/api`, then `MONGO_URI=… DATABASE_URL=… npm run import:v1 -w @fairshare/api -- --dry-run --report report.json`. Exit code 2 means a balance would change.
- Tests: `apps/api/test/migration.test.ts` (dry-run writes nothing, every edge case above, balances via the API equal v1, re-run is a no-op).

### Phase 5 status: done
- `apps/web`: React 19 + TypeScript, Vite 8, Tailwind 4 with semantic colour tokens (light + dark, follows the OS or a saved choice), Radix dialogs that become bottom sheets on phones, TanStack Query, React Router 7, sonner toasts, lucide icons.
- One responsive layout for all three targets: bottom tabs on phones (Android), sidebar from tablet width up (Windows / desktop browsers). Safe-area padding for notches and gesture bars.
- Screens: sign in (email + password, phone OTP with a name step for new numbers, Google button when `VITE_GOOGLE_CLIENT_ID` is set), register, forgot / reset password, verify email; home (overall balance, invites with "that's me" placeholder claim, groups, recent activity); group (expenses by month with search and infinite scroll, balances with suggested payments, pending confirmations and history, members with roles and placeholders, invite by link / email / phone, settings); add / edit expense (several payers, equal / amounts / % / shares with a live "left to assign" hint, accurate to the paisa through the shared `resolveShares`); expense detail with comments and undo-able delete; settle up with a one-tap `upi://` link when the receiver has a UPI ID; activity feed; profile (UPI ID, verify email, add phone, set / change password, signed-in devices, theme); join-by-link page.
- Sessions: access token kept in memory only; refresh through the `httpOnly` cookie on the web and through a pluggable secret store on Android/Windows; concurrent 401s share one refresh.
- Live updates: one socket per session; server events only invalidate the affected queries (no polling, no client-side emits).
- Performance: routes past the first screen are lazy; zod stays out of the first load; vendor code is split into long-lived chunks (app code is ~11 kB gzip).
- Local development needs no database install: `DATABASE_URL=pglite:./.data/dev` runs an embedded Postgres and applies migrations on start (refused in production).
- Tests: 22 web tests (split maths, amount parsing, login and phone-OTP flows) plus a manual run in the browser: register → create group → two friends join by link (live member update) → % split expense → pending UPI payment arrives as a live toast → confirm → balances and history update.

### Phase 6 status: done (native builds run in CI)
- PWA: web manifest with maskable icons and an Activity shortcut, Workbox service worker that precaches the app shell only (API data never sits in the SW cache), "new version ready, reload" prompt. Not registered inside the native shells.
- Offline: the TanStack Query cache is persisted to `localStorage` for 7 days, so the app opens instantly and is browsable without a connection; when the server can't be reached at start-up it opens with the cached profile. New expenses added offline wait in a persisted mutation queue and are sent on reconnect; an offline banner shows the queue. Signing out, or a different person signing in, wipes the cache.
- `apps/mobile` (Capacitor 9, Android): refresh token in the Android Keystore, native Google account picker, FCM push (tapping one opens the group), `fairshare://` and verified `https://…/join/` links, `upi://` handed to the installed UPI app (with the Android 11 `<queries>` declaration), back button closes sheets first, status bar follows the theme, generated icons and splash. Release signing and `google-services.json` come from CI secrets only.
- `apps/desktop` (Tauri 2, Windows): NSIS and MSI installers (~10 MB, WebView2), refresh token in Windows Credential Manager via the `keyring` crate, `fairshare://` links with single-instance hand-off, strict CSP. Google sign-in is hidden there because Google blocks embedded browsers.
- API: `POST/DELETE /notifications/devices` registers push tokens; every in-app notification is also sent through FCM HTTP v1 when `FCM_SERVICE_ACCOUNT` is set (tokens FCM reports as gone are deleted). 4 new tests.
- CI: `android.yml` (APK/AAB, signed when the keystore secret exists) and `windows.yml` (installers) run on tags and attach the builds to the GitHub release; the main CI moved to Node 24.
- Not verified locally: this machine has no Android SDK or Rust toolchain, so the first device/emulator and Windows install smoke tests happen on the CI artifacts.

### Phase 7 status: done (launch steps are the runbook's)
- API hardening: optional Sentry error reporting (500s only, no bodies, cookies or tokens), gzip for responses over 1 kB, graceful shutdown on `SIGTERM` with a 65 s keep-alive, `/health` (readiness, 503 when the database is down) and `/health/live` (liveness), configurable database pool and rate limits (general and sign-in), `RELEASE` label in health and error reports.
- `GET /config`: minimum native app version (old Android/Windows builds show an "update the app" notice) and feature flags from `FEATURES`.
- Deploy: multi-stage Docker image for the API (runs as `node`, health check built in), `docker-compose.yml` with Postgres and a migrate step, `render.yaml` blueprint (API, static web app with cache headers and SPA rewrite, managed Postgres, migrations as the pre-deploy step).
- Load test: `load/api.k6.js` ramps to ~200 req/s on the real user path (home, group, add expense, balances) with thresholds p95 < 150 ms for reads and < 250 ms for writes, error rate < 1 %.
- `docs/OPERATIONS.md`: configuration, deploys and backwards-compatible migrations, alerts, backups with a monthly restore drill, the v1 → v2 cut-over with rehearsal and rollback, incident playbooks.
- Tests: 46 API, 25 web, 23 shared, all green. Not run here: the k6 test (needs a staging deploy) and the Docker build (no Docker on this machine); both run on the first staging deploy.
- After launch: production runs on Render (API, Docker) + Vercel (web, proxying `/api/v1` for a first-party sign-in cookie) + Neon Postgres. The `render.yaml` blueprint and the legacy `client/` and `server/` apps were removed from the main branch; the v1 code lives on under the `v1-legacy` git tag.
- Android dropped (2026-12-08): the product ships as the web app (installable PWA) plus the Windows app. `apps/mobile`, its CI workflow, the Android code in the web app and FCM push in the API were removed; the `PushSubscription` table stays for future web push. The Android work above remains in git history.

## 5. Future roadmap

**Still open from the v2.0 target list** (section 2), in the order I'd do them:
- Receipt photos on expenses (the `receiptUrl` column exists; needs signed uploads to object storage).
- CSV / PDF export of a group.
- Invite QR code (the invite link is there; the QR is a rendering of it) and WhatsApp share.
- Email OTP / magic link as a passwordless option next to phone OTP.
- Itemised bill splitting (split by line item, tax and tip shared pro rata).
- Web push for the PWA.
- Redis adapter for Socket.io and a shared rate-limit store, needed once the API runs more than one instance.

**Next releases**
- **v2.1:** recurring expenses, reminders and nudges to settle, edit history on expenses.
- **v2.2:** multi-currency with an FX snapshot per expense, friends with 1:1 balances outside groups.
- **v2.3:** receipt OCR (on-device ML Kit / server-side extraction) to pre-fill an expense; category suggestions.
- **v2.4:** insights and budgets (monthly trends, category caps), year in review.
- **v3:** UPI payment confirmation through PSP webhooks, trip mode with a shared wallet, bank/SMS import on Android, Hindi and other Indian languages, admin console with abuse reporting, Play Store and Microsoft Store listings.
