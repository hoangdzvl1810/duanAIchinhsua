'use strict';
/**
 * FLOW-01 (bo sung): kiem tra cac diem lech SRS qua HTTP that.
 * Chay: node --experimental-sqlite reports/flow-probe.js
 */

const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const BASE = process.env.FLOW_BASE || 'http://127.0.0.1:3020';
const DB_FILE = process.env.FLOW_DB;

const out = [];
function rec(code, desc, expected, actual, pass, evidence) {
  out.push({ code, desc, expected, actual, pass, evidence });
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${code} ${desc}`);
  console.log(`   mong doi: ${expected}`);
  console.log(`   thuc te : ${actual}`);
  if (evidence) console.log(`   bang chung: ${evidence}`);
}

class Session {
  constructor() { this.cookies = new Map(); this.csrf = null; }
  cookieHeader() { return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; '); }
  absorb(res) {
    for (const c of (res.headers.getSetCookie ? res.headers.getSetCookie() : [])) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i).trim();
      const v = pair.slice(i + 1).trim();
      if (v === '') this.cookies.delete(k); else this.cookies.set(k, v);
    }
  }
}

async function request(sess, method, p, { form, json } = {}) {
  const headers = { accept: 'text/html' };
  if (sess.cookieHeader()) headers.cookie = sess.cookieHeader();
  let body;
  if (form) { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
  if (json) { headers['content-type'] = 'application/json'; body = JSON.stringify(json); }
  const res = await fetch(BASE + p, { method, headers, body, redirect: 'manual' });
  sess.absorb(res);
  const text = await res.text();
  return { status: res.status, location: res.headers.get('location'), text };
}

async function getPage(sess, p) {
  const r = await request(sess, 'GET', p);
  const m = r.text.match(/name="_csrf"\s+value="([^"]+)"/);
  if (m) sess.csrf = m[1];
  return r;
}

async function login(sess, u, p) {
  await getPage(sess, '/auth/login');
  return request(sess, 'POST', '/auth/login', { form: { _csrf: sess.csrf, username: u, password: p } });
}

function isoNow(off = 0) { return new Date(Date.now() + off * 60000).toISOString(); }

async function main() {
  const db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA busy_timeout = 5000');
  const users = {};
  for (const u of db.prepare('SELECT id, username FROM users').all()) users[u.username] = u.id;

  const adm = new Session();
  await login(adm, 'adm', 'Adm@12345');

  // ---- ADM-03: quan ly danh muc dung chung
  let r = await getPage(adm, '/app/admin/catalog');
  rec('ADM-03', 'Man hinh quan ly danh muc dung chung (loai xe, don vi dem)', 'Co route/trang danh muc',
    `HTTP ${r.status}`, r.status === 200, `GET /app/admin/catalog -> ${r.status}`);

  // ---- ADM-06: xuat CSV cho vai tro duoc cap quyen (SAL co report.export)
  const sal = new Session();
  await login(sal, 'sal', 'Sal@12345');
  r = await request(sal, 'GET', '/app/admin/export?kind=orders');
  rec('ADM-06', 'SAL (co quyen report.export) xuat CSV danh sach don', 'HTTP 200 text/csv',
    `HTTP ${r.status}`, r.status === 200 && /Ma don/.test(r.text),
    `GET /app/admin/export?kind=orders -> ${r.status}`);

  // ---- ADM-05: chi so dashboard mo duoc danh sach chi tiet voi vai tro khac MGR
  r = await request(sal, 'GET', '/app/admin/dashboard-detail?metric=orders_new');
  rec('ADM-05', 'SAL (co dashboard.read) mo danh sach chi tiet tu dashboard', 'HTTP 200',
    `HTTP ${r.status}`, r.status === 200, `GET /app/admin/dashboard-detail -> ${r.status}`);

  // ---- WHS-04 / NFR-01: WHS khong duoc xem toan bo khach hang
  const whs = new Session();
  await login(whs, 'whs', 'Whs@12345');
  r = await request(whs, 'GET', '/app/sales/customers');
  rec('WHS-04/NFR-01', 'WHS khong duoc mo quyen xem toan bo danh sach khach hang', 'Bi tu choi (403/404)',
    `HTTP ${r.status}`, r.status >= 400, `GET /app/sales/customers as WHS -> ${r.status}`);

  // ---- ADM-02/NEG-22: dat lai mat khau phai vo hieu phien dang ton tai
  const dual = new Session();
  await login(dual, 'dual', 'Dual@12345');
  const before = await request(dual, 'GET', '/app/sales/customers');
  await getPage(adm, '/app/admin/users');
  r = await request(adm, 'POST', `/app/admin/users/${users.dual}/reset-password`, {
    form: { _csrf: adm.csrf, password: 'NewPass@2026' },
  });
  const after = await request(dual, 'GET', '/app/sales/customers');
  rec('ADM-02/NEG-22', 'Dat lai mat khau -> phien dang ton tai mat quyen ngay', 'Phien cu bi tu choi (302 ve login)',
    `truoc=${before.status}, sau=${after.status}`, before.status === 200 && after.status !== 200,
    `reset HTTP ${r.status}; phien cu van dung duoc: ${after.status === 200}`);

  // ---- ADM-02: bat buoc doi mat khau khi dang nhap lan dau
  await getPage(adm, '/app/admin/users');
  r = await request(adm, 'POST', '/app/admin/users', {
    form: {
      _csrf: adm.csrf, username: 'newstaff', display_name: 'Nhan vien moi',
      password: 'InitPass@2026', roles: 'SAL',
    },
  });
  const nu = db.prepare("SELECT * FROM users WHERE username='newstaff'").get();
  const ns = new Session();
  const loginRes = await login(ns, 'newstaff', 'InitPass@2026');
  const dash = await request(ns, 'GET', '/app/sales/requests');
  rec('ADM-02', 'Tai khoan moi (must_change_password=1) bi buoc doi mat khau truoc khi dung',
    'Chan truy cap, yeu cau doi mat khau',
    `must_change=${nu ? nu.must_change_password : '?'}, login=${loginRes.status}, vao /app/sales/requests=${dash.status}`,
    !(loginRes.status === 302 && dash.status === 200),
    'Neu van vao duoc trang nghiep vu => khong bat buoc doi mat khau');

  // ---- SRS 00 muc 5: thoi diem du kien phai o hien tai/tuong lai
  const g = new Session();
  await getPage(g, '/yeu-cau?dich_vu=TRANSPORT');
  r = await request(g, 'POST', '/yeu-cau', {
    form: {
      _csrf: g.csrf, consent: '1', service_type: 'TRANSPORT', submit_key: 'probe-past-date',
      customer_name: 'Khach Ngay Qua Khu', contact_name: 'A', phone: '0909999888',
      email: '', note: '', pickup_address: 'A', delivery_address: 'B',
      cargo_desc: 'Hang', weight_kg: '500', pickup_at: isoNow(-60 * 24 * 30),
    },
  });
  const pastReq = db.prepare("SELECT * FROM service_requests WHERE customer_name='Khach Ngay Qua Khu'").get();
  rec('SRS00§5', 'Gui nhu cau voi thoi diem lay hang 30 ngay trong qua khu', 'Bi tu choi (400), khong tao yeu cau',
    `HTTP ${r.status}, tao duoc yeu cau=${!!pastReq}`,
    !(r.status === 200 && pastReq), 'Neu tao duoc => thieu kiem tra "hien tai/tuong lai"');

  // ---- NFR-02: session secret mac dinh trong repo
  const fs = require('node:fs');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const hardcoded = /SESSION_SECRET \|\| '[^']+'/.test(appSrc);
  rec('NFR-02', 'Secret khong nam trong ma nguon', 'Khong co secret mac dinh trong repo',
    `co fallback secret trong src/app.js=${hardcoded}`, !hardcoded,
    hardcoded ? "src/app.js dung 'dev-only-secret-change-in-production' khi thieu env" : '');

  fs.writeFileSync(path.join(__dirname, 'flow-probe-results.json'),
    JSON.stringify({ generated_at: new Date().toISOString(), items: out }, null, 2));
  console.log(`\nTONG: ${out.filter((x) => x.pass).length}/${out.length} dat`);
  db.close();
}

main().catch((e) => { console.error('LOI:', e); process.exit(1); });
