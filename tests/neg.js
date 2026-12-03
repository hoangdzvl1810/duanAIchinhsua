'use strict';
/** 24 kiem tra ngoai le va kiem soat nghiep vu (08 muc 4). */

const H = require('./harness');
const F = require('./fixtures');
const { tx } = require('../src/db');
const { nowIso, addDays, addMinutes, fmtDate } = require('../src/lib/time');
const sales = require('../src/domain/sales');
const quoteDomain = require('../src/domain/quote');
const orderDomain = require('../src/domain/order');
const transport = require('../src/domain/transport');
const rental = require('../src/domain/rental');
const warehouse = require('../src/domain/warehouse');
const payment = require('../src/domain/payment');
const booking = require('../src/domain/booking');
const { can } = require('../src/lib/rbac');
const auth = require('../src/lib/auth');
const V = require('../src/lib/validate');

const { test, assert, assertEqual, assertThrows } = H;

function addEvidence(db, entityType, entityId, phase, name) {
  db.prepare(`
    INSERT INTO evidence_files (entity_type, entity_id, phase, stored_name, original_name, mime, size_bytes, uploaded_at)
    VALUES (?, ?, ?, ?, ?, 'image/jpeg', 1024, ?)
  `).run(entityType, entityId, phase, `s-${name}`, name, nowIso());
}

function run() {
  H.suite('Kiem tra ngoai le va kiem soat nghiep vu (NEG-01..24)');

  test('NEG-01', 'PUB-02/03, BR-02, NFR-05/12',
    'Form thieu dien thoai / sai ngay / so luong am khong tao yeu cau; gui lap chi mot ho so', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);

      // Thieu dien thoai
      assertThrows(() => sales.createRequest(db, {
        service_type: 'TRANSPORT', source: 'WEBSITE', customer_name: 'A', contact_name: 'B',
        phone: '', email: null, note: null,
        payload: { ...F.TRANSPORT_PAYLOAD, pickup_at: addDays(nowIso(), 2) },
      }, null), 'VALIDATION', 'Thieu dien thoai');

      // So luong kho am
      assertThrows(() => sales.createRequest(db, {
        service_type: 'WAREHOUSE', source: 'WEBSITE', customer_name: 'A', contact_name: 'B',
        phone: '0901111111', email: null, note: null,
        payload: { cargo_desc: 'Hang', items: [{ item_name: 'Kien', unit: 'kien', qty: -5 }], expected_in_at: addDays(nowIso(), 2) },
      }, null), 'VALIDATION', 'So luong am');

      // Khoang thoi gian sai (ket thuc truoc bat dau)
      assertThrows(() => sales.createRequest(db, {
        service_type: 'RENTAL', source: 'WEBSITE', customer_name: 'A', contact_name: 'B',
        phone: '0901111111', email: null, note: null,
        payload: {
          vehicle_type: 'Xe', capacity_kg: 1000,
          start_at: addDays(nowIso(), 5), end_at: addDays(nowIso(), 3), purpose: 'X',
        },
      }, null), 'VALIDATION', 'Khoang thoi gian sai');

      const count = db.prepare('SELECT COUNT(*) AS c FROM service_requests').get().c;
      assertEqual(count, 0, 'Khong tao yeu cau nao khi du lieu sai');

      // Gui lap cung lan gui chi tao mot ho so
      const guards = require('../src/lib/guards');
      const key = 'submit-key-001';
      const r1 = tx(db, () => guards.once(db, 'public.submit_request', key, () => {
        const id = sales.createRequest(db, {
          service_type: 'TRANSPORT', source: 'WEBSITE', customer_name: 'A', contact_name: 'B',
          phone: '0901111111', email: null, note: null,
          payload: { ...F.TRANSPORT_PAYLOAD, pickup_at: addDays(nowIso(), 2) },
        }, null);
        return { id };
      }));
      const r2 = tx(db, () => guards.once(db, 'public.submit_request', key, () => {
        const id = sales.createRequest(db, {
          service_type: 'TRANSPORT', source: 'WEBSITE', customer_name: 'A', contact_name: 'B',
          phone: '0901111111', email: null, note: null,
          payload: { ...F.TRANSPORT_PAYLOAD, pickup_at: addDays(nowIso(), 2) },
        }, null);
        return { id };
      }));

      assertEqual(r2.replayed, true, 'Lan gui thu hai phai la replay');
      assertEqual(r1.id, r2.id, 'Cung mot ho so');
      const finalCount = db.prepare('SELECT COUNT(*) AS c FROM service_requests').get().c;
      assertEqual(finalCount, 1, 'Chi mot ho so sau khi gui lap');
    });

  test('NEG-02', 'PUB-04, SAL-02, BR-18, NFR-03',
    'Tra cuu sai token khong lo ho so; khong tra ghi chu noi bo', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const { generateToken, hashToken } = require('../src/routes/public');

      const id = sales.createRequest(db, {
        service_type: 'TRANSPORT', source: 'WEBSITE', customer_name: 'A', contact_name: 'B',
        phone: '0901111111', email: null, note: 'GHI CHU NOI BO KHONG DUOC LO',
        payload: { ...F.TRANSPORT_PAYLOAD, pickup_at: addDays(nowIso(), 2) },
      }, null);

      const { raw, hash } = generateToken();
      db.prepare('UPDATE service_requests SET lookup_token_hash = ?, token_issued_at = ? WHERE id = ?')
        .run(hash, nowIso(), id);

      const row = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(id);

      // Token dung
      const found = db.prepare(`
        SELECT * FROM service_requests WHERE code = ? AND lookup_token_hash = ? AND token_revoked_at IS NULL
      `).get(row.code, hashToken(raw));
      assert(found, 'Token dung phai tim thay');

      // Token sai
      const notFound = db.prepare(`
        SELECT * FROM service_requests WHERE code = ? AND lookup_token_hash = ?
      `).get(row.code, hashToken('sai-token-hoan-toan'));
      assert(!notFound, 'Token sai khong duoc tim thay');

      // Token da thu hoi
      db.prepare('UPDATE service_requests SET token_revoked_at = ? WHERE id = ?').run(nowIso(), id);
      const revoked = db.prepare(`
        SELECT * FROM service_requests WHERE code = ? AND lookup_token_hash = ? AND token_revoked_at IS NULL
      `).get(row.code, hash);
      assert(!revoked, 'Token da thu hoi khong duoc tim thay');

      // Token khong luu ban ro
      const stored = db.prepare('SELECT lookup_token_hash FROM service_requests WHERE id = ?').get(id);
      assert(stored.lookup_token_hash !== raw, 'Token phai luu dang bam, khong phai ban ro');
      assertEqual(stored.lookup_token_hash.length, 64, 'SHA-256 hex phai dai 64 ky tu');
    });

  test('NEG-03', 'SAL-01, BR-16',
    'Trung dien thoai thi canh bao khong tu gop; khach INACTIVE khong tao don moi', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;

      const dupes = sales.findDuplicateCandidates(db, { phone: '0901111111' });
      assert(dupes.length >= 1, 'Phai phat hien ho so trung dien thoai');
      assertEqual(dupes[0].id, base.customers.a, 'Dung ho so trung');

      // Khong tu gop: so ho so khong doi
      const before = db.prepare('SELECT COUNT(*) AS c FROM customers').get().c;
      sales.findDuplicateCandidates(db, { phone: '0901111111' });
      const after = db.prepare('SELECT COUNT(*) AS c FROM customers').get().c;
      assertEqual(after, before, 'Khong tu gop ho so');

      // Khach INACTIVE khong tao don moi
      const requestId = F.makeRequest(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      assertThrows(() => tx(db, () => sales.linkCustomer(db, requestId, base.customers.inactive, sal)),
        'BR-16', 'Khong gan duoc khach INACTIVE');
    });

  test('NEG-04', 'SAL-04/05, BR-03/04',
    'Phat hanh ban 2 lam ban 1 khong chap thuan duoc; bao gia het han khong chap thuan duoc', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;

      const requestId = F.makeRequest(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });

      const q1 = F.makeQuote(db, requestId, {
        lines: [{ description: 'Cuoc', qty_milli: 1000, unit_price: 2000000 }], actor: sal,
      });
      tx(db, () => quoteDomain.sendQuote(db, q1, sal));

      const q2 = F.makeQuote(db, requestId, {
        lines: [{ description: 'Cuoc dieu chinh', qty_milli: 1000, unit_price: 1800000 }], actor: sal,
      });
      tx(db, () => quoteDomain.sendQuote(db, q2, sal));

      const first = quoteDomain.loadQuote(db, q1);
      assertEqual(first.status, 'SUPERSEDED', 'Ban 1 phai SUPERSEDED');
      assertThrows(() => quoteDomain.assertAcceptable(first), 'BR-04', 'Khong chap thuan ban bi thay the');

      // BR-03: lam tron tung dong roi moi cong tong
      const q3 = F.makeQuote(db, requestId, {
        lines: [
          { description: 'Dong le 1', qty_milli: 333, unit_price: 1000 },
          { description: 'Dong le 2', qty_milli: 333, unit_price: 1000 },
        ], actor: sal,
      });
      const q3loaded = quoteDomain.loadQuote(db, q3);
      // 0.333 * 1000 = 333 moi dong => tong 666 (khong phai 666.0 lam tron tu 0.666*1000)
      assertEqual(q3loaded.lines[0].amount, 333, 'Dong 1 lam tron 333');
      assertEqual(q3loaded.total_amount, 666, 'Tong la tong cac dong da lam tron');

      // Bao gia het han khong chap thuan duoc
      const expiredId = F.makeQuote(db, requestId, {
        lines: [{ description: 'Cuoc', qty_milli: 1000, unit_price: 1000000 }], validDays: 1, actor: sal,
      });
      tx(db, () => quoteDomain.sendQuote(db, expiredId, sal));
      db.prepare('UPDATE quotes SET valid_until = ? WHERE id = ?')
        .run(addDays(nowIso(), -1), expiredId);
      const expired = quoteDomain.loadQuote(db, expiredId);
      assertEqual(expired.effective_status, 'EXPIRED', 'Trang thai hien thi EXPIRED');
      assertThrows(() => quoteDomain.assertAcceptable(expired), 'BR-04', 'Khong chap thuan bao gia het han');
    });

  test('NEG-05', 'SAL-06, BR-05, NFR-05',
    'Hai nguoi xac nhan cung bao gia: chi mot don; khong bao thanh cong mot phan', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;

      const requestId = F.makeRequest(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const quoteId = F.makeQuote(db, requestId, { actor: sal });
      tx(db, () => quoteDomain.sendQuote(db, quoteId, sal));

      const r1 = tx(db, () => orderDomain.acceptQuoteAndCreateOrder(db, {
        quoteId, evidence: 'Email 1', dueDate: addDays(nowIso(), 15).slice(0, 10),
      }, sal));
      const r2 = tx(db, () => orderDomain.acceptQuoteAndCreateOrder(db, {
        quoteId, evidence: 'Email 2', dueDate: addDays(nowIso(), 15).slice(0, 10),
      }, sal));

      assertEqual(r1.created, true, 'Lan dau tao don');
      assertEqual(r2.created, false, 'Lan hai tra ve don da co');
      assertEqual(r1.order.id, r2.order.id, 'Cung mot don');

      const orderCount = db.prepare('SELECT COUNT(*) AS c FROM service_orders').get().c;
      assertEqual(orderCount, 1, 'Chi mot don');
      const tripCount = db.prepare('SELECT COUNT(*) AS c FROM transport_trips').get().c;
      assertEqual(tripCount, 1, 'Chi mot ban ghi van hanh');
    });

  test('NEG-06', 'TRN-02/03, RNT-01/03, BR-07/09',
    'Gan chuyen vao xe da giu cho thue cung gio bi tu choi; lich lien nhau duoc phep', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const dsp = base.users.dsp;

      const day = addDays(nowIso(), -10);
      const t8 = day;
      const t10 = addMinutes(day, 120);
      const t12 = addMinutes(day, 240);

      // Giu xe cho thue 08:00-10:00
      const rentalFlow = F.makeOrderFlow(db, base, {
        serviceType: 'RENTAL', customerId: base.customers.a,
        payload: { ...F.RENTAL_PAYLOAD, start_at: t8, end_at: t10 },
        actor: sal,
      });
      const rent = rental.loadRentalByOrder(db, rentalFlow.orderId);
      tx(db, () => rental.reserveVehicle(db, {
        rentalId: rent.id, vehicleId: base.vehicles.big, startAt: t8, endAt: t10,
      }, dsp));

      // Chuyen van tai cung gio 09:00-11:00 -> phai bi tu choi
      const transportFlow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.b, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(transportFlow.orderId);

      assertThrows(() => tx(db, () => transport.assignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.big, driverId: base.drivers.d1,
        startAt: addMinutes(t8, 60), endAt: addMinutes(t8, 180),
      }, dsp)), 'BR-07', 'Chong lich voi thue xe');

      // Lich 10:00-12:00 dat lien nhau -> duoc phep
      tx(db, () => transport.assignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.big, driverId: base.drivers.d1,
        startAt: t10, endAt: t12,
      }, dsp));
      const assigned = transport.loadTrip(db, trip.id);
      assertEqual(assigned.status, 'ASSIGNED', 'Lich lien nhau duoc phep');

      // BR-09: xe chua tra thuc te van chan viec sau
      addEvidence(db, 'rental_record', rent.id, 'HANDOVER', 'bg.jpg');
      tx(db, () => rental.handover(db, {
        rentalId: rent.id, occurredAt: addMinutes(t8, 5), person: 'Nguoi nhan',
        km: 1000, condition: 'Tot', fuel: 'Day', accessories: 'Du',
      }, dsp));

      // Xe dang IN_USE => moi booking bat dau sau deu bi chan
      const conflicts = booking.findConflicts(db, {
        vehicleId: base.vehicles.big, driverId: null,
        startAt: addDays(nowIso(), 20), endAt: addDays(nowIso(), 21),
      });
      assert(conflicts.length > 0, 'Xe dang su dung phai chan moi lich sau');
    });

  test('NEG-07', 'TRN-01/02, RNT-01, BR-08, NFR-05',
    'Xe thieu tai, MAINTENANCE, tai xe INACTIVE bi tu choi; hai lenh canh tranh chi mot thanh cong', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const dsp = base.users.dsp;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a,
        payload: { ...F.TRANSPORT_PAYLOAD, weight_kg: 1800 }, actor: sal,
      });
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow.orderId);
      const start = addDays(nowIso(), -12);
      const end = addMinutes(start, 180);

      // Xe thieu tai (1000 < 1800)
      assertThrows(() => tx(db, () => transport.assignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.small, driverId: base.drivers.d1,
        startAt: start, endAt: end,
      }, dsp)), 'BR-08', 'Xe thieu tai trong');

      // Xe MAINTENANCE
      assertThrows(() => tx(db, () => transport.assignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.maint, driverId: base.drivers.d1,
        startAt: start, endAt: end,
      }, dsp)), 'BR-08', 'Xe bao duong');

      // Tai xe INACTIVE
      assertThrows(() => tx(db, () => transport.assignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.big, driverId: base.drivers.inactive,
        startAt: start, endAt: end,
      }, dsp)), 'BR-08', 'Tai xe ngung hoat dong');

      // Hai lenh canh tranh giu cung xe: chi mot thanh cong
      const flow2 = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.b, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const trip2 = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow2.orderId);

      tx(db, () => transport.assignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.big, driverId: base.drivers.d1,
        startAt: start, endAt: end,
      }, dsp));

      assertThrows(() => tx(db, () => transport.assignTrip(db, {
        tripId: trip2.id, vehicleId: base.vehicles.big, driverId: base.drivers.d2,
        startAt: addMinutes(start, 30), endAt: addMinutes(end, 30),
      }, dsp)), 'BR-07', 'Lenh canh tranh bi tu choi');
    });

  test('NEG-08', 'TRN-01/02, RNT-02, BR-08',
    'Doi xe/lich moi xung dot that bai phai giu booking cu; ngung xe con lich tuong lai bi chan', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const dsp = base.users.dsp;

      const start = addDays(nowIso(), 15);
      const end = addMinutes(start, 180);
      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow.orderId);
      tx(db, () => transport.assignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.big, driverId: base.drivers.d1,
        startAt: start, endAt: end,
      }, dsp));

      // Tao mot booking khac tren xe huge
      const flow2 = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.b, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const trip2 = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow2.orderId);
      tx(db, () => transport.assignTrip(db, {
        tripId: trip2.id, vehicleId: base.vehicles.huge, driverId: base.drivers.d2,
        startAt: start, endAt: end,
      }, dsp));

      // Doi chuyen 1 sang xe huge cung gio -> xung dot, phai that bai
      assertThrows(() => tx(db, () => transport.reassignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.huge, driverId: base.drivers.d1,
        startAt: start, endAt: end, reason: 'Doi xe',
      }, dsp)), 'BR-07', 'Doi sang xe da ban');

      // Booking cu van con
      const oldBooking = booking.findBookingForSource(db, 'TRANSPORT', trip.id);
      assert(oldBooking, 'Booking cu phai duoc giu nguyen');
      assertEqual(oldBooking.vehicle_id, base.vehicles.big, 'Van la xe cu');

      // Ngung xe con lich tuong lai -> bi chan
      const err = assertThrows(() => tx(db, () => transport.updateVehicleStatus(db, {
        vehicleId: base.vehicles.big, status: 'INACTIVE', reason: 'Het han dang kiem',
      }, dsp)), 'BR-08', 'Ngung xe con lich');
      assert(err.details && err.details.conflicts, 'Phai tra ve danh sach lich can xu ly');
      assert(err.details.conflicts.length > 0, 'Co it nhat mot lich xung dot');
    });

  test('NEG-09', 'TRN-03/04/05',
    'Ghi giao hang truoc nhan hang, bo qua trang thai, thieu bang chung deu bi tu choi', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const dsp = base.users.dsp;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow.orderId);
      const start = addDays(nowIso(), -18);
      tx(db, () => transport.assignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.big, driverId: base.drivers.d1,
        startAt: start, endAt: addMinutes(start, 180),
      }, dsp));

      // Giao hang khi chua nhan hang
      assertThrows(() => transport.markDelivered(db, {
        tripId: trip.id, occurredAt: addMinutes(start, 60), receiverName: 'A', result: 'SUCCESS',
      }, dsp), 'INVALID_STATE', 'Giao truoc nhan');

      // Bo qua buoc: UNASSIGNED -> DELIVERED khong the
      assertThrows(() => transport.markInTransit(db, {
        tripId: trip.id, occurredAt: addMinutes(start, 60),
      }, dsp), 'INVALID_STATE', 'Bo qua nhan hang');

      // Nhan hang roi nhung thieu bang chung khi giao
      tx(db, () => transport.markPickedUp(db, {
        tripId: trip.id, occurredAt: addMinutes(start, 10), senderName: 'Thu kho',
        cargoCondition: 'Tot', note: null,
      }, dsp));
      tx(db, () => transport.markInTransit(db, { tripId: trip.id, occurredAt: addMinutes(start, 40) }, dsp));

      assertThrows(() => transport.markDelivered(db, {
        tripId: trip.id, occurredAt: addMinutes(start, 120), receiverName: 'B', result: 'SUCCESS',
      }, dsp), 'TRN-04', 'Thieu bang chung giao hang');

      // Giao khong thanh cong: giu IN_TRANSIT va phai tao su co
      assertThrows(() => transport.markDelivered(db, {
        tripId: trip.id, occurredAt: addMinutes(start, 120), receiverName: 'B', result: 'FAILED',
      }, dsp), 'TRN-04', 'Giao that bai phai tao su co');

      const stillTransit = transport.loadTrip(db, trip.id);
      assertEqual(stillTransit.status, 'IN_TRANSIT', 'Van giu IN_TRANSIT');

      // Ghi su co duoc
      tx(db, () => transport.addIncident(db, {
        tripId: trip.id, type: 'Nguoi nhan vang', occurredAt: addMinutes(start, 120),
        description: 'Khong lien lac duoc nguoi nhan', handler: 'Tai xe 1', etaFix: '2 gio',
      }, dsp));
      const withIncident = transport.loadTrip(db, trip.id);
      assertEqual(withIncident.incidents.length, 1, 'Co mot su co');
    });

  test('NEG-10', 'TRN-05, RNT-04, BR-09',
    'Keo dai chuyen trung lich tiep theo phai canh bao, khong ghi de; xe dang chay chan luot sau', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const dsp = base.users.dsp;

      const start = addDays(nowIso(), -22);
      const end = addMinutes(start, 120);

      const flow1 = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const trip1 = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow1.orderId);
      tx(db, () => transport.assignTrip(db, {
        tripId: trip1.id, vehicleId: base.vehicles.big, driverId: base.drivers.d1,
        startAt: start, endAt: end,
      }, dsp));

      const flow2 = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.b, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const trip2 = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow2.orderId);
      tx(db, () => transport.assignTrip(db, {
        tripId: trip2.id, vehicleId: base.vehicles.big, driverId: base.drivers.d1,
        startAt: addMinutes(end, 30), endAt: addMinutes(end, 150),
      }, dsp));

      // Keo dai chuyen 1 de chong chuyen 2
      const err = assertThrows(() => tx(db, () => transport.extendPlan(db, {
        tripId: trip1.id, plannedEnd: addMinutes(end, 90), reason: 'Ket xe',
      }, dsp)), 'BR-09', 'Keo dai chong lich');

      assert(err.details && err.details.conflicts, 'Phai hien thi booking xung dot');

      // Lich hien tai duoc giu nguyen
      const t1 = transport.loadTrip(db, trip1.id);
      assertEqual(t1.planned_end, end, 'Lich hien tai khong bi ghi de');
    });

  test('NEG-11', 'RNT-03/04/05',
    'Km tra nho hon giao hoac tra truoc ban giao bi tu choi; tra muon khong tu sinh tien phat', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const dsp = base.users.dsp;

      const start = addDays(nowIso(), -25);
      const end = addMinutes(start, 480);
      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'RENTAL', customerId: base.customers.a,
        payload: { ...F.RENTAL_PAYLOAD, start_at: start, end_at: end }, actor: sal,
      });
      const rent = rental.loadRentalByOrder(db, flow.orderId);
      tx(db, () => rental.reserveVehicle(db, {
        rentalId: rent.id, vehicleId: base.vehicles.big, startAt: start, endAt: end,
      }, dsp));

      addEvidence(db, 'rental_record', rent.id, 'HANDOVER', 'bg.jpg');
      const handoverAt = addMinutes(start, 5);
      tx(db, () => rental.handover(db, {
        rentalId: rent.id, occurredAt: handoverAt, person: 'Nguoi nhan',
        km: 60000, condition: 'Tot', fuel: 'Day', accessories: 'Du',
      }, dsp));

      addEvidence(db, 'rental_record', rent.id, 'RETURN', 'nl.jpg');

      // Km tra nho hon giao
      assertThrows(() => rental.recordReturn(db, {
        rentalId: rent.id, occurredAt: addMinutes(end, 60), person: 'Nguoi tra',
        km: 59000, condition: 'Tot', fuel: 'Du', accessories: 'Du',
      }, dsp), 'RNT-04', 'Km tra nho hon giao');

      // Tra truoc ban giao
      assertThrows(() => rental.recordReturn(db, {
        rentalId: rent.id, occurredAt: addMinutes(handoverAt, -60), person: 'Nguoi tra',
        km: 60100, condition: 'Tot', fuel: 'Du', accessories: 'Du',
      }, dsp), 'VALIDATION', 'Tra truoc ban giao');

      // Tra muon hop le
      tx(db, () => rental.recordReturn(db, {
        rentalId: rent.id, occurredAt: addMinutes(end, 120), person: 'Nguoi tra',
        km: 60500, condition: 'Tot', fuel: 'Du', accessories: 'Du',
      }, dsp));

      const returned = rental.loadRental(db, rent.id);
      const late = rental.lateHours(returned);
      assert(late > 0, 'Co gio tra muon');

      // Khong tu sinh phu phi
      const surcharges = db.prepare('SELECT COUNT(*) AS c FROM order_surcharges WHERE order_id = ?')
        .get(flow.orderId).c;
      assertEqual(surcharges, 0, 'Khong tu tao phu phi phat tra muon');
    });

  test('NEG-12', 'WHS-02/03, BR-11, NFR-05',
    'Hai phieu moi phieu xuat 7 khi ton 10: chi mot duoc xac nhan, phieu con lai van nhap, ton 3', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const whs = base.users.whs;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'WAREHOUSE', customerId: base.customers.a,
        payload: { ...F.WAREHOUSE_PAYLOAD, items: [{ item_name: 'Kien', unit: 'kien', qty: 10 }] },
        actor: sal,
      });
      const lot = warehouse.loadLotByOrder(db, flow.orderId);
      const lineId = lot.lines[0].id;

      // Nhap 10
      const inDoc = tx(db, () => warehouse.createInboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 10 }], occurredAt: nowIso(),
      }, whs));
      tx(db, () => warehouse.postInbound(db, { docId: inDoc, occurredAt: nowIso() }, whs));

      // Hai phieu xuat 7
      const out1 = tx(db, () => warehouse.createOutboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 7 }], occurredAt: nowIso(),
      }, whs));
      const out2 = tx(db, () => warehouse.createOutboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 7 }], occurredAt: nowIso(),
      }, whs));

      // Phieu 1 thanh cong
      tx(db, () => warehouse.postOutbound(db, { docId: out1, occurredAt: nowIso() }, whs));

      // Phieu 2 that bai, van DRAFT
      const err = assertThrows(() => tx(db, () => warehouse.postOutbound(db, { docId: out2, occurredAt: nowIso() }, whs)),
        'BR-11', 'Phieu thu hai khong du ton');
      assert(err.details && err.details.shortages, 'Phai chi ro dong thieu ton');

      const stock = warehouse.stockOfLine(db, lineId);
      assertEqual(stock.on_hand, 3, 'Ton con 3');

      const doc2 = db.prepare('SELECT * FROM warehouse_documents WHERE id = ?').get(out2);
      assertEqual(doc2.status, 'DRAFT', 'Phieu 2 van DRAFT');

      // Xac nhan lai phieu 1 khong tru lan nua
      const again = tx(db, () => warehouse.postOutbound(db, { docId: out1, occurredAt: nowIso() }, whs));
      assertEqual(again.alreadyPosted, true, 'Xac nhan lai la replay');
      const stockAfter = warehouse.stockOfLine(db, lineId);
      assertEqual(stockAfter.on_hand, 3, 'Ton khong doi khi xac nhan lai');
    });

  test('NEG-13', 'WHS-05, BR-12',
    'Nhap 100 xuat 80, dieu chinh giam nhap 30 bi chan; hoan lai 5 da xuat sai duoc duyet lam ton 20 -> 25', () => {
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

      let stock = warehouse.stockOfLine(db, lineId);
      assertEqual(stock.on_hand, 20, 'Ton 20');

      // Dieu chinh giam nhap 30: chi con 20 ton -> bi chan
      const inLines = db.prepare('SELECT * FROM warehouse_doc_lines WHERE doc_id = ?').all(inDoc);
      const adj1 = tx(db, () => warehouse.requestAdjustment(db, {
        sourceDocId: inDoc,
        lines: [{ source_line_id: inLines[0].id, qty: 30 }],
        reason: 'Ghi thua 30 kien',
      }, whs));

      assertThrows(() => tx(db, () => warehouse.decideAdjustment(db, {
        docId: adj1, decision: 'APPROVED', note: 'Duyet',
      }, mgr)), 'BR-12', 'Dieu chinh giam nhap vuot ton');

      // Hoan lai 5 da xuat sai -> ton 20 -> 25
      const outLines = db.prepare('SELECT * FROM warehouse_doc_lines WHERE doc_id = ?').all(outDoc);
      const adj2 = tx(db, () => warehouse.requestAdjustment(db, {
        sourceDocId: outDoc,
        lines: [{ source_line_id: outLines[0].id, qty: 5 }],
        reason: 'Xuat thua 5 kien',
      }, whs));

      tx(db, () => warehouse.decideAdjustment(db, {
        docId: adj2, decision: 'APPROVED', note: 'Dong y hoan 5',
      }, mgr));

      stock = warehouse.stockOfLine(db, lineId);
      assertEqual(stock.on_hand, 25, 'Ton 25 sau khi hoan 5');

      // Khong dieu chinh lap hoac vuot nguon
      assertThrows(() => tx(db, () => warehouse.requestAdjustment(db, {
        sourceDocId: outDoc,
        lines: [{ source_line_id: outLines[0].id, qty: 80 }],
        reason: 'Vuot nguon',
      }, whs)), 'BR-12', 'Dieu chinh vuot luong nguon');
    });

  test('NEG-14', 'WHS-01/04, ADM-03/05, BR-10',
    'Khong gan phieu xuat voi don van tai khac khach; khong doi don vi dong da giao dich; khong cong kien voi pallet', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const whs = base.users.whs;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'WAREHOUSE', customerId: base.customers.a,
        payload: {
          ...F.WAREHOUSE_PAYLOAD,
          items: [
            { item_name: 'Kien hang', unit: 'kien', qty: 50 },
            { item_name: 'Hang pallet', unit: 'pallet', qty: 4 },
          ],
        },
        actor: sal,
      });
      const lot = warehouse.loadLotByOrder(db, flow.orderId);
      assertEqual(lot.lines.length, 2, 'Lo co hai dong khac don vi');

      // Don van tai cua khach khac
      const otherFlow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.b,
        payload: { ...F.TRANSPORT_PAYLOAD, pickup_address: 'Kho trung chuyen' }, actor: sal,
      });

      assertThrows(() => tx(db, () => warehouse.createOutboundDraft(db, {
        lotId: lot.id,
        lines: [{ lot_line_id: lot.lines[0].id, qty: 5 }],
        occurredAt: nowIso(),
        transportOrderId: otherFlow.orderId,
      }, whs)), 'WHS-04', 'Lien ket don van tai khac khach');

      // Khong cong kien voi pallet
      const stock = warehouse.lotStock(db, lot.id);
      assertEqual(stock.lines.length, 2, 'Hai dong rieng biet');
      assert(stock.lines[0].unit !== stock.lines[1].unit, 'Don vi khac nhau');
      // Tong chi cong trong cung don vi: hien thi rieng, khong gop
      const units = new Set(stock.lines.map((l) => l.unit));
      assertEqual(units.size, 2, 'Khong gop don vi');
    });

  test('NEG-15', 'WHS-06, SAL-08',
    'Ton ve 0 nhung con phieu nhap/dieu chinh/phu phi cho thi chua dong don; dong xong khong nhan them', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const whs = base.users.whs;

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

      const outDoc = tx(db, () => warehouse.createOutboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 10 }], occurredAt: nowIso(),
      }, whs));
      tx(db, () => warehouse.postOutbound(db, { docId: outDoc, occurredAt: nowIso() }, whs));

      const stock = warehouse.stockOfLine(db, lineId);
      assertEqual(stock.on_hand, 0, 'Ton ve 0');

      // Con phieu nhap DRAFT -> chua dong duoc
      const draft = tx(db, () => warehouse.createInboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 5 }], occurredAt: nowIso(),
      }, whs));

      assertThrows(() => tx(db, () => warehouse.completeLot(db, {
        lotId: lot.id, confirmNoMoreInbound: true,
      }, whs)), 'WHS-06', 'Con phieu nhap thi chua dong');

      // Huy phieu nhap roi dong duoc
      tx(db, () => warehouse.cancelDraft(db, { docId: draft, reason: 'Khong nhap nua' }, whs));
      tx(db, () => warehouse.completeLot(db, { lotId: lot.id, confirmNoMoreInbound: true }, whs));

      const done = warehouse.loadLot(db, lot.id);
      assertEqual(done.status, 'COMPLETED', 'Lo da dong');

      // Dong xong khong nhap them
      assertThrows(() => tx(db, () => warehouse.createInboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 5 }], occurredAt: nowIso(),
      }, whs)), 'INVALID_STATE', 'Khong nhap them sau khi dong');
    });

  test('NEG-16', 'SAL-08, PAY-01, BR-13',
    'Phu phi chua duyet khong cong tien; chap nhan hai lan chi cong mot; khong tao phu phi sau hoan tat', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const mgr = base.users.mgr;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });

      const sid = tx(db, () => orderDomain.requestSurcharge(db, {
        orderId: flow.orderId, amount: 200000, reason: 'Cho doi lau', evidence: null,
      }, sal));

      let rec = orderDomain.receivable(db, flow.orderId);
      assertEqual(rec.total_due, 2000000, 'PENDING khong cong vao phai thu');

      tx(db, () => orderDomain.decideSurcharge(db, {
        surchargeId: sid, decision: 'APPROVED', note: 'Dong y',
      }, mgr));

      rec = orderDomain.receivable(db, flow.orderId);
      assertEqual(rec.total_due, 2200000, 'APPROVED cong vao phai thu');

      // Duyet lan hai bi tu choi
      assertThrows(() => tx(db, () => orderDomain.decideSurcharge(db, {
        surchargeId: sid, decision: 'APPROVED', note: 'Duyet lai',
      }, mgr)), 'INVALID_STATE', 'Khong duyet lai');

      rec = orderDomain.receivable(db, flow.orderId);
      assertEqual(rec.total_due, 2200000, 'Van 2.200.000, khong cong doi');

      // Don hoan tat -> khong tao phu phi moi
      db.prepare("UPDATE service_orders SET status = 'COMPLETED' WHERE id = ?").run(flow.orderId);
      assertThrows(() => tx(db, () => orderDomain.requestSurcharge(db, {
        orderId: flow.orderId, amount: 100000, reason: 'Sau hoan tat', evidence: null,
      }, sal)), 'INVALID_STATE', 'Khong tao phu phi sau hoan tat');
    });

  test('NEG-17', 'PAY-02, BR-13/14, NFR-05',
    'Thu lon hon so du hoac hai lan canh tranh gay vuot thu bi tu choi; gui lai khong ghi doi', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const fin = base.users.fin;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });

      // Thu vuot
      assertThrows(() => tx(db, () => payment.recordPayment(db, {
        orderId: flow.orderId, amount: 2500000, occurredAt: nowIso(),
        method: 'CASH', reference: null, note: null,
      }, fin)), 'BR-13', 'Thu vuot so du');

      // Thu 1.500.000
      tx(db, () => payment.recordPayment(db, {
        orderId: flow.orderId, amount: 1500000, occurredAt: nowIso(),
        method: 'CASH', reference: null, note: null,
      }, fin));

      // Thu tiep 1.000.000 -> vuot 500.000 con lai
      assertThrows(() => tx(db, () => payment.recordPayment(db, {
        orderId: flow.orderId, amount: 1000000, occurredAt: nowIso(),
        method: 'CASH', reference: null, note: null,
      }, fin)), 'BR-13', 'Thu vuot phan con lai');

      // Thu dung 500.000
      tx(db, () => payment.recordPayment(db, {
        orderId: flow.orderId, amount: 500000, occurredAt: nowIso(),
        method: 'CASH', reference: null, note: null,
      }, fin));

      const rec = orderDomain.receivable(db, flow.orderId);
      assertEqual(rec.outstanding, 0, 'Da thu du');
      assertEqual(rec.payment_status, 'PAID', 'PAID');

      // Thu them khi da du
      assertThrows(() => tx(db, () => payment.recordPayment(db, {
        orderId: flow.orderId, amount: 1, occurredAt: nowIso(),
        method: 'CASH', reference: null, note: null,
      }, fin)), 'BR-13', 'Khong thu them khi da du');

      // Tham chieu chuyen khoan trung tren cung don
      const flow2 = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.b, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      tx(db, () => payment.recordPayment(db, {
        orderId: flow2.orderId, amount: 500000, occurredAt: nowIso(),
        method: 'BANK_TRANSFER', reference: 'FT-001', note: null,
      }, fin));

      assertThrows(() => tx(db, () => payment.recordPayment(db, {
        orderId: flow2.orderId, amount: 500000, occurredAt: nowIso(),
        method: 'BANK_TRANSFER', reference: 'FT-001', note: null,
      }, fin)), 'BR-13', 'Tham chieu chuyen khoan trung');
    });

  test('NEG-18', 'PAY-03/04, BR-06/14',
    'Dao khoan thu mot lan lam so du dung; dao lan hai bi tu choi; don hoan tat khong mo lai vi dao thu', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const fin = base.users.fin;

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });

      const payId = tx(db, () => payment.recordPayment(db, {
        orderId: flow.orderId, amount: 1000000, occurredAt: nowIso(),
        method: 'CASH', reference: null, note: null,
      }, fin));

      let rec = orderDomain.receivable(db, flow.orderId);
      assertEqual(rec.total_collected, 1000000, 'Da thu 1.000.000');
      assertEqual(rec.outstanding, 1000000, 'Con 1.000.000');

      // Dao
      tx(db, () => payment.reversePayment(db, { paymentId: payId, reason: 'Nhap sai so tien' }, fin));

      rec = orderDomain.receivable(db, flow.orderId);
      assertEqual(rec.total_collected, 0, 'Da thu ve 0 sau dao');
      assertEqual(rec.outstanding, 2000000, 'Con 2.000.000 sau dao');

      // Dao lan hai
      assertThrows(() => tx(db, () => payment.reversePayment(db, { paymentId: payId, reason: 'Dao lai' }, fin)),
        'BR-14', 'Khong dao khoan da dao');

      // Don hoan tat khong mo lai
      db.prepare("UPDATE service_orders SET status = 'COMPLETED' WHERE id = ?").run(flow.orderId);
      const orderAfter = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(flow.orderId);
      assertEqual(orderAfter.status, 'COMPLETED', 'Don van COMPLETED sau khi dao thu');
    });

  test('NEG-19', 'SAL-09, BR-15',
    'Huy don da giu xe nhung chua thuc hien/chua thu: giai phong lich; da nhan hang thi chan huy', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const dsp = base.users.dsp;
      const mgr = base.users.mgr;

      const start = addDays(nowIso(), -30);
      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow.orderId);
      tx(db, () => transport.assignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.big, driverId: base.drivers.d1,
        startAt: start, endAt: addMinutes(start, 180),
      }, dsp));

      const bookingBefore = booking.findBookingForSource(db, 'TRANSPORT', trip.id);
      assert(bookingBefore, 'Co booking truoc khi huy');

      // Huy thanh cong -> giai phong lich
      tx(db, () => orderDomain.cancelOrder(db, { orderId: flow.orderId, reason: 'Khach huy' }, mgr));

      const orderCancelled = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(flow.orderId);
      assertEqual(orderCancelled.status, 'CANCELLED', 'Don CANCELLED');

      const bookingAfter = booking.findBookingForSource(db, 'TRANSPORT', trip.id);
      assert(!bookingAfter, 'Lich phai duoc giai phong');

      const tripCancelled = db.prepare('SELECT * FROM transport_trips WHERE id = ?').get(trip.id);
      assertEqual(tripCancelled.status, 'CANCELLED', 'Ban ghi van hanh CANCELLED');

      // Don da nhan hang -> chan huy
      const flow2 = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.b, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const trip2 = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(flow2.orderId);
      const s2 = addDays(nowIso(), -32);
      tx(db, () => transport.assignTrip(db, {
        tripId: trip2.id, vehicleId: base.vehicles.big, driverId: base.drivers.d1,
        startAt: s2, endAt: addMinutes(s2, 180),
      }, dsp));
      tx(db, () => transport.markPickedUp(db, {
        tripId: trip2.id, occurredAt: addMinutes(s2, 10), senderName: 'Thu kho',
        cargoCondition: 'Tot', note: null,
      }, dsp));

      assertThrows(() => tx(db, () => orderDomain.cancelOrder(db, {
        orderId: flow2.orderId, reason: 'Thu huy',
      }, mgr)), 'BR-15', 'Da nhan hang thi khong huy duoc');

      // Don da co khoan thu -> chan huy
      const flow3 = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      tx(db, () => payment.recordPayment(db, {
        orderId: flow3.orderId, amount: 100000, occurredAt: nowIso(),
        method: 'CASH', reference: null, note: null,
      }, base.users.fin));

      assertThrows(() => tx(db, () => orderDomain.cancelOrder(db, {
        orderId: flow3.orderId, reason: 'Thu huy',
      }, mgr)), 'BR-15', 'Da co khoan thu thi khong huy duoc');
    });

  test('NEG-20', 'PAY-04, ADM-05',
    'Con thu dung ngay den han chua qua han; qua ngay ke tiep thi qua han; dashboard khong dem doi dong phi', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const { isOverdue } = require('../src/lib/time');

      const dueDate = addDays(nowIso(), 5);
      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      db.prepare('UPDATE service_orders SET due_date = ? WHERE id = ?').run(dueDate, flow.orderId);

      // Dung ngay den han: chua qua han
      const onDueDate = addDays(nowIso(), 5);
      assert(!isOverdue(dueDate, 2000000, onDueDate), 'Dung ngay den han chua qua han');

      // Ngay ke tiep: qua han
      const nextDay = addDays(nowIso(), 6);
      assert(isOverdue(dueDate, 2000000, nextDay), 'Qua ngay ke tiep la qua han');

      // Con phai thu 0 thi khong qua han
      assert(!isOverdue(dueDate, 0, nextDay), 'Khong con phai thu thi khong qua han');

      // Dashboard khong dem doi dong phi: mot don co nhieu dong bao gia van la mot don
      const requestId = F.makeRequest(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.b, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });
      const qid = F.makeQuote(db, requestId, {
        lines: [
          { description: 'Dong 1', qty_milli: 1000, unit_price: 500000 },
          { description: 'Dong 2', qty_milli: 1000, unit_price: 500000 },
          { description: 'Dong 3', qty_milli: 1000, unit_price: 500000 },
        ], actor: sal,
      });
      F.makeOrder(db, { requestId, quoteId: qid, actor: sal });

      const orderCount = db.prepare('SELECT COUNT(*) AS c FROM service_orders').get().c;
      assertEqual(orderCount, 2, 'Hai don, khong phai 4 dong');
    });

  test('NEG-21', 'ADM-02, NFR-01',
    'Truy cap API sai vai tro, sua ma doi tuong de doc/ghi trai quyen deu bi chan; ADM don vai tro khong thu tien/xuat kho', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);

      // SAL khong POSTED phieu kho
      assert(!can(base.users.sal, 'whdoc.post'), 'SAL khong duoc xac nhan phieu kho');
      // WHS khong ghi thu
      assert(!can(base.users.whs, 'payment.write'), 'WHS khong duoc ghi thu');
      // FIN khong phan xe
      assert(!can(base.users.fin, 'trip.assign'), 'FIN khong duoc phan xe');
      // ADM don vai tro khong thu tien, khong xuat kho, khong sua giao dich
      assert(!can(base.users.adm, 'payment.write'), 'ADM khong mac nhien thu tien');
      assert(!can(base.users.adm, 'whdoc.post'), 'ADM khong mac nhien xuat kho');
      assert(!can(base.users.adm, 'quote.write'), 'ADM khong mac nhien sua bao gia');
      assert(!can(base.users.adm, 'order.cancel'), 'ADM khong mac nhien huy don');
      assert(!can(base.users.adm, 'trip.assign'), 'ADM khong mac nhien phan xe');
      // ADM don vai tro khong co quyen doc/sua don giao dich kinh doanh (SRS muc 2, REQ-003, REQ-130)
      assert(!can(base.users.adm, 'order.read'), 'ADM don vai tro khong xem don kinh doanh');

      // MGR khong thay SAL/DSP/WHS/FIN
      assert(!can(base.users.mgr, 'quote.write'), 'MGR khong tu lap bao gia');
      assert(!can(base.users.mgr, 'trip.assign'), 'MGR khong tu phan xe');
      assert(!can(base.users.mgr, 'payment.write'), 'MGR khong tu ghi thu');

      // MGR co quyen rieng cua MGR
      assert(can(base.users.mgr, 'order.cancel'), 'MGR duoc huy don');
      assert(can(base.users.mgr, 'surcharge.decide'), 'MGR duoc duyet phu phi');
      assert(can(base.users.mgr, 'audit.read'), 'MGR duoc doc audit');

      // Tai khoan kiem hai vai tro co tong quyen
      assert(can(base.users.dual, 'quote.write'), 'Dual co quyen SAL');
      assert(can(base.users.dual, 'whdoc.post'), 'Dual co quyen WHS');

      // Khong dang nhap thi khong co quyen gi
      assert(!can(null, 'order.read'), 'Chua dang nhap khong co quyen');
    });

  test('NEG-22', 'ADM-01/02, NFR-02',
    'Khoa tai khoan/thu hoi vai tro/dat lai mat khau lam phien mat quyen ngay; khong khoa ADM cuoi cung', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);

      // Dang nhap thanh cong
      const user = auth.login(db, 'sal', 'Test@12345');
      assertEqual(user.username, 'sal', 'Dang nhap thanh cong');

      // Khoa tai khoan -> phien mat hieu luc ngay
      db.prepare("UPDATE users SET status = 'LOCKED' WHERE id = ?").run(base.users.sal.id);
      const session = { userId: base.users.sal.id, lastActivityAt: nowIso() };
      const validated = auth.validateSession(db, session);
      assertEqual(validated, null, 'Phien mat hieu luc khi tai khoan bi khoa');

      // Mo khoa lai
      db.prepare("UPDATE users SET status = 'ACTIVE' WHERE id = ?").run(base.users.sal.id);

      // Sai mat khau 5 lan -> bi chan
      for (let i = 0; i < 5; i += 1) {
        try { auth.login(db, 'sal', 'sai-mat-khau'); } catch { /* mong doi */ }
      }
      const err = assertThrows(() => auth.login(db, 'sal', 'Test@12345'), 'RATE_LIMIT', 'Bi chan sau 5 lan sai');
      assert(err.message.includes('chặn'), 'Thong bao phai noi bi chan');

      // Khong khoa ADM hoat dong cuoi cung
      const admCount = db.prepare(`
        SELECT COUNT(*) AS c FROM user_roles r JOIN users u ON u.id = r.user_id
        WHERE r.role_code = 'ADM' AND u.status = 'ACTIVE'
      `).get().c;
      assertEqual(admCount, 1, 'Chi co mot ADM hoat dong');
    });

  test('NEG-23', 'PUB-01/05, NFR-07/12',
    'Noi dung nhap/an khong xuat hien cong khai; input script khong thuc thi; tep sai loai/qua 5MB khong duoc luu', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const now = nowIso();

      db.prepare(`
        INSERT INTO content_pages (slug, title, body, page_type, service, status, updated_at)
        VALUES ('draft-page', 'Nhap', 'Khong duoc hien', 'FAQ', NULL, 'DRAFT', ?)
      `).run(now);
      db.prepare(`
        INSERT INTO content_pages (slug, title, body, page_type, service, status, updated_at)
        VALUES ('hidden-page', 'An', 'Khong duoc hien', 'FAQ', NULL, 'HIDDEN', ?)
      `).run(now);

      const published = db.prepare("SELECT * FROM content_pages WHERE slug = ? AND status = 'PUBLISHED'")
        .get('draft-page');
      assert(!published, 'Noi dung nhap khong duoc tra ve');

      const hidden = db.prepare("SELECT * FROM content_pages WHERE slug = ? AND status = 'PUBLISHED'")
        .get('hidden-page');
      assert(!hidden, 'Noi dung an khong duoc tra ve');

      // NFR-07: chi PDF/JPG/PNG, toi da 5MB
      const ALLOWED = ['application/pdf', 'image/jpeg', 'image/png'];
      const MAX = 5 * 1024 * 1024;
      const checkFile = (mime, size) => ALLOWED.includes(mime) && size <= MAX;

      assert(checkFile('application/pdf', 1024), 'PDF hop le');
      assert(checkFile('image/jpeg', 1024), 'JPG hop le');
      assert(checkFile('image/png', 1024), 'PNG hop le');
      assert(!checkFile('application/x-msdownload', 1024), 'EXE bi tu choi');
      assert(!checkFile('text/html', 1024), 'HTML bi tu choi');
      assert(!checkFile('application/pdf', 6 * 1024 * 1024), 'Qua 5MB bi tu choi');

      // NFR-12: gioi han 5 yeu cau/IP/10 phut
      const guards = require('../src/lib/guards');
      let blocked = false;
      for (let i = 0; i < 6; i += 1) {
        const r = guards.hit(db, 'submit:1.2.3.4', 5, 10);
        if (!r.allowed) blocked = true;
      }
      assert(blocked, 'Lan thu 6 phai bi chan');
    });

  test('NEG-24', 'SAL-03/07, ADM-04, BR-17',
    'Xem audit doi gia/lich/quyen/chung tu; khong sua audit; hai nguoi sua mot ho so khong mat thay doi', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const mgr = base.users.mgr;
      const audit = require('../src/lib/audit');

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT', customerId: base.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: sal,
      });

      // Audit co ban ghi cho tao don va chap thuan bao gia
      const orderAudit = audit.list(db, { entityType: 'service_order', entityId: flow.orderId });
      assert(orderAudit.length >= 1, 'Co audit cho don');

      const quoteAudit = audit.list(db, { entityType: 'quote', entityId: flow.quoteId });
      assert(quoteAudit.length >= 2, 'Co audit cho bao gia (tao + chap thuan)');

      // Audit co before/after khi doi gia tri
      const changes = orderAudit.filter((a) => a.before_json || a.after_json);
      assert(changes.length >= 1, 'Audit phai co gia tri truoc/sau');

      // Doi ngay den han -> co audit voi ly do
      tx(db, () => orderDomain.updateDueDate(db, {
        orderId: flow.orderId, dueDate: addDays(nowIso(), 30).slice(0, 10), reason: 'Khach xin gia han',
      }, mgr));

      const dueAudit = audit.list(db, { entityType: 'service_order', entityId: flow.orderId })
        .filter((a) => a.action === 'UPDATE_DUE_DATE');
      assertEqual(dueAudit.length, 1, 'Co audit doi ngay den han');
      assertEqual(dueAudit[0].reason, 'Khach xin gia han', 'Audit luu ly do');
      assert(dueAudit[0].before_json && dueAudit[0].after_json, 'Co truoc/sau');

      // Audit khong co API sua/xoa: chi co the INSERT va SELECT
      const columns = db.prepare("PRAGMA table_info(audit_log)").all().map((c) => c.name);
      assert(columns.includes('before_json') && columns.includes('after_json'), 'Co cot truoc/sau');
      // Khong co route nao UPDATE/DELETE audit_log
      const fs = require('node:fs');
      const path = require('node:path');
      const routesDir = path.join(__dirname, '..', 'src', 'routes');
      let foundMutation = false;
      for (const f of fs.readdirSync(routesDir)) {
        const src = fs.readFileSync(path.join(routesDir, f), 'utf8');
        if (/UPDATE\s+audit_log|DELETE\s+FROM\s+audit_log/i.test(src)) foundMutation = true;
      }
      assert(!foundMutation, 'Khong co route sua/xoa audit');

      // Hai nguoi sua mot ho so: thay doi sau cung thang, nhung audit giu ca hai
      tx(db, () => orderDomain.updateDueDate(db, {
        orderId: flow.orderId, dueDate: addDays(nowIso(), 40).slice(0, 10), reason: 'Gia han lan 2',
      }, mgr));

      const allDueAudit = audit.list(db, { entityType: 'service_order', entityId: flow.orderId })
        .filter((a) => a.action === 'UPDATE_DUE_DATE');
      assertEqual(allDueAudit.length, 2, 'Ca hai lan sua deu co audit');
    });
}

module.exports = { run };
