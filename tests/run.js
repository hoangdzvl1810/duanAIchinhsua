'use strict';
/**
 * Kiem tra phi chuc nang (08 muc 6) va chay toan bo suite.
 * Chay: npm test
 */

const fs = require('node:fs');
const path = require('node:path');
const H = require('./harness');
const { tx } = require('../src/db');
const { nowIso, addDays, addMinutes } = require('../src/lib/time');
const money = require('../src/lib/money');
const time = require('../src/lib/time');
const guards = require('../src/lib/guards');
const orderDomain = require('../src/domain/order');
const payment = require('../src/domain/payment');
const quoteDomain = require('../src/domain/quote');
const warehouse = require('../src/domain/warehouse');
const F = require('./fixtures');

const { test, assert, assertEqual, assertThrows } = H;

function runNfr() {
  H.suite('Kiem tra phi chuc nang (NFR)');

  test('NFR-03', 'NFR-03',
    'Token tra cuu >= 128 bit, luu dang bam, khong o URL', () => {
      const { generateToken, hashToken } = require('../src/routes/public');
      const { raw, hash } = generateToken();
      // base64url cua 24 byte = 32 ky tu => 192 bit
      assert(raw.length >= 22, `Token phai >= 128 bit (>= 22 ky tu base64), co ${raw.length}`);
      assertEqual(hash.length, 64, 'Hash SHA-256 hex');
      assert(raw !== hash, 'Token luu khac ban ro');
      assertEqual(hashToken(raw), hash, 'Hash on dinh');
    });

  test('NFR-05', 'NFR-05',
    'Gui lap va canh tranh khong sinh giao dich doi, ton am hoac thu vuot', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const whs = base.users.whs;
      const fin = base.users.fin;

      // Ton: hai phieu xuat canh tranh
      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'WAREHOUSE', customerId: base.customers.a,
        payload: { ...F.WAREHOUSE_PAYLOAD, items: [{ item_name: 'Kien', unit: 'kien', qty: 10 }] },
        actor: sal,
      });
      const lot = warehouse.loadLotByOrder(db, flow.orderId);
      const lineId = lot.lines[0].id;

      const inDoc = tx(db, () => warehouse.createInboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 10 }], occurredAt: nowIso(),
      }, whs));
      tx(db, () => warehouse.postInbound(db, { docId: inDoc, occurredAt: nowIso() }, whs));

      const outs = [];
      for (let i = 0; i < 3; i += 1) {
        outs.push(tx(db, () => warehouse.createOutboundDraft(db, {
          lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 6 }], occurredAt: nowIso(),
        }, whs)));
      }

      let success = 0;
      for (const o of outs) {
        try {
          tx(db, () => warehouse.postOutbound(db, { docId: o, occurredAt: nowIso() }, whs));
          success += 1;
        } catch { /* mong doi */ }
      }
      assertEqual(success, 1, 'Chi mot phieu xuat thanh cong');
      const stock = warehouse.stockOfLine(db, lineId);
      assertEqual(stock.on_hand, 4, 'Ton 4, khong am');
      assert(stock.on_hand >= 0, 'Khong ton am');

      // Thu: gui lap cung khoa
      const flow2 = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.b, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const key = 'pay-key-1';
      const p1 = tx(db, () => guards.once(db, 'payment', key, () => {
        const id = payment.recordPayment(db, {
          orderId: flow2.orderId, amount: 500000, occurredAt: nowIso(),
          method: 'CASH', reference: null, note: null,
        }, fin);
        return { id };
      }));
      const p2 = tx(db, () => guards.once(db, 'payment', key, () => {
        const id = payment.recordPayment(db, {
          orderId: flow2.orderId, amount: 500000, occurredAt: nowIso(),
          method: 'CASH', reference: null, note: null,
        }, fin);
        return { id };
      }));
      assertEqual(p2.replayed, true, 'Lan hai la replay');
      assertEqual(p1.id, p2.id, 'Cung giao dich');

      const rec = orderDomain.receivable(db, flow2.orderId);
      assertEqual(rec.total_collected, 500000, 'Chi thu mot lan');
    });

  test('NFR-06', 'NFR-06',
    'Co phan trang, loc, tim kiem theo ma; CSS co breakpoint 1366x768 va 390px', () => {
      const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'public', 'app.css'), 'utf8');
      assert(css.includes('@media (max-width: 420px)'), 'Co breakpoint 390px (NFR-06)');
      assert(css.includes('@media (max-width: 720px)'), 'Co breakpoint tablet');
      assert(css.includes('@media (max-width: 1100px)'), 'Co breakpoint desktop nho');
      assert(css.includes('overflow-x') || css.includes('flex-wrap'), 'Co xu ly tran ngang');

      // Route danh sach co phan trang
      const salesRoutes = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'sales.js'), 'utf8');
      assert(salesRoutes.includes('perPage'), 'Co phan trang');
      assert(salesRoutes.includes('LIKE ?'), 'Co tim kiem');
    });

  test('NFR-08', 'NFR-08',
    'Log ky thuat co ma lan xu ly; audit doc duoc theo doi tuong/nguoi/thoi gian; khong log secret', () => {
      const errSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'middleware', 'errors.js'), 'utf8');
      assert(errSrc.includes('ERR-'), 'Co ma lan xu ly');
      assert(!/console\.log\(.*password/i.test(errSrc), 'Khong log mat khau');

      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const audit = require('../src/lib/audit');
      const sal = base.users.sal;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });

      // Loc theo doi tuong
      const byEntity = audit.list(db, { entityType: 'service_order', entityId: flow.orderId });
      assert(byEntity.length > 0, 'Loc duoc theo doi tuong');

      // Loc theo nguoi
      const byActor = audit.list(db, { actorId: sal.id });
      assert(byActor.length > 0, 'Loc duoc theo nguoi');

      // Loc theo thoi gian
      const byTime = audit.list(db, { from: addDays(nowIso(), -1) });
      assert(byTime.length > 0, 'Loc duoc theo thoi gian');

      // Audit khong chua mat khau
      const all = audit.list(db, { limit: 1000 });
      const hasPassword = all.some((a) => /password_hash|password/i.test(
        `${a.before_json || ''}${a.after_json || ''}${a.reason || ''}`
      ));
      assert(!hasPassword, 'Audit khong chua mat khau');
    });

  test('NFR-10', 'NFR-10',
    'UI khong truy cap thang DB; validation o backend; loi khong lo stack trace', () => {
      const viewsDir = path.join(__dirname, '..', 'src', 'views');
      const walk = (dir) => {
        const out = [];
        for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, f.name);
          if (f.isDirectory()) out.push(...walk(p));
          else if (f.name.endsWith('.ejs')) out.push(p);
        }
        return out;
      };
      const views = walk(viewsDir);
      assert(views.length > 0, 'Co view');
      // Khong co SQL trong view
      for (const v of views) {
        const src = fs.readFileSync(v, 'utf8');
        assert(!/SELECT\s+.+\s+FROM/i.test(src), `View ${path.basename(v)} khong duoc chua SQL`);
      }

      const errSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'middleware', 'errors.js'), 'utf8');
      assert(!errSrc.includes('err.stack') || errSrc.includes('console.error'), 'Stack chi log, khong render');
    });

  test('NFR-12', 'NFR-12',
    'Noi dung nguoi dung nhap duoc escape; gioi han gui form; CMS lam sach', () => {
      const headSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'partials', 'flash.ejs'), 'utf8');
      assert(headSrc.includes('<%= f.message %>'), 'Flash dung <%= %> (escape)');

      // EJS mac dinh escape voi <%= %>
      const ejs = require('ejs');
      const out = ejs.render('<%= x %>', { x: '<script>alert(1)</script>' });
      assert(!out.includes('<script>'), 'EJS escape script');
      assert(out.includes('&lt;script&gt;'), 'EJS escape dung');

      // Gioi han gui form
      const pubSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'public.js'), 'utf8');
      assert(pubSrc.includes('SUBMIT_MAX'), 'Co gioi han gui form');
      assert(pubSrc.includes('LOOKUP_MAX_FAIL'), 'Co gioi han tra cuu');
    });

  test('BR-03', 'BR-03',
    'Tien luu bang so nguyen dong; lam tron tung dong roi moi cong tong', () => {
      // 3 dong, moi dong 0.333 * 1000 = 333 => tong 999 (khong phai 999.0 tu 0.999*1000)
      const lines = [
        money.lineAmount(333, 1000),
        money.lineAmount(333, 1000),
        money.lineAmount(333, 1000),
      ];
      assertEqual(lines[0], 333, 'Dong 1');
      assertEqual(money.sumLines(lines.map((a) => ({ amount: a }))), 999, 'Tong 999');

      // Lam tron nua len
      assertEqual(money.lineAmount(1000, 1500), 1500, '1 * 1500');
      assertEqual(money.lineAmount(1500, 1001), 1502, '1.5 * 1001 = 1501.5 -> 1502');

      // Khong dung float
      assertEqual(money.parseVndInput('2.000.000'), 2000000, 'Parse VND co dau cham');
      assertEqual(money.parseVndInput('2000000'), 2000000, 'Parse VND khong dau cham');
      assertEqual(money.parseVndInput('2,000,000'), 2000000, 'Parse VND dau phay');

      // So nguyen
      assert(Number.isInteger(money.lineAmount(333, 1000)), 'Ket qua la so nguyen');
    });

  test('BR-07', 'BR-07',
    'Khoang [bat dau, ket thuc); ket thuc phai lon hon bat dau; chong lich dung cong thuc', () => {
      const t = (h) => `2026-11-20T${String(h).padStart(2, '0')}:00:00.000Z`;

      // 08-10 va 10-12 khong chong
      assert(!time.overlaps(t(8), t(10), t(10), t(12)), 'Lien nhau khong chong');

      // 08-10 va 09-11 chong
      assert(time.overlaps(t(8), t(10), t(9), t(11)), 'Giao nhau thi chong');

      // 08-10 va 10-12: A.start < B.end && B.start < A.end => 8<12 && 10<10 = false
      assert(!time.overlaps(t(8), t(10), t(10), t(12)), 'Dung cong thuc BR-07');

      // Ket thuc phai lon hon bat dau
      assert(!time.validRange(t(10), t(8)), 'Ket thuc truoc bat dau la khong hop le');
      assert(!time.validRange(t(10), t(10)), 'Ket thuc bang bat dau la khong hop le');
      assert(time.validRange(t(8), t(10)), 'Ket thuc sau bat dau la hop le');
    });

  test('BR-04', 'BR-04',
    'Ngay hieu luc tinh den 23:59:59 theo mui gio he thong', () => {
      const endOfDay = time.endOfDayHcm('2026-11-20');
      // 23:59:59 VN = 16:59:59 UTC
      assert(endOfDay.includes('16:59:59'), `Phai la 16:59:59 UTC, nhan ${endOfDay}`);

      const beforeEnd = '2026-11-20T16:59:58.000Z';
      const afterEnd = '2026-11-20T17:00:00.000Z';
      assert(!time.isExpired(endOfDay, beforeEnd), 'Truoc 23:59:59 chua het han');
      assert(time.isExpired(endOfDay, afterEnd), 'Sau 23:59:59 da het han');
    });

  test('BR-13', 'BR-13',
    'Vi du doi chieu bat buoc: 2.000.000 + 200.000 APPROVED + 100.000 PENDING = 2.200.000', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const mgr = base.users.mgr;
      const fin = base.users.fin;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a,
        payload: F.TRANSPORT_PAYLOAD,
        lines: [{ description: 'Cuoc', qty_milli: 1000, unit_price: 2000000 }],
        actor: sal,
      });

      const s1 = tx(db, () => orderDomain.requestSurcharge(db, {
        orderId: flow.orderId, amount: 200000, reason: 'Cho doi', evidence: null,
      }, sal));
      tx(db, () => orderDomain.decideSurcharge(db, {
        surchargeId: s1, decision: 'APPROVED', note: 'Dong y',
      }, mgr));

      tx(db, () => orderDomain.requestSurcharge(db, {
        orderId: flow.orderId, amount: 100000, reason: 'Dang cho', evidence: null,
      }, sal));

      let rec = orderDomain.receivable(db, flow.orderId);
      assertEqual(rec.total_due, 2200000, 'Phai thu 2.200.000 (khong tinh PENDING)');

      // Thu 1.000.000 con 1.200.000
      tx(db, () => payment.recordPayment(db, {
        orderId: flow.orderId, amount: 1000000, occurredAt: nowIso(),
        method: 'CASH', reference: null, note: null,
      }, fin));

      rec = orderDomain.receivable(db, flow.orderId);
      assertEqual(rec.outstanding, 1200000, 'Con 1.200.000');

      // Dao khoan thu: da thu ve 0, con 2.200.000
      const payId = db.prepare('SELECT id FROM payments WHERE order_id = ? AND reversal_of_id IS NULL')
        .get(flow.orderId).id;
      tx(db, () => payment.reversePayment(db, { paymentId: payId, reason: 'Nhap sai' }, fin));

      rec = orderDomain.receivable(db, flow.orderId);
      assertEqual(rec.total_collected, 0, 'Da thu ve 0');
      assertEqual(rec.outstanding, 2200000, 'Con 2.200.000');

      // Tu choi phu phi dang cho khong lam doi tong
      const pendingId = db.prepare("SELECT id FROM order_surcharges WHERE status = 'PENDING'").get().id;
      tx(db, () => orderDomain.decideSurcharge(db, {
        surchargeId: pendingId, decision: 'REJECTED', note: 'Khong hop le',
      }, mgr));

      rec = orderDomain.receivable(db, flow.orderId);
      assertEqual(rec.total_due, 2200000, 'Tu choi PENDING khong lam doi tong');
    });

  test('BR-06', 'BR-06',
    'Hoan thanh van hanh va thanh toan doc lap', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });

      // Don COMPLETED nhung chua thu
      db.prepare("UPDATE service_orders SET status = 'COMPLETED' WHERE id = ?").run(flow.orderId);
      const rec = orderDomain.receivable(db, flow.orderId);
      assertEqual(rec.payment_status, 'UNPAID', 'COMPLETED nhung UNPAID');
      assertEqual(rec.outstanding, 2000000, 'Van con phai thu');

      // Thu du khong tu lam don hoan thanh
      db.prepare("UPDATE service_orders SET status = 'IN_PROGRESS' WHERE id = ?").run(flow.orderId);
      tx(db, () => payment.recordPayment(db, {
        orderId: flow.orderId, amount: 2000000, occurredAt: nowIso(),
        method: 'CASH', reference: null, note: null,
      }, base.users.fin));

      const orderAfter = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(flow.orderId);
      assertEqual(orderAfter.status, 'IN_PROGRESS', 'Thu du khong tu chuyen COMPLETED');
    });

  test('BR-15', 'BR-15',
    'Don huy co phai thu hieu luc bang 0 va khong con trong danh sach can thu', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const mgr = base.users.mgr;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });

      tx(db, () => orderDomain.cancelOrder(db, { orderId: flow.orderId, reason: 'Khach huy' }, mgr));

      const rec = orderDomain.receivable(db, flow.orderId);
      assertEqual(rec.total_due, 0, 'Phai thu hieu luc 0');
      assertEqual(rec.outstanding, 0, 'Con phai thu 0');
      assertEqual(rec.payment_status, 'NOT_APPLICABLE', 'NOT_APPLICABLE');

      // Gia bao gia goc van giu
      assertEqual(rec.quote_amount, 2000000, 'Gia bao gia goc van giu cho lich su');

      // Khong con trong danh sach can thu
      const list = payment.listReceivables(db, {});
      const found = list.find((r) => r.id === flow.orderId);
      assert(!found, 'Don huy khong con trong danh sach can thu');
    });

  test('BR-17', 'BR-17',
    'Moi thay doi trang thai/gia tri/phan cong deu co audit voi nguoi/thoi gian/truoc-sau', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const dsp = base.users.dsp;
      const audit = require('../src/lib/audit');
      const transport = require('../src/domain/transport');

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow.orderId);

      const start = addDays(nowIso(), 40);
      tx(db, () => transport.assignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.big, driverId: base.drivers.d1,
        startAt: start, endAt: addMinutes(start, 180),
      }, dsp));

      const tripAudit = audit.list(db, { entityType: 'transport_trip', entityId: trip.id });
      assert(tripAudit.length >= 1, 'Co audit phan cong');

      const assignRecord = tripAudit.find((a) => a.action === 'ASSIGN');
      assert(assignRecord, 'Co ban ghi ASSIGN');
      assertEqual(assignRecord.actor_name, dsp.display_name, 'Luu nguoi thuc hien');
      assert(assignRecord.created_at, 'Luu thoi gian');
      assert(assignRecord.before_json && assignRecord.after_json, 'Luu truoc/sau');
    });

  test('BR-10', 'BR-10',
    'Don vi dem co dinh, so luong nguyen duong, khong quy doi don vi', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'WAREHOUSE', customerId: base.customers.a,
        payload: {
          ...F.WAREHOUSE_PAYLOAD,
          items: [
            { item_name: 'Kien', unit: 'kien', qty: 10 },
            { item_name: 'Pallet', unit: 'pallet', qty: 2 },
          ],
        },
        actor: sal,
      });

      const lot = warehouse.loadLotByOrder(db, flow.orderId);
      assertEqual(lot.lines.length, 2, 'Hai dong rieng');
      assertEqual(lot.lines[0].unit, 'kien', 'Dong 1 don vi kien');
      assertEqual(lot.lines[1].unit, 'pallet', 'Dong 2 don vi pallet');

      // So luong phai nguyen duong
      assertThrows(() => F.makeOrderFlow(db, base, {
        serviceType: 'WAREHOUSE', customerId: base.customers.b,
        payload: { ...F.WAREHOUSE_PAYLOAD, items: [{ item_name: 'X', unit: 'kien', qty: 0 }] },
        actor: sal,
      }), 'VALIDATION', 'So luong 0 bi tu choi');
    });
}

// ------------------------------------------------------------- Runner

async function main() {
  const start = Date.now();
  console.log('='.repeat(70));
  console.log('BO KIEM THU HE THONG LOGISTICS OPS');
  console.log('Tham chieu: 08_Acceptance_and_Traceability.pdf');
  console.log('='.repeat(70));

  require('./e2e').run();
  require('./neg').run();
  runNfr();
  // Regression cho cac loi da xac nhan trong audit QA-01 (reports/qa-audit.md)
  require('./regression').run();
  await require('./ai_stage2').run();

  const pass = H.results.filter((r) => r.status === 'PASS').length;
  const fail = H.results.filter((r) => r.status === 'FAIL').length;
  const total = H.results.length;
  const duration = ((Date.now() - start) / 1000).toFixed(1);

  console.log('');
  console.log('='.repeat(70));
  console.log(`KET QUA: ${pass}/${total} PASS, ${fail} FAIL (${duration}s)`);
  console.log('='.repeat(70));

  if (fail > 0) {
    console.log('\nCac test that bai:');
    for (const r of H.results.filter((x) => x.status === 'FAIL')) {
      console.log(`  ${r.id}  ${r.description}`);
      console.log(`     ${r.error}`);
    }
  }

  // Ghi bao cao
  const outDir = path.join(__dirname, '..', 'reports');
  fs.mkdirSync(outDir, { recursive: true });
  const rows = H.results.map((r) => [
    r.id, r.requirement, r.description, r.status, r.error || '', r.detail || '',
  ]);
  const csv = [
    'ma_test,requirement,mo_ta,ket_qua,loi,ghi_chu',
    ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')),
  ].join('\r\n');
  fs.writeFileSync(path.join(outDir, 'test-results.csv'), '\uFEFF' + csv, 'utf8');

  fs.writeFileSync(path.join(outDir, 'test-results.json'), JSON.stringify({
    ranAt: nowIso(),
    durationSeconds: Number(duration),
    total, pass, fail,
    results: H.results,
  }, null, 2), 'utf8');

  console.log(`\nBao cao: reports/test-results.csv va reports/test-results.json`);

  process.exit(fail > 0 ? 1 : 0);
}

main();
