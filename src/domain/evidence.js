'use strict';
/**
 * Tep bang chung nghiep vu: NFR-07, TRN-04, RNT-03/04, SAL-05.
 * - Chi nhan PDF/JPG/PNG, toi da 5 MB/tep
 * - Kiem tra loai/kich thuoc o BACKEND, khong tin client
 * - Luu ten an toan, khong thuc thi
 * - Tai file nghiep vu can dung quyen
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { nowIso } = require('../lib/time');
const { E } = require('../lib/errors');
const audit = require('../lib/audit');
const dbmod = require('../db');

const ALLOWED_MIME = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
};

const MAX_BYTES = 5 * 1024 * 1024;

/** Kiem tra magic bytes de khong tin Content-Type tu client. */
function sniffMime(buffer) {
  if (!buffer || buffer.length < 4) return null;
  // PDF: %PDF
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
    return 'application/pdf';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47
    && buffer[4] === 0x0D && buffer[5] === 0x0A && buffer[6] === 0x1A && buffer[7] === 0x0A) {
    return 'image/png';
  }
  return null;
}

function uploadDir() {
  const dir = path.join(dbmod.DATA_DIR, 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Luu mot tep bang chung.
 * @param {object} db
 * @param {object} opts
 * @param {string} opts.entityType 'transport_trip' | 'rental_record'
 * @param {number} opts.entityId
 * @param {string} opts.phase 'DELIVERY' | 'HANDOVER' | 'RETURN' | 'OTHER'
 * @param {{originalname:string, mimetype:string, buffer:Buffer, size:number}} opts.file
 * @param {object} opts.actor
 */
function save(db, { entityType, entityId, phase, file, actor }) {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw E.VALIDATION('Chưa chọn tệp để tải lên', 'file');
  }

  // NFR-07: kiem tra kich thuoc o backend
  if (file.size > MAX_BYTES || file.buffer.length > MAX_BYTES) {
    throw E.VALIDATION(
      `Tep vuot qua 5 MB (${(file.buffer.length / 1024 / 1024).toFixed(1)} MB). Vui long chon tep nho hon`,
      'file'
    );
  }

  // NFR-07: kiem tra loai that su bang magic bytes, khong tin mimetype client gui
  const realMime = sniffMime(file.buffer);
  if (!realMime || !ALLOWED_MIME[realMime]) {
    throw E.VALIDATION('Chỉ nhận tệp PDF, JPG hoặc PNG', 'file');
  }

  // Kiem tra doi tuong ton tai truoc khi luu
  assertEntityExists(db, entityType, entityId);

  // NFR-07: ten an toan, khong dung ten goc lam duong dan
  const ext = ALLOWED_MIME[realMime];
  const storedName = `${crypto.randomBytes(16).toString('hex')}${ext}`;
  const fullPath = path.join(uploadDir(), storedName);

  // Ghi file voi co 'wx' de khong ghi de
  fs.writeFileSync(fullPath, file.buffer, { flag: 'wx' });

  // Ten hien thi: chi giu ky tu an toan, khong cho path traversal
  const displayName = sanitizeName(file.originalname, ext);

  const info = db.prepare(`
    INSERT INTO evidence_files
      (entity_type, entity_id, phase, stored_name, original_name, mime, size_bytes, uploaded_by, uploaded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(entityType, entityId, phase || 'OTHER', storedName, displayName, realMime,
    file.buffer.length, actor ? actor.id : null, nowIso());

  const id = Number(info.lastInsertRowid);
  audit.record(db, {
    entityType, entityId, action: 'UPLOAD_EVIDENCE', actor,
    after: { evidence_id: id, phase: phase || 'OTHER', name: displayName, mime: realMime, size: file.buffer.length },
  });
  return id;
}

function sanitizeName(original, ext) {
  const base = String(original || 'tep')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\.{2,}/g, '_')
    .slice(0, 120);
  const withoutExt = base.replace(/\.[a-zA-Z0-9]{1,8}$/, '');
  return `${withoutExt || 'tep'}${ext}`;
}

function assertEntityExists(db, entityType, entityId) {
  if (entityType === 'transport_trip') {
    const t = db.prepare('SELECT id FROM transport_trips WHERE id = ?').get(entityId);
    if (!t) throw E.NOT_FOUND('chuyen');
    return;
  }
  if (entityType === 'rental_record') {
    const r = db.prepare('SELECT id FROM rental_records WHERE id = ?').get(entityId);
    if (!r) throw E.NOT_FOUND('hồ sơ thuê');
    return;
  }
  throw E.VALIDATION('Loại đối tượng không hỗ trợ tệp đính kèm', 'entity_type');
}

/** Lay tep va kiem tra quyen doc theo doi tuong. */
function getForDownload(db, id, user, can) {
  const f = db.prepare('SELECT * FROM evidence_files WHERE id = ?').get(id);
  if (!f) throw E.NOT_FOUND('tep');

  // NFR-07: tai file nghiep vu can dung quyen
  const permission = f.entity_type === 'transport_trip' ? 'trip.read' : 'rental.read';
  if (!can(user, permission)) {
    throw E.FORBIDDEN('Không có quyền tải tệp nghiệp vụ này');
  }

  const fullPath = path.join(uploadDir(), f.stored_name);
  // Chong path traversal: ten luu phai nam trong thu muc uploads
  const resolved = path.resolve(fullPath);
  const root = path.resolve(uploadDir());
  if (!resolved.startsWith(root + path.sep)) {
    throw E.FORBIDDEN('Đường dẫn tệp không hợp lệ');
  }
  if (!fs.existsSync(resolved)) throw E.NOT_FOUND('tệp trên đĩa');

  return { row: f, fullPath: resolved };
}

function listFor(db, entityType, entityId) {
  return db.prepare(`
    SELECT e.*, u.display_name AS uploaded_by_name
    FROM evidence_files e LEFT JOIN users u ON u.id = e.uploaded_by
    WHERE e.entity_type = ? AND e.entity_id = ? ORDER BY e.id
  `).all(entityType, entityId);
}

function countFor(db, entityType, entityId, phase) {
  if (phase) {
    return db.prepare(`
      SELECT COUNT(*) AS c FROM evidence_files
      WHERE entity_type = ? AND entity_id = ? AND phase = ?
    `).get(entityType, entityId, phase).c;
  }
  return db.prepare(`
    SELECT COUNT(*) AS c FROM evidence_files WHERE entity_type = ? AND entity_id = ?
  `).get(entityType, entityId).c;
}

module.exports = {
  ALLOWED_MIME, MAX_BYTES, sniffMime, save, getForDownload, listFor, countFor, uploadDir,
};
