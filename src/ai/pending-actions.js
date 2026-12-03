'use strict';
/**
 * Stage 2 Agent Contract: Pending Actions (A1 Human-in-the-Loop) & Runtime Kill Switch.
 * - Moi hanh dong ghi nhay cam cua Agent tao pending_action voi preview truoc/sau,
 *   nguoi phe duyet (approver_role), thoi han (expires_at) va idempotency_key.
 * - Backend kiem tra lai quyen, trang thai va han truoc khi xac nhan.
 * - Kill switch cho phep tat/bat tung tinh nang AI ngay lap tuc ma khong dung he thong loi.
 */

const { nowIso, addMinutes } = require('../lib/time');
const { E } = require('../lib/errors');
const audit = require('../lib/audit');

function ensureTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_pending_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_code TEXT NOT NULL,
      run_id INTEGER,
      action_type TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      idempotency_key TEXT UNIQUE,
      before_json TEXT NOT NULL,
      after_json TEXT NOT NULL,
      approver_role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      expires_at TEXT NOT NULL,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      decided_by INTEGER,
      decided_at TEXT,
      decision_note TEXT
    );
    CREATE TABLE IF NOT EXISTS ai_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_by INTEGER,
      updated_at TEXT NOT NULL
    );
  `);
}

function isKillSwitchActive(db, feature = 'waa') {
  if (process.env.AI_ENABLED === '0') return true;
  if (feature && process.env[`AI_${String(feature).toUpperCase()}_ENABLED`] === '0') return true;
  if (!db) return false;
  ensureTables(db);
  const globalRow = db.prepare("SELECT value FROM ai_settings WHERE key = 'kill_switch:all'").get();
  if (globalRow && globalRow.value === '1') return true;
  if (feature) {
    const featRow = db.prepare('SELECT value FROM ai_settings WHERE key = ?').get(`kill_switch:${feature}`);
    if (featRow && featRow.value === '1') return true;
  }
  return false;
}

function setKillSwitch(db, { feature = 'waa', active, actor, reason = null }) {
  ensureTables(db);
  const key = `kill_switch:${feature}`;
  const val = active ? '1' : '0';
  const beforeRow = db.prepare('SELECT value FROM ai_settings WHERE key = ?').get(key);
  const now = nowIso();
  db.prepare(`
    INSERT INTO ai_settings (key, value, updated_by, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(key, val, actor ? actor.id : null, now);

  audit.record(db, {
    entityType: 'ai_settings',
    entityId: 0,
    action: active ? 'KILL_SWITCH_ON' : 'KILL_SWITCH_OFF',
    actor,
    before: { key, value: beforeRow ? beforeRow.value : '0' },
    after: { key, value: val },
    reason: reason || (active ? `Kích hoạt kill switch cho ${feature}` : `Tắt kill switch cho ${feature}`),
  });
  return { key, active: Boolean(active), updated_at: now };
}

function createPendingAction(db, {
  agentCode,
  runId = null,
  actionType,
  entityType,
  entityId = null,
  idempotencyKey = null,
  before = {},
  after = {},
  approverRole,
  expiresInMinutes = 60,
  actor = null,
}) {
  ensureTables(db);
  if (idempotencyKey) {
    const existing = db.prepare('SELECT * FROM ai_pending_actions WHERE idempotency_key = ?').get(idempotencyKey);
    if (existing) {
      return { ...existing, replayed: true };
    }
  }

  const now = nowIso();
  const expiresAt = addMinutes(now, expiresInMinutes);
  const info = db.prepare(`
    INSERT INTO ai_pending_actions
      (agent_code, run_id, action_type, entity_type, entity_id, idempotency_key,
       before_json, after_json, approver_role, status, expires_at, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)
  `).run(
    agentCode,
    runId,
    actionType,
    entityType,
    entityId,
    idempotencyKey,
    JSON.stringify(before || {}),
    JSON.stringify(after || {}),
    approverRole,
    expiresAt,
    actor ? actor.id : null,
    now,
  );

  const id = Number(info.lastInsertRowid);
  audit.record(db, {
    entityType: 'ai_pending_action',
    entityId: id,
    action: 'PENDING_ACTION_CREATED',
    actor,
    before: null,
    after: { agent_code: agentCode, action_type: actionType, approver_role: approverRole, status: 'PENDING', expires_at: expiresAt },
    reason: `Agent ${agentCode} đề xuất ${actionType} chờ ${approverRole} phê duyệt`,
  });

  return db.prepare('SELECT * FROM ai_pending_actions WHERE id = ?').get(id);
}

function decidePendingAction(db, { actionId, decision, note = null, actor }) {
  ensureTables(db);
  const row = db.prepare('SELECT * FROM ai_pending_actions WHERE id = ?').get(actionId);
  if (!row) throw E.NOT_FOUND('đề xuất Agent (pending_action)');

  const roles = actor && Array.isArray(actor.roles) ? actor.roles : [];
  if (!roles.includes(row.approver_role) && !roles.includes('MGR')) {
    throw E.FORBIDDEN(`Chỉ vai trò ${row.approver_role} hoặc MGR mới có quyền xác nhận đề xuất này`);
  }

  if (row.status !== 'PENDING') {
    throw E.INVALID_STATE(`Đề xuất đã được xử lý trước đó (${row.status})`);
  }

  const now = nowIso();
  if (row.expires_at <= now) {
    db.prepare("UPDATE ai_pending_actions SET status = 'EXPIRED', decided_at = ?, decision_note = ? WHERE id = ?")
      .run(now, 'Hết hạn phê duyệt', actionId);
    audit.record(db, {
      entityType: 'ai_pending_action',
      entityId: actionId,
      action: 'PENDING_ACTION_EXPIRED',
      actor,
      before: { status: 'PENDING' },
      after: { status: 'EXPIRED' },
      reason: 'Quá thời hạn phê duyệt',
    });
    throw E.INVALID_STATE('Đề xuất Agent đã hết hạn phê duyệt (EXPIRED)');
  }

  const nextStatus = decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';
  db.prepare(`
    UPDATE ai_pending_actions
    SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?
    WHERE id = ?
  `).run(nextStatus, actor ? actor.id : null, now, note, actionId);

  audit.record(db, {
    entityType: 'ai_pending_action',
    entityId: actionId,
    action: nextStatus === 'APPROVED' ? 'PENDING_ACTION_APPROVED' : 'PENDING_ACTION_REJECTED',
    actor,
    before: { status: 'PENDING' },
    after: { status: nextStatus, decision_note: note },
    reason: note || `Người dùng ${nextStatus} đề xuất ${row.agent_code}`,
  });

  return db.prepare('SELECT * FROM ai_pending_actions WHERE id = ?').get(actionId);
}

function listPendingActions(db, { status = null, limit = 50 } = {}) {
  ensureTables(db);
  if (status) {
    return db.prepare('SELECT * FROM ai_pending_actions WHERE status = ? ORDER BY id DESC LIMIT ?').all(status, limit);
  }
  return db.prepare('SELECT * FROM ai_pending_actions ORDER BY id DESC LIMIT ?').all(limit);
}

module.exports = {
  ensureTables,
  isKillSwitchActive,
  setKillSwitch,
  createPendingAction,
  decidePendingAction,
  listPendingActions,
};
