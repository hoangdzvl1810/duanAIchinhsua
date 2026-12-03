'use strict';
/**
 * Regression cho cac loi da xac nhan trong audit QA-01 (reports/qa-audit.md).
 *
 * Nguyen tac:
 * - Test o tang domain, chay tren DB tam (H.freshDb + H.seedBase), khong phu thuoc
 *   gio he thong: moi moc thoi gian truyen tuong minh bang addDays/nowIso.
 * - Moi test mo ta HANH VI MONG DOI theo SRS. Truoc khi sua loi, cac test
 *   REG-01..REG-03 FAIL; sau khi sua phai PASS.
 * - REG-04..REG-07 la test bo sung cho lo hong phu (dang PASS) de chong hoi quy.
 *
 * Chay kem toan bo bo test: npm test
 */

const H = require('./harness');
const F = require('./fixtures');
const { tx } = require('../src/db');
const { nowIso, addDays, addMinutes } = require('../src/lib/time');
const audit = require('../src/lib/audit');
const sales = require('../src/domain/sales');
const quoteDomain = require('../src/domain/quote');
const orderDomain = require('../src/domain/order');
const transport = require('../src/domain/transport');
const rental = require('../src/domain/rental');
const warehouse = require('../src/domain/warehouse');

const { test, assert, assertEqual, assertThrows } = H;

/** Chen mot tep bang chung gia lap (khong ghi dia) de qua buoc kiem tra bat buoc. */
function fakeEvidence(db, entityType, entityId, phase) {
  db.prepare(`
    INSERT INTO evidence_files
      (entity_type, entity_id, phase, stored_name, original_name, mime, size_bytes, uploaded_at)
    VALUES (?, ?, ?, 'regression.png', 'regression.png', 'image/png', 68, ?)
  `).run(entityType, entityId, phase, nowIso());
}

function run() {
  H.suite('Regression - loi da xac nhan (QA-01)');

  // ------------------------------------------------------------------ REG-01
  test('REG-01', 'SAL-04 / BR-04',
    'Sua bao gia DRAFT voi valid_until da qua phai bi tu choi (thong nhat voi createDraft)', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;

      const requestId = F.makeRequest(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a,
        payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const quoteId = F.makeQuote(db, requestId, { actor: sal });

      // createDraft da chan han hieu luc da qua...
      assertThrows(() => tx(db, () => quoteDomain.createDraft(db, {
        requestId,
        validUntilDate: '2020-01-01',
        terms: 'Dieu kien chuan',
        lines: [{ description: 'Cuoc', qty_milli: 1000, unit_price: 2000000 }],
      }, sal)), 'VALIDATION', 'createDraft phai chan han hieu luc da qua');

      // ...nen updateDraft cung phai chan, neu khong se tao ban nhap khong the phat hanh
      assertThrows(() => tx(db, () => quoteDomain.updateDraft(db, quoteId, {
        validUntilDate: '2020-01-01',
        terms: 'Dieu kien chuan',
        lines: [{ description: 'Cuoc', qty_milli: 1000, unit_price: 2000000 }],
      }, sal)), 'VALIDATION', 'updateDraft phai chan han hieu luc da qua');

      const q = db.prepare('SELECT valid_until FROM quotes WHERE id = ?').get(quoteId);
      assert(new Date(q.valid_until).getTime() > Date.now(), 'Han hieu luc cua bao gia phai con hieu luc');
      return 'ca hai duong deu chan valid_until da qua';
    });

  // ------------------------------------------------------------------ REG-02
  test('REG-02', 'SAL-01 / BR-17',
    'Sua ho so khach hang phai luu duoc loai khach va ghi audit thay doi do', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;

      const id = tx(db, () => sales.createCustomer(db, {
        type: 'INDIVIDUAL',
        name: 'Khach Ca Nhan',
        contact_name: 'Chi A',
        phone: '0907777777',
        email: null,
        address: null,
      }, sal));
      assertEqual(db.prepare('SELECT type FROM customers WHERE id = ?').get(id).type,
        'INDIVIDUAL', 'Loai khach ban dau');

      tx(db, () => sales.updateCustomer(db, id, {
        type: 'BUSINESS',
        name: 'Khach Ca Nhan',
        contact_name: 'Chi A',
        phone: '0907777777',
        email: null,
        address: null,
      }, sal));

      const row = db.prepare('SELECT type FROM customers WHERE id = ?').get(id);
      assertEqual(row.type, 'BUSINESS', 'Loai khach sau khi sua');

      const rec = audit.list(db, { entityType: 'customer', entityId: id, action: 'UPDATE' })[0];
      assert(rec, 'Phai co ban ghi audit UPDATE');
      assert(String(rec.after_json || '').includes('BUSINESS'),
        `Audit phai ghi nhan type moi, nhan ${rec.after_json}`);
      return 'type = BUSINESS va co audit';
    });

  // ------------------------------------------------------------------ REG-03
  test('REG-03', 'TRN-03 / BR-17',
    'Ghi chu nhan hang phai vao audit duoi dang van ban, khong thanh "[object Object]"', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const dsp = base.users.dsp;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a,
        payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow.orderId);

      const start = addDays(nowIso(), 2);
      tx(db, () => transport.assignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.big, driverId: base.drivers.d1,
        startAt: start, endAt: addMinutes(start, 180),
      }, dsp));

      // Dung dung hinh dang payload ma routes/dispatch.js:158 truyen vao domain.
      const NOTE = 'Hang bi uot 2 kien, da lap bien ban';
      tx(db, () => transport.markPickedUp(db, {
        tripId: trip.id,
        occurredAt: nowIso(),
        senderName: 'Thu kho A',
        cargoCondition: 'Nguyen ven',
        note: { weight_kg_actual: '1200', text: NOTE },
      }, dsp));

      const rec = audit.list(db, { entityType: 'transport_trip', entityId: trip.id, action: 'PICKED_UP' })[0];
      assert(rec, 'Phai co ban ghi audit PICKED_UP');
      assert(!String(rec.reason || '').includes('[object Object]'),
        `Audit reason dang la ${JSON.stringify(rec.reason)}`);
      assert(String(rec.reason || '').includes(NOTE),
        `Audit reason phai chua ghi chu nguoi dung, nhan ${JSON.stringify(rec.reason)}`);
      return 'audit reason giu nguyen ghi chu';
    });

  // ------------------------------------------------------------------ REG-04
  test('REG-04', 'WHS-05 / BR-12',
    'Dieu chinh nguon IN giam ton, nguon OUT tang ton; khong lam sai qty nhap/xuat goc', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const whs = base.users.whs;
      const mgr = base.users.mgr;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'WAREHOUSE', customerId: base.customers.a,
        payload: { ...F.WAREHOUSE_PAYLOAD, items: [{ item_name: 'Kien', unit: 'kien', qty: 100 }] },
        actor: sal,
      });
      const lot = warehouse.loadLotByOrder(db, flow.orderId);
      const lineId = lot.lines[0].id;

      const inDoc = tx(db, () => warehouse.createInboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 100 }], occurredAt: nowIso(),
      }, whs));
      tx(db, () => warehouse.postInbound(db, { docId: inDoc, occurredAt: nowIso() }, whs));
      const outDoc = tx(db, () => warehouse.createOutboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 80 }], occurredAt: nowIso(),
      }, whs));
      tx(db, () => warehouse.postOutbound(db, { docId: outDoc, occurredAt: nowIso() }, whs));
      assertEqual(warehouse.stockOfLine(db, lineId).on_hand, 20, 'Ton sau nhap 100 / xuat 80');

      const inLine = db.prepare('SELECT * FROM warehouse_doc_lines WHERE doc_id = ?').get(inDoc);
      const outLine = db.prepare('SELECT * FROM warehouse_doc_lines WHERE doc_id = ?').get(outDoc);

      // Giam nhap 30 khi chi con 20 => phai bi chan (BR-12: khong du ton)
      const adjIn = tx(db, () => warehouse.requestAdjustment(db, {
        sourceDocId: inDoc, lines: [{ source_line_id: inLine.id, qty: 30 }], reason: 'Nhap thua',
      }, whs));
      assertThrows(() => tx(db, () => warehouse.decideAdjustment(db, {
        docId: adjIn, decision: 'APPROVED', note: 'Dong y',
      }, mgr)), 'BR-12', 'Giam nhap vuot ton phai bi chan');
      assertEqual(warehouse.stockOfLine(db, lineId).on_hand, 20, 'Ton khong doi khi bi chan');

      // Hoan lai 5 da xuat sai => tang ton 20 -> 25
      const adjOut = tx(db, () => warehouse.requestAdjustment(db, {
        sourceDocId: outDoc, lines: [{ source_line_id: outLine.id, qty: 5 }], reason: 'Xuat nham 5 kien',
      }, whs));
      tx(db, () => warehouse.decideAdjustment(db, {
        docId: adjOut, decision: 'APPROVED', note: 'Dong y hoan lai',
      }, mgr));

      const stock = warehouse.stockOfLine(db, lineId);
      assertEqual(stock.on_hand, 25, 'Ton sau khi hoan lai 5');
      assertEqual(stock.qty_in, 100, 'qty_in giu nguyen tong nhap da xac nhan');
      assertEqual(stock.qty_out, 80, 'qty_out giu nguyen tong xuat da xac nhan');
      assertEqual(stock.qty_adjust_up, 5, 'qty_adjust_up = 5');
      assertEqual(stock.qty_adjust_down, 0, 'qty_adjust_down = 0 (yeu cau bi chan)');
      return 'ton 100 -> 20 -> 25, qty goc khong bi sua';
    });

  // ------------------------------------------------------------------ REG-05
  test('REG-05', 'RNT-04',
    'Ghi nhan tra xe khong loi khi handover_km bi NULL (du lieu cu/import)', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const dsp = base.users.dsp;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'RENTAL', customerId: base.customers.a,
        payload: F.RENTAL_PAYLOAD, actor: sal,
      });
      const rec = db.prepare('SELECT * FROM rental_records WHERE order_id = ?').get(flow.orderId);

      // Khung thue da bat dau de ban giao hop le
      tx(db, () => rental.reserveVehicle(db, {
        rentalId: rec.id,
        vehicleId: base.vehicles.big,
        startAt: addDays(nowIso(), -1),
        endAt: addDays(nowIso(), 1),
      }, dsp));

      fakeEvidence(db, 'rental_record', rec.id, 'HANDOVER');
      tx(db, () => rental.handover(db, {
        rentalId: rec.id, occurredAt: nowIso(), person: 'Anh B', km: 10000,
        condition: 'Tot', fuel: 'Full', accessories: '1 banh du phong',
      }, dsp));

      // Mo phong du lieu cu: handover_km chua duoc ghi
      db.prepare('UPDATE rental_records SET handover_km = NULL WHERE id = ?').run(rec.id);

      fakeEvidence(db, 'rental_record', rec.id, 'RETURN');
      tx(db, () => rental.recordReturn(db, {
        rentalId: rec.id, occurredAt: nowIso(), person: 'Anh B', km: 500,
        condition: 'Tot', fuel: 'Full', accessories: '1 banh du phong',
      }, dsp));

      const after = db.prepare('SELECT status, return_km FROM rental_records WHERE id = ?').get(rec.id);
      assertEqual(after.status, 'RETURNED', 'Ho so chuyen RETURNED');
      assertEqual(after.return_km, 500, 'Luu so km khi tra');
      return 'khong crash, khong chan sai';
    });

  // ------------------------------------------------------------------ REG-06
  test('REG-06', 'BR-15 / WHS-06',
    'Huy don kho: don CANCELLED, phai thu 0, lo khong con IN_STORAGE va khong qua WHS-06', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const mgr = base.users.mgr;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'WAREHOUSE', customerId: base.customers.a,
        payload: F.WAREHOUSE_PAYLOAD, actor: sal,
      });
      const lot = warehouse.loadLotByOrder(db, flow.orderId);

      tx(db, () => orderDomain.cancelOrder(db, { orderId: flow.orderId, reason: 'Khach huy truoc khi gui hang' }, mgr));

      const order = db.prepare('SELECT status FROM service_orders WHERE id = ?').get(flow.orderId);
      assertEqual(order.status, 'CANCELLED', 'Don phai CANCELLED');
      assertEqual(orderDomain.receivable(db, flow.orderId).total_due, 0, 'Phai thu hieu luc 0');

      const lotAfter = db.prepare('SELECT * FROM warehouse_lots WHERE id = ?').get(lot.id);
      assert(lotAfter.status !== 'IN_STORAGE', `Lo khong duoc con IN_STORAGE, dang ${lotAfter.status}`);
      // Ghi nhan hien trang: lo bi dat COMPLETED nhung khong qua WHS-06 (completed_at NULL)
      assertEqual(lotAfter.completed_at, null, 'completed_at phai NULL vi chua qua WHS-06');
      return `lo -> ${lotAfter.status}, completed_at NULL`;
    });

  // ------------------------------------------------------------------ REG-07
  test('REG-07', 'SAL-08 / TRN-04',
    'Phu phi PENDING chan hoan tat; duyet xong thi hoan tat duoc (khong bi ket vinh vien)', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const dsp = base.users.dsp;
      const mgr = base.users.mgr;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a,
        payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow.orderId);

      const start = addDays(nowIso(), 2);
      tx(db, () => transport.assignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.big, driverId: base.drivers.d1,
        startAt: start, endAt: addMinutes(start, 180),
      }, dsp));
      tx(db, () => transport.markPickedUp(db, {
        tripId: trip.id, occurredAt: nowIso(), senderName: 'Thu kho A',
        cargoCondition: 'Nguyen ven', note: null,
      }, dsp));
      tx(db, () => transport.markInTransit(db, { tripId: trip.id, occurredAt: nowIso() }, dsp));
      fakeEvidence(db, 'transport_trip', trip.id, 'DELIVERY');
      tx(db, () => transport.markDelivered(db, {
        tripId: trip.id, occurredAt: nowIso(), receiverName: 'Thu kho B', result: 'SUCCESS',
      }, dsp));

      const surchargeId = tx(db, () => orderDomain.requestSurcharge(db, {
        orderId: flow.orderId, amount: 300000, reason: 'Cho doi 2 gio', evidence: null,
      }, sal));

      assertThrows(() => tx(db, () => transport.completeTrip(db, {
        tripId: trip.id, releasedAt: nowIso(),
      }, dsp)), 'SAL-08', 'Con phu phi PENDING thi khong duoc hoan tat');

      // Duong giai quyet phai ton tai o tang domain (route/UI: xem probe SAL-08-DECIDE)
      tx(db, () => orderDomain.decideSurcharge(db, {
        surchargeId, decision: 'APPROVED', note: 'Dong y',
      }, mgr));

      tx(db, () => transport.completeTrip(db, { tripId: trip.id, releasedAt: nowIso() }, dsp));
      assertEqual(db.prepare('SELECT status FROM transport_trips WHERE id = ?').get(trip.id).status,
        'COMPLETED', 'Chuyen phai COMPLETED sau khi duyet phu phi');
      assertEqual(db.prepare('SELECT status FROM service_orders WHERE id = ?').get(flow.orderId).status,
        'COMPLETED', 'Don phai COMPLETED');
      assertEqual(orderDomain.receivable(db, flow.orderId).total_due, 2300000,
        'Phai thu = 2.000.000 + 300.000 phu phi da duyet');
      return 'PENDING chan, APPROVED mo khoa';
    });

  // ------------------------------------------------------------------ REG-08
  test('REG-08', 'BR-01',
    'Ma nghiep vu do he thong cap, duy nhat va dung dinh dang', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;

      const ids = [1, 2, 3].map(() => F.makeRequest(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a,
        payload: F.TRANSPORT_PAYLOAD, actor: sal,
      }));
      const codes = ids.map((id) => db.prepare('SELECT code FROM service_requests WHERE id = ?').get(id).code);

      assertEqual(new Set(codes).size, codes.length, 'Ma yeu cau phai duy nhat');
      for (const c of codes) {
        assert(/^YC-\d{6}-\d{4}$/.test(c), `Ma ${c} khong dung dinh dang YC-YYYYMM-NNNN`);
      }
      return codes.join(' ');
    });

  // ------------------------------------------------------------------ REG-09
  test('REG-09', 'NFR-12 / P0-1',
    'Moi route POST multipart cua evidence.js phai kiem CSRF sau khi parse (test tinh)', () => {
      const fs = require('node:fs');
      const path = require('node:path');
      const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
      const evidenceSrc = read('src/routes/evidence.js');
      const appSrc = read('src/app.js');
      const csrfSrc = read('src/middleware/csrf.js');

      // Cac route upload khong di qua verifyCsrf toan cuc (vi urlencoded khong
      // doc duoc multipart), nen moi router.post phai tu goi verifyCsrfAfterParse.
      const posts = (evidenceSrc.match(/router\.post\(/g) || []).length;
      // Chi dem lan dung lam middleware (co dau phay), bo qua dong require.
      const guarded = (evidenceSrc.match(/verifyCsrfAfterParse\s*,/g) || []).length;
      assert(posts > 0, 'Khong tim thay router.post nao trong evidence.js');
      assertEqual(guarded, posts, 'So lan verifyCsrfAfterParse phai bang so route POST multipart');

      // Router evidence phai mount TRUOC verifyCsrf toan cuc (de multer parse truoc).
      const iEvidence = appSrc.indexOf('routes/evidence');
      const iGlobalVerify = appSrc.indexOf('app.use(verifyCsrf)');
      assert(iEvidence > 0 && iGlobalVerify > 0, 'Khong tim thay mount evidence/verifyCsrf trong app.js');
      assert(iEvidence < iGlobalVerify, 'Router evidence phai duoc mount truoc verifyCsrf toan cuc');

      // P1-5: khong con backdoor theo NODE_ENV; chi bat khi co ca bien moi truong.
      assert(!/NODE_ENV\s*!==\s*'production'/.test(csrfSrc),
        'csrf.js khong duoc bo qua CSRF dua tren NODE_ENV');
      assert(/ALLOW_CSRF_TEST_BYPASS/.test(csrfSrc),
        'csrf.js phai chi cho bypass khi bat ALLOW_CSRF_TEST_BYPASS');
      return `${posts} route POST, ${guarded} lan kiem CSRF sau parse`;
    });

  // ------------------------------------------------------------------ REG-10
  test('REG-10', 'NFR-12 / PUB-05',
    'CMS khong duoc luu href ma trinh duyet decode thanh "javascript:" (entity bypass)', () => {
      const { sanitizeHtml } = require('../src/lib/sanitize');

      // Trinh duyet decode entity SAU khi parse HTML, nen phai kiem tren chuoi
      // da decode chu khong phai chuoi raw.
      const decodeEntities = (s) => String(s)
        .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d)))
        .replace(/&colon;/gi, ':').replace(/&sol;/gi, '/')
        .replace(/&Tab;/gi, '\t').replace(/&NewLine;/gi, '\n')
        .replace(/&amp;/gi, '&');

      // Bon kieu ma hoa ky tu "j"/":" de lach bo loc chuoi "javascript:".
      const payloads = [
        '<a href="&#106;avascript:alert(1)">a1</a>',
        '<a href="&#x6a;avascript:alert(1)">a2</a>',
        '<a href="javascript&colon;alert(1)">a3</a>',
        '<a href="java&#115;cript:alert(1)">a4</a>',
        // Cac bien the khac cua cung lop loi: double-encode, entity chen giua
        // tu khoa, entity khong co dau ';', zero-pad, tab, chu hoa.
        '<a href="&amp;#106;avascript:alert(1)">a5</a>',
        '<a href="java&Tab;script:alert(1)">a6</a>',
        '<a href="&#0000106;avascript:alert(1)">a7</a>',
        '<a href="JaVaScRiPt:alert(1)">a8</a>',
        '<a href="&amp;colon;javascript:alert(1)">a9</a>',
        '<a href="&#x6A;avascript:alert(1)">a10</a>',
      ];

      for (const p of payloads) {
        const out = sanitizeHtml(p);
        const hrefs = [...out.matchAll(/href="([^"]*)"/g)]
          .map((m) => decodeEntities(m[1]).replace(/[\u0000-\u0020]+/g, '').toLowerCase());
        const bad = hrefs.filter((h) => /^(javascript|data|vbscript|file|blob):/.test(h));
        assertEqual(bad.length, 0,
          `href nguy hiem con lai tu ${p}: ${JSON.stringify(bad)} (output ${JSON.stringify(out)})`);
        assert(!/javascript/i.test(out),
          `output van con chuoi "javascript" tu ${p}: ${JSON.stringify(out)}`);
      }

      // Khong duoc pha the <br> cua seed trang lien he va link tuong doi.
      const ok = sanitizeHtml('Hotline: 1900 0000<br><a href="/yeu-cau">Lien he</a>');
      assert(ok.includes('<br>'), `Phai giu <br>, nhan ${JSON.stringify(ok)}`);
      assert(ok.includes('<a href="/yeu-cau">'), `Phai giu link tuong doi, nhan ${JSON.stringify(ok)}`);
      assert(ok.includes('Lien he'), `Phai giu noi dung link, nhan ${JSON.stringify(ok)}`);

      // Link ngoai hop le van duoc giu; query string co &amp; phai escape dung.
      const ext = sanitizeHtml('<a href="https://example.vn/tim?q=1&amp;b=2">web</a>');
      assert(ext.includes('href="https://example.vn/tim?q=1&amp;b=2"'),
        `Phai giu link http va escape & dung, nhan ${JSON.stringify(ext)}`);

      return `${payloads.length} payload entity bi vo hieu hoa; <br>, link tuong doi va http van giu`;
    });
}

module.exports = { run };
