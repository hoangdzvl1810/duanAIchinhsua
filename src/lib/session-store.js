'use strict';
/**
 * SQLite-backed express-session store (NFR-02, NFR-04).
 * Luu phien vao bang `sessions(sid, user_id, sess, expires_at)` de
 * phuc hoi khi khoi dong lai va xoa ngay phien khi doi mat khau/khoa/thu hoi quyen.
 */

const session = require('express-session');

const Store = session.Store;

class SqliteSessionStore extends Store {
  constructor(options = {}) {
    super();
    if (!options.db) throw new Error('SqliteSessionStore requires db instance');
    this.db = options.db;
    this.ttlMs = options.ttlMs || 30 * 60 * 1000;
    this.pruneIntervalMs = options.pruneIntervalMs || 15 * 60 * 1000;

    this._ensureTable();
    this._stmtGet = this.db.prepare('SELECT sess, expires_at FROM sessions WHERE sid = ?');
    this._stmtSet = this.db.prepare(`
      INSERT INTO sessions (sid, user_id, sess, expires_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(sid) DO UPDATE SET
        user_id = excluded.user_id,
        sess = excluded.sess,
        expires_at = excluded.expires_at
    `);
    this._stmtTouch = this.db.prepare('UPDATE sessions SET user_id = ?, expires_at = ? WHERE sid = ?');
    this._stmtDestroy = this.db.prepare('DELETE FROM sessions WHERE sid = ?');
    this._stmtClear = this.db.prepare('DELETE FROM sessions');
    this._stmtLength = this.db.prepare('SELECT COUNT(*) AS c FROM sessions WHERE expires_at > ?');
    this._stmtPrune = this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?');

    this._timer = setInterval(() => {
      try { this.prune(); } catch { /* ignore when db closed */ }
    }, this.pruneIntervalMs);
    if (typeof this._timer.unref === 'function') {
      this._timer.unref();
    }
  }

  _ensureTable() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        sid        TEXT PRIMARY KEY,
        user_id    INTEGER,
        sess       TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
    `);
  }

  _expiresAt(sess) {
    if (sess && sess.cookie) {
      if (sess.cookie.expires) {
        const t = new Date(sess.cookie.expires).getTime();
        if (Number.isFinite(t)) return t;
      }
      if (typeof sess.cookie.maxAge === 'number' && Number.isFinite(sess.cookie.maxAge)) {
        return Date.now() + sess.cookie.maxAge;
      }
    }
    return Date.now() + this.ttlMs;
  }

  _userId(sess) {
    if (sess && sess.userId !== undefined && sess.userId !== null) {
      const id = Number(sess.userId);
      return Number.isInteger(id) && id > 0 ? id : null;
    }
    return null;
  }

  get(sid, cb) {
    try {
      const row = this._stmtGet.get(sid);
      if (!row) return cb(null, null);
      if (row.expires_at <= Date.now()) {
        this._stmtDestroy.run(sid);
        return cb(null, null);
      }
      const parsed = JSON.parse(row.sess);
      return cb(null, parsed);
    } catch (err) {
      return cb(err);
    }
  }

  set(sid, sess, cb) {
    try {
      const payload = JSON.stringify(sess);
      const userId = this._userId(sess);
      const expiresAt = this._expiresAt(sess);
      this._stmtSet.run(sid, userId, payload, expiresAt);
      if (cb) cb(null);
    } catch (err) {
      if (cb) cb(err);
    }
  }

  destroy(sid, cb) {
    try {
      this._stmtDestroy.run(sid);
      if (cb) cb(null);
    } catch (err) {
      if (cb) cb(err);
    }
  }

  touch(sid, sess, cb) {
    try {
      this._stmtTouch.run(this._userId(sess), this._expiresAt(sess), sid);
      if (cb) cb(null);
    } catch (err) {
      if (cb) cb(err);
    }
  }

  clear(cb) {
    try {
      this._stmtClear.run();
      if (cb) cb(null);
    } catch (err) {
      if (cb) cb(err);
    }
  }

  length(cb) {
    try {
      const row = this._stmtLength.get(Date.now());
      if (cb) cb(null, row ? row.c : 0);
    } catch (err) {
      if (cb) cb(err);
    }
  }

  prune() {
    this._stmtPrune.run(Date.now());
  }

  close() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }
}

module.exports = { SqliteSessionStore };
