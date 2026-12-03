'use strict';
/**
 * Kiem tra luong cong khai day du qua HTTP that:
 * PUB-02 gui yeu cau -> PUB-03 nhan ma + token -> PUB-04 tra cuu.
 * Kiem tra BR-18: khong lo ghi chu noi bo, so du, du lieu khach khac.
 */

const path = require('node:path');
const fs = require('node:fs');

const BASE = process.env.BASE_URL || 'http://localhost:3000';

/**
 * Co lap du lieu test: bo dem rate-limit (NFR-03/NFR-12) nam trong DB va khong
 * tu het theo phien, nen bo test se FAIL gia neu chay lai trong cung 10 phut.
 * Xoa bo dem truoc khi chay (chi anh huong bang rate_limits, khong dung du lieu nghiep vu).
 */
function resetRateLimits() {
  const file = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'app.db');
  if (!fs.existsSync(file)) return 'khong thay DB, bo qua';
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(file);
    db.exec('DELETE FROM rate_limits');
    db.close();
    return 'da xoa bo dem rate-limit';
  } catch (err) {
    return `khong xoa duoc bo dem (${err.message})`;
  }
}

class Jar {
  constructor() { this.cookies = new Map(); }
  absorb(res) {
    const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of raw) {
      const [pair] = c.split(';');
      const idx = pair.indexOf('=');
      if (idx > 0) this.cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
  }
  header() { return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; '); }
}

async function req(jar, path, opts = {}) {
  // P1-5: khong con header bypass CSRF; moi POST gui _csrf that tu form.
  const headers = { ...(opts.headers || {}) };
  if (jar.cookies.size) headers.cookie = jar.header();
  const res = await fetch(BASE + path, { method: opts.method || 'GET', headers, body: opts.body, redirect: 'manual' });
  jar.absorb(res);
  const text = await res.text();
  return { status: res.status, text, location: res.headers.get('location') };
}

const results = [];
const check = (label, ok, detail) => {
  results.push({ label, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ' -> ' + detail}`);
};

const NOTE_NOI_BO = 'GHI CHU NOI BO KHONG DUOC LO RA NGOAI';

async function main() {
  console.log(`Test luong cong khai: ${BASE}\n`);
  console.log(`  Co lap: ${resetRateLimits()}`);
  const jar = new Jar();

  // 1. Lay form va CSRF
  const form = await req(jar, '/yeu-cau');
  const csrf = (form.text.match(/name="_csrf" value="([^"]+)"/) || [])[1];
  check('Lay duoc form yeu cau', form.status === 200 && !!csrf, `status ${form.status}`);

  // 2. Gui yeu cau van tai
  const submitKey = `test-${Date.now()}`;
  const body = new URLSearchParams({
    _csrf: csrf,
    submit_key: submitKey,
    service_type: 'TRANSPORT',
    customer_name: 'Cong ty Kiem Thu Luong',
    contact_name: 'Anh Kiem Thu',
    phone: '0987654321',
    email: 'kiemthu@example.com',
    note: NOTE_NOI_BO,
    pickup_address: 'Kho Kiem Thu A',
    delivery_address: 'Kho Kiem Thu B',
    cargo_desc: 'Hang kiem thu',
    weight_kg: '1500',
    pickup_at: '2026-11-25T09:00',
    consent: '1',
  });
  const submit = await req(jar, '/yeu-cau', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const code = (submit.text.match(/YC-\d{6}-\d{4}/) || [])[0];
  const token = (submit.text.match(/class="token-box">([^<]+)</) || [])[1];
  check('PUB-02 gui yeu cau thanh cong', submit.status === 200 && !!code, `status ${submit.status}`);
  check('PUB-03 hien thi ma yeu cau', !!code, 'khong thay ma');
  check('PUB-03 hien thi token tra cuu', !!token, 'khong thay token');
  check('PUB-03 token khong nam trong URL', !submit.location, `location ${submit.location}`);

  if (!code || !token) {
    console.log('\nKhong the tiep tuc vi thieu ma/token.');
    process.exit(1);
  }
  console.log(`     ma=${code}  token=${token.slice(0, 12)}...`);

  // 3. Gui lap cung submit_key chi tao mot ho so
  const dup = await req(jar, '/yeu-cau', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const dupCode = (dup.text.match(/YC-\d{6}-\d{4}/) || [])[0];
  check('PUB-02 gui lap tra cung ho so', dupCode === code, `ma khac: ${dupCode}`);

  // 4. Tra cuu bang ma + token dung
  const lookupPage = await req(jar, '/tra-cuu');
  const csrf2 = (lookupPage.text.match(/name="_csrf" value="([^"]+)"/) || [])[1];
  const lookup = await req(jar, '/tra-cuu', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf2, code, token }).toString(),
  });
  // PUB-04: trang ket qua render tieu de "Kết quả".
  check('PUB-04 tra cuu thanh cong', lookup.status === 200 && lookup.text.includes('Kết quả'),
    `status ${lookup.status}`);

  const resultSection = lookup.text.split('Kết quả')[1] || '';

  // BR-18: khong lo du lieu noi bo
  check('BR-18 khong lo ghi chu noi bo', !lookup.text.includes(NOTE_NOI_BO), 'ghi chu noi bo bi lo');
  check('BR-18 khong lo so tien', !/[\d.]+\s*d/.test(resultSection), 'co so tien trong ket qua');
  check('BR-18 khong lo email khach', !lookup.text.includes('kiemthu@example.com'), 'email bi lo');
  check('BR-18 khong lo ten khach hang', !lookup.text.includes('Cong ty Kiem Thu Luong'),
    'ten khach bi lo');
  check('PUB-04 hien thi trang thai', /Mới|Đang làm rõ|Đang báo giá|Đã xác nhận/.test(resultSection),
    'khong co trang thai');

  // 5. Token sai bi tu choi
  const badLookup = await req(jar, '/tra-cuu', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf2, code, token: 'token-sai-hoan-toan' }).toString(),
  });
  check('PUB-04 token sai bi tu choi', badLookup.status === 404, `status ${badLookup.status}`);
  check('PUB-04 thong bao chung, khong lo ho so ton tai',
    !badLookup.text.includes('Cong ty Kiem Thu Luong'), 'lo ten khach khi token sai');

  // 6. Ma sai bi tu choi
  const badCode = await req(jar, '/tra-cuu', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf2, code: 'YC-000000-9999', token }).toString(),
  });
  check('PUB-04 ma sai bi tu choi', badCode.status === 404, `status ${badCode.status}`);

  // 7. Thieu consent khong gui duoc
  const noConsent = await req(jar, '/yeu-cau', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      _csrf: csrf, submit_key: `noconsent-${Date.now()}`, service_type: 'TRANSPORT',
      customer_name: 'X', contact_name: 'Y', phone: '0900000000',
      pickup_address: 'A', delivery_address: 'B', cargo_desc: 'C',
      weight_kg: '100', pickup_at: '2026-11-25T09:00',
    }).toString(),
  });
  check('PUB-02 thieu consent khong gui duoc', noConsent.status === 400, `status ${noConsent.status}`);

  // 8. Du lieu sai bi tu choi dung truong
  const badData = await req(jar, '/yeu-cau', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      _csrf: csrf, submit_key: `bad-${Date.now()}`, service_type: 'TRANSPORT',
      customer_name: 'X', contact_name: 'Y', phone: '123',
      pickup_address: 'A', delivery_address: 'B', cargo_desc: 'C',
      weight_kg: '100', pickup_at: '2026-11-25T09:00', consent: '1',
    }).toString(),
  });
  check('PUB-02 dien thoai sai bi tu choi', badData.status === 400, `status ${badData.status}`);
  check('PUB-02 bao dung truong loi', /[ĐD]i[ệe]n tho[ạa]i|phone/i.test(badData.text), 'khong chi ro truong');

  const pass = results.filter((r) => r.ok).length;
  console.log('');
  console.log('='.repeat(60));
  console.log(`${pass}/${results.length} PASS`);
  console.log('='.repeat(60));
  process.exit(pass === results.length ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
