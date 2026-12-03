'use strict';
/**
 * Xac thuc va phien (ADM-01, ADM-02, NFR-02).
 * - Mat khau luu bang bcrypt (bam mat khau phu hop).
 * - Khoa tai khoan / thu hoi vai tro / dat lai mat khau co hieu luc ngay:
 *   moi request doc lai user + session_version tu DB va xoa phien trong bang sessions.
 * - Sau 5 lan sai trong 15 phut: chan 15 phut.
 * - Het 30 phut khong hoat dong: yeu cau dang nhap lai.
 */

const bcrypt = require('bcryptjs');
const { nowIso, addMinutes } = require('./time');
const { E } = require('./errors');
const audit = require('./audit');

const MAX_FAILED = 5;
const FAIL_WINDOW_MIN = 15;
const LOCK_MIN = 15;
const IDLE_TIMEOUT_MIN = 30;
const BCRYPT_ROUNDS = 10;

function hashPassword(plain) {
  return bcrypt.hashSync(plain, BCRYPT_ROUNDS);
}

function verifyPassword(plain, hash) {
  return bcrypt.compareSync(plain, hash);
}

function loadUserWithRoles(db, userId) {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!u) return null;
  const roles = db.prepare('SELECT role_code FROM user_roles WHERE user_id = ? ORDER BY role_code')
    .all(userId).map((r) => r.role_code);
  return {
    id: u.id,
    username: u.username,
    display_name: u.display_name,
    status: u.status,
    must_change_password: !!u.must_change_password,
    session_version: u.session_version ?? 1,
    roles,
  };
}

/**
 * Vo hieu hoa ngay tat ca phien dang nhap cua user (NFR-02):
 * 1. Tang users.session_version
 * 2. Xoa cac ban ghi cua user trong bang sessions
 */
function invalidateUserSessions(db, userId) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return;
  db.prepare('UPDATE users SET session_version = COALESCE(session_version, 1) + 1 WHERE id = ?').run(uid);
  try {
    db.prepare(
      "DELETE FROM sessions WHERE user_id = ? OR CAST(json_extract(sess, '$.userId') AS INTEGER) = ?"
    ).run(uid, uid);
  } catch {
    // Bang sessions co the chua ton tai neu goi trong context DB toi thieu
  }
}

/**
 * Dang nhap. Nem AppError voi thong bao CHUNG (khong chi ra tai khoan co ton tai).
 */
function login(db, username, password) {
  const generic = () => E.VALIDATION('Tên đăng nhập hoặc mật khẩu không đúng', 'username');
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || '').trim());
  if (!u) throw generic();

  const now = nowIso();

  // Dang bi chan tam
  if (u.locked_until && new Date(u.locked_until).getTime() > Date.now()) {
    throw E.RATE_LIMIT('Tài khoản tạm bị chặn đăng nhập. Vui lòng thử lại sau hoặc liên hệ quản trị.');
  }

  if (u.status !== 'ACTIVE') throw generic();

  if (!verifyPassword(password || '', u.password_hash)) {
    let count = u.failed_logins || 0;
    let windowStart = u.failed_window_start;
    const windowExpired = !windowStart
      || (Date.now() - new Date(windowStart).getTime()) > FAIL_WINDOW_MIN * 60000;
    if (windowExpired) { count = 0; windowStart = now; }
    count += 1;

    if (count >= MAX_FAILED) {
      db.prepare('UPDATE users SET failed_logins = ?, failed_window_start = ?, locked_until = ? WHERE id = ?')
        .run(count, windowStart, addMinutes(now, LOCK_MIN), u.id);
      throw E.RATE_LIMIT('Tài khoản tạm bị chặn đăng nhập 15 phút do sai quá 5 lần.');
    }
    db.prepare('UPDATE users SET failed_logins = ?, failed_window_start = ? WHERE id = ?')
      .run(count, windowStart, u.id);
    throw generic();
  }

  // Thanh cong: reset bo dem
  db.prepare(`UPDATE users SET failed_logins = 0, failed_window_start = NULL,
              locked_until = NULL, last_login_at = ? WHERE id = ?`).run(now, u.id);

  return loadUserWithRoles(db, u.id);
}

/**
 * Doi mat khau cho tai khoan dang dang nhap (NFR-02).
 * Go co must_change_password, tang session_version va ghi audit (khong luu mat khau).
 */
function changePassword(db, userId, { currentPassword, newPassword }) {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(userId));
  if (!u) throw E.NOT_FOUND('tài khoản');
  if (u.status !== 'ACTIVE') throw E.FORBIDDEN('Tài khoản đang bị khóa');

  const cur = String(currentPassword || '');
  if (!cur || !verifyPassword(cur, u.password_hash)) {
    throw E.VALIDATION('Mật khẩu hiện tại không đúng', 'current_password');
  }

  const next = String(newPassword || '');
  if (next.length < 8 || next.length > 128) {
    throw E.VALIDATION('Mật khẩu mới phải từ 8 đến 128 ký tự', 'new_password');
  }
  if (next === cur) {
    throw E.VALIDATION('Mật khẩu mới phải khác mật khẩu hiện tại', 'new_password');
  }

  db.prepare(`
    UPDATE users
    SET password_hash = ?,
        must_change_password = 0,
        session_version = COALESCE(session_version, 1) + 1
    WHERE id = ?
  `).run(hashPassword(next), u.id);

  audit.record(db, {
    entityType: 'user',
    entityId: u.id,
    action: 'CHANGE_PASSWORD',
    actor: { id: u.id, display_name: u.display_name },
    before: { must_change: !!u.must_change_password },
    after: { must_change: false },
  });

  return loadUserWithRoles(db, u.id);
}

/** Kiem tra phien con hieu luc: user ACTIVE, khong idle qua 30 phut, khop session_version. */
function validateSession(db, session) {
  if (!session || !session.userId) return null;
  const last = session.lastActivityAt ? new Date(session.lastActivityAt).getTime() : 0;
  if (!last || Date.now() - last > IDLE_TIMEOUT_MIN * 60000) return null;
  const user = loadUserWithRoles(db, session.userId);
  if (!user || user.status !== 'ACTIVE') return null;
  if ((session.sessionVersion ?? 1) !== (user.session_version ?? 1)) return null;
  return user;
}

function touchSession(session) {
  session.lastActivityAt = nowIso();
}

module.exports = {
  hashPassword,
  verifyPassword,
  login,
  changePassword,
  loadUserWithRoles,
  invalidateUserSessions,
  validateSession,
  touchSession,
  MAX_FAILED,
  FAIL_WINDOW_MIN,
  LOCK_MIN,
  IDLE_TIMEOUT_MIN,
};
