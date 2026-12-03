'use strict';
/**
 * CSRF: token theo phien, kiem tra moi POST/PUT/PATCH/DELETE.
 * NFR-12: noi dung nguoi dung nhap khong duoc thuc thi dang script/HTML.
 *
 * P1-5: KHONG con backdoor theo NODE_ENV. Chi bo qua khi script test tu bat
 * bien moi truong ALLOW_CSRF_TEST_BYPASS=1 (mac dinh TAT, ke ca UAT/demo).
 *
 * P0-1: express.urlencoded bo qua multipart/form-data, nen 2 route upload
 * (routes/evidence.js) phai de multer parse body TRUOC roi moi goi
 * verifyCsrfAfterParse - form HTML khong gui duoc header x-csrf-token.
 */

const crypto = require('node:crypto');
const { E } = require('../lib/errors');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** P1-5: chi bo qua khi script test tu bat co mot cach tuong minh. */
function testBypassRequested(req) {
  return process.env.ALLOW_CSRF_TEST_BYPASS === '1' && req.get('x-test-bypass-csrf') === '1';
}

function csrfToken(req, res, next) {
  if (!req.session) return next();
  if (!req.session.csrf) {
    req.session.csrf = crypto.randomBytes(32).toString('hex');
  }
  res.locals.csrfToken = req.session.csrf;
  next();
}

/** Doc token da gui (body._csrf hoac header x-csrf-token) va doi chieu phien. */
function checkToken(req) {
  const sent = req.body && (req.body._csrf || req.get('x-csrf-token'));
  if (!sent || !req.session || sent !== req.session.csrf) {
    throw E.FORBIDDEN('Phiên làm việc không hợp lệ hoặc đã hết hạn. Vui lòng tải lại trang');
  }
}

function verifyCsrf(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  if (testBypassRequested(req)) return next();
  try {
    checkToken(req);
  } catch (err) {
    return next(err);
  }
  return next();
}

/**
 * P0-1: dung cho route upload multipart.
 * PHAI goi SAU middleware parse multipart (multer) thi req.body moi co _csrf.
 */
function verifyCsrfAfterParse(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  if (testBypassRequested(req)) return next();
  try {
    checkToken(req);
  } catch (err) {
    return next(err);
  }
  return next();
}

module.exports = { csrfToken, verifyCsrf, verifyCsrfAfterParse };
