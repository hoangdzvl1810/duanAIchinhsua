'use strict';
/**
 * Knowledge Service Ingestion & Chunking (OKA-01).
 * - Parse YAML front-matter (doc_code, title, doc_type, version, status,
 *   effective_date, classification, allowed_roles, srs_refs).
 * - Tach chunk theo heading ## / ###, giu nguyen cau truc bang va khong tron
 *   noi dung giua hai phien ban hoac hai tai lieu khac nhau.
 * - Chi update DB khi content_hash thay doi hoac force = true.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const textLib = require('../lib/text');
const { nowIso } = require('../lib/time');

const DEFAULT_DOCS_DIR = path.join(__dirname, '..', '..', 'Business_Documents');

function resolveDocsDir(customDir) {
  return customDir || process.env.AI_BUSINESS_DOCS_DIR || DEFAULT_DOCS_DIR;
}

/** Parse YAML front-matter don gian (khong phu thuoc thu vien ngoai). */
function parseFrontMatter(raw) {
  const normalized = String(raw || '').replace(/\r\n/g, '\n');
  const m = normalized.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) {
    return { meta: {}, body: normalized };
  }
  const yamlText = m[1];
  const body = m[2];
  const meta = {};

  for (const line of yamlText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colon = trimmed.indexOf(':');
    if (colon === -1) continue;
    const key = trimmed.slice(0, colon).trim();
    let val = trimmed.slice(colon + 1).trim();

    if (val.startsWith('[') && val.endsWith(']')) {
      meta[key] = val
        .slice(1, -1)
        .split(',')
        .map((x) => x.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else {
      meta[key] = val.replace(/^["']|["']$/g, '');
    }
  }
  return { meta, body };
}

/**
 * Tach chunk giu cau truc heading & bang Markdown.
 * Moi section ## (hoac ### neu doan qua dai) thanh chunk doc lap.
 */
function chunkMarkdownBody(body, docTitle) {
  const lines = String(body || '').split('\n');
  const sections = [];
  let currentHeading = docTitle || 'Tổng quan';
  let currentRef = '0';
  let buffer = [];

  const flush = () => {
    const content = buffer.join('\n').trim();
    if (!content) return;
    sections.push({
      section_ref: currentRef,
      heading: currentHeading,
      content,
    });
    buffer = [];
  };

  let autoIdx = 1;
  for (const line of lines) {
    const hMatch = line.match(/^(#{2,3})\s+(.+)$/);
    if (hMatch) {
      flush();
      const rawHeading = hMatch[2].trim();
      const numMatch = rawHeading.match(/^(\d+(?:\.\d+)*)[.)\s-]+(.+)$/);
      if (numMatch) {
        currentRef = `Mục ${numMatch[1]}`;
        currentHeading = rawHeading;
      } else {
        currentRef = `Mục ${autoIdx}`;
        currentHeading = rawHeading;
        autoIdx += 1;
      }
      continue;
    }
    buffer.push(line);
  }
  flush();

  if (sections.length === 0 && body.trim()) {
    sections.push({
      section_ref: 'Mục 1',
      heading: docTitle || 'Nội dung chính',
      content: body.trim(),
    });
  }

  return sections.map((sec, idx) => ({
    ...sec,
    content_norm: textLib.deaccent(`${sec.heading}\n${sec.content}`),
    chunk_order: idx + 1,
  }));
}

function parseDocumentFile(filePath, docsDir) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const contentHash = crypto.createHash('sha256').update(raw).digest('hex');
  const { meta, body } = parseFrontMatter(raw);
  const relPath = path.relative(docsDir, filePath).replace(/\\/g, '/');

  const docCode = String(meta.doc_code || path.basename(filePath, '.md')).trim().toUpperCase();
  const title = String(meta.title || docCode).trim();
  const docType = ['POLICY', 'SOP', 'TEMPLATE', 'FAQ', 'OTHER'].includes(String(meta.doc_type || '').toUpperCase())
    ? String(meta.doc_type).toUpperCase()
    : 'OTHER';
  const version = String(meta.version || '1.0').trim();
  const status = ['ACTIVE', 'SUPERSEDED', 'DRAFT'].includes(String(meta.status || '').toUpperCase())
    ? String(meta.status).toUpperCase()
    : 'DRAFT';
  const effectiveDate = String(meta.effective_date || '2026-01-01').trim();
  const classification = String(meta.classification || 'INTERNAL').trim();
  const allowedRoles = Array.isArray(meta.allowed_roles) && meta.allowed_roles.length
    ? meta.allowed_roles.map((r) => String(r).trim().toUpperCase())
    : ['MGR', 'ADM'];
  const srsRefs = String(meta.srs_refs || '').trim();

  const chunks = chunkMarkdownBody(body, title);
  return {
    doc_code: docCode,
    title,
    doc_type: docType,
    version,
    status,
    effective_date: effectiveDate,
    classification,
    allowed_roles: allowedRoles,
    srs_refs: srsRefs,
    source_path: relPath,
    content_hash: contentHash,
    chunks,
  };
}

/**
 * Dong bo kho tai lieu Business_Documents/ vao bang knowledge_documents & knowledge_chunks.
 * Dam bao idempotent va an toan trong transaction.
 */
function syncKnowledgeBase(db, { docsDir = null, force = false } = {}) {
  const dir = resolveDocsDir(docsDir);
  if (!fs.existsSync(dir)) {
    return { synced: 0, skipped: 0, totalDocs: 0, indexVersion: 'empty-0' };
  }

  const files = fs.readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.md'))
    .sort()
    .map((f) => path.join(dir, f));

  const parsedDocs = files.map((fp) => parseDocumentFile(fp, dir));
  const now = nowIso();

  let synced = 0;
  let skipped = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    const existingRows = db.prepare('SELECT id, doc_code, version, content_hash FROM knowledge_documents').all();
    const existingMap = new Map(existingRows.map((r) => [`${r.doc_code}::${r.version}`, r]));
    const incomingKeys = new Set(parsedDocs.map((d) => `${d.doc_code}::${d.version}`));

    // Xoa tai lieu khong con tren disk
    for (const old of existingRows) {
      if (!incomingKeys.has(`${old.doc_code}::${old.version}`)) {
        db.prepare('DELETE FROM knowledge_documents WHERE id = ?').run(old.id);
      }
    }

    const insertDoc = db.prepare(`
      INSERT INTO knowledge_documents
        (doc_code, title, doc_type, version, status, effective_date, classification,
         allowed_roles_json, srs_refs, source_path, content_hash, indexed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateDoc = db.prepare(`
      UPDATE knowledge_documents
      SET title = ?, doc_type = ?, status = ?, effective_date = ?, classification = ?,
          allowed_roles_json = ?, srs_refs = ?, source_path = ?, content_hash = ?, indexed_at = ?
      WHERE id = ?
    `);
    const deleteChunks = db.prepare('DELETE FROM knowledge_chunks WHERE doc_id = ?');
    const insertChunk = db.prepare(`
      INSERT INTO knowledge_chunks
        (doc_id, doc_code, doc_version, doc_status, section_ref, heading, content, content_norm, chunk_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const doc of parsedDocs) {
      const key = `${doc.doc_code}::${doc.version}`;
      const prev = existingMap.get(key);
      if (prev && prev.content_hash === doc.content_hash && !force) {
        skipped += 1;
        continue;
      }

      let docId;
      if (prev) {
        updateDoc.run(
          doc.title, doc.doc_type, doc.status, doc.effective_date, doc.classification,
          JSON.stringify(doc.allowed_roles), doc.srs_refs, doc.source_path, doc.content_hash, now,
          prev.id
        );
        deleteChunks.run(prev.id);
        docId = prev.id;
      } else {
        const info = insertDoc.run(
          doc.doc_code, doc.title, doc.doc_type, doc.version, doc.status, doc.effective_date,
          doc.classification, JSON.stringify(doc.allowed_roles), doc.srs_refs, doc.source_path,
          doc.content_hash, now
        );
        docId = Number(info.lastInsertRowid);
      }

      for (const ch of doc.chunks) {
        insertChunk.run(
          docId, doc.doc_code, doc.version, doc.status,
          ch.section_ref, ch.heading, ch.content, ch.content_norm, ch.chunk_order
        );
      }
      synced += 1;
    }

    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }

  const indexVersion = computeIndexVersion(db);
  const totalDocs = db.prepare('SELECT COUNT(*) AS c FROM knowledge_documents').get().c;
  return { synced, skipped, totalDocs, indexVersion };
}

function computeIndexVersion(db) {
  const rows = db.prepare('SELECT doc_code, version, status, content_hash FROM knowledge_documents ORDER BY doc_code, version').all();
  if (!rows.length) return 'empty-0';
  const digest = crypto.createHash('sha1')
    .update(rows.map((r) => `${r.doc_code}:${r.version}:${r.status}:${r.content_hash}`).join('|'))
    .digest('hex')
    .slice(0, 8);
  return `idx-${rows.length}-${digest}`;
}

function ensureIndexed(db) {
  const count = db.prepare('SELECT COUNT(*) AS c FROM knowledge_documents').get().c;
  if (count === 0) {
    return syncKnowledgeBase(db);
  }
  return { synced: 0, skipped: count, totalDocs: count, indexVersion: computeIndexVersion(db) };
}

module.exports = {
  parseFrontMatter,
  chunkMarkdownBody,
  syncKnowledgeBase,
  computeIndexVersion,
  ensureIndexed,
  resolveDocsDir,
};
