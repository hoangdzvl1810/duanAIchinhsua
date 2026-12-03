'use strict';
/**
 * Backup online SQLite DB (VACUUM INTO) + thu muc uploads + manifest SHA-256 (NFR-09).
 * Dung: node --experimental-sqlite scripts/backup.js [--out <dir>] [--db <file>] [--uploads <dir>]
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const dbmod = require('../src/db');

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) { opts.outDir = argv[++i]; }
    else if (a === '--db' && argv[i + 1]) { opts.dbFile = argv[++i]; }
    else if (a === '--uploads' && argv[i + 1]) { opts.uploadsDir = argv[++i]; }
  }
  return opts;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return { sha256: hash.digest('hex'), size: buf.length };
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(s, d);
    } else if (entry.isFile()) {
      fs.copyFileSync(s, d);
    }
  }
}

function listFilesRelative(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFilesRelative(full, base));
    } else if (entry.isFile()) {
      out.push(path.relative(base, full).split(path.sep).join('/'));
    }
  }
  return out.sort();
}

function runBackup(options = {}) {
  const dbFile = path.resolve(options.dbFile || dbmod.DB_FILE);
  const uploadsDir = path.resolve(options.uploadsDir || path.join(dbmod.DATA_DIR, 'uploads'));
  const stamp = new Date().toISOString().replace(/[:.]/g, '').replace(/-/g, '');
  const backupRoot = process.env.BACKUP_DIR || path.join(__dirname, '..', 'backups');
  const outDir = path.resolve(options.outDir || path.join(backupRoot, `backup-${stamp}`));

  if (!fs.existsSync(dbFile)) {
    throw new Error(`Không tìm thấy database nguồn: ${dbFile}`);
  }

  fs.mkdirSync(outDir, { recursive: true });
  const destDb = path.join(outDir, 'app.db');
  fs.rmSync(destDb, { force: true });

  const db = new DatabaseSync(dbFile);
  let schemaMigration = null;
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const integrity = db.prepare('PRAGMA integrity_check').get();
    if (!integrity || integrity.integrity_check !== 'ok') {
      throw new Error(`Database nguồn không đạt integrity_check: ${JSON.stringify(integrity)}`);
    }
    try {
      const m = db.prepare('SELECT id FROM schema_migrations ORDER BY id DESC LIMIT 1').get();
      schemaMigration = m ? m.id : null;
    } catch { /* ignore if legacy */ }

    const escaped = destDb.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}'`);
  } finally {
    db.close();
  }

  const destUploads = path.join(outDir, 'uploads');
  fs.rmSync(destUploads, { recursive: true, force: true });
  copyDirRecursive(uploadsDir, destUploads);

  const dbDigest = sha256File(destDb);
  const relFiles = listFilesRelative(destUploads);
  const uploads = relFiles.map((rel) => {
    const full = path.join(destUploads, ...rel.split('/'));
    const d = sha256File(full);
    return { path: rel, sha256: d.sha256, size: d.size };
  });

  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const manifest = {
    created_at: new Date().toISOString(),
    app_version: pkg.version || '1.0.0',
    schema_migration: schemaMigration,
    db_file: 'app.db',
    db_sha256: dbDigest.sha256,
    db_size: dbDigest.size,
    uploads_count: uploads.length,
    uploads,
    rpo_target_hours: 24,
    rto_target_hours: 8,
  };

  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return { outDir, manifest };
}

if (require.main === module) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const res = runBackup(opts);
    console.log(`[backup] Thành công: ${res.outDir}`);
    console.log(`[backup] DB SHA-256: ${res.manifest.db_sha256} (${res.manifest.db_size} bytes)`);
    console.log(`[backup] Uploads: ${res.manifest.uploads_count} file(s)`);
  } catch (err) {
    console.error('[backup] Lỗi:', err.message);
    process.exit(1);
  }
}

module.exports = { runBackup, sha256File, listFilesRelative, copyDirRecursive };
