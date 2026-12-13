'use strict';
/** Dang nhap / doi mat khau / dang xuat (ADM-01, NFR-02). */

const express = require('express');
const auth = require('../lib/auth');
const { tx } = require('../db');
const { E } = require('../lib/errors');

module.exports = function authRoutes(db) {
  const router = express.Router();

  router.get('/login', (req, res) => {
    if (req.user) {
      if (req.user.must_change_password) return res.redirect('/auth/change-password');
      return res.redirect('/app');
    }
    res.render('auth/login', { title: 'Đăng nhập', error: null, username: '', next: req.query.next || '' });
  });

  router.post('/login', (req, res, next) => {
    const json = req.accepts('json') && !req.accepts('html');
    try {
      const user = auth.login(db, req.body.username, req.body.password);
      const nextUrl = safeNext(req.body.next);
      return req.session.regenerate((regenErr) => {
        if (regenErr) return next(regenErr);
        req.session.userId = user.id;
        req.session.sessionVersion = user.session_version ?? 1;
        req.session.lastActivityAt = new Date().toISOString();
        req.session.csrf = null;
        if (json) return res.json({ ok: true, mustChangePassword: !!user.must_change_password });
        if (user.must_change_password) {
          const qs = nextUrl ? `?next=${encodeURIComponent(nextUrl)}` : '';
          return res.redirect(`/auth/change-password${qs}`);
        }
        return res.redirect(nextUrl || '/app');
      });
    } catch (err) {
      if (!json && (err.status === 400 || err.status === 429)) {
        return res.status(err.status).render('auth/login', {
          title: 'Đăng nhập',
          error: err.message,
          username: req.body.username || '',
          next: req.body.next || '',
        });
      }
      return next(err);
    }
  });

  router.get('/change-password', (req, res) => {
    if (!req.user) {
      return res.redirect('/auth/login?next=%2Fauth%2Fchange-password');
    }
    res.render('auth/change-password', {
      title: 'Đổi mật khẩu',
      error: null,
      forced: !!req.user.must_change_password,
      next: safeNext(req.query.next) || '',
    });
  });

  router.post('/change-password', (req, res, next) => {
    if (!req.user) {
      if (req.accepts('html')) return res.redirect('/auth/login?next=%2Fauth%2Fchange-password');
      return next(E.UNAUTHENTICATED());
    }
    const nextUrl = safeNext(req.body.next) || '';
    try {
      const newPassword = String(req.body.new_password || '');
      const confirmPassword = String(req.body.confirm_password || '');
      if (newPassword !== confirmPassword) {
        throw E.VALIDATION('Xác nhận mật khẩu mới không khớp', 'confirm_password');
      }

      const updated = tx(db, () => {
        const u = auth.changePassword(db, req.user.id, {
          currentPassword: req.body.current_password,
          newPassword,
        });
        try {
          db.prepare(
            "DELETE FROM sessions WHERE (user_id = ? OR CAST(json_extract(sess, '$.userId') AS INTEGER) = ?) AND sid <> ?"
          ).run(req.user.id, req.user.id, req.sessionID || '');
        } catch { /* ignore */ }
        return u;
      });

      req.session.sessionVersion = updated.session_version;
      req.session.lastActivityAt = new Date().toISOString();
      req.session.csrf = null;
      req.session.flash = req.session.flash || [];
      req.session.flash.push({ type: 'success', message: 'Đã đổi mật khẩu thành công' });
      return res.redirect(nextUrl || '/app');
    } catch (err) {
      if (err.status === 400 && req.accepts('html')) {
        return res.status(400).render('auth/change-password', {
          title: 'Đổi mật khẩu',
          error: err.message,
          forced: !!req.user.must_change_password,
          next: nextUrl,
        });
      }
      return next(err);
    }
  });

  router.post('/logout', (req, res) => {
    req.session.destroy(() => {
      res.clearCookie('perch.sid');
      res.redirect('/');
    });
  });

  return router;
};

/** Chi cho redirect noi bo. */
function safeNext(v) {
  const s = String(v || '');
  if (!s.startsWith('/') || s.startsWith('//')) return null;
  return s;
}
