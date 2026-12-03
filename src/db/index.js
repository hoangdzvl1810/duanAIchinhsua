'use strict';
/**
 * Ket noi SQLite (node:sqlite, Node >= 22.5 voi --experimental-sqlite).
 * Cung cap helper transaction de dam bao NFR-05 (khong giao dich doi khi
 * gui lap / canh tranh) va he thong migration co phien ban (NFR-11).
 */

const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'app.db');
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

let _db = null;

function open(file = DB_FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  return db;
}

function getDb() {
  if (!_db) _db = open();
  return _db;
}

function setDb(db) {
  _db = db;
}

function initSchema(db) {
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id         TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const files = fs.existsSync(MIGRATIONS_DIR)
    ? fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()
    : [];

  const applied = new Set(
    db.prepare('SELECT id FROM schema_migrations').all().map((r) => r.id)
  );
  const recordMigration = db.prepare(
    'INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES (?, ?)'
  );

  for (const file of files) {
    if (applied.has(file)) continue;

    if (file === '001_initial.sql') {
      const hasUsers = db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'"
      ).get();
      if (!hasUsers) {
        const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
        db.exec(sql);
      }
      recordMigration.run(file, new Date().toISOString());
      applied.add(file);
      continue;
    }

    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    try {
      db.exec(sql);
      const fkViolations = db.prepare('PRAGMA foreign_key_check').all();
      if (fkViolations.length > 0) {
        throw new Error(`Migration ${file} violated foreign keys: ${JSON.stringify(fkViolations)}`);
      }
      recordMigration.run(file, new Date().toISOString());
      applied.add(file);
    } finally {
      try { db.exec('PRAGMA foreign_keys = ON'); } catch { /* ignore */ }
    }
  }

  migrate(db);
}

/**
 * Buoc chuan hoa idempotent cho DB da co du lieu.
 * Moi buoc phai idempotent: chay lai nhieu lan khong doi ket qua.
 */
function migrate(db) {
  const text = require('../lib/text');

  // 2026-11-24: them customers.name_norm de tim kiem khong phu thuoc dau.
  const cols = db.prepare('PRAGMA table_info(customers)').all().map((c) => c.name);
  if (!cols.includes('name_norm')) {
    db.exec("ALTER TABLE customers ADD COLUMN name_norm TEXT NOT NULL DEFAULT ''");
    console.log('[migrate] da them cot customers.name_norm');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_customers_name_norm ON customers(name_norm)');

  const rows = db.prepare("SELECT id, name FROM customers WHERE name_norm = '' OR name_norm IS NULL").all();
  if (rows.length) {
    const upd = db.prepare('UPDATE customers SET name_norm = ? WHERE id = ?');
    for (const r of rows) upd.run(text.deaccent(r.name), r.id);
    console.log(`[migrate] da chuan hoa name_norm cho ${rows.length} khach hang`);
  }

  // 2026-11-24: doi bo du lieu CMS seed cu sang tieng Viet co dau.
  const cmsSeed = [
    ['home', 'Van tai, cho thue xe va kho trung chuyen', 'Vận tải, cho thuê xe và kho trung chuyển',
      'Chung toi cung cap ba dich vu: van tai hang hoa noi dia, cho thue xe tai khong kem tai xe, va kho trung chuyen ngan han. Mot dau moi duy nhat cho nhu cau logistics cua ban.',
      'Chúng tôi cung cấp ba dịch vụ: vận tải hàng hóa nội địa, cho thuê xe tải không kèm tài xế, và kho trung chuyển ngắn hạn. Một đầu mối duy nhất cho nhu cầu logistics của bạn.'],
    ['about', 'Gioi thieu cong ty', 'Giới thiệu công ty',
      'Cong ty hoat dong trong linh vuc van tai noi dia va luu kho ngan han, phuc vu khach hang ca nhan va doanh nghiep. Chung toi van hanh mot doi xe va mot kho trung chuyen tai khu vuc phia Nam.',
      'Công ty hoạt động trong lĩnh vực vận tải nội địa và lưu kho ngắn hạn, phục vụ khách hàng cá nhân và doanh nghiệp. Chúng tôi vận hành một đội xe và một kho trung chuyển tại khu vực phía Nam.'],
    ['service-transport', 'Van tai hang hoa', 'Vận tải hàng hóa',
      'Van chuyen hang hoa noi dia, mot diem lay va mot diem giao moi chuyen. Doi xe tai trong tu 1.000 kg den 10.000 kg. Lich lay hang linh hoat theo thoa thuan.',
      'Vận chuyển hàng hóa nội địa, một điểm lấy và một điểm giao mỗi chuyến. Đội xe tải trọng từ 1.000 kg đến 10.000 kg. Lịch lấy hàng linh hoạt theo thỏa thuận.'],
    ['service-rental', 'Cho thue xe van tai', 'Cho thuê xe vận tải',
      'Cho thue xe tai khong kem tai xe, mot xe cho mot don, dat truoc theo khung thoi gian. Khach tu lai hoac bo tri tai xe rieng.',
      'Cho thuê xe tải không kèm tài xế, một xe cho một đơn, đặt trước theo khung thời gian. Khách tự lái hoặc bố trí tài xế riêng.'],
    ['service-warehouse', 'Kho trung chuyen', 'Kho trung chuyển',
      'Luu kho ngan han theo lo va dong hang, nhap xuat tung phan. Phu hop cho hang cho trung chuyen hoac gom don truoc khi giao.',
      'Lưu kho ngắn hạn theo lô và dòng hàng, nhập xuất từng phần. Phù hợp cho hàng chờ trung chuyển hoặc gom đơn trước khi giao.'],
    ['faq-1', 'Lam sao de duoc bao gia?', 'Làm sao để được báo giá?',
      'Gui yeu cau qua website hoac goi hotline. Nhan vien kinh doanh se lien he lam ro nhu cau va gui bao gia trong thoi gian som nhat.',
      'Gửi yêu cầu qua website hoặc gọi hotline. Nhân viên kinh doanh sẽ liên hệ làm rõ nhu cầu và gửi báo giá trong thời gian sớm nhất.'],
    ['faq-2', 'Gia tren website co phai gia chot?', 'Giá trên website có phải giá chốt?',
      'Khong. Moi con so gia hien thi chi la tham khao. Gia cam ket chi co hieu luc trong bao gia duoc phat hanh va con hieu luc.',
      'Không. Mọi con số giá hiển thị chỉ là tham khảo. Giá cam kết chỉ có hiệu lực trong báo giá được phát hành và còn hiệu lực.'],
    ['contact', 'Lien he', 'Liên hệ',
      'Hotline: 1900 0000<br>Email: lienhe@example.vn<br>Dia chi: Khu cong nghiep, TP. Ho Chi Minh',
      'Hotline: 1900 0000<br>Email: lienhe@example.vn<br>Địa chỉ: Khu công nghiệp, TP. Hồ Chí Minh'],
  ];
  const cmsUpdate = db.prepare('UPDATE content_pages SET title = ?, body = ? WHERE slug = ? AND title = ? AND body = ?');
  let cmsUpdated = 0;
  for (const [slug, oldTitle, title, oldBody, body] of cmsSeed) {
    cmsUpdated += cmsUpdate.run(title, body, slug, oldTitle, oldBody).changes;
  }
  if (cmsUpdated) console.log(`[migrate] da viet hoa ${cmsUpdated} noi dung CMS seed`);
}

/**
 * Chay fn trong mot transaction ghi (BEGIN IMMEDIATE).
 */
function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
}

/** Transaction chi doc (khong khoa ghi). */
function readTx(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
}

function close() {
  if (_db) { _db.close(); _db = null; }
}

module.exports = { getDb, setDb, open, initSchema, migrate, tx, readTx, close, DB_FILE, DATA_DIR };
