'use strict';
/**
 * Isolated E2E child HTTP server entrypoint.
 * Boots logistics-ops against an isolated DATA_DIR / DB_FILE on 127.0.0.1:0.
 * Emits a single `READY {"port":<port>,"pid":<pid>}` line to stdout once listening.
 */

if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = 'test';
}
if (!process.env.SESSION_SECRET) {
  process.env.SESSION_SECRET = 'e2e-test-session-secret-32bytes-min';
}

const port = (process.env.PORT !== undefined && process.env.PORT !== '')
  ? Number(process.env.PORT)
  : 0;
const seedOps = process.env.SEED_OPS !== '0';

const dbmod = require('../../src/db');
const { createApp } = require('../../src/app');

let db;
const origLog = console.log;
const origInfo = console.info;

console.log = (...args) => console.error('[child-boot]', ...args);
console.info = (...args) => console.error('[child-boot]', ...args);

try {
  db = dbmod.getDb();
  dbmod.initSchema(db);

  const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (userCount === 0) {
    // seed.js executes on require and closes its own connection when users === 0
    require('../../scripts/seed');
  }

  if (seedOps) {
    const orderCount = db.prepare('SELECT COUNT(*) AS c FROM service_orders').get().c;
    if (orderCount === 0) {
      // seed-ops.js calls process.exit(0) if service_orders > 0, so guard strictly
      require('../../scripts/seed-ops');
    }
  }
} finally {
  console.log = origLog;
  console.info = origInfo;
}

const app = createApp({ db });
const server = app.listen(port, '127.0.0.1', () => {
  const addr = server.address();
  const actualPort = addr && typeof addr === 'object' ? addr.port : port;
  process.stdout.write(`READY ${JSON.stringify({ port: actualPort, pid: process.pid })}\n`);
});

server.on('error', (err) => {
  console.error('[child-error]', err);
  try { dbmod.close(); } catch { /* ignore */ }
  process.exit(1);
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;

  const forceTimer = setTimeout(() => {
    try { dbmod.close(); } catch { /* ignore */ }
    process.exit(0);
  }, 2000);
  forceTimer.unref();

  const finalize = () => {
    try {
      if (db) db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch { /* ignore */ }
    try {
      dbmod.close();
    } catch { /* ignore */ }
    clearTimeout(forceTimer);
    process.exit(0);
  };

  try {
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    server.close(finalize);
  } catch {
    finalize();
  }
}

process.on('message', (msg) => {
  if (msg === 'shutdown') shutdown();
});
process.stdin.resume();
process.stdin.on('end', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
