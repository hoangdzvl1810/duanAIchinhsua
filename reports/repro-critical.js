'use strict';
/**
 * REPRO-01: tai hien 4 phat hien nghiem trong cua kien truc su qua HTTP that.
 *
 * Chay: node --experimental-sqlite reports/repro-critical.js
 * Yeu cau: server tam o http://127.0.0.1:3022 voi DATA_DIR rieng (DB da seed).
 *
 * KHONG goi thang domain function: moi thao tac deu qua route nhu nguoi dung.
 * Chi doc DB de lam bang chung truoc/sau.
 */

const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const BASE = process.env.REPRO_BASE || 'http://127.0.0.1:3022';
const DB_FILE = process.env.REPRO_DB;

// ------------------------------------------------------------------ ket qua
const cases = [];
function record(code, title, srs, expected, actual, evidence, verdict) {
  cases.push({ code, title, srs, expected, actual, evidence, verdict });
  console.log(`\n[${verdict}] ${code} — ${title}`);
  console.log(`   SRS     : ${srs}`);
  console.log(`   mong doi: ${expected}`);
  console.log(`   thuc te : ${actual}`);
  console.log(`   bang chung: ${evidence}`);
}

// ------------------------------------------------------------------ HTTP
class Session {
  constructor(name) { this.name = name; this.cookies = new Map(); this.csrf = null; }
  cookieHeader() { return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; '); }
  absorb(res) {
    const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of raw) {
      const [pair] = c.split(';');
      const idx = pair.indexOf('=');
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      if (v === '') this.cookies.delete(k); else this.cookies.set(k, v);
    }
  }
}

async function request(sess, method, urlPath, { form, multipart } = {}) {
  const headers = { accept: 'text/html' };
  if (sess.cookieHeader()) headers.cookie = sess.cookieHeader();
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
  const boundary = '----reprob' + Math.random().toString(16).slice(2);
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

async function flashAfter(sess, urlPath) {
  const r = await getPage(sess, urlPath);
  const err = (r.text.match(/class="flash flash-error">\s*<span>([^<]+?)<\/span>/) || [])[1] || null;
  const ok = (r.text.match(/class="flash flash-success">\s*<span>([^<]+?)<\/span>/) || [])[1] || null;
  return { err, ok, status: r.status };
}

// ------------------------------------------------------------------- DB
let db;
function q(sql, ...args) { return db.prepare(sql).get(...args); }
function all(sql, ...args) { return db.prepare(sql).all(...args); }

function isoNow(offsetMin = 0) { return new Date(Date.now() + offsetMin * 60000).toISOString(); }
function dateOnly(daysAhead) {
  const d = new Date(Date.now() + daysAhead * 86400000 + 7 * 3600000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

function stockOfLotLine(lotLineId) {
  const inQ = q(`SELECT COALESCE(SUM(l.qty),0) AS s FROM warehouse_doc_lines l
    JOIN warehouse_documents d ON d.id=l.doc_id
    WHERE l.lot_line_id=? AND d.status='POSTED' AND d.doc_type='IN'`, lotLineId).s;
  const outQ = q(`SELECT COALESCE(SUM(l.qty),0) AS s FROM warehouse_doc_lines l
    JOIN warehouse_documents d ON d.id=l.doc_id
    WHERE l.lot_line_id=? AND d.status='POSTED' AND d.doc_type='OUT'`, lotLineId).s;
  return { inQ, outQ, onHand: inQ - outQ };
}

// --------------------------------------------------------------- tao don
async function newRequest(sal, fields) {
  await getPage(sal, '/app/sales/requests/new');
  const r = await request(sal, 'POST', '/app/sales/requests', {
    form: { _csrf: sal.csrf, ...fields },
  });
  const id = Number((r.location.match(/requests\/(\d+)/) || [])[1]);
  if (!id) throw new Error('Khong tao duoc yeu cau: HTTP ' + r.status + ' ' + r.location);
  return id;
}

async function quoteAndAccept(sal, reqId, { customerId, amount, start, end, desc }) {
  await getPage(sal, `/app/sales/requests/${reqId}`);
  await request(sal, 'POST', `/app/sales/requests/${reqId}/link-customer`, {
    form: { _csrf: sal.csrf, customer_id: String(customerId) },
  });
  await getPage(sal, `/app/sales/requests/${reqId}/quotes/new`);
  let r = await request(sal, 'POST', `/app/sales/requests/${reqId}/quotes`, {
    form: {
      _csrf: sal.csrf, valid_until: dateOnly(10), terms: 'REPRO',
      line_description: desc, line_qty: '1', line_unit_price: String(amount),
    },
  });
  const quoteId = Number((r.location.match(/quotes\/(\d+)/) || [])[1]);
  if (!quoteId) throw new Error('Khong tao duoc bao gia: HTTP ' + r.status + ' ' + r.location);
  await getPage(sal, `/app/sales/quotes/${quoteId}`);
  await request(sal, 'POST', `/app/sales/quotes/${quoteId}/send`, { form: { _csrf: sal.csrf } });
  await getPage(sal, `/app/sales/quotes/${quoteId}`);
  r = await request(sal, 'POST', `/app/sales/quotes/${quoteId}/accept`, {
    form: {
      _csrf: sal.csrf, evidence: 'Khach dong y (REPRO)', due_date: dateOnly(20),
      committed_start: start, committed_end: end,
    },
  });
  const orderId = Number((r.location.match(/orders\/(\d+)/) || [])[1]);
  if (!orderId) throw new Error('Khong tao duoc don: HTTP ' + r.status + ' ' + r.location);
  return { quoteId, orderId };
}

async function makeTransportOrder(sal, { customerId, amount, pickupAt, endAt, desc }) {
  const reqId = await newRequest(sal, {
    service_type: 'TRANSPORT', customer_name: 'KH Repro Van Tai', contact_name: 'Nguoi Gui',
    phone: '0909000111', email: '', pickup_address: 'Kho so 1 Repro',
    delivery_address: 'Dia chi giao Repro', cargo_desc: 'Hang repro', weight_kg: '100',
    pickup_at: pickupAt,
  });
  const { orderId } = await quoteAndAccept(sal, reqId, {
    customerId, amount, start: pickupAt, end: endAt, desc,
  });
  const trip = q('SELECT * FROM transport_trips WHERE order_id = ?', orderId);
  return { orderId, tripId: trip.id, trip };
}

async function makeRentalOrder(sal, { customerId, amount, start, end }) {
  const reqId = await newRequest(sal, {
    service_type: 'RENTAL', customer_name: 'KH Repro Thue Xe', contact_name: 'Nguoi Thue',
    phone: '0909000222', email: '', vehicle_type: 'Xe tai trung', capacity_kg: '2000',
    start_at: start, end_at: end, purpose: 'Repro BR-09',
  });
  const { orderId } = await quoteAndAccept(sal, reqId, {
    customerId, amount, start, end, desc: 'Thue xe repro',
  });
  const rental = q('SELECT * FROM rental_records WHERE order_id = ?', orderId);
  return { orderId, rentalId: rental.id, rental };
}

async function handoverRental(dsp, rentalId, occurredAt, km) {
  await getPage(dsp, `/app/dispatch/rentals/${rentalId}`);
  await request(dsp, 'POST', `/app/rentals/${rentalId}/evidence`, {
    multipart: {
      fields: { _csrf: dsp.csrf, phase: 'HANDOVER' },
      file: { field: 'file', filename: 'bg.png', contentType: 'image/png', buffer: PNG_1PX },
    },
  });
  await getPage(dsp, `/app/dispatch/rentals/${rentalId}`);
  return request(dsp, 'POST', `/app/dispatch/rentals/${rentalId}/handover`, {
    form: {
      _csrf: dsp.csrf, occurred_at: occurredAt, person: 'Nguoi nhan', km: String(km),
      condition: 'Tot', fuel: 'Day', accessories: 'Du',
    },
  });
}

// ------------------------------------------------------------------ MAIN
async function main() {
  db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA busy_timeout = 5000');

  const ids = {};
  for (const u of all('SELECT id, username FROM users')) ids[u.username] = u.id;
  const customers = all("SELECT * FROM customers WHERE status='ACTIVE' ORDER BY id");
  const vehicles = all("SELECT * FROM vehicles WHERE status='ACTIVE' ORDER BY capacity_kg, id");
  const drivers = all("SELECT * FROM drivers WHERE status='ACTIVE' ORDER BY id");
  const v2000 = vehicles.find((v) => v.capacity_kg === 2000);
  const v5000 = vehicles.find((v) => v.capacity_kg === 5000);

  const sal = new Session('sal');
  const dsp = new Session('dsp');
  const whs = new Session('whs');
  const fin = new Session('fin');
  const mgr = new Session('mgr');
  const adm = new Session('adm');
  await login(sal, 'sal', 'Sal@12345');
  await login(dsp, 'dsp', 'Dsp@12345');
  await login(whs, 'whs', 'Whs@12345');
  await login(fin, 'fin', 'Fin@12345');
  await login(mgr, 'mgr', 'Mgr@12345');
  await login(adm, 'adm', 'Adm@12345');

  const cust = customers[0];

  // =================================================== AR-01 / BR-11
  {
    const reqId = await newRequest(sal, {
      service_type: 'WAREHOUSE', customer_name: 'KH Repro Kho', contact_name: 'Nguoi Gui Kho',
      phone: '0909000333', email: '', cargo_desc: 'Hang kho repro',
      item_name: 'Kien hang', item_unit: 'kien', item_qty: '10',
      expected_in_at: isoNow(60), expected_out_at: 'Trong 1 tuan',
    });
    const { orderId } = await quoteAndAccept(sal, reqId, {
      customerId: cust.id, amount: 500000, start: isoNow(60), end: isoNow(60 * 24 * 7), desc: 'Phi kho repro',
    });
    const lot = q('SELECT * FROM warehouse_lots WHERE order_id = ?', orderId);
    const line = q('SELECT * FROM lot_lines WHERE lot_id = ?', lot.id);

    // nhap 10 kien, POSTED
    await getPage(whs, `/app/warehouse/lots/${lot.id}`);
    let r = await request(whs, 'POST', `/app/warehouse/lots/${lot.id}/inbound`, {
      form: { _csrf: whs.csrf, lot_line_id: String(line.id), qty: '10', occurred_at: isoNow(-60), counterparty: 'NCC Repro' },
    });
    const inDoc = Number((r.location.match(/docs\/(\d+)/) || [])[1]);
    await getPage(whs, `/app/warehouse/docs/${inDoc}`);
    await request(whs, 'POST', `/app/warehouse/docs/${inDoc}/post`, {
      form: { _csrf: whs.csrf, occurred_at: isoNow(-60) },
    });
    const before = stockOfLotLine(line.id);

    // lap phieu xuat 2 dong CUNG lot_line_id, moi dong 7
    await getPage(whs, `/app/warehouse/lots/${lot.id}`);
    r = await request(whs, 'POST', `/app/warehouse/lots/${lot.id}/outbound`, {
      form: [
        ['_csrf', whs.csrf],
        ['lot_line_id', String(line.id)], ['qty', '7'],
        ['lot_line_id', String(line.id)], ['qty', '7'],
        ['occurred_at', isoNow(-30)], ['counterparty', 'KH Repro'],
      ],
    });
    const outDoc = Number((r.location.match(/docs\/(\d+)/) || [])[1]);
    const docLines = all('SELECT * FROM warehouse_doc_lines WHERE doc_id = ?', outDoc);
    const draftStock = stockOfLotLine(line.id);

    await getPage(whs, `/app/warehouse/docs/${outDoc}`);
    const postRes = await request(whs, 'POST', `/app/warehouse/docs/${outDoc}/post`, {
      form: { _csrf: whs.csrf, occurred_at: isoNow(-30) },
    });
    const flash = await flashAfter(whs, `/app/warehouse/docs/${outDoc}`);
    const after = stockOfLotLine(line.id);
    const docAfter = q('SELECT status FROM warehouse_documents WHERE id = ?', outDoc);

    const reproduced = docAfter.status === 'POSTED' && after.onHand < 0;
    record(
      'AR-01', 'Phieu xuat 2 dong cung mot lot_line_id, moi dong 7, ton 10',
      'BR-11 / WHS-03 (SRS 02 §BR-11, SRS 08 NEG-12)',
      'Dong thu 2 phai bi tu choi (hoac ca phieu bi chan), ton khong duoc am',
      `HTTP ${postRes.status}, doc=${docAfter.status}, flash=${flash.err || flash.ok || 'khong co'}, ton truoc=${before.onHand}, sau=${after.onHand}`,
      `doc #${outDoc}: ${docLines.length} dong, tat ca lot_line_id=${docLines.map((d) => d.lot_line_id).join(',')}, `
      + `tong xuat=${docLines.reduce((a, d) => a + d.qty, 0)}, ton kha dung=${before.onHand}, `
      + `ton sau khi POST=${after.onHand} (IN=${after.inQ}, OUT=${after.outQ})`,
      reproduced ? 'XAC NHAN LOI' : 'KHONG TAI HIEN DUOC',
    );
  }

  // =================================================== AR-02a / BR-09
  {
    const rent = await makeRentalOrder(sal, {
      customerId: cust.id, amount: 2000000, start: isoNow(-180), end: isoNow(-60),
    });
    const trans = await makeTransportOrder(sal, {
      customerId: cust.id, amount: 1500000, pickupAt: isoNow(120), endAt: isoNow(300), desc: 'Van tai repro A',
    });

    // giu xe cho don thue (HELD)
    await getPage(dsp, `/app/dispatch/rentals/${rent.rentalId}`);
    await request(dsp, 'POST', `/app/dispatch/rentals/${rent.rentalId}/reserve`, {
      form: { _csrf: dsp.csrf, vehicle_id: String(v2000.id), start_at: isoNow(-180), end_at: isoNow(-60) },
    });
    // phan cong chuyen van tai CUNG xe (khung gio khong chong)
    await getPage(dsp, `/app/dispatch/trips/${trans.tripId}`);
    let r = await request(dsp, 'POST', `/app/dispatch/trips/${trans.tripId}/assign`, {
      form: {
        _csrf: dsp.csrf, vehicle_id: String(v2000.id), driver_id: String(drivers[0].id),
        start_at: isoNow(120), end_at: isoNow(300),
      },
    });
    const assigned = q('SELECT status FROM transport_trips WHERE id = ?', trans.tripId).status;

    // ban giao xe cho don thue -> xe dang duoc dung, chua tra
    await handoverRental(dsp, rent.rentalId, isoNow(-60), 10000);
    const rentStatus = q('SELECT status FROM rental_records WHERE id = ?', rent.rentalId).status;

    // bat dau chuyen van tai tren CUNG xe
    await getPage(dsp, `/app/dispatch/trips/${trans.tripId}`);
    r = await request(dsp, 'POST', `/app/dispatch/trips/${trans.tripId}/pickup`, {
      form: {
        _csrf: dsp.csrf, occurred_at: isoNow(-30), sender_name: 'Thu kho',
        cargo_condition: 'Nguyen ven', weight_kg_actual: '100',
      },
    });
    const flash = await flashAfter(dsp, `/app/dispatch/trips/${trans.tripId}`);
    const tripAfter = q('SELECT status, vehicle_id FROM transport_trips WHERE id = ?', trans.tripId);
    const rentalStill = q('SELECT status, vehicle_id FROM rental_records WHERE id = ?', rent.rentalId);
    const reproduced = tripAfter.status === 'PICKED_UP' && rentalStill.status === 'HANDED_OVER';
    record(
      'AR-02a', 'Don thue dang HANDED_OVER (chua tra) nhung chuyen van tai cung xe van PICKED_UP duoc',
      'BR-09 / NEG-06 (SRS 03 yeu cau du lieu "trung lich voi mot don thue xe")',
      'Chuyen van tai bi chan khi xe dang duoc thue va chua nhan lai',
      `HTTP ${r.status}, trip=${tripAfter.status}, rental=${rentalStill.status}, flash=${flash.err || 'khong co'}`,
      `cung xe id=${v2000.id} (${v2000.plate}); booking thue IN_USE; `
      + `assign truoc do=${assigned}; sau pickup trip=${tripAfter.status}, rental=${rentalStill.status}`,
      reproduced ? 'XAC NHAN LOI' : 'KHONG TAI HIEN DUOC',
    );
  }

  // =================================================== AR-02b / BR-09
  {
    const rent = await makeRentalOrder(sal, {
      customerId: cust.id, amount: 2500000, start: isoNow(-120), end: isoNow(-60),
    });
    const trans = await makeTransportOrder(sal, {
      customerId: cust.id, amount: 1800000, pickupAt: isoNow(-60), endAt: isoNow(60), desc: 'Van tai repro B',
    });

    // giu xe cho don thue truoc (HELD, khung gio da qua)
    await getPage(dsp, `/app/dispatch/rentals/${rent.rentalId}`);
    await request(dsp, 'POST', `/app/dispatch/rentals/${rent.rentalId}/reserve`, {
      form: { _csrf: dsp.csrf, vehicle_id: String(v5000.id), start_at: isoNow(-120), end_at: isoNow(-60) },
    });
    // phan cong + bat dau chuyen van tai cung xe
    await getPage(dsp, `/app/dispatch/trips/${trans.tripId}`);
    let r = await request(dsp, 'POST', `/app/dispatch/trips/${trans.tripId}/assign`, {
      form: {
        _csrf: dsp.csrf, vehicle_id: String(v5000.id), driver_id: String(drivers[1].id),
        start_at: isoNow(-60), end_at: isoNow(60),
      },
    });
    await getPage(dsp, `/app/dispatch/trips/${trans.tripId}`);
    await request(dsp, 'POST', `/app/dispatch/trips/${trans.tripId}/pickup`, {
      form: {
        _csrf: dsp.csrf, occurred_at: isoNow(-40), sender_name: 'Thu kho',
        cargo_condition: 'Nguyen ven', weight_kg_actual: '100',
      },
    });
    const tripStatus = q('SELECT status FROM transport_trips WHERE id = ?', trans.tripId).status;

    // ban giao xe cho don thue trong khi chuyen van tai dang chay
    r = await handoverRental(dsp, rent.rentalId, isoNow(-20), 20000);
    const flash = await flashAfter(dsp, `/app/dispatch/rentals/${rent.rentalId}`);
    const rentAfter = q('SELECT status, vehicle_id FROM rental_records WHERE id = ?', rent.rentalId);
    const tripAfter = q('SELECT status, vehicle_id FROM transport_trips WHERE id = ?', trans.tripId);
    const reproduced = rentAfter.status === 'HANDED_OVER' && tripAfter.status === 'PICKED_UP';
    record(
      'AR-02b', 'Chuyen van tai dang chay nhung van ban giao duoc cung xe cho don thue',
      'BR-09 / NEG-06',
      'Ban giao bi chan khi xe dang thuc hien chuyen van tai chua ket thuc',
      `HTTP ${r.status}, rental=${rentAfter.status}, trip=${tripAfter.status}, flash=${flash.err || 'khong co'}`,
      `cung xe id=${v5000.id} (${v5000.plate}); trip truoc handover=${tripStatus}; `
      + `sau handover rental=${rentAfter.status}/${rentAfter.vehicle_id}, trip=${tripAfter.status}/${tripAfter.vehicle_id}`,
      reproduced ? 'XAC NHAN LOI' : 'KHONG TAI HIEN DUOC',
    );
  }

  // =================================================== AR-03 / PAY-02
  {
    const trans = await makeTransportOrder(sal, {
      customerId: cust.id, amount: 2000000, pickupAt: isoNow(240), endAt: isoNow(480), desc: 'Van tai repro C',
    });
    const form = {
      _csrf: fin.csrf, amount: '500000', occurred_at: isoNow(-10), method: 'CASH',
      reference: '', note: 'Thu tien mat (gui lap)',
    };
    await getPage(fin, `/app/finance/orders/${trans.orderId}`);
    const r1 = await request(fin, 'POST', `/app/finance/orders/${trans.orderId}/payments`, { form });
    await flashAfter(fin, `/app/finance/orders/${trans.orderId}`);
    // gui LAI y nguyen request (khong co submit_key trong he thong)
    await getPage(fin, `/app/finance/orders/${trans.orderId}`);
    const r2 = await request(fin, 'POST', `/app/finance/orders/${trans.orderId}/payments`, { form });
    const flash2 = await flashAfter(fin, `/app/finance/orders/${trans.orderId}`);

    const rows = all("SELECT id, code, amount, status, reversal_of_id FROM payments WHERE order_id = ? ORDER BY id", trans.orderId);
    const posted = rows.filter((p) => p.status === 'POSTED' && !p.reversal_of_id);
    const collected = posted.reduce((a, p) => a + p.amount, 0);
    const reproduced = posted.length === 2;

    // doi chung: BANK_TRANSFER cung reference thi bi chan
    const btForm = {
      _csrf: fin.csrf, amount: '200000', occurred_at: isoNow(-5), method: 'BANK_TRANSFER',
      reference: 'FT-DUP-REPRO', note: 'CK lan 1',
    };
    await getPage(fin, `/app/finance/orders/${trans.orderId}`);
    await request(fin, 'POST', `/app/finance/orders/${trans.orderId}/payments`, { form: btForm });
    await flashAfter(fin, `/app/finance/orders/${trans.orderId}`);
    await getPage(fin, `/app/finance/orders/${trans.orderId}`);
    const rBt2 = await request(fin, 'POST', `/app/finance/orders/${trans.orderId}/payments`, { form: btForm });
    const flashBt2 = await flashAfter(fin, `/app/finance/orders/${trans.orderId}`);
    const btRows = all("SELECT id, code FROM payments WHERE order_id = ? AND reference = 'FT-DUP-REPRO'", trans.orderId);

    record(
      'AR-03', 'Gui lap cung mot phieu thu (CASH) tao 2 khoan thu POSTED',
      'PAY-02 / NFR-05 (idempotency cho thao tac ghi tien)',
      'Lan gui thu 2 phai duoc coi la lap va khong tao khoan thu moi (hoac bi tu choi)',
      `HTTP ${r1.status} / ${r2.status}, so khoan POSTED=${posted.length}, da thu=${collected}, flash lan 2=${flash2.err || flash2.ok || 'khong co'}`,
      `payments: ${rows.map((p) => `${p.code}:${p.amount}:${p.status}`).join(' | ')}; `
      + `doi chung BANK_TRANSFER trung reference: lan 2 HTTP ${rBt2.status}, flash=${flashBt2.err || 'khong co'}, so ban ghi=${btRows.length}`,
      reproduced ? 'XAC NHAN LOI' : 'KHONG TAI HIEN DUOC',
    );
  }

  // =================================================== AR-04 / BR-15
  {
    const trans = await makeTransportOrder(sal, {
      customerId: cust.id, amount: 2000000, pickupAt: isoNow(600), endAt: isoNow(900), desc: 'Van tai repro D',
    });
    // thu 1.000.000 roi dao toan bo
    await getPage(fin, `/app/finance/orders/${trans.orderId}`);
    let r = await request(fin, 'POST', `/app/finance/orders/${trans.orderId}/payments`, {
      form: {
        _csrf: fin.csrf, amount: '1000000', occurred_at: isoNow(-20), method: 'CASH',
        reference: '', note: 'Thu tam',
      },
    });
    const pay = q("SELECT * FROM payments WHERE order_id = ? AND reversal_of_id IS NULL", trans.orderId);
    await flashAfter(fin, `/app/finance/orders/${trans.orderId}`);
    await getPage(fin, `/app/finance/orders/${trans.orderId}`);
    r = await request(fin, 'POST', `/app/finance/payments/${pay.id}/reverse`, {
      form: { _csrf: fin.csrf, reason: 'Ghi nham so tien' },
    });
    await flashAfter(fin, `/app/finance/orders/${trans.orderId}`);

    const rows = all('SELECT id, code, amount, status, reversal_of_id FROM payments WHERE order_id = ? ORDER BY id', trans.orderId);
    const net = rows.filter((p) => p.status === 'POSTED' && !p.reversal_of_id).reduce((a, p) => a + p.amount, 0);
    const sumNaive = rows.filter((p) => p.status === 'POSTED').reduce((a, p) => a + p.amount, 0);
    const rec = q(`SELECT COALESCE(SUM(amount),0) AS s FROM payments
      WHERE order_id = ? AND status='POSTED' AND reversal_of_id IS NULL`, trans.orderId).s;

    // thu huy don (MGR)
    await getPage(mgr, `/app/sales/orders/${trans.orderId}`);
    r = await request(mgr, 'POST', `/app/orders/${trans.orderId}/cancel`, {
      form: { _csrf: mgr.csrf, reason: 'Khach huy truoc khi chay' },
    });
    const flash = await flashAfter(mgr, `/app/sales/orders/${trans.orderId}`);
    const orderAfter = q('SELECT status FROM service_orders WHERE id = ?', trans.orderId).status;

    // doi chung: don khong co thu thi huy duoc
    const trans5 = await makeTransportOrder(sal, {
      customerId: cust.id, amount: 700000, pickupAt: isoNow(1200), endAt: isoNow(1500), desc: 'Van tai repro D-control',
    });
    await getPage(mgr, `/app/sales/orders/${trans5.orderId}`);
    const rCtl = await request(mgr, 'POST', `/app/orders/${trans5.orderId}/cancel`, {
      form: { _csrf: mgr.csrf, reason: 'Kiem chung huy don sach' },
    });
    const flashCtl = await flashAfter(mgr, `/app/sales/orders/${trans5.orderId}`);
    const ctlStatus = q('SELECT status FROM service_orders WHERE id = ?', trans5.orderId).status;

    const blocked = orderAfter === 'CONFIRMED' && /khoản thu|khoan thu/i.test(flash.err || '');
    record(
      'AR-04', 'Da dao toan bo khoan thu nhung van bi chan huy don',
      'BR-15 / NEG-19 (SRS 08)',
      'Sau khi dao toan bo, thuc thu rong = 0 nen duoc phep huy don chua bat dau',
      `HTTP ${r.status}, don=${orderAfter}, flash=${flash.err || 'khong co'}; thuc thu rong=${net}, tong POSTED (kieu assertCancellable)=${sumNaive}`,
      `payments: ${rows.map((p) => `${p.code}:${p.amount}:${p.status}${p.reversal_of_id ? '(dao#' + p.reversal_of_id + ')' : ''}`).join(' | ')}; `
      + `doi chung don sach: HTTP ${rCtl.status}, don=${ctlStatus}, flash=${flashCtl.err || flashCtl.ok || 'khong co'}`,
      blocked ? 'XAC NHAN LOI' : 'KHONG TAI HIEN DUOC',
    );
  }

  // =================================================== EXTRA-1: pickup_at=abc
  {
    const guest = new Session('guest-baddate');
    await getPage(guest, '/yeu-cau?dich_vu=TRANSPORT');
    const r = await request(guest, 'POST', '/yeu-cau', {
      form: {
        _csrf: guest.csrf, consent: '1', service_type: 'TRANSPORT', submit_key: 'repro-baddate-1',
        customer_name: 'KH Ngay Sai', contact_name: 'Nguoi Gui', phone: '0909000444', email: '',
        pickup_address: 'Kho A', delivery_address: 'Kho B', cargo_desc: 'Hang', weight_kg: '10',
        pickup_at: 'abc',
      },
    });
    const created = r.status === 200 && /YC-\d{6}-\d{4}/.test(r.text);
    record(
      'EXTRA-1', 'Gui nhu cau voi pickup_at khong hop le ("abc")',
      'SRS 00 §5 (dinh dang thoi gian) + P1-2 (loi du lieu phai la 4xx, khong phai 500)',
      'HTTP 400 kem thong bao truong pickup_at, khong tao yeu cau',
      `HTTP ${r.status}${r.status === 500 ? ' (loi may chu)' : ''}, tao duoc yeu cau=${created}`,
      r.status === 500
        ? 'src/routes/public.js:257 goi new Date("abc").toISOString() -> RangeError -> 500'
        : 'khong co exception; xem body',
      r.status >= 500 ? 'XAC NHAN LOI' : 'KHONG TAI HIEN DUOC',
    );
  }

  // =================================================== EXTRA-2: must_change_password
  {
    const uname = 'repro.tmp.' + Date.now().toString().slice(-6);
    await getPage(adm, '/app/admin/users');
    let r = await request(adm, 'POST', '/app/admin/users', {
      form: {
        _csrf: adm.csrf, username: uname, display_name: 'Tai khoan tam repro',
        password: 'Temp@12345', roles: 'SAL',
      },
    });
    const flashCreate = await flashAfter(adm, '/app/admin/users');
    const u = q('SELECT * FROM users WHERE username = ?', uname);

    const temp = new Session('temp-user');
    const loginRes = await login(temp, uname, 'Temp@12345');
    const page = await getPage(temp, '/app/sales/requests');
    const reached = page.status === 200 && /Yêu cầu|yeu cau/i.test(page.text);
    record(
      'EXTRA-2', 'Tai khoan moi co must_change_password=1 van vao thang nghiep vu',
      'ADM-02 (buoc doi mat khau lan dau)',
      'Sau khi dang nhap bi chuyen toi man hinh doi mat khau, khong vao duoc trang nghiep vu',
      `tao user HTTP ${r.status} (flash=${flashCreate.ok || flashCreate.err || 'khong'}), must_change=${u ? u.must_change_password : 'khong co user'}, `
      + `login HTTP ${loginRes.status} -> ${loginRes.location}, GET /app/sales/requests = ${page.status}`,
      `khong co route nao doc co must_change_password ngoai viec luu vao session (grep src/: chi schema.sql, auth.js:39, admin.js:77,162)`,
      u && u.must_change_password === 1 && reached ? 'XAC NHAN LOI' : 'KHONG TAI HIEN DUOC',
    );
  }

  // ------------------------------------------------------------------ xuat
  const counts = cases.reduce((a, c) => { a[c.verdict] = (a[c.verdict] || 0) + 1; return a; }, {});
  console.log('\n===== TONG HOP =====');
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k}: ${v}`);
  fs.writeFileSync(path.join(__dirname, 'repro-results.json'), JSON.stringify({
    base: BASE, generated_at: new Date().toISOString(), db: DB_FILE, cases,
  }, null, 2));
  db.close();
}

main().catch((e) => { console.error('LOI SCRIPT:', e); process.exit(1); });
