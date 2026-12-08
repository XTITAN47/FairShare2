# FairShare 2.0 — Operations runbook

How to deploy, watch, back up and roll back the new stack, and how to move users over from v1.

## 1. What runs where

| Piece | Where | Notes |
|---|---|---|
| API (`apps/api`) | Docker image (`apps/api/Dockerfile`) on a Render web service | Stateless; scale by adding instances. Socket.io works across one instance; more than one needs sticky sessions or the Redis adapter (roadmap). |
| Database | Neon Postgres | All money is integer paise; migrations in `apps/api/prisma/migrations`. |
| Web app (`apps/web`) | Vercel (`apps/web/vercel.json`) | Forwards `/api/v1/*` to the API so the sign-in cookie is first-party; SPA rewrite to `index.html`; `/assets/*` immutable, `/sw.js` no-cache. |
| Android (`apps/mobile`) | APK/AAB from `.github/workflows/android.yml` | Play Store upload is manual for now. |
| Windows (`apps/desktop`) | NSIS/MSI from `.github/workflows/windows.yml` | Attached to the GitHub release on `v*` tags. |
| Legacy v1 | git tag `v1-legacy` | Removed from the main branch; its MongoDB data is moved with the import below. |

## 2. Configuration

Every API setting is an environment variable, validated at start-up (`apps/api/src/config/env.ts`); the
process refuses to start with weak JWT secrets, the console SMS/email providers or the embedded database in
production. `apps/api/.env.example` lists them all. The ones that matter most:

- `DATABASE_URL`, `DATABASE_POOL_SIZE` (instances × pool must stay under the database's connection limit).
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (≥ 32 chars; rotating the refresh secret signs everyone out).
- `APP_URL`, `CORS_ORIGINS`, `AUTH_COOKIE_SAMESITE=none` when the web app and API are on different sites.
- `GOOGLE_CLIENT_IDS`, `SMS_PROVIDER` + keys, `EMAIL_PROVIDER` + keys, `FCM_SERVICE_ACCOUNT`.
- `SENTRY_DSN`, `RELEASE`, `MIN_APP_VERSION`, `FEATURES`, `RATE_LIMIT_PER_MINUTE`, `AUTH_RATE_LIMIT_PER_MINUTE`.

Web build variables: `VITE_API_URL`, `VITE_GOOGLE_CLIENT_ID`, and `VITE_APP_VERSION` for native builds.

## 3. Deploying

1. Merge to `main`; CI must be green (typecheck, lint, all tests, web build).
2. Run `npx prisma migrate deploy` in `apps/api` (or set it as Render's Pre-Deploy Command on a paid
   plan) when a release adds migrations, then the new image starts. Health check: `GET /api/v1/health` (database included). Liveness for orchestrators:
   `GET /api/v1/health/live`.
3. On `SIGTERM` the API stops accepting connections, finishes requests in flight, flushes error reports and
   exits; keep-alive is 65 s so load balancers never reuse a closed socket.
4. Native releases: tag `vX.Y.Z`; CI builds and attaches the Android and Windows packages. If the API needs
   a newer app, raise `MIN_APP_VERSION` and old apps show an "update the app" notice.

**Migrations must be backwards compatible with the previous release** (add columns as nullable or with a
default, backfill, then tighten in a later release) so a rollback of the API never needs a schema rollback.

## 4. Watching it

- Logs: JSON (pino) with request id, method, path, status and response time; auth headers and cookies are
  redacted. Health checks are not logged.
- Errors: unexpected 500s go to Sentry when `SENTRY_DSN` is set, tagged with route and user id, never with
  request bodies, cookies or tokens.
- Alerts worth having from day one: health check failing for 2 minutes; 5xx rate above 1 % for 5 minutes;
  p95 latency above 300 ms for 10 minutes; database connections above 80 % of the limit; disk above 80 %.

## 5. Performance and load testing

Target from the plan: **p95 < 150 ms for reads at 200 requests/second**.

```bash
# staging only; raise the rate limits there first (see the note in the script)
k6 run -e API=https://staging-api.example.com/api/v1 load/api.k6.js
```

The script signs users up, builds groups and loops on home → group → add expense → balances, with
thresholds on error rate and read/write p95. Things already in place for latency: one request for the home
summary instead of one per group, cursor pagination, indexes on the lookups the hot paths use, gzip for responses over
1 kB, live updates over one socket instead of polling, and a client cache that only refetches what changed.

## 6. Backups and restore

- Turn on the provider's daily backups with point-in-time recovery (Render, Neon, RDS and Supabase all
  offer it) and keep at least 7 days.
- Weekly logical dump to separate storage, so a provider account problem can't take the backups with it:

  ```bash
  pg_dump --format=custom --no-owner "$DATABASE_URL" > fairshare-$(date +%F).dump
  ```

- **Restore drill, once a month:** restore the latest dump into a scratch database, point a local API at it
  (`DATABASE_URL=... npm start -w @fairshare/api`), sign in as a test account and check a group's balances.
  A backup nobody has restored is a guess.

  ```bash
  createdb fairshare_restore && pg_restore --no-owner -d fairshare_restore fairshare-YYYY-MM-DD.dump
  ```

## 7. Cut-over from v1 (MongoDB) to v2 (Postgres)

1. **Rehearse** on a copy: `npm run import:v1 -w @fairshare/api -- --dry-run --report report.json` with
   `MONGO_URI` (a copy of production) and `DATABASE_URL` (staging). The import reconciles every group's
   balances against v1's own maths and exits with code 2 on any difference. Fix and repeat until clean.
2. Announce a short maintenance window. Put v1 in read-only mode (stop the v1 API's write routes or show a
   banner and block POST/PUT/DELETE at the proxy).
3. Run the import for real against production Postgres. It is one transaction and idempotent (keyed by the
   v1 ids), so a failed run leaves nothing behind and can be re-run.
4. Point the web domain at the new web app and the API domain at the new API. Old bcrypt passwords keep
   working and are upgraded to argon2id at first sign-in.
5. Keep v1 read-only for 30 days, then archive the Mongo dump and shut the old services down.

**Rollback during the window:** switch DNS back to v1 and lift read-only. Nothing in v1 changed, so no data
moves back. After users start writing to v2 there is no automatic way back; fix forward.

## 8. Incidents

- **Leaked JWT secret:** rotate `JWT_ACCESS_SECRET` (all access tokens die within 15 min) and
  `JWT_REFRESH_SECRET` (everyone signs in again). Sessions can also be revoked per user in the `Session` table.
- **Stolen refresh token:** reuse of a rotated token is detected and that session is revoked; the user can
  also sign out other devices from Profile.
- **SMS cost spike:** OTP sends are limited per phone (5/hour, 30 s cooldown) and per IP; switch
  `SMS_PROVIDER` off and steer people to email while investigating.
- **Database down:** `/health` returns 503, `/health/live` stays 200 so instances are not restarted in a
  loop; the apps show cached data and queue new expenses until it is back.
