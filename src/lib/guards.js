'use strict';
/**
 * Chong gui lap va canh tranh (NFR-05).
 * - idempotency: cung scope+key tra ve cung ket qua, khong tao ban ghi thu hai.
 * - rate limit: dem theo bucket + cua so thoi gian (NFR-03, NFR-12).
 */

const { nowIso } = require('./time');
const { E } = require('./errors');

/**
 * Chay fn mot lan cho moi cap (scope, key). Ket qua duoc luu lai.
 * Phai goi ben trong transaction de dam bao nguyen tu.
 */
function once(db, scope, key, fn) {
  if (!key) return fn();
  const existing = db.prepare('SELECT result_json FROM idempotency_keys WHERE scope = ? AND key = ?')
    .get(scope, key);
  if (existing) {
    return { ...JSON.parse(existing.result_json), replayed: true };
  }
  const result = fn();
  db.prepare('INSERT INTO idempotency_keys (scope, key, result_json, created_at) VALUES (?, ?, ?, ?)')
    .run(scope, key, JSON.stringify(result), nowIso());
  return { ...result, replayed: false };
}

/**
 * Dem va gioi han. Cua so co dinh tinh bang phut.
 * @returns {{allowed:boolean, count:number, retryAfterSec:number}}
 */
function hit(db, bucket, limit, windowMinutes) {
  const windowMs = windowMinutes * 60000;
  const nowMs = Date.now();
  const windowStartMs = Math.floor(nowMs / windowMs) * windowMs;
  const windowStart = new Date(windowStartMs).toISOString();

  db.prepare(`
    INSERT INTO rate_limits (bucket, window_start, count) VALUES (?, ?, 1)
    ON CONFLICT(bucket, window_start) DO UPDATE SET count = count + 1
  `).run(bucket, windowStart);

  const row = db.prepare('SELECT count FROM rate_limits WHERE bucket = ? AND window_start = ?')
    .get(bucket, windowStart);
  const retryAfterSec = Math.ceil((windowStartMs + windowMs - nowMs) / 1000);
  return { allowed: row.count <= limit, count: row.count, retryAfterSec };
}

/** Nem loi neu vuot gioi han. */
function enforce(db, bucket, limit, windowMinutes, message) {
  const r = hit(db, bucket, limit, windowMinutes);
  if (!r.allowed) {
    const err = E.RATE_LIMIT(message || `Quá giới hạn. Vui lòng thử lại sau ${r.retryAfterSec} giây.`);
    err.details = { retryAfterSec: r.retryAfterSec };
    throw err;
  }
  return r;
}

/**
 * P1-4: chi DOC bo dem, KHONG tang (NFR-03 chi tinh lan THAT BAI).
 * Dung de kiem han muc truoc khi xu ly, roi moi goi hit() khi that bai.
 * @returns {{allowed:boolean, count:number, retryAfterSec:number}}
 */
function peek(db, bucket, limit, windowMinutes) {
  const windowMs = windowMinutes * 60000;
  const nowMs = Date.now();
  const windowStartMs = Math.floor(nowMs / windowMs) * windowMs;
  const windowStart = new Date(windowStartMs).toISOString();

  const row = db.prepare('SELECT count FROM rate_limits WHERE bucket = ? AND window_start = ?')
    .get(bucket, windowStart);
  const count = row ? row.count : 0;
  const retryAfterSec = Math.ceil((windowStartMs + windowMs - nowMs) / 1000);
  return { allowed: count < limit, count, retryAfterSec };
}

/** Don dep cua so cu (goi dinh ky). */
function prune(db, olderThanMinutes = 1440) {
  const cutoff = new Date(Date.now() - olderThanMinutes * 60000).toISOString();
  db.prepare('DELETE FROM rate_limits WHERE window_start < ?').run(cutoff);
  db.prepare('DELETE FROM idempotency_keys WHERE created_at < ?').run(cutoff);
}

module.exports = { once, hit, enforce, peek, prune };
