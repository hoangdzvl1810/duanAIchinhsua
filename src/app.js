'use strict';
/**
 * Khoi tao Express app. Tach khoi server.js de test co the import.
 */

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const session = require('express-session');

const dbmod = require('./db');
const { attachUser, requireAuth, requireAnyPermission } = require('./middleware/auth');
const { csrfToken, verifyCsrf } = require('./middleware/csrf');
const { correlationId } = require('./middleware/correlation');
const { errorHandler, notFound } = require('./middleware/errors');
const { SqliteSessionStore } = require('./lib/session-store');
const helpers = require('./lib/view-helpers');

function resolveSessionSecret() {
  const raw = process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === 'production') {
    if (!raw || raw.trim().length < 16) {
      throw new Error('SESSION_SECRET bắt buộc phải được cấu hình (>= 16 ký tự) khi NODE_ENV=production');
    }
    return raw;
  }
  return raw && raw.trim() ? raw : crypto.randomBytes(32).toString('hex');
}

function resolveTrustProxy() {
  const raw = process.env.TRUST_PROXY;
  if (raw === undefined || raw === '') {
    return process.env.NODE_ENV === 'production' ? 1 : false;
  }
  if (raw === 'true') return true;
  if (raw === 'false' || raw === '0') return false;
  const num = Number(raw);
  return Number.isInteger(num) && num >= 0 ? num : raw;
}

function createApp(options = {}) {
  const db = options.db || dbmod.getDb();
  dbmod.initSchema(db);
  try {
    require('./ai/knowledge').ensureIndexed(db);
  } catch { /* fallback if Business_Documents missing in minimal test */ }

  const sessionSecret = options.sessionSecret || resolveSessionSecret();
  const store = options.sessionStore || new SqliteSessionStore({ db });

  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.set('trust proxy', resolveTrustProxy());
  app.locals.helpers = helpers;
  app.locals.appName = 'Logistics Ops';
  app.locals.assetVer = '20261125a';
  app.locals.sessionStore = store;
  app.close = () => store.close();

  app.use(correlationId);

  app.get('/health', (req, res) => {
    try {
      db.prepare('SELECT 1 AS ok').get();
      let schemaVersion = null;
      try {
        const row = db.prepare('SELECT id FROM schema_migrations ORDER BY id DESC LIMIT 1').get();
        schemaVersion = row ? row.id : null;
      } catch { /* ignore */ }
      return res.status(200).json({
        ok: true,
        db: 'up',
        version: schemaVersion || '1.0.0',
        timestamp: new Date().toISOString(),
        request_id: req.id,
      });
    } catch {
      return res.status(503).json({
        ok: false,
        db: 'down',
        error: 'Database unavailable',
        timestamp: new Date().toISOString(),
        request_id: req.id,
      });
    }
  });

  const forceHttps = process.env.FORCE_HTTPS === '1'
    || (process.env.NODE_ENV === 'production' && process.env.FORCE_HTTPS !== '0');
  if (forceHttps) {
    app.use((req, res, next) => {
      if (req.secure) return next();
      const host = req.get('host');
      if (!host) return next();
      return res.redirect(301, `https://${host}${req.originalUrl}`);
    });
  }

  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(express.json({ limit: '2mb' }));

  // NFR-07: tep nghiep vu KHONG phuc vu bang static; moi lan tai deu qua
  // route co kiem tra quyen (xem routes/evidence.js).
  const uploadDir = path.join(dbmod.DATA_DIR, 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });

  app.use('/assets', express.static(path.join(__dirname, 'public'), { etag: true, maxAge: 0 }));

  app.use(session({
    name: 'perch.sid',
    secret: sessionSecret,
    store,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== '0',
      maxAge: 30 * 60 * 1000,
    },
  }));

  app.use(attachUser(db));
  app.use(csrfToken);

  // Flash don gian qua session
  app.use((req, res, next) => {
    req.flash = (type, message) => {
      req.session.flash = req.session.flash || [];
      req.session.flash.push({ type, message });
    };
    res.locals.flash = req.session.flash || [];
    delete req.session.flash;
    res.locals.currentUser = req.user || null;
    res.locals.currentPath = req.path;
    next();
  });

  // P0-1/NFR-07: route upload multipart tu parse body bang multer roi moi
  // kiem CSRF (express.urlencoded khong doc multipart). Vi vay route nay
  // duoc mount TRUOC verifyCsrf va tu goi verifyCsrfAfterParse.
  app.use('/app', requireAuth, require('./routes/evidence')(db));

  app.use(verifyCsrf);

  app.use('/', require('./routes/public')(db));
  app.use('/auth', require('./routes/auth')(db));
  app.use('/api/ops', require('./routes/ops-api')(db));
  if (options.serveOpsUi !== false) {
    const dist = path.join(__dirname, '..', 'frontend', 'dist');
    const indexFile = path.join(dist, 'index.html');
    if (fs.existsSync(indexFile)) {
      app.use('/ops-ui/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
      app.get(['/ops-ui', '/ops-ui/orders', '/ops-ui/orders/:id'], (_req, res) => {
        res.set('Cache-Control', 'no-cache').sendFile(indexFile);
      });
    }
  }

  // P0-2/P0-3: hanh dong tren don nam o goc '/app' (khop action cua view).
  app.use('/app', requireAuth, require('./routes/orders')(db));
  app.use('/app', requireAuth, require('./routes/dashboard')(db));
  app.use('/app', requireAuth, require('./routes/ai')(db));
  app.use('/app/sales', requireAuth,
    requireAnyPermission(['request.read', 'customer.read', 'quote.read', 'order.read', 'surcharge.request']),
    require('./routes/sales')(db));
  app.use('/app/dispatch', requireAuth,
    requireAnyPermission(['trip.read', 'rental.read', 'vehicle.read']),
    require('./routes/dispatch')(db));
  app.use('/app/warehouse', requireAuth, requireAnyPermission(['lot.read', 'whdoc.read']),
    require('./routes/warehouse')(db));
  app.use('/app/finance', requireAuth, requireAnyPermission(['payment.read', 'receivable.read']),
    require('./routes/finance')(db));
  app.use('/app/admin', requireAuth,
    requireAnyPermission(['user.manage', 'catalog.manage', 'audit.read', 'content.manage', 'dashboard.read', 'report.export']),
    require('./routes/admin')(db));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
