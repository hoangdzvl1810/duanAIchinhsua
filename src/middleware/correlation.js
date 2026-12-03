'use strict';
/**
 * Request Correlation ID & structured access logging (NFR-08).
 * Khong ghi mat khau, token tra cuu, cookie hay body nhay cam vao log.
 */

const crypto = require('node:crypto');

const VALID_REQUEST_ID = /^[a-zA-Z0-9._-]{8,64}$/;

function correlationId(req, res, next) {
  const incoming = String(req.get('x-request-id') || '').trim();
  const id = VALID_REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
  req.id = id;
  res.locals.requestId = id;
  res.setHeader('X-Request-Id', id);

  const startedAt = Date.now();
  res.on('finish', () => {
    if (process.env.LOG_REQUESTS === '0') return;
    if (req.path && req.path.startsWith('/assets/')) return;
    console.info(JSON.stringify({
      ts: new Date().toISOString(),
      reqId: req.id,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      ms: Date.now() - startedAt,
      userId: req.user ? req.user.id : null,
    }));
  });

  next();
}

module.exports = { correlationId };
