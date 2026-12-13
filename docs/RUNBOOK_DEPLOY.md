# Logistics Ops — Deployment, Backup & Rollback Runbook (`NFR-09`, `NFR-11`)

## 1. Prerequisites

- **Node.js**: `>= 22.5.0` (verified on `v24.18.0`, uses built-in `node:sqlite` via `--experimental-sqlite`).
- **OS / Process Manager**: Linux systemd / Windows Service / PM2 / Docker behind a TLS-terminating reverse proxy (Nginx or Caddy).
- **Storage**: Persistent disk volume for `DATA_DIR` (`app.db`, `app.db-wal`, `app.db-shm`, `uploads/`) and separate backup destination (`BACKUP_DIR`).

---

## 2. Fresh Deployment Procedure

1. **Install dependencies**:
   ```bash
   npm ci --omit=dev
   ```
2. **Configure environment** (copy `.env.example` -> `.env`, never commit `.env`):
   ```bash
   cp .env.example .env
   ```
   Set mandatory production values:
   - `NODE_ENV=production`
   - `PORT=3000`
   - `SESSION_SECRET`: generate >= 32 bytes random hex (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`). Startup **fails fast** in `production` if missing or `< 16` chars.
   - `TRUST_PROXY=1` and `FORCE_HTTPS=1` behind TLS reverse proxy (`COOKIE_SECURE=1`).
   - `ALLOW_CSRF_TEST_BYPASS=0` (MUST be `0`).
   - `DATA_DIR=/var/lib/logistics-ops/data`
   - `DB_FILE=/var/lib/logistics-ops/data/app.db`
   - `BACKUP_DIR=/var/backups/logistics-ops`
3. **Database initialization & versioned migrations**:
   Migrations live under `src/db/migrations/` (`001_initial.sql`, `002_srs_compliance.sql`, ...) and are tracked in `schema_migrations`.
   On startup (or via seed/init script), `initSchema(db)` applies pending migrations sequentially and runs `PRAGMA foreign_key_check`.
   - For UAT demo data: `npm run seed && npm run seed:ops`
   - For clean production bootstrap: start the app once so `schema_migrations` applies, then provision initial `ADM` account with `must_change_password = 1`. On first login at `/auth/login`, `/auth/change-password` is enforced before accessing `/app/*`.
4. **Start & Verify `/health`** (do not run the Vite demo in production):
   To enable the optional React order screen at `/ops-ui`, build it before startup:
   `npm --prefix frontend ci && npm run frontend:build`.
   The root and `/app` still use Express/EJS; run `npm run start:legacy` to disable the optional React screen.
   Run `npm run ai:py` as a separate local service if AI is needed.
   ```bash
   npm start
   # Or explicitly with Node env-file flag:
   node --env-file=.env --experimental-sqlite src/server.js
   ```
   Verify health check returns HTTP `200`:
   ```bash
   curl -fsS http://127.0.0.1:3000/health
   # Expected: {"ok":true,"db":"up","version":"002_srs_compliance.sql","timestamp":"...","request_id":"..."}
   ```

---

## 3. Reverse Proxy & HTTPS Termination

Example Nginx server block:
```nginx
server {
  listen 443 ssl http2;
  server_name ops.example.vn;

  client_max_body_size 6m; # Evidence upload limit is 5 MB

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Request-Id $request_id;
  }
}
```
- `GET /health` is exempt from `FORCE_HTTPS` redirect so local load-balancer HTTP probes continue returning `200` (or `503` if SQLite is unreachable).

---

## 4. Daily Backup & Recovery (`NFR-09`, `RPO <= 24h`, `RTO <= 8h`)

### 4.1 Automated Daily Backup
`scripts/backup.js` executes an online SQLite snapshot via `VACUUM INTO` (safe under `WAL` mode while the app is live), copies `data/uploads/`, and writes `manifest.json` with SHA-256 digests:
```bash
node --experimental-sqlite scripts/backup.js --out /var/backups/logistics-ops/backup-$(date -u +%Y%m%dT%H%M%SZ)
```
Schedule daily (e.g., `02:00 UTC` cron / Task Scheduler) to satisfy **`RPO <= 24 hours`**.

### 4.2 Pre-Release / Periodic Isolated Recovery Drill
Run the isolated recovery test (executes entirely in `%TEMP%` without touching live `data/`):
```bash
node --experimental-sqlite scripts/test-recovery.js
```
Verifies backup, restore, SHA-256 checksums, `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, `RPO <= 24h`, `RTO <= 8h`, and reconciles `>= 1` order per service type (`TRANSPORT`, `RENTAL`, `WAREHOUSE`) plus documents, payments, and evidence files.

### 4.3 Production Restore Procedure (`RTO <= 8h`)
1. Stop the Node.js application process so no active writes occur during file swap.
2. Verify and restore from the target backup directory:
   ```bash
   node --experimental-sqlite scripts/restore.js \
     --backup /var/backups/logistics-ops/backup-YYYYMMDDTHHMMSSZ \
     --force
   ```
   (`restore.js` verifies SHA-256 of `app.db` and every file in `uploads/`, runs `PRAGMA integrity_check` and `PRAGMA foreign_key_check`, clears stale `-wal`/`-shm`, and re-verifies post-restore checksums.)
3. Start the application and verify `GET /health` returns HTTP `200` and `db: "up"`.

---

## 5. Log Triage & Correlation (`NFR-08`)

- Every HTTP response includes header `X-Request-Id`.
- Structured JSON request logs print `{ ts, reqId, method, path, status, ms, userId }` (passwords, lookup tokens, and session cookies are never logged).
- Error pages (`4xx`/`5xx`) display `[ERR-<request-id>]` to the user. Filter server logs by that exact `reqId` to inspect the matching stack trace (`console.error('[ERR-...]')`) or warning.

---

## 6. Release Tagging & Rollback Plan (`NFR-11`)

1. **Tagging**: Tag every UAT/production release commit (`git tag -a v1.x.y -m "Release v1.x.y"`).
2. **Pre-Upgrade Snapshot**: Always take a verified backup (`scripts/backup.js`) before deploying a new release or running a new migration.
3. **Rollback Steps**:
   1. Stop the running Node.js service.
   2. Check out the previous known-good release tag (`git checkout v1.x.y`) and run `npm ci --omit=dev`.
   3. If the aborted release applied a new schema migration, restore the pre-upgrade database + uploads snapshot using `scripts/restore.js --backup <pre-upgrade-dir> --force`.
   4. Restart the service and confirm `GET /health` returns `200` with expected `version`.
