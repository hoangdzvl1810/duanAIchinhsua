'use strict';
/**
 * Xu ly loi tap trung.
 * NFR-08: gan ma lan xu ly [ERR-<req.id>] cho ca loi 4xx va 5xx.
 * NFR-10: loi he thong khong hien thi stack trace/secret cho nguoi dung.
 * NFR-12: thong bao loi duoc escape khi render (EJS <%= %>).
 */

const crypto = require('node:crypto');
const { AppError } = require('../lib/errors');

function notFound(req, res, next) {
  const err = new AppError('NOT_FOUND', 'Không tìm thấy trang', { status: 404 });
  next(err);
}

function errorHandler(err, req, res, next) {
  const isApp = err instanceof AppError;
  const status = isApp ? err.status : 500;
  const rawId = req.id || crypto.randomBytes(6).toString('hex').toUpperCase();
  const errRef = `ERR-${rawId}`;
  err.ref = errRef;

  if (!isApp || status >= 500) {
    console.error(`[${errRef}] ${req.method} ${req.path}`, err && err.stack ? err.stack : err);
  } else {
    console.warn(`[${errRef}] ${status} ${err.code || 'APP_ERROR'} ${req.method} ${req.path}`);
  }

  if (req.accepts('json') && !req.accepts('html')) {
    return res.status(status).json({
      ok: false,
      error: {
        code: isApp ? err.code : 'INTERNAL',
        message: isApp ? err.message : 'Lỗi hệ thống. Vui lòng thử lại.',
        field: isApp ? err.field : null,
        details: isApp ? err.details : null,
        ref: errRef,
        request_id: rawId,
      },
    });
  }

  // Voi form HTML: quay lai trang truoc va hien loi
  if (status < 500 && req.method === 'POST' && req.session) {
    req.session.flash = req.session.flash || [];
    req.session.flash.push({
      type: 'error',
      message: err.message,
      field: err.field || null,
      details: err.details || null,
      ref: errRef,
    });
    const back = req.get('referer') || '/app';
    return res.redirect(back);
  }

  return res.status(status).render('error', {
    title: 'Lỗi',
    status,
    message: isApp ? err.message : 'Lỗi hệ thống. Vui lòng thử lại.',
    code: isApp ? err.code : 'INTERNAL',
    ref: errRef,
  });
}

module.exports = { notFound, errorHandler };
