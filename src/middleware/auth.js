'use strict';
/**
 * Middleware xac thuc va phan quyen.
 * NFR-01: moi API noi bo yeu cau dang nhap va dung quyen; kiem tra ca khi
 * truy cap truc tiep bang ma doi tuong. Kiem tra o BACKEND, khong chi an nut.
 * NFR-02: tai khoan co must_change_password = 1 bi chan khoi /app/* cho den khi doi mat khau.
 */

const auth = require('../lib/auth');
const { can, canAny, permissionsOf } = require('../lib/rbac');
const { E } = require('../lib/errors');

function attachUser(db) {
  return (req, res, next) => {
    const user = auth.validateSession(db, req.session);
    if (user) {
      auth.touchSession(req.session);
      req.user = user;
      res.locals.permissions = permissionsOf(user);
    } else {
      req.user = null;
      res.locals.permissions = [];
      if (req.session) {
        req.session.userId = null;
        req.session.sessionVersion = null;
      }
    }
    next();
  };
}

function requireAuth(req, res, next) {
  if (!req.user) {
    if (req.accepts('html')) {
      const back = encodeURIComponent(req.originalUrl);
      return res.redirect(`/auth/login?next=${back}`);
    }
    return next(E.UNAUTHENTICATED());
  }
  if (req.user.must_change_password) {
    if (req.accepts('html')) {
      return res.redirect('/auth/change-password');
    }
    return next(E.FORBIDDEN('Tài khoản bắt buộc đổi mật khẩu trước khi sử dụng hệ thống'));
  }
  next();
}

/** Yeu cau mot quyen cu the. */
function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) return next(E.UNAUTHENTICATED());
    if (!can(req.user, permission)) {
      return next(E.FORBIDDEN(`Vai trò hiện tại không có quyền "${permission}"`));
    }
    next();
  };
}

/** Yeu cau it nhat mot trong cac quyen. */
function requireAnyPermission(permissions) {
  return (req, res, next) => {
    if (!req.user) return next(E.UNAUTHENTICATED());
    if (!canAny(req.user, permissions)) {
      return next(E.FORBIDDEN('Vai trò hiện tại không có quyền truy cập phân hệ này'));
    }
    next();
  };
}

module.exports = { attachUser, requireAuth, requirePermission, requireAnyPermission };
