'use strict';
/**
 * Khoi phuc SQLite DB + thu muc uploads tu ban sao luu, kiem tra SHA-256 & integrity_check (NFR-09).
 * Dung: node --experimental-sqlite scripts/restore.js --backup <dir> [--target-db <file>] [--target-uploads <dir>] [--force]
 */

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const dbmod = require('../src/db');
const { sha256File, listFilesRelative, copyDirRecursive } = require('./backup');

function parseArgs(argv) {
  const opts = { force: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--backup' && argv[i + 1]) { opts.backupDir = argv[++i]; }
    else if (a === '--target-db' && argv[i + 1]) { opts.targetDb = argv[++i]; }
    else if (a === '--target-uploads' && argv[i + 1]) { opts.targetUploads = argv[++i]; }
    else if (a === '--force') { opts.force = true; }
  }
  return opts;
}

function verifyBackupDir(backupDir) {
  const manifestPath = path.join(backupDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Thiếu manifest.json trong backup: ${backupDir}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const backupDb = path.join(backupDir, manifest.db_file || 'app.db');
  if (!fs.existsSync(backupDb)) {
    throw new Error(`Thiếu file database trong backup: ${backupDb}`);
  }
  const dbHash = sha256File(backupDb);
  if (dbHash.sha256 !== manifest.db_sha256 || dbHash.size !== manifest.db_size) {
    throw new Error('Checksum SHA-256 của database backup không khớp manifest');
  }

  const backupDbConn = new DatabaseSync(backupDb);
  try {
    const integrity = backupDbConn.prepare('PRAGMA integrity_check').get();
    if (!integrity || integrity.integrity_check !== 'ok') {
      throw new Error(`Backup DB không đạt PRAGMA integrity_check: ${JSON.stringify(integrity)}`);
    }
  } finally {
    backupDbConn.close();
  }

  const backupUploads = path.join(backupDir, 'uploads');
  const expectedFiles = new Map((manifest.uploads || []).map((u) => [u.path, u]));
  const actualFiles = listFilesRelative(backupUploads);
  if (actualFiles.length !== expectedFiles.size) {
    throw new Error(`Số lượng file uploads backup không khớp manifest (${actualFiles.length} != ${expectedFiles.size})`);
  }
  for (const rel of actualFiles) {
    const exp = expectedFiles.get(rel);
    if (!exp) throw new Error(`File upload ngoài manifest: ${rel}`);
    const full = path.join(backupUploads, ...rel.split('/'));
    const actual = sha256File(full);
    if (actual.sha256 !== exp.sha256 || actual.size !== exp.size) {
      throw new Error(`Checksum SHA-256 không khớp cho file ${rel}`);
    }
  }

  return { manifest, backupDb, backupUploads };
}

function runRestore(options = {}) {
  if (!options.backupDir) {
    throw new Error('Thiếu tham số --backup <dir>');
  }
  const backupDir = path.resolve(options.backupDir);
  const targetDb = path.resolve(options.targetDb || dbmod.DB_FILE);
  const targetUploads = path.resolve(options.targetUploads || path.join(dbmod.DATA_DIR, 'uploads'));
  const liveDb = path.resolve(dbmod.DB_FILE);

  if (targetDb === liveDb && !options.force) {
    throw new Error('Từ chối ghi đè database đang chạy khi chưa truyền --force');
  }

  const { manifest, backupDb, backupUploads } = verifyBackupDir(backupDir);

  fs.mkdirSync(path.dirname(targetDb), { recursive: true });
  fs.rmSync(`${targetDb}-wal`, { force: true });
  fs.rmSync(`${targetDb}-shm`, { force: true });
  fs.rmSync(targetDb, { force: true });
  fs.copyFileSync(backupDb, targetDb);

  fs.rmSync(targetUploads, { recursive: true, force: true });
  copyDirRecursive(backupUploads, targetUploads);

  // Xac minh lai sau khi restore
  const restoredHash = sha256File(targetDb);
  if (restoredHash.sha256 !== manifest.db_sha256) {
    throw new Error('Checksum DB sau khi khôi phục không khớp');
  }
  for (const u of (manifest.uploads || [])) {
    const restoredFile = path.join(targetUploads, ...u.path.split('/'));
    if (!fs.existsSync(restoredFile)) {
      throw new Error(`Thiếu file upload sau khi khôi phục: ${u.path}`);
    }
    const h = sha256File(restoredFile);
    if (h.sha256 !== u.sha256) {
      throw new Error(`Checksum file upload sau khi khôi phục không khớp: ${u.path}`);
    }
  }

  const checkDb = new DatabaseSync(targetDb);
  try {
    checkDb.exec('PRAGMA foreign_keys = ON');
    const integrity = checkDb.prepare('PRAGMA integrity_check').get();
    if (!integrity || integrity.integrity_check !== 'ok') {
      throw new Error(`Target DB sau khôi phục lỗi integrity_check: ${JSON.stringify(integrity)}`);
    }
    const fk = checkDb.prepare('PRAGMA foreign_key_check').all();
    if (fk.length > 0) {
      throw new Error(`Target DB sau khôi phục lỗi foreign_key_check: ${JSON.stringify(fk)}`);
    }
  } finally {
    checkDb.close();
  }

  return { targetDb, targetUploads, manifest };
}

if (require.main === module) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const res = runRestore(opts);
    console.log(`[restore] Khôi phục thành công -> ${res.targetDb}`);
    console.log(`[restore] Uploads -> ${res.targetUploads} (${res.manifest.uploads_count} file(s))`);
    console.log(`[restore] SHA-256 + integrity_check + foreign_key_check: OK`);
  } catch (err) {
    console.error('[restore] Lỗi:', err.message);
    process.exit(1);
  }
}

module.exports = { runRestore, verifyBackupDir };
