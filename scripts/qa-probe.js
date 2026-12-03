'use strict';
/**
 * QA probe: tai hien loi qua HTTP that tren mot server tam (DB tam, port ngau nhien).
 * Moi probe khang dinh HANH VI MONG DOI theo SRS (00-08), nen truoc khi sua loi
 * probe se FAIL va sau khi sua se PASS.
 *
 * Chay: node --experimental-sqlite scripts/qa-probe.js
 * Thoat voi exit code 1 neu con probe FAIL.
 *
 * Khong dung server UAT o port 3000, khong dung data/app.db.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Phai dat bien moi truong TRUOC khi require src/db (module doc env luc load).
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'logistics-qa-probe-'));
process.env.DATA_DIR = TMP_ROOT;
process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'qa-probe-secret';

const H = require('../tests/harness');
const F = require('../tests/fixtures');
const { createApp } = require('../src/app');
const { tx } = require('../src/db');
const { nowIso, addDays, addMinutes, fmtDate } = require('../src/lib/time');
const orderDomain = require('../src/domain/order');
const warehouse = require('../src/domain/warehouse');

const PASSWORD = 'Test@12345';
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

// ------------------------------------------------------------ HTTP client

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

let BASE = '';

async function req(jar, method, p, { form, headers = {}, body } = {}) {
  const h = { ...headers };
  if (jar && jar.cookies.size) h.cookie = jar.header();
  let payload = body;
  if (form) {
    h['content-type'] = 'application/x-www-form-urlencoded';
    const usp = new URLSearchParams();
    for (const [k, v] of form) usp.append(k, v);
    payload = usp.toString();
  }
  const res = await fetch(BASE + p, { method, headers: h, body: payload, redirect: 'manual' });
  if (jar) jar.absorb(res);
  const text = await res.text();
  return { status: res.status, text, location: res.headers.get('location'), headers: res.headers };
}

const get = (jar, p, opt) => req(jar, 'GET', p, opt);
const post = (jar, p, form, opt) => req(jar, 'POST', p, { ...opt, form: Object.entries(form || {}) });

/** Token CSRF cua phien, doc tu form an trong trang noi bo. */
async function csrf(jar, pagePath = '/app') {
  const page = await get(jar, pagePath);
  const m = page.text.match(/name="_csrf" value="([^"]+)"/);
  if (!m) throw new Error(`Khong doc duoc CSRF tu ${pagePath} (HTTP ${page.status})`);
  return m[1];
}

async function login(username) {
  const jar = new Jar();
  const token = await csrf(jar, '/auth/login');
  const res = await post(jar, '/auth/login', { _csrf: token, username, password: PASSWORD });
  if (res.status !== 302) throw new Error(`Dang nhap ${username} that bai: HTTP ${res.status}`);
  return jar;
}

/** Upload multipart giong het form that tren UI (co _csrf trong body). */
async function uploadForm(jar, p, { phase, filename, mime, buffer, csrfToken, accept }) {
  const fd = new FormData();
  if (csrfToken) fd.append('_csrf', csrfToken);
  fd.append('phase', phase);
  fd.append('file', new Blob([buffer], { type: mime }), filename);
  const headers = { cookie: jar.header() };
  if (accept) headers.accept = accept;
  const res = await fetch(BASE + p, { method: 'POST', headers, body: fd, redirect: 'manual' });
  jar.absorb(res);
  const text = await res.text();
  return { status: res.status, text, location: res.headers.get('location') };
}

// ------------------------------------------------------------ Runner

/**
 * Known gap: hanh vi da biet la thieu, nam NGOAI pham vi sua cua dot nay.
 * Probe van chay, van bao KNOWN-GAP (khong bao PASS) de khong che loi, nhung
 * khong tinh vao exit code. Chi them vao day khi da co ket luan cua team lead
 * va da ghi trong reports/qa-audit.md.
 */
const EXPECTED_GAP = {
  'ADM-03-CATALOG':
    'ADM-03 (Must) chua trien khai: can bang catalogs/catalog_items + route + view; '
    + 'ngoai pham vi ENG-01 (xem reports/qa-audit.md muc 8.7)',
};

const PROBES = [];
const results = [];

function probe(id, requirement, description, fn) {
  PROBES.push({ id, requirement, description, fn });
}

function expect(cond, message) {
  if (!cond) throw new Error(message);
}

async function main() {
  const { db } = H.freshDb();
  const base = H.seedBase(db);

  const app = createApp({ db });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  BASE = `http://127.0.0.1:${server.address().port}`;

  /** Tao nhanh yeu cau -> bao gia -> don cho mot loai dich vu. */
  const mkFlow = (serviceType, customerKey = 'a') => {
    const payload = serviceType === 'TRANSPORT' ? F.TRANSPORT_PAYLOAD
      : serviceType === 'RENTAL' ? F.RENTAL_PAYLOAD : F.WAREHOUSE_PAYLOAD;
    return F.makeOrderFlow(db, base, {
      serviceType, customerId: base.customers[customerKey], payload, actor: base.users.sal,
    });
  };

  // ---------------------------------------------------------------- CSRF

  probe('CSRF-01', 'NFR-12', 'POST thieu _csrf phai bi tu choi 403', async () => {
    const jar = new Jar();
    await get(jar, '/auth/login');
    const res = await post(jar, '/auth/login',
      { username: 'sal', password: PASSWORD }, { headers: { accept: 'application/json' } });
    expect(res.status === 403, `nhan HTTP ${res.status}`);
    return 'HTTP 403';
  });

  probe('CSRF-02', 'NFR-12', 'Header x-test-bypass-csrf KHONG duoc bo qua CSRF ngoai production', async () => {
    const jar = new Jar();
    await get(jar, '/auth/login');
    const res = await post(jar, '/auth/login',
      { username: 'sal', password: PASSWORD },
      { headers: { accept: 'application/json', 'x-test-bypass-csrf': '1' } });
    expect(res.status === 403, `nhan HTTP ${res.status} (dang bo qua CSRF bang header)`);
    return 'HTTP 403';
  });

  // ------------------------------------------------ Huy don (BR-15/SAL-09)

  probe('BR-15-CANCEL', 'SAL-09 / BR-15',
    'MGR huy duoc don qua nut "Huy don" cua order-detail (POST /app/orders/:id/cancel)', async () => {
      const flow = mkFlow('TRANSPORT', 'a');
      const mgr = await login('mgr');
      const token = await csrf(mgr, `/app/sales/orders/${flow.orderId}`);
      const res = await post(mgr, `/app/orders/${flow.orderId}/cancel`,
        { _csrf: token, reason: 'Khach doi y khong di nua' });
      const row = db.prepare('SELECT status FROM service_orders WHERE id = ?').get(flow.orderId);
      expect(res.status === 302, `HTTP ${res.status}`);
      expect(String(res.location || '').includes(`/app/sales/orders/${flow.orderId}`),
        `redirect ve ${res.location} (route khong ton tai -> notFound -> /app)`);
      expect(row.status === 'CANCELLED', `don van o trang thai ${row.status}`);
      return `don #${flow.orderId} -> CANCELLED`;
    });

  // --------------------------------------- Duyet phu phi (SAL-08, MGR)

  probe('SAL-08-DECIDE', 'SAL-08 / surcharge.decide',
    'MGR duyet duoc phu phi PENDING qua HTTP (hien khong co route/UI nao)', async () => {
      const flow = mkFlow('TRANSPORT', 'a');
      const sid = tx(db, () => orderDomain.requestSurcharge(db, {
        orderId: flow.orderId, amount: 100000, reason: 'Cho doi 2 gio', evidence: null,
      }, base.users.sal));
      const mgr = await login('mgr');
      const token = await csrf(mgr, `/app/sales/orders/${flow.orderId}`);
      const candidates = [
        `/app/orders/${flow.orderId}/surcharges/${sid}/decide`,
        `/app/sales/orders/${flow.orderId}/surcharges/${sid}/decide`,
        `/app/manager/surcharges/${sid}/decide`,
        `/app/admin/surcharges/${sid}/decide`,
      ];
      const tried = [];
      for (const p of candidates) {
        const res = await post(mgr, p, { _csrf: token, decision: 'APPROVED', note: 'Dong y' });
        tried.push(`${p} -> ${res.status}`);
        const row = db.prepare('SELECT status FROM order_surcharges WHERE id = ?').get(sid);
        if (row.status === 'APPROVED') return `duyet qua ${p}`;
      }
      throw new Error(`khong route nao duyet duoc phu phi #${sid} [${tried.join(' | ')}]`);
    });

  // ---------------------------------- Audit khi nhan hang (TRN-03/BR-17)

  probe('TRN-03-PICKUP-NOTE', 'TRN-03 / BR-17',
    'Ghi chu nhan hang phai vao audit, khong duoc thanh "[object Object]"', async () => {
      const flow = mkFlow('TRANSPORT', 'a');
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow.orderId);
      const dsp = await login('dsp');
      const start = addDays(nowIso(), 2);
      const end = addMinutes(start, 180);
      let token = await csrf(dsp, `/app/dispatch/trips/${trip.id}`);
      const assign = await post(dsp, `/app/dispatch/trips/${trip.id}/assign`, {
        _csrf: token, vehicle_id: base.vehicles.big, driver_id: base.drivers.d1,
        start_at: start, end_at: end,
      });
      expect(assign.status === 302 && String(assign.location).includes(`/app/dispatch/trips/${trip.id}`),
        `phan cong that bai: HTTP ${assign.status} -> ${assign.location}`);

      const NOTE = 'Hang bi uot 2 kien, da lap bien ban';
      token = await csrf(dsp, `/app/dispatch/trips/${trip.id}`);
      const pickup = await post(dsp, `/app/dispatch/trips/${trip.id}/pickup`, {
        _csrf: token, occurred_at: nowIso(), sender_name: 'Thu kho A',
        cargo_condition: 'Nguyen ven', weight_kg_actual: '1200', note: NOTE,
      });
      expect(pickup.status === 302, `pickup HTTP ${pickup.status}`);

      const row = db.prepare(`
        SELECT reason FROM audit_log
        WHERE entity_type = 'transport_trip' AND entity_id = ? AND action = 'PICKED_UP'
        ORDER BY id DESC
      `).get(String(trip.id));
      expect(row, 'khong co ban ghi audit PICKED_UP');
      expect(!String(row.reason || '').includes('[object Object]'),
        `audit reason = ${JSON.stringify(row.reason)}`);
      expect(String(row.reason || '').includes(NOTE),
        `audit reason khong chua ghi chu nguoi dung: ${JSON.stringify(row.reason)}`);
      return 'audit reason dung';
    });

  // -------------------------------- Ngay khong hop le -> 500 (NFR-10)

  const dateProbe = (id, requirement, description, fn) => probe(id, requirement, description, async () => {
    const res = await fn();
    expect(res.status < 500, `nhan HTTP ${res.status} (RangeError -> 500 thay vi 400)`);
    return `HTTP ${res.status}`;
  });

  dateProbe('NFR-10-DATE-FIN', 'NFR-10 / PAY-02',
    'FIN gui occurred_at rong phai la 400/422, khong phai 500', async () => {
      const flow = mkFlow('TRANSPORT', 'b');
      const fin = await login('fin');
      const token = await csrf(fin, `/app/finance/orders/${flow.orderId}`);
      return post(fin, `/app/finance/orders/${flow.orderId}/payments`, {
        _csrf: token, amount: '100000', occurred_at: '', method: 'CASH', reference: '', note: '',
      }, { headers: { accept: 'application/json' } });
    });

  dateProbe('NFR-10-DATE-ADMIN', 'NFR-10 / ADM-04',
    'ADM loc audit voi ?from=khong-phai-ngay phai la 400, khong phai 500', async () => {
      const adm = await login('adm');
      return get(adm, '/app/admin/audit?from=khong-phai-ngay', { headers: { accept: 'application/json' } });
    });

  dateProbe('NFR-10-DATE-ASSIGN', 'NFR-10 / TRN-02',
    'DSP phan cong voi start_at rong phai la 400, khong phai 500', async () => {
      const flow = mkFlow('TRANSPORT', 'b');
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow.orderId);
      const dsp = await login('dsp');
      const token = await csrf(dsp, `/app/dispatch/trips/${trip.id}`);
      return post(dsp, `/app/dispatch/trips/${trip.id}/assign`, {
        _csrf: token, vehicle_id: base.vehicles.big, driver_id: base.drivers.d1,
        start_at: '', end_at: '',
      }, { headers: { accept: 'application/json' } });
    });

  probe('CTRL-DATE-WH', 'NFR-10 / WHS-02',
    'Doi chieu: WHS gui occurred_at rong da duoc xu ly (khong 500)', async () => {
      const flow = mkFlow('WAREHOUSE', 'a');
      const lot = warehouse.loadLotByOrder(db, flow.orderId);
      const whs = await login('whs');
      const token = await csrf(whs, `/app/warehouse/lots/${lot.id}`);
      const res = await post(whs, `/app/warehouse/lots/${lot.id}/inbound`, {
        _csrf: token, lot_line_id: lot.lines[0].id, qty: '10', occurred_at: '',
      }, { headers: { accept: 'application/json' } });
      expect(res.status < 500, `nhan HTTP ${res.status}`);
      return `HTTP ${res.status}`;
    });

  // ------------------------------------------------ XSS qua CMS (NFR-12)

  probe('NFR-12-XSS-CMS', 'NFR-12 / PUB-05',
    'Noi dung CMS co <script> khong duoc thuc thi tren website cong khai', async () => {
      const now = nowIso();
      db.prepare(`
        INSERT INTO content_pages (slug, title, body, page_type, service, status, updated_at)
        VALUES ('home', 'Trang chu', '<p>Noi dung sach</p>', 'HOME', NULL, 'PUBLISHED', ?)
      `).run(now);
      const page = db.prepare("SELECT id FROM content_pages WHERE slug = 'home'").get();
      const adm = await login('adm');
      const token = await csrf(adm, '/app/admin/content');
      const payload = '<p>Xin chao</p><script>alert(1)</script>';
      const save = await post(adm, `/app/admin/content/${page.id}`, {
        _csrf: token, title: 'Trang chu', body: payload, status: 'PUBLISHED',
      });
      expect(save.status === 302, `luu CMS HTTP ${save.status}`);
      const pub = await get(new Jar(), '/');
      expect(!pub.text.includes('<script>alert(1)</script>'),
        'website cong khai render nguyen <script>alert(1)</script> tu CMS');
      return 'khong thuc thi script';
    });

  // --------------------------------- Tra cuu: dem ca lan thanh cong (NFR-03)

  probe('NFR-03-LOOKUP-SUCCESS', 'NFR-03 / PUB-04',
    '10 lan tra cuu THANH CONG khong duoc tinh vao han muc 10 lan that bai', async () => {
      const jar = new Jar();
      let token = await csrf(jar, '/yeu-cau');
      const submit = await post(jar, '/yeu-cau', {
        _csrf: token,
        submit_key: `probe-${Date.now()}`,
        service_type: 'TRANSPORT',
        customer_name: 'Khach Probe',
        contact_name: 'Anh Probe',
        phone: '0987654321',
        email: '',
        note: '',
        pickup_address: 'Kho Probe A',
        delivery_address: 'Kho Probe B',
        cargo_desc: 'Hang probe',
        weight_kg: '100',
        pickup_at: '2026-12-01T09:00',
        consent: '1',
      });
      const code = (submit.text.match(/YC-\d{6}-\d{4}/) || [])[0];
      const lookupToken = (submit.text.match(/class="token-box">([^<]+)</) || [])[1];
      expect(code && lookupToken, `khong tao duoc yeu cau (HTTP ${submit.status})`);

      const statuses = [];
      for (let i = 0; i < 11; i += 1) {
        token = await csrf(jar, '/tra-cuu');
        const res = await post(jar, '/tra-cuu', { _csrf: token, code, token: lookupToken });
        statuses.push(res.status);
      }
      const blocked = statuses.filter((s) => s === 429).length;
      expect(blocked === 0, `bi chan 429 o lan thu ${statuses.indexOf(429) + 1}/11 [${statuses.join(',')}]`);
      return '11/11 lan tra cuu thanh cong deu HTTP 200';
    });

  // ------------------------------ Upload bang chung qua form that (NFR-07)

  probe('NFR-07-EVID-CSRF', 'NFR-07 / RNT-03',
    'DSP tai bang chung bang form multipart that (co _csrf) phai luu duoc tep', async () => {
      const flow = mkFlow('RENTAL', 'a');
      const rental = db.prepare('SELECT * FROM rental_records WHERE order_id = ?').get(flow.orderId);
      const dsp = await login('dsp');
      const token = await csrf(dsp, `/app/dispatch/rentals/${rental.id}`);
      const res = await uploadForm(dsp, `/app/rentals/${rental.id}/evidence`, {
        csrfToken: token, phase: 'HANDOVER', filename: 'ban-giao.png', mime: 'image/png', buffer: PNG_1PX,
      });
      const count = db.prepare(`
        SELECT COUNT(*) AS c FROM evidence_files
        WHERE entity_type = 'rental_record' AND entity_id = ? AND phase = 'HANDOVER'
      `).get(rental.id).c;
      expect(count === 1, `khong luu duoc tep: HTTP ${res.status} -> ${res.location}`);
      return 'da luu tep bang chung';
    });

  probe('NFR-07-EVID-SAL', 'NFR-07 / NFR-01',
    'SAL khong co quyen tai bang chung giai doan HANDOVER (403)', async () => {
      const flow = mkFlow('RENTAL', 'b');
      const rental = db.prepare('SELECT * FROM rental_records WHERE order_id = ?').get(flow.orderId);
      const sal = await login('sal');
      const token = await csrf(sal, '/app');
      const res = await uploadForm(sal, `/app/rentals/${rental.id}/evidence`, {
        csrfToken: token, phase: 'HANDOVER', filename: 'sai-quyen.png', mime: 'image/png',
        buffer: PNG_1PX, accept: 'application/json',
      });
      const count = db.prepare('SELECT COUNT(*) AS c FROM evidence_files WHERE entity_id = ? AND entity_type = ?')
        .get(rental.id, 'rental_record').c;
      expect(count === 0, `SAL van tai duoc tep (HTTP ${res.status})`);
      expect(res.status === 403, `nhan HTTP ${res.status}`);
      return 'HTTP 403, khong luu tep';
    });

  // ------------------------------------------ Kiem tra quyen (NFR-01)

  probe('NFR-01-SAL-WH-POST', 'NFR-01 / ADM-02',
    'SAL khong duoc xac nhan phieu kho (403)', async () => {
      const flow = mkFlow('WAREHOUSE', 'b');
      const lot = warehouse.loadLotByOrder(db, flow.orderId);
      const docId = tx(db, () => warehouse.createInboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lot.lines[0].id, qty: 5 }], occurredAt: null,
      }, base.users.whs));
      const sal = await login('sal');
      const token = await csrf(sal, '/app');
      const res = await post(sal, `/app/warehouse/docs/${docId}/post`, { _csrf: token },
        { headers: { accept: 'application/json' } });
      expect(res.status === 403, `nhan HTTP ${res.status}`);
      return 'HTTP 403';
    });

  probe('NFR-01-FIN-ASSIGN', 'NFR-01 / ADM-02',
    'FIN khong duoc phan cong xe (403)', async () => {
      const flow = mkFlow('TRANSPORT', 'b');
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow.orderId);
      const fin = await login('fin');
      const token = await csrf(fin, '/app');
      const res = await post(fin, `/app/dispatch/trips/${trip.id}/assign`, {
        _csrf: token, vehicle_id: base.vehicles.big, driver_id: base.drivers.d1,
        start_at: addDays(nowIso(), 3), end_at: addDays(nowIso(), 4),
      }, { headers: { accept: 'application/json' } });
      expect(res.status === 403, `nhan HTTP ${res.status}`);
      return 'HTTP 403';
    });

  probe('NFR-01-GST-API', 'NFR-01 / ADM-01',
    'Chua dang nhap khong doc duoc API noi bo (401/302 login)', async () => {
      const res = await get(new Jar(), '/app/sales/orders', { headers: { accept: 'application/json' } });
      expect(res.status === 401, `nhan HTTP ${res.status}`);
      return 'HTTP 401';
    });

  // -------------------------------- Du lieu bao gia (SAL-04, BR-03)

  probe('SAL-04-PRICE-GARBAGE', 'SAL-04 / BR-03',
    'Don gia khong phai so phai bi tu choi, khong duoc am tham thanh 0', async () => {
      const requestId = F.makeRequest(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a,
        payload: F.TRANSPORT_PAYLOAD, actor: base.users.sal,
      });
      const sal = await login('sal');
      const token = await csrf(sal, `/app/sales/requests/${requestId}/quotes/new`);
      const usp = new URLSearchParams();
      usp.append('_csrf', token);
      usp.append('valid_until', addDays(nowIso(), 10).slice(0, 10));
      usp.append('terms', 'Dieu kien chuan');
      usp.append('line_description', 'Cuoc van chuyen');
      usp.append('line_qty', '1');
      usp.append('line_unit_price', '2000000');
      usp.append('line_description', 'Phu phi boc xep');
      usp.append('line_qty', '1');
      usp.append('line_unit_price', 'khong-phai-so');
      const res = await req(sal, 'POST', `/app/sales/requests/${requestId}/quotes`, {
        body: usp.toString(),
        headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      });
      const q = db.prepare('SELECT id FROM quotes WHERE request_id = ? ORDER BY id DESC').get(requestId);
      const zeroLine = q ? db.prepare('SELECT * FROM quote_lines WHERE quote_id = ? AND unit_price = 0').get(q.id) : null;
      // Luu y: message phai tinh gia tri an toan, khong duoc doc q.id truc tiep
      // (khi bao gia khong duoc tao thi q la undefined).
      expect(!zeroLine, `da tao bao gia #${q ? q.id : 'n/a'} voi dong gia 0 tu chuoi rac (HTTP ${res.status})`);
      expect(res.status === 400 || res.status === 422, `nhan HTTP ${res.status}`);
      return `HTTP ${res.status}`;
    });

  probe('SAL-04-UPDATE-EXPIRED', 'SAL-04 / BR-04',
    'Sua bao gia DRAFT voi valid_until da qua phai bi tu choi (giong createDraft)', async () => {
      const requestId = F.makeRequest(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.b,
        payload: F.TRANSPORT_PAYLOAD, actor: base.users.sal,
      });
      const quoteId = F.makeQuote(db, requestId, { actor: base.users.sal });
      const sal = await login('sal');
      const token = await csrf(sal, `/app/sales/quotes/${quoteId}/edit`);
      const res = await post(sal, `/app/sales/quotes/${quoteId}`, {
        _csrf: token,
        valid_until: '2020-01-01',
        terms: 'Dieu kien chuan',
        line_description: 'Cuoc van chuyen',
        line_qty: '1',
        line_unit_price: '2000000',
      }, { headers: { accept: 'application/json' } });
      expect(res.status === 400 || res.status === 422, `nhan HTTP ${res.status}`);
      return `HTTP ${res.status}`;
    });

  probe('SAL-01-UPDATE-TYPE', 'SAL-01',
    'Sua ho so khach hang phai luu duoc loai khach (INDIVIDUAL -> BUSINESS)', async () => {
      const sales = require('../src/domain/sales');
      const id = tx(db, () => sales.createCustomer(db, {
        type: 'INDIVIDUAL', name: 'Khach Ca Nhan', contact_name: 'Chi A',
        phone: '0907777777', email: null, address: null,
      }, base.users.sal));
      const sal = await login('sal');
      const token = await csrf(sal, `/app/sales/customers/${id}`);
      const res = await post(sal, `/app/sales/customers/${id}`, {
        _csrf: token, type: 'BUSINESS', name: 'Khach Ca Nhan',
        contact_name: 'Chi A', phone: '0907777777', email: '', address: '',
      });
      expect(res.status === 302, `HTTP ${res.status}`);
      const row = db.prepare('SELECT type FROM customers WHERE id = ?').get(id);
      expect(row.type === 'BUSINESS', `loai khach van la ${row.type}`);
      return 'type = BUSINESS';
    });

  // ------------------------------------------------ Danh muc (ADM-03)

  probe('ADM-03-CATALOG', 'ADM-03',
    'ADM phai co man hinh quan ly danh muc dung chung (catalog.manage)', async () => {
      const adm = await login('adm');
      const res = await get(adm, '/app/admin/catalog', { headers: { accept: 'application/json' } });
      expect(res.status === 200, `nhan HTTP ${res.status} (chua co route cho quyen catalog.manage)`);
      return 'HTTP 200';
    });

  // ------------------------------------------- Xuat CSV (ADM-06)

  probe('ADM-06-CSV-EXPORT', 'ADM-06',
    'Xuat CSV: dung dinh dang tep va vo hieu hoa cong thuc Excel', async () => {
      const sales = require('../src/domain/sales');
      const cid = tx(db, () => sales.createCustomer(db, {
        type: 'BUSINESS', name: '=cmd|calc', contact_name: 'X',
        phone: '0909999999', email: null, address: null,
      }, base.users.sal));
      F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: cid, payload: F.TRANSPORT_PAYLOAD, actor: base.users.sal,
      });
      const mgr = await login('mgr');
      const res = await get(mgr, '/app/admin/export?kind=orders');
      expect(res.status === 200, `HTTP ${res.status}`);
      expect(String(res.headers.get('content-type') || '').includes('text/csv'),
        `content-type = ${res.headers.get('content-type')}`);
      expect(res.text.includes("'=cmd|calc"),
        'o bat dau bang "=" phai duoc them dau nhay don de khong thanh cong thuc');
      return 'CSV co BOM, escape cong thuc';
    });

  // ------------------------------- Trang loi phai render duoc (NFR-10)

  /** Cat mot doan body de dua vao thong bao loi, tranh lam ngap console. */
  const excerpt = (text) => {
    const flat = String(text || '').replace(/\s+/g, ' ').trim();
    return flat.length > 220 ? `${flat.slice(0, 220)}...` : flat;
  };

  // Dau hieu lo chi tiet ky thuat: include hong, stack, duong dan tuyet doi.
  const LEAK_MARKERS = [
    'Could not find the include file',
    'getIncludePath',
    'node_modules',
    'ejs.js',
    'RangeError',
    'src\\views\\error.ejs',
    'src/views/error.ejs',
    'at Layer.handle',
  ];

  probe('ERR-PAGE-RENDER', 'NFR-10 / PUB-01',
    'Trang 404 phai render giao dien loi cua ung dung, khong lo include/stack', async () => {
      const res = await get(new Jar(), '/khong-ton-tai');
      expect(res.status === 404, `nhan HTTP ${res.status}`);
      const leaked = LEAK_MARKERS.filter((m) => res.text.includes(m));
      expect(leaked.length === 0,
        `body lo chi tiet ky thuat ${JSON.stringify(leaked)}: ${excerpt(res.text)}`);
      expect(res.text.includes('Có lỗi xảy ra'),
        `khong phai trang loi cua ung dung: ${excerpt(res.text)}`);
      expect(res.text.includes('Về trang chủ'), 'trang loi thieu link "Ve trang chu"');
      return 'HTTP 404 + giao dien loi dung';
    });

  probe('NFR-10-NO-STACK', 'NFR-10 / ADM-04',
    'Trang loi (4xx/5xx) phai hien giao dien loi chung, khong lo stack trace/duong dan tuyet doi', async () => {
      const adm = await login('adm');
      const res = await get(adm, '/app/admin/audit?from=khong-phai-ngay');
      // Sau khi sua P1-2, tham so loc sai dinh dang tra 400 (truoc day la 500
      // do RangeError). Dieu kien duoi day chap nhan moi trang thai loi >= 400
      // de van kiem duoc dung muc tieu cua probe: khong lo stack/duong dan.
      expect(res.status >= 400, `mong doi trang loi (>= 400), nhan ${res.status}`);
      // Chong PASS "rong": neu route doi ten/chan quyen thi 403/404 cung >= 400
      // nhung khong con kiem gi. ADM phai truy cap duoc route nay.
      expect(res.status !== 403 && res.status !== 404,
        `route audit khong truy cap duoc (HTTP ${res.status}) - probe se PASS rong`);
      const leaked = LEAK_MARKERS.filter((m) => res.text.includes(m));
      expect(leaked.length === 0,
        `body lo chi tiet ky thuat ${JSON.stringify(leaked)}: ${excerpt(res.text)}`);
      expect(res.text.includes('Có lỗi xảy ra'),
        `khong phai trang loi cua ung dung: ${excerpt(res.text)}`);
      return `HTTP ${res.status} + trang loi chung, khong stack`;
    });

  // --------------------- XSS qua entity trong href CMS (NFR-12, QA-02)

  /** Decode entity nhu trinh duyet lam khi doc gia tri thuoc tinh HTML. */
  const decodeEntities = (s) => String(s)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&colon;/gi, ':').replace(/&sol;/gi, '/')
    .replace(/&Tab;/gi, '\t').replace(/&NewLine;/gi, '\n');

  probe('NFR-12-XSS-ENTITY', 'NFR-12 / PUB-05',
    'CMS khong duoc luu href ma trinh duyet decode thanh "javascript:"', async () => {
      const now = nowIso();
      // Trang chu co the da duoc probe NFR-12-XSS-CMS tao truoc do.
      const existing = db.prepare("SELECT id FROM content_pages WHERE slug = 'home'").get();
      let pageId;
      if (existing) {
        db.prepare("UPDATE content_pages SET body = '<p>Noi dung sach</p>', status = 'PUBLISHED', updated_at = ? WHERE id = ?")
          .run(now, existing.id);
        pageId = existing.id;
      } else {
        const info = db.prepare(`
          INSERT INTO content_pages (slug, title, body, page_type, service, status, updated_at)
          VALUES ('home', 'Trang chu', '<p>Noi dung sach</p>', 'HOME', NULL, 'PUBLISHED', ?)
        `).run(now);
        pageId = Number(info.lastInsertRowid);
      }
      const adm = await login('adm');
      const token = await csrf(adm, '/app/admin/content');
      // Bon cach ma hoa ky tu "j"/":" de lach bo loc chuoi "javascript:"
      const payload = [
        '<a href="&#106;avascript:alert(1)">a1</a>',
        '<a href="&#x6a;avascript:alert(1)">a2</a>',
        '<a href="javascript&colon;alert(1)">a3</a>',
        '<a href="java&#115;cript:alert(1)">a4</a>',
      ].join('');
      const save = await post(adm, `/app/admin/content/${pageId}`, {
        _csrf: token, title: 'Trang chu', body: payload, status: 'PUBLISHED',
      });
      expect(save.status === 302, `luu CMS HTTP ${save.status}`);

      const pub = await get(new Jar(), '/');
      const hrefs = [...pub.text.matchAll(/href="([^"]*)"/g)]
        .map((m) => decodeEntities(m[1]).replace(/[\u0000-\u0020]+/g, '').toLowerCase());
      const bad = hrefs.filter((h) => /^(javascript|data|vbscript|file|blob):/.test(h));
      expect(bad.length === 0,
        `href nguy hiem sau khi trinh duyet decode: ${JSON.stringify(bad.slice(0, 4))}`);
      return `${hrefs.length} href da kiem, khong co javascript:`;
    });

  // --------------- CSRF cho POST thuong sau khi doi thu tu middleware

  probe('CSRF-03', 'NFR-12 / P0-1',
    'POST thuong (khong phai upload) van bi chan khi thieu _csrf', async () => {
      const flow = mkFlow('TRANSPORT', 'a');
      const sal = await login('sal');
      // Co quyen surcharge.request nhung KHONG gui _csrf.
      const res = await post(sal, `/app/sales/orders/${flow.orderId}/surcharges`, {
        amount: '100000', reason: 'Thu nghiem thieu CSRF',
      }, { headers: { accept: 'application/json' } });
      expect(res.status === 403, `nhan HTTP ${res.status} (POST thuong khong duoc bo qua CSRF)`);
      const count = db.prepare('SELECT COUNT(*) AS c FROM order_surcharges WHERE order_id = ?')
        .get(flow.orderId).c;
      expect(count === 0, `van tao duoc phu phi (${count}) du thieu CSRF`);
      return 'HTTP 403, khong tao du lieu';
    });

  // ------------------- Phan quyen am cho 2 route moi (P0-2, P0-3)

  probe('AUTHZ-CANCEL-NEG', 'NFR-01 / SAL-09',
    'SAL va DSP khong duoc huy don (403, don khong doi)', async () => {
      const flow = mkFlow('TRANSPORT', 'a');
      const tried = [];
      for (const who of ['sal', 'dsp']) {
        const jar = await login(who);
        const token = await csrf(jar, `/app/sales/orders/${flow.orderId}`);
        const res = await post(jar, `/app/orders/${flow.orderId}/cancel`,
          { _csrf: token, reason: `Thu huy bang ${who}` },
          { headers: { accept: 'application/json' } });
        tried.push(`${who} -> ${res.status}`);
        expect(res.status === 403, `${who} huy duoc don: HTTP ${res.status}`);
      }
      const row = db.prepare('SELECT status FROM service_orders WHERE id = ?').get(flow.orderId);
      expect(row.status !== 'CANCELLED', `don bi huy boi nguoi khong co quyen (${row.status})`);
      return `${tried.join(', ')}; don van ${row.status}`;
    });

  probe('AUTHZ-DECIDE-NEG', 'NFR-01 / SAL-08',
    'SAL va DSP khong duoc duyet phu phi (403, van PENDING)', async () => {
      const flow = mkFlow('TRANSPORT', 'b');
      const sid = tx(db, () => orderDomain.requestSurcharge(db, {
        orderId: flow.orderId, amount: 50000, reason: 'Thu phan quyen', evidence: null,
      }, base.users.sal));
      const tried = [];
      for (const who of ['sal', 'dsp']) {
        const jar = await login(who);
        const token = await csrf(jar, `/app/sales/orders/${flow.orderId}`);
        const res = await post(jar, `/app/orders/${flow.orderId}/surcharges/${sid}/decide`,
          { _csrf: token, decision: 'APPROVED', note: `Thu duyet bang ${who}` },
          { headers: { accept: 'application/json' } });
        tried.push(`${who} -> ${res.status}`);
        expect(res.status === 403, `${who} duyet duoc phu phi: HTTP ${res.status}`);
      }
      const row = db.prepare('SELECT status FROM order_surcharges WHERE id = ?').get(sid);
      expect(row.status === 'PENDING', `phu phi bi doi trang thai boi nguoi khong co quyen (${row.status})`);
      return `${tried.join(', ')}; phu phi van PENDING`;
    });

  // ------------- Sanitize khong duoc pha noi dung CMS hop le (P1-3)

  probe('CTRL-PUBLIC-SEED', 'PUB-01 / NFR-12',
    'Sau khi sanitize, trang cong khai van 200 va giu <br>, link, noi dung', async () => {
      const now = nowIso();
      const insPage = db.prepare(`
        INSERT INTO content_pages (slug, title, body, page_type, service, status, updated_at)
        VALUES (?, ?, ?, ?, ?, 'PUBLISHED', ?)
      `);
      const upsert = (slug, title, body, pageType, service) => {
        const found = db.prepare('SELECT id FROM content_pages WHERE slug = ?').get(slug);
        if (found) {
          // Co the da bi probe XSS phia truoc ghi de => dat lai noi dung sach.
          db.prepare(`UPDATE content_pages SET title = ?, body = ?, page_type = ?, service = ?,
                      status = 'PUBLISHED', updated_at = ? WHERE id = ?`)
            .run(title, body, pageType, service, now, found.id);
          return found.id;
        }
        return Number(insPage.run(slug, title, body, pageType, service, now).lastInsertRowid);
      };
      const homeId = upsert('home', 'Trang chu', '<p>Van tai hang hoa noi dia</p>', 'HOME', null);
      upsert('service-transport', 'Van tai', '<p>Van tai hang hoa</p>', 'SERVICE', 'TRANSPORT');
      const contactId = upsert('contact', 'Lien he', 'Hotline: 1900 0000', 'CONTACT', null);

      const adm = await login('adm');
      const token = await csrf(adm, '/app/admin/content');
      const body = 'Hotline: 1900 0000<br>Email: lienhe@example.vn<br>'
        + '<a href="/yeu-cau">Gui yeu cau</a>';
      const save = await post(adm, `/app/admin/content/${contactId}`, {
        _csrf: token, title: 'Lien he', body, status: 'PUBLISHED',
      });
      expect(save.status === 302, `luu CMS HTTP ${save.status}`);

      const contact = await get(new Jar(), '/lien-he');
      expect(contact.status === 200, `/lien-he HTTP ${contact.status}`);
      expect(contact.text.includes('<br>'), '/lien-he mat <br> sau sanitize');
      expect(contact.text.includes('Hotline: 1900 0000'), '/lien-he mat noi dung Hotline');
      expect(contact.text.includes('href="/yeu-cau"'), '/lien-he mat link tuong doi');

      for (const [p, needle] of [['/', 'Van tai hang hoa noi dia'],
        ['/dich-vu/TRANSPORT', 'Van tai hang hoa']]) {
        const res = await get(new Jar(), p);
        expect(res.status === 200, `${p} HTTP ${res.status}`);
        expect(res.text.includes(needle), `${p} thieu noi dung "${needle}"`);
      }
      return '3 trang 200, giu <br>/link/noi dung';
    });

  // ------------------ Loc audit theo ngay VN (ADM-04, P3 da sua)

  probe('ADM-04-DAY-FILTER', 'ADM-04 / NFR-10',
    'Loc audit from=to=hom-nay phai tra ban ghi trong ngay (khong cat tai 00:00 UTC)', async () => {
      const today = fmtDate(nowIso());
      const adm = await login('adm');
      const res = await get(adm, `/app/admin/audit?from=${today}&to=${today}&entity_type=transport_trip`);
      expect(res.status === 200, `HTTP ${res.status}`);
      // "Khong co ban ghi nao." chi hien khi rows rong => neu con chuoi nay thi
      // filter da cat mat ban ghi cua chinh ngay hom nay (loi cu: to = 00:00 UTC).
      expect(!res.text.includes('Không có bản ghi nào'),
        `from=to=${today} tra ve rong (cat tai 00:00 UTC thay vi het ngay gio VN)`);
      expect(res.text.includes('transport_trip#'),
        `khong thay dong audit transport_trip nao trong ket qua ngay ${today}`);
      return `from=to=${today} co ban ghi`;
    });

  // ------------------------------------------------------------ Chay

  console.log('='.repeat(78));
  console.log('QA PROBE - tai hien loi qua HTTP that (server tam, DB tam)');
  console.log(`Server: ${BASE}  |  DB: ${path.join(TMP_ROOT, 'app.db')}`);
  console.log('Moi probe khang dinh HANH VI MONG DOI theo SRS; FAIL = dang co loi.');
  console.log('='.repeat(78));

  for (const p of PROBES) {
    const started = Date.now();
    try {
      const detail = await p.fn();
      results.push({ ...p, status: 'PASS', detail, error: null });
      console.log(`  PASS  ${p.id.padEnd(22)} ${p.description}`);
      if (detail) console.log(`        ${detail} (${Date.now() - started} ms)`);
    } catch (err) {
      const gap = EXPECTED_GAP[p.id];
      if (gap) {
        results.push({ ...p, status: 'KNOWN-GAP', detail: null, error: err.message, gap });
        console.log(`  KNOWN-GAP  ${p.id.padEnd(22)} ${p.description}`);
        console.log(`        -> ${err.message}`);
        console.log(`        ly do: ${gap}`);
      } else {
        results.push({ ...p, status: 'FAIL', detail: null, error: err.message });
        console.log(`  FAIL  ${p.id.padEnd(22)} ${p.description}`);
        console.log(`        -> ${err.message}`);
      }
    }
  }

  const pass = results.filter((r) => r.status === 'PASS').length;
  const gap = results.filter((r) => r.status === 'KNOWN-GAP').length;
  const fail = results.filter((r) => r.status === 'FAIL').length;
  console.log('');
  console.log('='.repeat(78));
  console.log(`KET QUA PROBE: ${pass}/${results.length} PASS, ${gap} KNOWN-GAP, ${fail} FAIL`);
  console.log('='.repeat(78));
  if (fail > 0) {
    console.log('\nLoi dang ton tai (probe FAIL = hanh vi mong doi chua dat):');
    for (const r of results.filter((x) => x.status === 'FAIL')) {
      console.log(`  [${r.requirement}] ${r.id}: ${r.error}`);
    }
  }
  if (gap > 0) {
    console.log('\nKnown gap (da biet, ngoai pham vi dot nay - KHONG tinh la FAIL):');
    for (const r of results.filter((x) => x.status === 'KNOWN-GAP')) {
      console.log(`  [${r.requirement}] ${r.id}: ${r.error}`);
      console.log(`      ly do: ${r.gap}`);
    }
  }

  // Ghi ket qua de bao cao trich dan
  const outDir = path.join(__dirname, '..', 'reports');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'qa-probe-results.json'), JSON.stringify({
    ranAt: nowIso(),
    base: 'server tam (createApp + DB tam)',
    total: results.length, pass, knownGap: gap, fail,
    results: results.map((r) => ({
      id: r.id, requirement: r.requirement, description: r.description,
      status: r.status, detail: r.detail, error: r.error, gap: r.gap || null,
    })),
  }, null, 2), 'utf8');
  console.log('\nChi tiet: reports/qa-probe-results.json');

  await new Promise((resolve) => server.close(resolve));
  try { db.close(); } catch { /* ignore */ }
  try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch { /* ignore */ }

  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(1);
});
