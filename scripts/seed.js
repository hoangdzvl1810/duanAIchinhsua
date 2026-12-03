'use strict';
/**
 * Seed bo du lieu UAT theo 08_Acceptance_and_Traceability.pdf muc 2.
 * Chay: npm run reset
 */

const path = require('node:path');
const fs = require('node:fs');
const dbmod = require('../src/db');
const auth = require('../src/lib/auth');
const { nowIso, addDays, addMinutes } = require('../src/lib/time');
const { nextCode } = require('../src/lib/ids');
const text = require('../src/lib/text');

const RESET = process.argv.includes('--reset');

function main() {
  const dataDir = dbmod.DATA_DIR;
  if (RESET) {
    const file = dbmod.DB_FILE;
    for (const suffix of ['', '-wal', '-shm']) {
      const p = file + suffix;
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    console.log('Da xoa database cu.');
  }

  const db = dbmod.open();
  dbmod.initSchema(db);

  const existing = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (existing > 0 && !RESET) {
    console.log('Database da co du lieu. Dung "npm run reset" de tao lai.');
    return;
  }

  const now = nowIso();

  // ---------------------------------------------- Tai khoan (08 muc 2)
  const users = [
    { username: 'sal', name: 'Nguyen Thi Sales', roles: ['SAL'], pw: 'Sal@12345' },
    { username: 'dsp', name: 'Tran Van Dispatch', roles: ['DSP'], pw: 'Dsp@12345' },
    { username: 'whs', name: 'Le Thi Warehouse', roles: ['WHS'], pw: 'Whs@12345' },
    { username: 'fin', name: 'Pham Van Finance', roles: ['FIN'], pw: 'Fin@12345' },
    { username: 'mgr', name: 'Hoang Van Manager', roles: ['MGR'], pw: 'Mgr@12345' },
    { username: 'adm', name: 'Dang Thi Admin', roles: ['ADM'], pw: 'Adm@12345' },
    { username: 'locked', name: 'Tai khoan bi khoa', roles: ['SAL'], pw: 'Locked@12345', status: 'LOCKED' },
    { username: 'dual', name: 'Nguoi kiem hai vai tro', roles: ['SAL', 'WHS'], pw: 'Dual@12345' },
  ];

  const insUser = db.prepare(`
    INSERT INTO users (username, display_name, password_hash, status, must_change_password, created_at)
    VALUES (?, ?, ?, ?, 0, ?)
  `);
  const insRole = db.prepare('INSERT INTO user_roles (user_id, role_code) VALUES (?, ?)');

  const userIds = {};
  for (const u of users) {
    const info = insUser.run(u.username, u.name, auth.hashPassword(u.pw), u.status || 'ACTIVE', now);
    const id = Number(info.lastInsertRowid);
    userIds[u.username] = id;
    for (const r of u.roles) insRole.run(id, r);
  }

  // ----------------------------------------- Noi dung website (PUB-01/05)
  const insContent = db.prepare(`
    INSERT INTO content_pages (slug, title, body, page_type, service, status, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insContent.run('home', 'Vận tải, cho thuê xe và kho trung chuyển',
    'Chúng tôi cung cấp ba dịch vụ: vận tải hàng hóa nội địa, cho thuê xe tải không kèm tài xế, '
    + 'và kho trung chuyển ngắn hạn. Một đầu mối duy nhất cho nhu cầu logistics của bạn.',
    'HOME', null, 'PUBLISHED', userIds.adm, now);

  insContent.run('about', 'Giới thiệu công ty',
    'Công ty hoạt động trong lĩnh vực vận tải nội địa và lưu kho ngắn hạn, phục vụ khách hàng cá nhân và doanh nghiệp. '
    + 'Chúng tôi vận hành một đội xe và một kho trung chuyển tại khu vực phía Nam.',
    'ABOUT', null, 'PUBLISHED', userIds.adm, now);

  insContent.run('service-transport', 'Vận tải hàng hóa',
    'Vận chuyển hàng hóa nội địa, một điểm lấy và một điểm giao mỗi chuyến. '
    + 'Đội xe tải trọng từ 1.000 kg đến 10.000 kg. Lịch lấy hàng linh hoạt theo thỏa thuận.',
    'SERVICE', 'TRANSPORT', 'PUBLISHED', userIds.adm, now);

  insContent.run('service-rental', 'Cho thuê xe vận tải',
    'Cho thuê xe tải không kèm tài xế, một xe cho một đơn, đặt trước theo khung thời gian. '
    + 'Khách tự lái hoặc bố trí tài xế riêng.',
    'SERVICE', 'RENTAL', 'PUBLISHED', userIds.adm, now);

  insContent.run('service-warehouse', 'Kho trung chuyển',
    'Lưu kho ngắn hạn theo lô và dòng hàng, nhập xuất từng phần. '
    + 'Phù hợp cho hàng chờ trung chuyển hoặc gom đơn trước khi giao.',
    'SERVICE', 'WAREHOUSE', 'PUBLISHED', userIds.adm, now);

  insContent.run('faq-1', 'Làm sao để được báo giá?',
    'Gửi yêu cầu qua website hoặc gọi hotline. Nhân viên kinh doanh sẽ liên hệ làm rõ nhu cầu và gửi báo giá trong thời gian sớm nhất.',
    'FAQ', null, 'PUBLISHED', userIds.adm, now);

  insContent.run('faq-2', 'Giá trên website có phải giá chốt?',
    'Không. Mọi con số giá hiển thị chỉ là tham khảo. Giá cam kết chỉ có hiệu lực trong báo giá được phát hành và còn hiệu lực.',
    'FAQ', null, 'PUBLISHED', userIds.adm, now);

  insContent.run('contact', 'Liên hệ',
    'Hotline: 1900 0000<br>Email: lienhe@example.vn<br>Địa chỉ: Khu công nghiệp, TP. Hồ Chí Minh',
    'CONTACT', null, 'PUBLISHED', userIds.adm, now);

  // Nội dung nháp (để test PUB-01: không hiển thị công khai)
  insContent.run('service-draft', 'Dịch vụ đang soạn (nháp)',
    'Nội dung này đang ở trạng thái nháp và không được hiển thị công khai.',
    'SERVICE', null, 'DRAFT', userIds.adm, now);

  insContent.run('faq-hidden', 'Câu hỏi đang ẩn',
    'Nội dung này đang bị ẩn.',
    'FAQ', null, 'HIDDEN', userIds.adm, now);

  // ------------------------------------------------ Khach hang (08 muc 2)
  const insCustomer = db.prepare(`
    INSERT INTO customers (code, type, name, name_norm, contact_name, phone, phone_norm, email, address, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const customers = [
    ['INDIVIDUAL', 'Nguyen Van An', 'Nguyen Van An', '0901234567', 'an@example.com', '12 Le Loi, Q1, TP.HCM', 'ACTIVE'],
    ['BUSINESS', 'Cong ty TNHH Minh Phat', 'Tran Thi Binh', '0912345678', 'binh@minhphat.vn', '45 Nguyen Hue, Q1, TP.HCM', 'ACTIVE'],
    ['BUSINESS', 'Cong ty CP Van Tai Sai Gon', 'Le Van Cuong', '0923456789', 'cuong@vtsg.vn', '78 Hai Ba Trung, Q3, TP.HCM', 'ACTIVE'],
    ['INDIVIDUAL', 'Pham Thi Dung', 'Pham Thi Dung', '0934567890', null, 'Q7, TP.HCM', 'ACTIVE'],
    ['BUSINESS', 'Ho so da ngung', 'Nguoi lien he cu', '0945678901', null, null, 'INACTIVE'],
    // Hai ho so trung thong tin lien he de test canh bao (NEG-03)
    ['INDIVIDUAL', 'Vo Van Em', 'Vo Van Em', '0956789012', null, 'Binh Thanh, TP.HCM', 'ACTIVE'],
    ['INDIVIDUAL', 'Vo Van Em (ban sao)', 'Vo Van Em', '0956789012', null, 'Binh Thanh, TP.HCM', 'ACTIVE'],
  ];

  const customerIds = [];
  for (const [type, name, contact, phone, email, addr, status] of customers) {
    const code = nextCode(db, 'CUSTOMER', now);
    const info = insCustomer.run(code, type, name, text.deaccent(name), contact, phone, phone.replace(/\D/g, ''),
      email, addr, status, now, now);
    customerIds.push(Number(info.lastInsertRowid));
  }

  // ------------------------------------------- Xe va tai xe (08 muc 2)
  const insVehicle = db.prepare(`
    INSERT INTO vehicles (plate, plate_norm, type, capacity_kg, description, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const vehicles = [
    ['51C-111.11', '51C11111', 'Xe tai nhe', 1000, 'Thung kin', 'ACTIVE'],
    ['51C-222.22', '51C22222', 'Xe tai nhe', 1000, 'Thung kin', 'ACTIVE'],
    ['51C-333.33', '51C33333', 'Xe tai trung', 2000, 'Thung kin', 'ACTIVE'],
    ['51C-444.44', '51C44444', 'Xe tai trung', 2000, 'Thung kin', 'MAINTENANCE'],
    ['51C-555.55', '51C55555', 'Xe tai nang', 5000, 'Mooc', 'ACTIVE'],
    ['51C-666.66', '51C66666', 'Xe tai nang', 10000, 'Mooc', 'INACTIVE'],
  ];
  const vehicleIds = [];
  for (const [plate, norm, type, cap, desc, status] of vehicles) {
    const info = insVehicle.run(plate, norm, type, cap, desc, status, now);
    vehicleIds.push(Number(info.lastInsertRowid));
  }

  const insDriver = db.prepare(`
    INSERT INTO drivers (code, name, phone, status, created_at) VALUES (?, ?, ?, ?, ?)
  `);
  const drivers = [
    ['TX-001', 'Nguyen Van Tai', '0901111111', 'ACTIVE'],
    ['TX-002', 'Tran Van Xe', '0902222222', 'ACTIVE'],
    ['TX-003', 'Le Van Lai', '0903333333', 'ACTIVE'],
    ['TX-004', 'Pham Van Nghi', '0904444444', 'INACTIVE'],
  ];
  const driverIds = [];
  for (const [code, name, phone, status] of drivers) {
    const info = insDriver.run(code, name, phone, status, now);
    driverIds.push(Number(info.lastInsertRowid));
  }

  console.log('Seed xong:');
  console.log(`  ${users.length} tai khoan`);
  console.log(`  ${customers.length} khach hang`);
  console.log(`  ${vehicles.length} xe, ${drivers.length} tai xe`);
  console.log('');
  console.log('Tai khoan dang nhap (mat khau theo mau Ten@12345):');
  for (const u of users) console.log(`  ${u.username} / ${u.pw}  [${u.roles.join(', ')}]`);

  db.close();
}

main();
