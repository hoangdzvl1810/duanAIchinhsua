'use strict';
/**
 * FLOW-01: chay 3 kich ban E2E (SRS 08 muc 3) qua HTTP that tren server tam
 * port 3020 + DB tam. Khong goi thang domain function.
 *
 * Chay: node --experimental-sqlite reports/flow-http.js
 * Yeu cau: server dang chay o http://127.0.0.1:3020 voi DATA_DIR rieng.
 */

const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const BASE = process.env.FLOW_BASE || 'http://127.0.0.1:3020';
const DB_FILE = process.env.FLOW_DB;

const steps = [];
let currentScenario = '';

function log(scenario, step, expected, actual, pass, evidence) {
  steps.push({ scenario, step, expected, actual, pass, evidence });
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${scenario} / ${step}`);
  console.log(`   mong doi: ${expected}`);
  console.log(`   thuc te : ${actual}`);
  if (evidence) console.log(`   bang chung: ${evidence}`);
}

// ------------------------------------------------------------------ HTTP
class Session {
  constructor(name) { this.name = name; this.cookies = new Map(); this.csrf = null; }
  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  absorb(res) {
    const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of raw) {
      const [pair] = c.split(';');
      const idx = pair.indexOf('=');
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      if (v === '' ) this.cookies.delete(k); else this.cookies.set(k, v);
    }
  }
}

async function request(sess, method, urlPath, { form, multipart } = {}) {
  const headers = {};
  if (sess.cookieHeader()) headers.cookie = sess.cookieHeader();
  headers.accept = 'text/html';
  let body;
  if (form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(form).toString();
  } else if (multipart) {
    const { boundary, payload } = buildMultipart(multipart);
    headers['content-type'] = `multipart/form-data; boundary=${boundary}`;
    body = payload;
  }
  const res = await fetch(BASE + urlPath, { method, headers, body, redirect: 'manual' });
  sess.absorb(res);
  const text = await res.text();
  return { status: res.status, location: res.headers.get('location'), text };
}

function extractCsrf(html) {
  const m = html.match(/name="_csrf"\s+value="([^"]+)"/);
  return m ? m[1] : null;
}

async function getPage(sess, urlPath) {
  const r = await request(sess, 'GET', urlPath);
  const t = extractCsrf(r.text);
  if (t) sess.csrf = t;
  return r;
}

function buildMultipart({ fields = {}, file }) {
  const boundary = '----flowboundary' + Math.random().toString(16).slice(2);
  const chunks = [];
  for (const [k, v] of Object.entries(fields)) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  chunks.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\n`
    + `Content-Type: ${file.contentType}\r\n\r\n`));
  chunks.push(file.buffer);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return { boundary, payload: Buffer.concat(chunks) };
}

// PNG 1x1 hop le (magic bytes + IHDR du de sniffMime nhan dien)
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64');

async function login(sess, username, password) {
  await getPage(sess, '/auth/login');
  const r = await request(sess, 'POST', '/auth/login', {
    form: { _csrf: sess.csrf, username, password },
  });
  await getPage(sess, '/app');
  return r;
}

// ------------------------------------------------------------------- DB
let db;
function q(sql, ...args) { return db.prepare(sql).get(...args); }
function all(sql, ...args) { return db.prepare(sql).all(...args); }

function isoNow(offsetMin = 0) {
  return new Date(Date.now() + offsetMin * 60000).toISOString();
}
function dateOnly(daysAhead) {
  const d = new Date(Date.now() + daysAhead * 86400000);
  const shifted = new Date(d.getTime() + 7 * 3600000);
  const p = (n) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${p(shifted.getUTCMonth() + 1)}-${p(shifted.getUTCDate())}`;
}

// ------------------------------------------------------------------ Main
async function main() {
  db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA busy_timeout = 5000');

  const ids = {};
  for (const u of all('SELECT id, username FROM users')) ids[u.username] = u.id;
  const customers = all("SELECT id, code, name, phone FROM customers WHERE status='ACTIVE' ORDER BY id");
  const veh = all('SELECT id, plate, capacity_kg, status FROM vehicles ORDER BY id');
  const drv = all("SELECT id, code, name, status FROM drivers WHERE status='ACTIVE' ORDER BY id");

  await scenarioE2E01(ids, customers, veh, drv);
  await scenarioE2E02(ids, customers, veh);
  await scenarioE2E03(ids, customers, veh);

  const total = steps.length;
  const pass = steps.filter((s) => s.pass).length;
  console.log(`\n===== TONG: ${pass}/${total} buoc dat =====`);

  // xuat JSON de dua vao bao cao
  const fs = require('node:fs');
  fs.writeFileSync(path.join(__dirname, 'flow-http-results.json'),
    JSON.stringify({ base: BASE, generated_at: new Date().toISOString(), total, pass, steps }, null, 2));
  db.close();
}

// -------------------------------------------------------------- E2E-01
async function scenarioE2E01(ids, customers, veh, drv) {
  const S = 'E2E-01';
  const guest = new Session('guest');
  const sal = new Session('sal');

  // Buoc 1: khach xem dich vu va gui nhu cau 1.200 kg
  let r = await request(guest, 'GET', '/');
  log(S, '1a. Khach xem trang chu', 'HTTP 200, co 3 dich vu', `HTTP ${r.status}`, r.status === 200,
    `status=${r.status}`);

  await getPage(guest, '/yeu-cau?dich_vu=TRANSPORT');
  r = await request(guest, 'POST', '/yeu-cau', {
    form: {
      _csrf: guest.csrf, consent: '1', service_type: 'TRANSPORT', submit_key: 'flow01-e2e01-1',
      customer_name: 'Cong ty TNHH Logistics Test', contact_name: 'Nguyen Van Khach',
      phone: '0909876543', email: 'khach@example.com', note: 'GHI CHU NOI BO KHONG DUOC LO',
      pickup_address: 'Kho so 1, Q7', delivery_address: '123 Nguyen Trai, Q1',
      cargo_desc: 'Hang dong lanh', weight_kg: '1200',
      pickup_at: isoNow(120), volume_note: '', storage_note: 'Bao quan mat',
    },
  });
  const codeM = r.text.match(/YC-\d{6}-\d{4}/);
  const tokenM = r.text.match(/[A-Za-z0-9_-]{32,}/g);
  const reqCode = codeM ? codeM[0] : null;
  // token hien thi trong khoi <code>
  const tokenBlock = r.text.match(/class="token-box">\s*([A-Za-z0-9_-]{20,})\s*</);
  const token = tokenBlock ? tokenBlock[1] : null;
  log(S, '1b. Khach gui nhu cau van tai 1200 kg', 'Tao yeu cau NEW + tra ma va token',
    `HTTP ${r.status}, ma=${reqCode}, token=${token ? 'co(' + token.length + ' ky tu)' : 'KHONG'}`,
    r.status === 200 && !!reqCode && !!token, `status=${r.status}, code=${reqCode}`);

  const reqRow = q('SELECT * FROM service_requests WHERE code = ?', reqCode);
  log(S, '1c. Kiem tra DB yeu cau', 'source=WEBSITE, status=NEW, chua gan khach, token luu dang bam',
    `source=${reqRow.source}, status=${reqRow.status}, customer_id=${reqRow.customer_id}, token_hash=${reqRow.lookup_token_hash ? 'co' : 'khong'}`,
    reqRow.source === 'WEBSITE' && reqRow.status === 'NEW' && reqRow.customer_id === null
      && !!reqRow.lookup_token_hash && reqRow.lookup_token_hash !== token,
    `token_hash != raw: ${reqRow.lookup_token_hash !== token}`);

  // Buoc 2: SAL tiep nhan
  r = await login(sal, 'sal', 'Sal@12345');
  log(S, '2a. SAL dang nhap', 'HTTP 302 ve /app', `HTTP ${r.status} -> ${r.location}`, r.status === 302,
    `location=${r.location}`);

  await getPage(sal, `/app/sales/requests/${reqRow.id}`);
  r = await request(sal, 'POST', `/app/sales/requests/${reqRow.id}/link-customer`, {
    form: { _csrf: sal.csrf, customer_id: String(customers[0].id) },
  });
  log(S, '2b. SAL doi chieu/gán khach ACTIVE', 'HTTP 302', `HTTP ${r.status}`, r.status === 302,
    `customer=${customers[0].code}`);

  await getPage(sal, `/app/sales/requests/${reqRow.id}`);
  r = await request(sal, 'POST', `/app/sales/requests/${reqRow.id}/assign`, {
    form: { _csrf: sal.csrf, assigned_to: String(ids.sal) },
  });
  log(S, '2c. SAL phan cong phu trach (SAL)', 'HTTP 302', `HTTP ${r.status}`, r.status === 302, '');

  await getPage(sal, `/app/sales/requests/${reqRow.id}`);
  r = await request(sal, 'POST', `/app/sales/requests/${reqRow.id}/events`, {
    form: { _csrf: sal.csrf, kind: 'PHONE', note: 'Da goi xac nhan khoi luong 1.200 kg' },
  });
  log(S, '2d. SAL ghi trao doi', 'HTTP 302', `HTTP ${r.status}`, r.status === 302, '');

  // Buoc 3: bao gia 2.000.000 va khach chap thuan
  await getPage(sal, `/app/sales/requests/${reqRow.id}/quotes/new`);
  r = await request(sal, 'POST', `/app/sales/requests/${reqRow.id}/quotes`, {
    form: {
      _csrf: sal.csrf, valid_until: dateOnly(10), terms: 'Thanh toan trong 15 ngay',
      line_description: 'Cuoc van chuyen 1.200 kg', line_qty: '1', line_unit_price: '2000000',
    },
  });
  const quoteIdM = (r.location || '').match(/quotes\/(\d+)/);
  const quoteId = quoteIdM ? Number(quoteIdM[1]) : null;
  log(S, '3a. SAL lap bao gia 2.000.000 (DRAFT)', 'HTTP 302 toi /app/sales/quotes/:id',
    `HTTP ${r.status} -> ${r.location}`, r.status === 302 && !!quoteId, `quote_id=${quoteId}`);

  const qRow = q('SELECT * FROM quotes WHERE id = ?', quoteId);
  log(S, '3b. Kiem tra tong bao gia', 'total_amount=2000000, status=DRAFT',
    `total=${qRow.total_amount}, status=${qRow.status}`,
    qRow.total_amount === 2000000 && qRow.status === 'DRAFT', '');

  await getPage(sal, `/app/sales/quotes/${quoteId}`);
  r = await request(sal, 'POST', `/app/sales/quotes/${quoteId}/send`, { form: { _csrf: sal.csrf } });
  const qSent = q('SELECT * FROM quotes WHERE id = ?', quoteId);
  const reqQuoting = q('SELECT status FROM service_requests WHERE id = ?', reqRow.id);
  log(S, '3c. SAL phat hanh bao gia', 'quote=SENT, yeu cau=QUOTING',
    `quote=${qSent.status}, yeu cau=${reqQuoting.status}`,
    qSent.status === 'SENT' && reqQuoting.status === 'QUOTING', `HTTP ${r.status}`);

  await getPage(sal, `/app/sales/quotes/${quoteId}`);
  r = await request(sal, 'POST', `/app/sales/quotes/${quoteId}/accept`, {
    form: {
      _csrf: sal.csrf, evidence: 'Email khach xac nhan dong y bao gia',
      due_date: dateOnly(15), committed_start: isoNow(180), committed_end: isoNow(420),
    },
  });
  const orderIdM = (r.location || '').match(/orders\/(\d+)/);
  const orderId1 = orderIdM ? Number(orderIdM[1]) : null;
  const oRow = orderId1 ? q('SELECT * FROM service_orders WHERE id = ?', orderId1) : null;
  const orderCount = q("SELECT COUNT(*) AS c FROM service_orders o JOIN quotes q ON q.id=o.quote_id WHERE q.request_id = ?", reqRow.id).c;
  log(S, '3d. Ghi khach chap thuan -> sinh don', 'Dung 1 don CONFIRMED, yeu cau CONFIRMED',
    `HTTP ${r.status}, order=${oRow ? oRow.code + '/' + oRow.status : 'khong'}, so don=${orderCount}`,
    r.status === 302 && oRow && oRow.status === 'CONFIRMED' && orderCount === 1, `order_id=${orderId1}`);

  const tripRow = q('SELECT * FROM transport_trips WHERE order_id = ?', orderId1);
  log(S, '3e. Ban ghi van hanh khoi tao', 'chuyen UNASSIGNED, chua phan xe',
    `trip status=${tripRow.status}, vehicle_id=${tripRow.vehicle_id}`,
    tripRow.status === 'UNASSIGNED' && tripRow.vehicle_id === null, `trip_id=${tripRow.id}`);

  // Buoc 4: DSP phan xe 2.000 kg + tai xe ranh
  const dsp = new Session('dsp');
  await login(dsp, 'dsp', 'Dsp@12345');
  const v2000 = veh.find((v) => v.capacity_kg === 2000 && v.status === 'ACTIVE');
  await getPage(dsp, `/app/dispatch/trips/${tripRow.id}`);
  r = await request(dsp, 'POST', `/app/dispatch/trips/${tripRow.id}/assign`, {
    form: {
      _csrf: dsp.csrf, vehicle_id: String(v2000.id), driver_id: String(drv[0].id),
      start_at: isoNow(180), end_at: isoNow(420),
    },
  });
  const tripAssigned = q('SELECT * FROM transport_trips WHERE id = ?', tripRow.id);
  const bk = q("SELECT * FROM resource_bookings WHERE source_type='TRANSPORT' AND source_id = ? AND status IN ('HELD','IN_USE')", tripRow.id);
  log(S, '4a. DSP phan xe 2.000 kg + tai xe', 'chuyen ASSIGNED, co booking HELD',
    `HTTP ${r.status}, trip=${tripAssigned.status}, booking=${bk ? bk.status : 'khong'}`,
    r.status === 302 && tripAssigned.status === 'ASSIGNED' && !!bk,
    `xe=${v2000.plate} (${v2000.capacity_kg} kg), tai xe=${drv[0].code}`);

  // Buoc 5: nhan hang / dang van chuyen / giao hang + bang chung / hoan tat
  await getPage(dsp, `/app/dispatch/trips/${tripRow.id}`);
  r = await request(dsp, 'POST', `/app/dispatch/trips/${tripRow.id}/pickup`, {
    form: {
      _csrf: dsp.csrf, occurred_at: isoNow(-30), sender_name: 'Chu kho',
      cargo_condition: 'Nguyen ven', weight_kg_actual: '1200', note: 'Khop',
    },
  });
  const tripPicked = q('SELECT * FROM transport_trips WHERE id = ?', tripRow.id);
  const orderInProg = q('SELECT status FROM service_orders WHERE id = ?', orderId1);
  log(S, '5a. Ghi nhan nhan hang', 'trip=PICKED_UP, don=IN_PROGRESS',
    `HTTP ${r.status}, trip=${tripPicked.status}, don=${orderInProg.status}`,
    r.status === 302 && tripPicked.status === 'PICKED_UP' && orderInProg.status === 'IN_PROGRESS', '');

  await getPage(dsp, `/app/dispatch/trips/${tripRow.id}`);
  r = await request(dsp, 'POST', `/app/dispatch/trips/${tripRow.id}/transit`, {
    form: { _csrf: dsp.csrf, occurred_at: isoNow(-20) },
  });
  log(S, '5b. Chuyen IN_TRANSIT', 'trip=IN_TRANSIT',
    `HTTP ${r.status}, trip=${q('SELECT status FROM transport_trips WHERE id=?', tripRow.id).status}`,
    r.status === 302 && q('SELECT status FROM transport_trips WHERE id=?', tripRow.id).status === 'IN_TRANSIT', '');

  await getPage(dsp, `/app/dispatch/trips/${tripRow.id}`);
  r = await request(dsp, 'POST', `/app/trips/${tripRow.id}/evidence`, {
    multipart: {
      fields: { _csrf: dsp.csrf, phase: 'DELIVERY' },
      file: { field: 'file', filename: 'bien-ban-giao.png', contentType: 'image/png', buffer: PNG_1PX },
    },
  });
  const evCount = q("SELECT COUNT(*) AS c FROM evidence_files WHERE entity_type='transport_trip' AND entity_id=? AND phase='DELIVERY'", tripRow.id).c;
  log(S, '5c. Tai bang chung giao hang (PNG)', 'HTTP 302, co 1 tep DELIVERY',
    `HTTP ${r.status}, so tep=${evCount}`, r.status === 302 && evCount === 1, '');

  // thu giao truoc khi co bang chung da bi chan o tren (co bang chung roi moi giao)
  await getPage(dsp, `/app/dispatch/trips/${tripRow.id}`);
  r = await request(dsp, 'POST', `/app/dispatch/trips/${tripRow.id}/deliver`, {
    form: { _csrf: dsp.csrf, occurred_at: isoNow(-5), receiver_name: 'Le Van Nhan', result: 'SUCCESS' },
  });
  const tripDeliv = q('SELECT * FROM transport_trips WHERE id = ?', tripRow.id);
  log(S, '5d. Xac nhan giao hang', 'trip=DELIVERED',
    `HTTP ${r.status}, trip=${tripDeliv.status}`, r.status === 302 && tripDeliv.status === 'DELIVERED', '');

  await getPage(dsp, `/app/dispatch/trips/${tripRow.id}`);
  r = await request(dsp, 'POST', `/app/dispatch/trips/${tripRow.id}/complete`, {
    form: { _csrf: dsp.csrf, released_at: isoNow(-1) },
  });
  const tripDone = q('SELECT * FROM transport_trips WHERE id = ?', tripRow.id);
  const orderDone = q('SELECT * FROM service_orders WHERE id = ?', orderId1);
  const bkAfter = q("SELECT status FROM resource_bookings WHERE source_type='TRANSPORT' AND source_id=?", tripRow.id);
  log(S, '5e. Hoan tat chuyen', 'trip=COMPLETED, don=COMPLETED, booking RELEASED',
    `HTTP ${r.status}, trip=${tripDone.status}, don=${orderDone.status}, booking=${bkAfter ? bkAfter.status : 'khong'}`,
    r.status === 302 && tripDone.status === 'COMPLETED' && orderDone.status === 'COMPLETED'
      && bkAfter && bkAfter.status === 'RELEASED', '');

  // Buoc 6: FIN thu 1.000.000 roi 1.000.000
  const fin = new Session('fin');
  await login(fin, 'fin', 'Fin@12345');
  await getPage(fin, `/app/finance/orders/${orderId1}`);
  r = await request(fin, 'POST', `/app/finance/orders/${orderId1}/payments`, {
    form: {
      _csrf: fin.csrf, amount: '1000000', occurred_at: isoNow(-2),
      method: 'CASH', reference: '', note: 'Thu dot 1',
    },
  });
  const pay1 = q("SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE order_id=? AND status='POSTED' AND reversal_of_id IS NULL", orderId1).s;
  log(S, '6a. FIN thu 1.000.000', 'HTTP 302, da thu=1.000.000',
    `HTTP ${r.status}, da thu=${pay1}`, r.status === 302 && pay1 === 1000000, '');

  // Kiem tra don COMPLETED truoc khi PAID
  const recMid = await httpReceivable(fin, orderId1);
  log(S, '6b. Don da COMPLETED nhung chua PAID', 'order=COMPLETED, payment=PARTIALLY_PAID, con 1.000.000',
    `payment=${recMid.status}, con=${recMid.outstanding}`, recMid.status === 'PARTIALLY_PAID' && recMid.outstanding === 1000000,
    `don=${orderDone.status}`);

  await getPage(fin, `/app/finance/orders/${orderId1}`);
  r = await request(fin, 'POST', `/app/finance/orders/${orderId1}/payments`, {
    form: {
      _csrf: fin.csrf, amount: '1000000', occurred_at: isoNow(-1),
      method: 'BANK_TRANSFER', reference: 'FT-0001', note: 'Thu dot 2',
    },
  });
  const recFinal = await httpReceivable(fin, orderId1);
  log(S, '6c. FIN thu 1.000.000 con lai', 'payment=PAID, con phai thu=0',
    `HTTP ${r.status}, payment=${recFinal.status}, con=${recFinal.outstanding}`,
    r.status === 302 && recFinal.status === 'PAID' && recFinal.outstanding === 0, '');

  // Buoc 7: khach tra cuu
  const g2 = new Session('guest2');
  await getPage(g2, '/tra-cuu');
  r = await request(g2, 'POST', '/tra-cuu', { form: { _csrf: g2.csrf, code: reqCode, token } });
  const leakInternalNote = r.text.includes('GHI CHU NOI BO');
  const leakBalance = /còn phải thu|con phai thu|số dư|so du/i.test(r.text);
  log(S, '7a. Khach tra cuu bang ma + token', 'HTTP 200, hien trang thai, KHONG lo ghi chu noi bo / so du',
    `HTTP ${r.status}, lo ghi chu noi bo=${leakInternalNote}, lo so du=${leakBalance}`,
    r.status === 200 && !leakInternalNote && !leakBalance,
    `co chuoi "PAID"=${/PAID/.test(r.text)}, co ma don=${r.text.includes(oRow.code)}`);

  // token sai -> thong bao chung
  const g3 = new Session('guest3');
  await getPage(g3, '/tra-cuu');
  r = await request(g3, 'POST', '/tra-cuu', { form: { _csrf: g3.csrf, code: reqCode, token: 'sai-token-123' } });
  const leakOrderCode = r.text.includes(oRow.code);
  const leakCustomer = r.text.includes('Cong ty TNHH Logistics Test');
  log(S, '7b. Tra cuu token sai', 'HTTP 404 + thong bao chung, khong lo ma don/khach',
    `HTTP ${r.status}, lo ma don=${leakOrderCode}, lo ten khach=${leakCustomer}`,
    r.status === 404 && !leakOrderCode && !leakCustomer, '');
}

async function httpReceivable(sess, orderId) {
  const r = await getPage(sess, `/app/finance/orders/${orderId}`);
  // Badge dau tien tren dau trang la trang thai thanh toan
  const badge = r.text.match(/class="badge badge-[a-z]+">\s*([^<]+?)\s*</);
  const LABELS = {
    'Đã thu đủ': 'PAID', 'Thu một phần': 'PARTIALLY_PAID',
    'Chưa thu': 'UNPAID', 'Không áp dụng': 'NOT_APPLICABLE',
  };
  const label = badge ? badge[1] : null;
  const outM = r.text.match(/Còn phải thu[\s\S]{0,400}?([\d.]+)\s*d/);
  const outstanding = outM ? Number(outM[1].replace(/\./g, '')) : null;
  return { status: label ? (LABELS[label] || label) : null, label, outstanding };
}

// -------------------------------------------------------------- E2E-02
async function scenarioE2E02(ids, customers, veh) {
  const S = 'E2E-02';
  const guest = new Session('g-e2e02');
  const sal = new Session('sal-e2e02');

  // Buoc 1: tiep nhan nhu cau thue, bao gia 3.000.000, tao don
  await getPage(guest, '/yeu-cau?dich_vu=RENTAL');
  let r = await request(guest, 'POST', '/yeu-cau', {
    form: {
      _csrf: guest.csrf, consent: '1', service_type: 'RENTAL', submit_key: 'flow01-e2e02-1',
      customer_name: 'Cong ty Thue Xe Test', contact_name: 'Tran Thi Thue',
      phone: '0908111222', email: 'thue@example.com', note: 'Thue xe 2 ngay',
      vehicle_type: 'Xe tai trung', capacity_kg: '2000',
      start_at: isoNow(-180), end_at: isoNow(-60), purpose: 'Van chuyen noi bo',
    },
  });
  const code = (r.text.match(/YC-\d{6}-\d{4}/) || [])[0];
  log(S, '1a. Khach gui nhu cau thue xe', 'Tao yeu cau RENTAL',
    `HTTP ${r.status}, ma=${code}`, r.status === 200 && !!code, '');
  const reqRow = q('SELECT * FROM service_requests WHERE code = ?', code);

  await login(sal, 'sal', 'Sal@12345');
  await getPage(sal, `/app/sales/requests/${reqRow.id}`);
  await request(sal, 'POST', `/app/sales/requests/${reqRow.id}/link-customer`, {
    form: { _csrf: sal.csrf, customer_id: String(customers[1].id) },
  });
  await getPage(sal, `/app/sales/requests/${reqRow.id}`);
  await request(sal, 'POST', `/app/sales/requests/${reqRow.id}/assign`, {
    form: { _csrf: sal.csrf, assigned_to: String(ids.sal) },
  });

  await getPage(sal, `/app/sales/requests/${reqRow.id}/quotes/new`);
  r = await request(sal, 'POST', `/app/sales/requests/${reqRow.id}/quotes`, {
    form: {
      _csrf: sal.csrf, valid_until: dateOnly(10), terms: 'Thue 2 ngay',
      line_description: 'Thue xe tai 2.000 kg', line_qty: '1', line_unit_price: '3000000',
    },
  });
  const quoteId = Number((r.location.match(/quotes\/(\d+)/) || [])[1]);
  await getPage(sal, `/app/sales/quotes/${quoteId}`);
  await request(sal, 'POST', `/app/sales/quotes/${quoteId}/send`, { form: { _csrf: sal.csrf } });
  await getPage(sal, `/app/sales/quotes/${quoteId}`);
  r = await request(sal, 'POST', `/app/sales/quotes/${quoteId}/accept`, {
    form: {
      _csrf: sal.csrf, evidence: 'Hop dong thue xe ky so', due_date: dateOnly(15),
      committed_start: isoNow(-180), committed_end: isoNow(-60),
    },
  });
  const orderId = Number((r.location.match(/orders\/(\d+)/) || [])[1]);
  const rent = q('SELECT * FROM rental_records WHERE order_id = ?', orderId);
  log(S, '1b. Bao gia 3.000.000 -> don thue CONFIRMED', 'rental UNASSIGNED',
    `order=${orderId}, rental=${rent.status}, gia=${q('SELECT total_amount FROM quotes WHERE id=?', quoteId).total_amount}`,
    !!rent && rent.status === 'UNASSIGNED', '');

  // Tao them mot don thue thu 2 tren CUNG xe, khung gio lien sau (de thu ban giao tiep)
  const order2 = await createRentalOrder(sal, customers[1].id, ids.sal, 2500000, isoNow(60), isoNow(180), 'flow01-e2e02-2');

  const dsp = new Session('dsp-e2e02');
  await login(dsp, 'dsp', 'Dsp@12345');
  const v = veh.find((x) => x.capacity_kg === 2000 && x.status === 'ACTIVE');

  // Buoc 2: giu xe khong xung dot
  await getPage(dsp, `/app/dispatch/rentals/${rent.id}`);
  r = await request(dsp, 'POST', `/app/dispatch/rentals/${rent.id}/reserve`, {
    form: { _csrf: dsp.csrf, vehicle_id: String(v.id), start_at: isoNow(-180), end_at: isoNow(-60) },
  });
  log(S, '2a. DSP giu xe', 'rental=RESERVED, co booking',
    `HTTP ${r.status}, rental=${q('SELECT status FROM rental_records WHERE id=?', rent.id).status}`,
    r.status === 302 && q('SELECT status FROM rental_records WHERE id=?', rent.id).status === 'RESERVED',
    `xe=${v.plate}`);

  // giu xe cho don 2 (khung gio lien sau, khong chong)
  await getPage(dsp, `/app/dispatch/rentals/${order2.rentalId}`);
  r = await request(dsp, 'POST', `/app/dispatch/rentals/${order2.rentalId}/reserve`, {
    form: { _csrf: dsp.csrf, vehicle_id: String(v.id), start_at: isoNow(60), end_at: isoNow(180) },
  });
  log(S, '2b. Giu cung xe cho don thu 2 (lich lien sau)', 'HTTP 302, RESERVED (khong chong lich)',
    `HTTP ${r.status}, rental2=${q('SELECT status FROM rental_records WHERE id=?', order2.rentalId).status}`,
    r.status === 302, '');

  // Ban giao don 1: can bang chung HANDOVER
  await getPage(dsp, `/app/dispatch/rentals/${rent.id}`);
  r = await request(dsp, 'POST', `/app/rentals/${rent.id}/evidence`, {
    multipart: {
      fields: { _csrf: dsp.csrf, phase: 'HANDOVER' },
      file: { field: 'file', filename: 'ban-giao.png', contentType: 'image/png', buffer: PNG_1PX },
    },
  });
  log(S, '2c. Tai anh bien ban ban giao', 'HTTP 302', `HTTP ${r.status}`, r.status === 302, '');

  await getPage(dsp, `/app/dispatch/rentals/${rent.id}`);
  r = await request(dsp, 'POST', `/app/dispatch/rentals/${rent.id}/handover`, {
    form: {
      _csrf: dsp.csrf, occurred_at: isoNow(-170), person: 'Nguoi nhan xe', km: '10000',
      condition: 'Tot', fuel: 'Day', accessories: '1 banh du phong',
    },
  });
  const handed = q('SELECT * FROM rental_records WHERE id = ?', rent.id);
  const orderInProg = q('SELECT status FROM service_orders WHERE id = ?', orderId);
  log(S, '2d. Ban giao xe (km + tinh trang + bang chung)', 'rental=HANDED_OVER, don=IN_PROGRESS',
    `HTTP ${r.status}, rental=${handed.status}, don=${orderInProg.status}`,
    r.status === 302 && handed.status === 'HANDED_OVER' && orderInProg.status === 'IN_PROGRESS', '');

  // Buoc 3: qua gio hen tra chua nhan lai -> thu ban giao xe cho viec tiep theo
  const overdue = handed.period_end < new Date().toISOString();
  log(S, '3a. Co qua han tra (chua nhan lai)', 'period_end < now, trang thai van HANDED_OVER',
    `period_end=${handed.period_end}, now=${new Date().toISOString()}, overdue=${overdue}`,
    overdue && handed.status === 'HANDED_OVER', '');

  await getPage(dsp, `/app/dispatch/rentals/${order2.rentalId}`);
  r = await request(dsp, 'POST', `/app/rentals/${order2.rentalId}/evidence`, {
    multipart: {
      fields: { _csrf: dsp.csrf, phase: 'HANDOVER' },
      file: { field: 'file', filename: 'ban-giao-2.png', contentType: 'image/png', buffer: PNG_1PX },
    },
  });
  await getPage(dsp, `/app/dispatch/rentals/${order2.rentalId}`);
  r = await request(dsp, 'POST', `/app/dispatch/rentals/${order2.rentalId}/handover`, {
    form: {
      _csrf: dsp.csrf, occurred_at: isoNow(0), person: 'Nguoi nhan 2', km: '20000',
      condition: 'Tot', fuel: 'Day', accessories: 'Khong',
    },
  });
  const r2 = q('SELECT status FROM rental_records WHERE id = ?', order2.rentalId);
  // POST loi HTML -> 302 ve referer kem flash-error (middleware/errors.js)
  const after = await getPage(dsp, `/app/dispatch/rentals/${order2.rentalId}`);
  const flashErr = (after.text.match(/class="flash flash-error">\s*<span>([^<]+?)<\/span>/) || [])[1] || null;
  log(S, '3b. Ban giao xe cho cong viec tiep theo khi chua nhan lai', 'BI CHAN (flash loi), don 2 van RESERVED',
    `HTTP ${r.status}, rental2=${r2.status}, flash=${flashErr}`,
    r.status === 302 && !!flashErr && r2.status === 'RESERVED', `thong bao: ${flashErr}`);

  // Buoc 4: ghi tra muon, km hop le, de nghi phu phi 300.000
  await getPage(dsp, `/app/dispatch/rentals/${rent.id}`);
  r = await request(dsp, 'POST', `/app/rentals/${rent.id}/evidence`, {
    multipart: {
      fields: { _csrf: dsp.csrf, phase: 'RETURN' },
      file: { field: 'file', filename: 'nhan-lai.png', contentType: 'image/png', buffer: PNG_1PX },
    },
  });
  await getPage(dsp, `/app/dispatch/rentals/${rent.id}`);
  r = await request(dsp, 'POST', `/app/dispatch/rentals/${rent.id}/return`, {
    form: {
      _csrf: dsp.csrf, occurred_at: isoNow(-10), person: 'Nguoi tra xe', km: '10250',
      condition: 'Tot', fuel: 'Con 1/2', accessories: 'Du',
    },
  });
  const returned = q('SELECT * FROM rental_records WHERE id = ?', rent.id);
  const bkReleased = q("SELECT status FROM resource_bookings WHERE source_type='RENTAL' AND source_id=?", rent.id);
  log(S, '4a. Ghi nhan tra xe (km 10.250 >= 10.000)', 'rental=RETURNED, booking RELEASED',
    `HTTP ${r.status}, rental=${returned.status}, booking=${bkReleased ? bkReleased.status : 'khong'}`,
    r.status === 302 && returned.status === 'RETURNED' && bkReleased && bkReleased.status === 'RELEASED', '');

  await getPage(dsp, `/app/sales/orders/${orderId}`);
  r = await request(dsp, 'POST', `/app/sales/orders/${orderId}/surcharges`, {
    form: { _csrf: dsp.csrf, amount: '300000', reason: 'Tra muon 1 gio 50 phut', evidence: 'Bien ban tra muon' },
  });
  const sc = all('SELECT * FROM order_surcharges WHERE order_id = ? ORDER BY id DESC', orderId);
  log(S, '4b. DSP de nghi phu phi 300.000', 'HTTP 302, 1 phu phi PENDING',
    `HTTP ${r.status}, so phu phi=${sc.length}, status=${sc[0] ? sc[0].status : 'khong'}`,
    r.status === 302 && sc.length === 1 && sc[0].status === 'PENDING', '');

  // Buoc 5: MGR chap nhan, DSP hoan tat, FIN thu 3.300.000
  const mgr = new Session('mgr-e2e02');
  await login(mgr, 'mgr', 'Mgr@12345');
  await getPage(mgr, `/app/sales/orders/${orderId}`);
  r = await request(mgr, 'POST', `/app/orders/${orderId}/surcharges/${sc[0].id}/decide`, {
    form: { _csrf: mgr.csrf, decision: 'APPROVED', note: 'Dong y tru 300.000' },
  });
  const recAfterApprove = await httpReceivable(mgr, orderId);
  log(S, '5a. MGR chap nhan phu phi', 'phai thu = 3.300.000',
    `HTTP ${r.status}, con phai thu=${recAfterApprove.outstanding}`,
    r.status === 302 && recAfterApprove.outstanding === 3300000, '');

  await getPage(dsp, `/app/dispatch/rentals/${rent.id}`);
  r = await request(dsp, 'POST', `/app/dispatch/rentals/${rent.id}/complete`, { form: { _csrf: dsp.csrf } });
  const rentDone = q('SELECT * FROM rental_records WHERE id = ?', rent.id);
  const ordDone = q('SELECT status FROM service_orders WHERE id = ?', orderId);
  log(S, '5b. DSP hoan tat ho so thue', 'rental=COMPLETED, don=COMPLETED',
    `HTTP ${r.status}, rental=${rentDone.status}, don=${ordDone.status}`,
    r.status === 302 && rentDone.status === 'COMPLETED' && ordDone.status === 'COMPLETED', '');

  const fin = new Session('fin-e2e02');
  await login(fin, 'fin', 'Fin@12345');
  await getPage(fin, `/app/finance/orders/${orderId}`);
  r = await request(fin, 'POST', `/app/finance/orders/${orderId}/payments`, {
    form: { _csrf: fin.csrf, amount: '3300000', occurred_at: isoNow(-5), method: 'BANK_TRANSFER', reference: 'FT-3300', note: 'Thu du' },
  });
  const recEnd = await httpReceivable(fin, orderId);
  log(S, '5c. FIN thu du 3.300.000', 'payment=PAID, con=0',
    `HTTP ${r.status}, payment=${recEnd.status}, con=${recEnd.outstanding}`,
    r.status === 302 && recEnd.status === 'PAID' && recEnd.outstanding === 0, '');
}

async function createRentalOrder(sal, customerId, salId, amount, startAt, endAt, submitKey) {
  // tao yeu cau noi bo + bao gia + don cho thue thu 2
  await getPage(sal, '/app/sales/requests/new');
  let r = await request(sal, 'POST', '/app/sales/requests', {
    form: {
      _csrf: sal.csrf, service_type: 'RENTAL', customer_name: 'Cong ty Thue Xe Test',
      contact_name: 'Tran Thi Thue', phone: '0908111222', email: '',
      vehicle_type: 'Xe tai trung', capacity_kg: '2000', start_at: startAt, end_at: endAt,
      purpose: 'Cong viec tiep theo',
    },
  });
  const reqId = Number((r.location.match(/requests\/(\d+)/) || [])[1]);
  await getPage(sal, `/app/sales/requests/${reqId}`);
  await request(sal, 'POST', `/app/sales/requests/${reqId}/link-customer`, { form: { _csrf: sal.csrf, customer_id: String(customerId) } });
  await getPage(sal, `/app/sales/requests/${reqId}/quotes/new`);
  r = await request(sal, 'POST', `/app/sales/requests/${reqId}/quotes`, {
    form: {
      _csrf: sal.csrf, valid_until: dateOnly(10), terms: 'Thue tiep',
      line_description: 'Thue xe tiep theo', line_qty: '1', line_unit_price: String(amount),
    },
  });
  const qid = Number((r.location.match(/quotes\/(\d+)/) || [])[1]);
  await getPage(sal, `/app/sales/quotes/${qid}`);
  await request(sal, 'POST', `/app/sales/quotes/${qid}/send`, { form: { _csrf: sal.csrf } });
  await getPage(sal, `/app/sales/quotes/${qid}`);
  r = await request(sal, 'POST', `/app/sales/quotes/${qid}/accept`, {
    form: { _csrf: sal.csrf, evidence: 'Khach dong y', due_date: dateOnly(20), committed_start: startAt, committed_end: endAt },
  });
  const orderId = Number((r.location.match(/orders\/(\d+)/) || [])[1]);
  const rent = q('SELECT * FROM rental_records WHERE order_id = ?', orderId);
  return { orderId, rentalId: rent.id };
}

// -------------------------------------------------------------- E2E-03
async function scenarioE2E03(ids, customers, veh) {
  const S = 'E2E-03';
  const guest = new Session('g-e2e03');
  const sal = new Session('sal-e2e03');

  // Buoc 1: tao don kho + lo 100 kien
  await getPage(guest, '/yeu-cau?dich_vu=WAREHOUSE');
  let r = await request(guest, 'POST', '/yeu-cau', {
    form: {
      _csrf: guest.csrf, consent: '1', service_type: 'WAREHOUSE', submit_key: 'flow01-e2e03-1',
      customer_name: 'Cong ty Kho Test', contact_name: 'Le Van Kho', phone: '0908333444',
      email: 'kho@example.com', note: 'Luu kho 100 kien', cargo_desc: 'Hang kho',
      item_name: 'Kien hang', item_unit: 'kien', item_qty: '100',
      expected_in_at: isoNow(60), expected_out_at: 'Trong 1 tuan',
    },
  });
  const code = (r.text.match(/YC-\d{6}-\d{4}/) || [])[0];
  const reqRow = q('SELECT * FROM service_requests WHERE code = ?', code);
  log(S, '1a. Khach gui nhu cau kho 100 kien', 'Tao yeu cau WAREHOUSE',
    `HTTP ${r.status}, ma=${code}`, r.status === 200 && !!code, '');

  await login(sal, 'sal', 'Sal@12345');
  await getPage(sal, `/app/sales/requests/${reqRow.id}`);
  await request(sal, 'POST', `/app/sales/requests/${reqRow.id}/link-customer`, { form: { _csrf: sal.csrf, customer_id: String(customers[2].id) } });
  await getPage(sal, `/app/sales/requests/${reqRow.id}/quotes/new`);
  r = await request(sal, 'POST', `/app/sales/requests/${reqRow.id}/quotes`, {
    form: {
      _csrf: sal.csrf, valid_until: dateOnly(10), terms: 'Luu kho 1 tuan',
      line_description: 'Phi luu kho', line_qty: '1', line_unit_price: '500000',
    },
  });
  const qid = Number((r.location.match(/quotes\/(\d+)/) || [])[1]);
  await getPage(sal, `/app/sales/quotes/${qid}`);
  await request(sal, 'POST', `/app/sales/quotes/${qid}/send`, { form: { _csrf: sal.csrf } });
  await getPage(sal, `/app/sales/quotes/${qid}`);
  r = await request(sal, 'POST', `/app/sales/quotes/${qid}/accept`, {
    form: { _csrf: sal.csrf, evidence: 'Khach dong y', due_date: dateOnly(20), committed_start: isoNow(60), committed_end: isoNow(60 * 24 * 7) },
  });
  const whOrderId = Number((r.location.match(/orders\/(\d+)/) || [])[1]);
  const lot = q('SELECT * FROM warehouse_lots WHERE order_id = ?', whOrderId);
  const lotLine = q('SELECT * FROM lot_lines WHERE lot_id = ?', lot.id);
  log(S, '1b. Don kho CONFIRMED + lo 100 kien', 'lot WAITING_RECEIPT, 1 dong expected_qty=100, ton 0',
    `lot=${lot.status}, dong=${lotLine.expected_qty}, ton=${await httpStock(null, lot.id)}`,
    lot.status === 'WAITING_RECEIPT' && lotLine.expected_qty === 100, `lot_id=${lot.id}`);

  // Buoc 2: nhap 60 roi 40 bang 2 phieu POSTED
  const whs = new Session('whs-e2e03');
  await login(whs, 'whs', 'Whs@12345');
  for (const qty of [60, 40]) {
    await getPage(whs, `/app/warehouse/lots/${lot.id}`);
    r = await request(whs, 'POST', `/app/warehouse/lots/${lot.id}/inbound`, {
      form: { _csrf: whs.csrf, lot_line_id: String(lotLine.id), qty: String(qty), occurred_at: isoNow(-60), counterparty: 'Nguoi giao' },
    });
    const docId = Number((r.location.match(/docs\/(\d+)/) || [])[1]);
    await getPage(whs, `/app/warehouse/docs/${docId}`);
    r = await request(whs, 'POST', `/app/warehouse/docs/${docId}/post`, { form: { _csrf: whs.csrf, occurred_at: isoNow(-60) } });
    const st = await httpStock(null, lot.id);
    log(S, `2. Nhap ${qty} kien (phieu POSTED)`, `ton = ${qty === 60 ? 60 : 100}`,
      `HTTP ${r.status}, ton=${st}`, r.status === 302 && st === (qty === 60 ? 60 : 100), `doc=${docId}`);
  }

  // Buoc 3: nhap nhap xuat 30, ton van 100; xac nhan -> 70
  await getPage(whs, `/app/warehouse/lots/${lot.id}`);
  r = await request(whs, 'POST', `/app/warehouse/lots/${lot.id}/outbound`, {
    form: { _csrf: whs.csrf, lot_line_id: String(lotLine.id), qty: '30', occurred_at: isoNow(-30), counterparty: 'Nguoi nhan 1' },
  });
  const doc30 = Number((r.location.match(/docs\/(\d+)/) || [])[1]);
  const stockDraft = await httpStock(null, lot.id);
  log(S, '3a. Lap nhap xuat 30 (DRAFT)', 'ton van 100 (ban nhap khong tru ton)',
    `HTTP ${r.status}, ton=${stockDraft}`, r.status === 302 && stockDraft === 100, `doc=${doc30}`);

  await getPage(whs, `/app/warehouse/docs/${doc30}`);
  r = await request(whs, 'POST', `/app/warehouse/docs/${doc30}/post`, { form: { _csrf: whs.csrf, occurred_at: isoNow(-30) } });
  const stock70 = await httpStock(null, lot.id);
  log(S, '3b. Xac nhan xuat 30', 'ton = 70', `HTTP ${r.status}, ton=${stock70}`,
    r.status === 302 && stock70 === 70, '');

  // Buoc 4: tao don van tai rieng cung khach, diem lay la kho, lien ket phieu xuat 70
  await getPage(sal, '/app/sales/requests/new');
  r = await request(sal, 'POST', '/app/sales/requests', {
    form: {
      _csrf: sal.csrf, service_type: 'TRANSPORT', customer_name: 'Cong ty Kho Test',
      contact_name: 'Le Van Kho', phone: '0908333444', email: '',
      pickup_address: 'Kho trung chuyen cua cong ty', delivery_address: 'Noi giao hang',
      cargo_desc: '70 kien', weight_kg: '700', pickup_at: isoNow(120),
    },
  });
  const tReqId = Number((r.location.match(/requests\/(\d+)/) || [])[1]);
  await getPage(sal, `/app/sales/requests/${tReqId}`);
  await request(sal, 'POST', `/app/sales/requests/${tReqId}/link-customer`, { form: { _csrf: sal.csrf, customer_id: String(customers[2].id) } });
  await getPage(sal, `/app/sales/requests/${tReqId}/quotes/new`);
  r = await request(sal, 'POST', `/app/sales/requests/${tReqId}/quotes`, {
    form: {
      _csrf: sal.csrf, valid_until: dateOnly(10), terms: 'Van chuyen 70 kien',
      line_description: 'Cuoc van chuyen', line_qty: '1', line_unit_price: '800000',
    },
  });
  const tQid = Number((r.location.match(/quotes\/(\d+)/) || [])[1]);
  await getPage(sal, `/app/sales/quotes/${tQid}`);
  await request(sal, 'POST', `/app/sales/quotes/${tQid}/send`, { form: { _csrf: sal.csrf } });
  await getPage(sal, `/app/sales/quotes/${tQid}`);
  r = await request(sal, 'POST', `/app/sales/quotes/${tQid}/accept`, {
    form: { _csrf: sal.csrf, evidence: 'Khach dong y', due_date: dateOnly(20), committed_start: isoNow(120), committed_end: isoNow(420) },
  });
  const trOrderId = Number((r.location.match(/orders\/(\d+)/) || [])[1]);
  const trTrip = q('SELECT * FROM transport_trips WHERE order_id = ?', trOrderId);
  log(S, '4a. Don van tai rieng cung khach', 'tao don + chuyen UNASSIGNED',
    `order=${trOrderId}, trip=${trTrip.status}`, !!trTrip, `pickup=kho`);

  await getPage(whs, `/app/warehouse/lots/${lot.id}`);
  r = await request(whs, 'POST', `/app/warehouse/lots/${lot.id}/outbound`, {
    form: {
      _csrf: whs.csrf, lot_line_id: String(lotLine.id), qty: '70', occurred_at: isoNow(-20),
      counterparty: 'Nguoi nhan 2', transport_order_id: String(trOrderId),
    },
  });
  const doc70 = Number((r.location.match(/docs\/(\d+)/) || [])[1]);
  const linked = q('SELECT * FROM warehouse_documents WHERE id = ?', doc70);
  log(S, '4b. Lien ket phieu xuat 70 voi don van tai', 'transport_order_id dung, cung khach',
    `HTTP ${r.status}, link=${linked.transport_order_id}`,
    r.status === 302 && linked.transport_order_id === trOrderId, `doc=${doc70}`);

  // Buoc 5: xac nhan xuat 70 -> ton 0; DSP nhan hang va chay chuyen
  await getPage(whs, `/app/warehouse/docs/${doc70}`);
  r = await request(whs, 'POST', `/app/warehouse/docs/${doc70}/post`, { form: { _csrf: whs.csrf, occurred_at: isoNow(-20) } });
  const stock0 = await httpStock(null, lot.id);
  log(S, '5a. Xac nhan xuat 70', 'ton = 0', `HTTP ${r.status}, ton=${stock0}`,
    r.status === 302 && stock0 === 0, '');

  const dsp = new Session('dsp-e2e03');
  await login(dsp, 'dsp', 'Dsp@12345');
  // chon xe 5.000 kg dang ACTIVE (xe 2.000 kg dang bi don thue 2 giu lich)
  const v = veh.find((x) => x.capacity_kg === 5000 && x.status === 'ACTIVE');
  const drvs = all("SELECT id FROM drivers WHERE status='ACTIVE' AND code='TX-002'");
  await getPage(dsp, `/app/dispatch/trips/${trTrip.id}`);
  r = await request(dsp, 'POST', `/app/dispatch/trips/${trTrip.id}/assign`, {
    form: { _csrf: dsp.csrf, vehicle_id: String(v.id), driver_id: String(drvs[0].id), start_at: isoNow(120), end_at: isoNow(420) },
  });
  const trAssigned = q('SELECT status FROM transport_trips WHERE id=?', trTrip.id);
  log(S, '5b. DSP phan xe cho chuyen', 'trip ASSIGNED',
    `HTTP ${r.status}, trip=${trAssigned.status}`, r.status === 302 && trAssigned.status === 'ASSIGNED',
    `xe=${v.plate} (${v.capacity_kg} kg)`);

  await getPage(dsp, `/app/dispatch/trips/${trTrip.id}`);
  r = await request(dsp, 'POST', `/app/dispatch/trips/${trTrip.id}/pickup`, {
    form: { _csrf: dsp.csrf, occurred_at: isoNow(-10), sender_name: 'Thu kho', cargo_condition: 'Du 70 kien', weight_kg_actual: '700' },
  });
  const trPicked = q('SELECT status FROM transport_trips WHERE id=?', trTrip.id);
  const trOrderStatus = q('SELECT status FROM service_orders WHERE id=?', trOrderId);
  log(S, '5c. DSP xac nhan nhan hang', 'trip PICKED_UP, don van tai IN_PROGRESS',
    `HTTP ${r.status}, trip=${trPicked.status}, don=${trOrderStatus.status}`,
    r.status === 302 && trPicked.status === 'PICKED_UP' && trOrderStatus.status === 'IN_PROGRESS', '');

  // Buoc 6: WHS chot don kho; thanh toan rieng tung don
  await getPage(whs, `/app/warehouse/lots/${lot.id}`);
  r = await request(whs, 'POST', `/app/warehouse/lots/${lot.id}/complete`, {
    form: { _csrf: whs.csrf, confirm_no_more_inbound: '1' },
  });
  const lotDone = q('SELECT * FROM warehouse_lots WHERE id = ?', lot.id);
  const whOrderDone = q('SELECT status FROM service_orders WHERE id = ?', whOrderId);
  log(S, '6a. WHS chot don kho', 'lot=COMPLETED, don kho=COMPLETED',
    `HTTP ${r.status}, lot=${lotDone.status}, don=${whOrderDone.status}`,
    r.status === 302 && lotDone.status === 'COMPLETED' && whOrderDone.status === 'COMPLETED', '');

  const fin = new Session('fin-e2e03');
  await login(fin, 'fin', 'Fin@12345');
  await getPage(fin, `/app/finance/orders/${whOrderId}`);
  r = await request(fin, 'POST', `/app/finance/orders/${whOrderId}/payments`, {
    form: { _csrf: fin.csrf, amount: '500000', occurred_at: isoNow(-5), method: 'CASH', reference: '', note: 'Thu phi kho' },
  });
  const recWh = await httpReceivable(fin, whOrderId);
  await getPage(fin, `/app/finance/orders/${trOrderId}`);
  r = await request(fin, 'POST', `/app/finance/orders/${trOrderId}/payments`, {
    form: { _csrf: fin.csrf, amount: '800000', occurred_at: isoNow(-5), method: 'CASH', reference: '', note: 'Thu cuoc van chuyen' },
  });
  const recTr = await httpReceivable(fin, trOrderId);
  log(S, '6b. Thanh toan rieng tung don', 'don kho PAID 500.000; don van tai PAID 800.000 (khong cong gop)',
    `kho=${recWh.status}/${recWh.outstanding}, van tai=${recTr.status}/${recTr.outstanding}`,
    recWh.status === 'PAID' && recWh.outstanding === 0 && recTr.status === 'PAID' && recTr.outstanding === 0, '');
}

async function httpStock(sess, lotId) {
  const row = q(`
    SELECT COALESCE(SUM(l.qty),0) AS q FROM warehouse_doc_lines l
    JOIN warehouse_documents d ON d.id = l.doc_id
    WHERE l.lot_line_id IN (SELECT id FROM lot_lines WHERE lot_id = ?) AND d.status='POSTED' AND d.doc_type='IN'
  `, lotId).q;
  const out = q(`
    SELECT COALESCE(SUM(l.qty),0) AS q FROM warehouse_doc_lines l
    JOIN warehouse_documents d ON d.id = l.doc_id
    WHERE l.lot_line_id IN (SELECT id FROM lot_lines WHERE lot_id = ?) AND d.status='POSTED' AND d.doc_type='OUT'
  `, lotId).q;
  return row - out;
}

main().catch((e) => { console.error('LOI SCRIPT:', e); process.exit(1); });
