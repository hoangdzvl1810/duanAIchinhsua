'use strict';
const fs = require('node:fs');
const path = require('node:path');

function loadDotEnvIfPresent() {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnvIfPresent();

const { createApp } = require('./app');
const dbmod = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const db = dbmod.getDb();
const forceLegacyUi = process.argv.includes('--legacy-ejs') || process.env.LEGACY_EJS_UI === '1';
const legacyApp = createApp({ db, serveOpsUi: !forceLegacyUi });
const rootApp = legacyApp;

const server = rootApp.listen(PORT, () => {
  console.log(`Logistics Ops đang chạy tại http://localhost:${PORT}`);
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  const forceTimer = setTimeout(() => process.exit(1), 5000);
  if (typeof forceTimer.unref === 'function') forceTimer.unref();

  server.close(() => {
    try { if (typeof legacyApp.close === 'function') legacyApp.close(); } catch { /* ignore */ }
    try { dbmod.close(); } catch { /* ignore */ }
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = { app: rootApp, server };
