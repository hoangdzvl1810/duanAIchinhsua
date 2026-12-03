'use strict';
/**
 * AI Observability & Feature Flags (AI-NFR-01, AI-NFR-04, AI-NFR-07).
 * - Quan ly kill switch theo env va ghi nhan ai_runs / ai_feedback vao SQLite.
 * - Logic goi LLM & suy luan chay hoan toan ben Python (ai_service/gateway.py).
 */

const { nowIso } = require('../lib/time');

function isEnabled(feature = null) {
  if (process.env.AI_ENABLED === '0') return false;
  if (feature === 'sri' && process.env.AI_SRI_ENABLED === '0') return false;
  if (feature === 'oka' && process.env.AI_OKA_ENABLED === '0') return false;
  if (feature === 'waa' && process.env.AI_WAA_ENABLED === '0') return false;
  return true;
}

function getConfig() {
  const url = String(process.env.AI_GATEWAY_URL || '').trim().replace(/\/+$/, '');
  const model = String(process.env.AI_MODEL || 'gpt-4o-mini').trim();
  return {
    url,
    model,
    configured: Boolean(url),
  };
}

/** Giam thieu du lieu ca nhan/nhay cam truoc khi luu log (AI-NFR-01). */
function maskSensitiveForLog(text) {
  if (!text) return '';
  return String(text)
    .replace(/\b(\+?\d{2,4})[\s.-]?(\d{3,4})[\s.-]?(\d{3,4})\b/g, '$1***$3')
    .replace(/[a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '***@$1')
    .slice(0, 500);
}

function recordRun(db, entry) {
  if (!db) return null;
  const info = db.prepare(`
    INSERT INTO ai_runs
      (use_case, model_version, prompt_version, index_version, provider_mode,
       actor_id, actor_roles, input_ref, output_json, latency_ms, status, error_code, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    entry.useCase,
    entry.modelVersion || 'python-service',
    entry.promptVersion || 'v1.0',
    entry.indexVersion || null,
    entry.providerMode || 'OFFLINE_FALLBACK',
    entry.actor ? entry.actor.id : null,
    entry.actor && Array.isArray(entry.actor.roles) ? entry.actor.roles.join(',') : 'GUEST',
    entry.inputRef ? maskSensitiveForLog(entry.inputRef) : null,
    entry.output ? JSON.stringify(entry.output) : null,
    Math.max(0, Math.round(Number(entry.latencyMs) || 0)),
    entry.status || 'OK',
    entry.errorCode || null,
    nowIso()
  );
  return Number(info.lastInsertRowid);
}

function recordFeedback(db, entry) {
  const run = db.prepare('SELECT id, use_case FROM ai_runs WHERE id = ?').get(Number(entry.runId));
  if (!run) return null;
  const info = db.prepare(`
    INSERT INTO ai_feedback
      (run_id, use_case, decision, corrected_json, note, actor_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    run.id,
    run.use_case,
    entry.decision,
    entry.corrected ? JSON.stringify(entry.corrected) : null,
    entry.note ? String(entry.note).trim().slice(0, 1000) : null,
    entry.actor ? entry.actor.id : null,
    nowIso()
  );
  return Number(info.lastInsertRowid);
}

module.exports = {
  isEnabled,
  getConfig,
  maskSensitiveForLog,
  recordRun,
  recordFeedback,
};
