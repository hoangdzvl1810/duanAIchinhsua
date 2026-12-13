'use strict';
/**
 * Khoi dong server.
 * Uu tien phuc vu giao dien React SPA da build trong frontend/dist tren cong 3000
 * de du chay bang `node src/server.js` van hien thi dung giao dien React moi,
 * trong khi `src/app.js` van giu nguyen cho cac bo kiem thu backend.
 */

const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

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
const frontendDist = path.join(__dirname, '..', 'frontend', 'dist');
const frontendIndex = path.join(frontendDist, 'index.html');

const db = dbmod.getDb();
const legacyApp = createApp({ db });

const forceLegacyUi = process.argv.includes('--legacy-ejs') || process.env.LEGACY_EJS_UI === '1';
const serveReact = !forceLegacyUi && fs.existsSync(frontendIndex);
let rootApp = legacyApp;
if (serveReact) {
  const spaServer = express();
  spaServer.use(express.static(frontendDist, { index: false }));
  spaServer.get('/health', (req, res, next) => legacyApp(req, res, next));
  spaServer.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return legacyApp(req, res, next);
    return res.sendFile(frontendIndex);
  });
  spaServer.use(legacyApp);
  rootApp = spaServer;
}

const server = rootApp.listen(PORT, () => {
  console.log(`Logistics Ops (${serveReact ? 'React' : 'EJS'} UI) đang chạy tại http://localhost:${PORT}`);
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
