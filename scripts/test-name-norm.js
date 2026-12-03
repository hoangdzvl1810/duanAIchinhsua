'use strict';
/**
 * Kiem tra name_norm: tim kiem khong phu thuoc dau.
 * Chay: node --experimental-sqlite scripts/test-name-norm.js
 */

const dbmod = require('../src/db');
const sales = require('../src/domain/sales');
const text = require('../src/lib/text');

const db = dbmod.open();
dbmod.initSchema(db);

let pass = 0;
let fail = 0;
const check = (label, ok, detail) => {
  if (ok) { pass += 1; console.log(`  PASS  ${label}`); }
  else { fail += 1; console.log(`  FAIL  ${label} -> ${detail}`); }
};

const SAL = { id: 1, username: 'sal', display_name: 'Nguyen Thi Sales', roles: ['SAL'] };

console.log('Test name_norm\n');

// --- 1. deaccent dung
check('deaccent: Nguyễn Văn An', text.deaccent('Nguyễn Văn An') === 'nguyen van an',
  text.deaccent('Nguyễn Văn An'));
check('deaccent: Đặng Thị Hà', text.deaccent('Đặng Thị Hà') === 'dang thi ha',
  text.deaccent('Đặng Thị Hà'));
check('deaccent: giu nguyen ASCII', text.deaccent('Nguyen Van An') === 'nguyen van an',
  text.deaccent('Nguyen Van An'));
check('key: bo ky tu dac biet', text.key('Cty TNHH (Minh Phát)') === 'cty tnhh minh phat',
  text.key('Cty TNHH (Minh Phát)'));

// --- 2. Tao khach hang co dau
const id = sales.createCustomer(db, {
  type: 'BUSINESS',
  name: 'Công ty TNHH Vận Tải Ánh Dương',
  contact_name: 'Nguyễn Thị Hồng',
  phone: '0977888999',
  email: 'hong@anhduong.vn',
  address: '12 Lý Thường Kiệt, Q.10',
}, SAL);

const row = db.prepare('SELECT name, name_norm FROM customers WHERE id = ?').get(id);
check('createCustomer ghi name_norm', row.name_norm === 'cong ty tnhh van tai anh duong', row.name_norm);

// --- 3. Tim bang ten KHONG dau
const find = (q) => db.prepare(
  'SELECT id FROM customers WHERE name LIKE ? OR name_norm LIKE ?'
).all(`%${q}%`, `%${text.key(q)}%`).map((r) => r.id);

check('Tim "Van Tai Anh Duong" (khong dau) ra ho so', find('Van Tai Anh Duong').includes(id),
  JSON.stringify(find('Van Tai Anh Duong')));
check('Tim "Vận Tải Ánh Dương" (co dau) ra ho so', find('Vận Tải Ánh Dương').includes(id),
  JSON.stringify(find('Vận Tải Ánh Dương')));
check('Tim "anh duong" (chu thuong, khong dau) ra ho so', find('anh duong').includes(id),
  JSON.stringify(find('anh duong')));
check('Tim "ÁNH DƯƠNG" (hoa, co dau) ra ho so', find('ÁNH DƯƠNG').includes(id),
  JSON.stringify(find('ÁNH DƯƠNG')));

// --- 4. Sua ten thi name_norm cap nhat
sales.updateCustomer(db, id, {
  type: 'BUSINESS',
  name: 'Công ty CP Logistics Bình Minh',
  contact_name: 'Nguyễn Thị Hồng',
  phone: '0977888999',
  email: 'hong@anhduong.vn',
  address: '12 Lý Thường Kiệt, Q.10',
}, SAL);

const after = db.prepare('SELECT name_norm FROM customers WHERE id = ?').get(id);
check('updateCustomer cap nhat name_norm', after.name_norm === 'cong ty cp logistics binh minh', after.name_norm);
check('Tim ten moi bang khong dau', find('logistics binh minh').includes(id),
  JSON.stringify(find('logistics binh minh')));
check('Ten cu khong con khop', !find('anh duong').includes(id), JSON.stringify(find('anh duong')));

// --- 5. Khong lam hong tim kiem cu (ASCII)
const ascii = find('Minh Phat');
check('Tim ASCII cu van chay', ascii.length > 0, JSON.stringify(ascii));

// --- 6. Khong tao trung khi go khac dau
const dupes = sales.findDuplicateCandidates(db, { phone: '0977888999' });
check('findDuplicateCandidates van dung theo phone_norm', dupes.length === 1, `${dupes.length} ket qua`);

// Don du lieu test
db.prepare('DELETE FROM customers WHERE id = ?').run(id);
db.prepare("DELETE FROM audit_log WHERE entity_type = 'customer' AND entity_id = ?").run(id);
db.close();

console.log('');
console.log('='.repeat(56));
console.log(`${pass}/${pass + fail} PASS`);
console.log('='.repeat(56));
process.exit(fail === 0 ? 0 : 1);
