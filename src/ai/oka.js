'use strict';
/**
 * OKA-01 RBAC & Source Lookup (SQLite).
 * Logic RAG / BM25 / LLM synthesis chay hoan toan ben Python (ai_service/oka.py).
 * File nay chi cung cap truy van quyen tai lieu & mo doan nguon citation tai backend.
 */

const knowledge = require('./knowledge');

function userHasDocAccess(user, allowedRolesJson) {
  if (!user || !Array.isArray(user.roles) || user.roles.length === 0) return false;
  let allowed = [];
  try {
    allowed = JSON.parse(allowedRolesJson);
  } catch {
    allowed = [];
  }
  return user.roles.some((r) => allowed.includes(r));
}

/**
 * Lay chi tiet doan nguon khi nguoi dung bam mo citation.
 * Bat buoc kiem tra lai RBAC o backend (AI-NFR-05).
 */
function getChunkSource(db, chunkId, user) {
  knowledge.ensureIndexed(db);
  const row = db.prepare(`
    SELECT c.*, d.title AS doc_title, d.doc_type, d.effective_date, d.classification,
           d.allowed_roles_json, d.srs_refs, d.source_path
    FROM knowledge_chunks c
    JOIN knowledge_documents d ON d.id = c.doc_id
    WHERE c.id = ?
  `).get(Number(chunkId));

  if (!row) return { found: false, allowed: false, chunk: null };
  if (!userHasDocAccess(user, row.allowed_roles_json)) {
    return { found: true, allowed: false, chunk: null };
  }
  return { found: true, allowed: true, chunk: row };
}

function listAccessibleDocuments(db, user) {
  knowledge.ensureIndexed(db);
  const rows = db.prepare('SELECT * FROM knowledge_documents ORDER BY doc_code, version DESC').all();
  return rows.filter((d) => userHasDocAccess(user, d.allowed_roles_json));
}

module.exports = {
  userHasDocAccess,
  getChunkSource,
  listAccessibleDocuments,
};
