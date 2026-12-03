'use strict';
/**
 * Ba kich ban dau cuoi bat buoc (08 muc 3): E2E-01, E2E-02, E2E-03.
 */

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

const { test, assert, assertEqual, assertThrows } = H;

function addEvidence(db, entityType, entityId, phase, name) {
  db.prepare(`
    INSERT INTO evidence_files (entity_type, entity_id, phase, stored_name, original_name, mime, size_bytes, uploaded_at)
    VALUES (?, ?, ?, ?, ?, 'image/jpeg', 1024, ?)
  `).run(entityType, entityId, phase, `stored-${name}`, name, nowIso());
}

function run() {
  H.suite('E2E-01 Van tai tu website toi hoan tat va thu tien');

  test('E2E-01', 'PUB-01..04, SAL-01..07, TRN-01..04, PAY-01/02/04, ADM-04/05',
    'Yeu cau van tai 1.200 kg -> bao gia 2.000.000 -> phan xe 2.000 kg -> giao hang -> thu 2 lan', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;

      // 1. Khach gui nhu cau van tai 1.200 kg
      const requestId = F.makeRequest(db, base, {
        serviceType: 'TRANSPORT',
        customerId: base.customers.a,
        payload: { ...F.TRANSPORT_PAYLOAD, weight_kg: 1200 },
        actor: sal,
      });

      const req = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(requestId);
      assertEqual(req.service_type, 'TRANSPORT', 'Loai dich vu');
      assertEqual(req.status, 'NEW', 'Trang thai yeu cau ban dau');

      // 2. Phan cong phu trach + ghi trao doi
      tx(db, () => {
        sales.assignOwner(db, requestId, sal.id, sal);
        sales.addRequestEvent(db, requestId, 'PHONE', 'Da goi xac nhan khoi luong 1.200 kg', sal);
      });

      // 3. Bao gia 2.000.000 con hieu luc
      const quoteId = F.makeQuote(db, requestId, {
        lines: [{ description: 'Cuoc van chuyen 1.200 kg', qty_milli: 1000, unit_price: 2000000 }],
        actor: sal,
      });

      const orderResult = F.makeOrder(db, { requestId, quoteId, actor: sal });
      const orderId = orderResult.order.id;

      const q = quoteDomain.loadQuote(db, quoteId);
      assertEqual(q.status, 'ACCEPTED', 'Bao gia ACCEPTED');
      assertEqual(q.total_amount, 2000000, 'Tong bao gia');
      assertEqual(orderResult.created, true, 'Don duoc tao');
      assertEqual(orderResult.order.status, 'CONFIRMED', 'Don CONFIRMED');

      const reqAfter = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(requestId);
      assertEqual(reqAfter.status, 'CONFIRMED', 'Yeu cau CONFIRMED');

      // Mot yeu cau / mot don / mot chuyen
      const orderCount = db.prepare('SELECT COUNT(*) AS c FROM service_orders').get().c;
      assertEqual(orderCount, 1, 'Chi mot don');
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(orderId);
      assert(trip, 'Phai co mot chuyen');
      assertEqual(trip.status, 'UNASSIGNED', 'Chuyen khoi tao UNASSIGNED');

      // 4. DSP phan xe 2.000 kg va tai xe ranh
      const start = addDays(nowIso(), -2);
      const end = addMinutes(start, 240);
      tx(db, () => transport.assignTrip(db, {
        tripId: trip.id,
        vehicleId: base.vehicles.big,
        driverId: base.drivers.d1,
        startAt: start,
        endAt: end,
      }, base.users.dsp));

      const tripAssigned = transport.loadTrip(db, trip.id);
      assertEqual(tripAssigned.status, 'ASSIGNED', 'Chuyen ASSIGNED');

      // 5. Nhan hang -> van chuyen -> giao hang -> hoan tat
      const t1 = addMinutes(start, 10);
      tx(db, () => transport.markPickedUp(db, {
        tripId: trip.id, occurredAt: t1, senderName: 'Thu kho A',
        cargoCondition: 'Nguyen ven', note: null,
      }, base.users.dsp));

      const orderInProgress = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(orderId);
      assertEqual(orderInProgress.status, 'IN_PROGRESS', 'Don IN_PROGRESS sau khi nhan hang');

      const t2 = addMinutes(start, 60);
      tx(db, () => transport.markInTransit(db, { tripId: trip.id, occurredAt: t2 }, base.users.dsp));

      addEvidence(db, 'transport_trip', trip.id, 'DELIVERY', 'bien-ban-giao.jpg');
      const t3 = addMinutes(start, 200);
      tx(db, () => transport.markDelivered(db, {
        tripId: trip.id, occurredAt: t3, receiverName: 'Thu kho B', result: 'SUCCESS',
      }, base.users.dsp));

      const t4 = addMinutes(start, 220);
      tx(db, () => transport.completeTrip(db, { tripId: trip.id, releasedAt: t4 }, base.users.dsp));

      const tripDone = transport.loadTrip(db, trip.id);
      assertEqual(tripDone.status, 'COMPLETED', 'Chuyen COMPLETED');

      const orderDone = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(orderId);
      assertEqual(orderDone.status, 'COMPLETED', 'Don COMPLETED');

      // BR-06: don hoan tat khi chua thu du
      const recBeforePay = orderDomain.receivable(db, orderId);
      assertEqual(recBeforePay.total_collected, 0, 'Chua thu dong nao');
      assertEqual(recBeforePay.payment_status, 'UNPAID', 'Trang thai UNPAID du don da hoan tat');

      // 6. FIN thu 1.000.000 roi 1.000.000 con lai
      const payTime = addMinutes(t4, 30);
      tx(db, () => payment.recordPayment(db, {
        orderId, amount: 1000000, occurredAt: payTime,
        method: 'CASH', reference: null, note: null,
      }, base.users.fin));

      const recMid = orderDomain.receivable(db, orderId);
      assertEqual(recMid.total_collected, 1000000, 'Da thu 1.000.000');
      assertEqual(recMid.outstanding, 1000000, 'Con 1.000.000');
      assertEqual(recMid.payment_status, 'PARTIALLY_PAID', 'PARTIALLY_PAID');

      tx(db, () => payment.recordPayment(db, {
        orderId, amount: 1000000, occurredAt: addMinutes(payTime, 60),
        method: 'BANK_TRANSFER', reference: 'FT-2026-001', note: null,
      }, base.users.fin));

      const recFinal = orderDomain.receivable(db, orderId);
      assertEqual(recFinal.total_collected, 2000000, 'Da thu du 2.000.000');
      assertEqual(recFinal.outstanding, 0, 'Con phai thu 0');
      assertEqual(recFinal.payment_status, 'PAID', 'PAID');

      // Audit co ban ghi cho cac thao tac chinh
      const auditCount = db.prepare(`
        SELECT COUNT(*) AS c FROM audit_log
        WHERE entity_type IN ('service_order','transport_trip','payment','quote')
      `).get().c;
      assert(auditCount >= 8, `Phai co it nhat 8 ban ghi audit, co ${auditCount}`);

      return `Don ${orderDone.code}: COMPLETED truoc khi PAID, cuoi cung PAID, con phai thu 0`;
    });

  H.suite('E2E-02 Thue xe va tra muon co phat sinh');

  test('E2E-02', 'PUB-02/03, SAL-02/04/05/06/07/08, TRN-01, RNT-01..05, PAY-01/02/04',
    'Thue xe 3.000.000 -> giu xe -> ban giao -> qua han chua tra -> tra muon + phu phi 300.000 -> thu 3.300.000', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const dsp = base.users.dsp;

      const periodStart = addDays(nowIso(), -2);
      const periodEnd = addMinutes(periodStart, 60 * 8);

      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'RENTAL',
        customerId: base.customers.a,
        payload: { ...F.RENTAL_PAYLOAD, start_at: periodStart, end_at: periodEnd },
        lines: [{ description: 'Thue xe 1 ngay', qty_milli: 1000, unit_price: 3000000 }],
        actor: sal,
      });

      const rent = rental.loadRentalByOrder(db, flow.orderId);
      assertEqual(rent.status, 'UNASSIGNED', 'Ho so thue UNASSIGNED');

      // 2. Giu xe khong xung dot
      tx(db, () => rental.reserveVehicle(db, {
        rentalId: rent.id, vehicleId: base.vehicles.big,
        startAt: periodStart, endAt: periodEnd,
      }, dsp));

      const reserved = rental.loadRental(db, rent.id);
      assertEqual(reserved.status, 'RESERVED', 'Da giu xe');

      // Ban giao co km, tinh trang, bang chung
      addEvidence(db, 'rental_record', rent.id, 'HANDOVER', 'ban-giao.jpg');
      const handoverAt = addMinutes(periodStart, 5);
      tx(db, () => rental.handover(db, {
        rentalId: rent.id, occurredAt: handoverAt, person: 'Nguoi nhan xe',
        km: 50000, condition: 'Tot', fuel: 'Day', accessories: '02 banh du phong',
      }, dsp));

      const handed = rental.loadRental(db, rent.id);
      assertEqual(handed.status, 'HANDED_OVER', 'Da ban giao');
      const orderInProgress = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(flow.orderId);
      assertEqual(orderInProgress.status, 'IN_PROGRESS', 'Don IN_PROGRESS');

      // 3. Da qua gio hen tra nhung chua nhan lai: xe van ban thuc te
      const overdueAt = addMinutes(periodEnd, 120);
      const overdueFlag = rental.isOverdueReturn(handed, overdueAt);
      assert(overdueFlag, 'Phai bat co qua han tra');

      // Thu ban giao xe cho cong viec tiep theo -> phai bi chan
      const err = assertThrows(() => {
        const other = F.makeOrderFlow(db, base, {
          serviceType: 'RENTAL',
          customerId: base.customers.b,
          payload: {
            ...F.RENTAL_PAYLOAD,
            start_at: addMinutes(periodEnd, 30),
            end_at: addMinutes(periodEnd, 300),
          },
          lines: [{ description: 'Thue xe khac', qty_milli: 1000, unit_price: 1000000 }],
          actor: sal,
        });
        const otherRent = rental.loadRentalByOrder(db, other.orderId);
        tx(db, () => rental.reserveVehicle(db, {
          rentalId: otherRent.id, vehicleId: base.vehicles.big,
          startAt: addMinutes(periodEnd, 30), endAt: addMinutes(periodEnd, 300),
        }, dsp));
      }, 'BR-07', 'Xe chua tra phai chan viec sau');
      assert(err.message.includes('trùng') || err.message.includes('lịch'), 'Thong bao phai noi ro xung dot lich');

      // 4. Ghi nhan tra muon, km hop le, de nghi phu phi 300.000
      addEvidence(db, 'rental_record', rent.id, 'RETURN', 'nhan-lai.jpg');
      const returnAt = addMinutes(periodEnd, 180);
      tx(db, () => rental.recordReturn(db, {
        rentalId: rent.id, occurredAt: returnAt, person: 'Nguoi tra xe',
        km: 50320, condition: 'Tot', fuel: 'Con 1/2', accessories: 'Du',
      }, dsp));

      const returned = rental.loadRental(db, rent.id);
      assertEqual(returned.status, 'RETURNED', 'Da tra xe');
      const late = rental.lateHours(returned);
      assert(late > 0, `Phai co so gio tra muon, nhan ${late}`);
      assert(Math.abs(late - 3) < 0.01, `Tra muon 3 gio, nhan ${late}`);

      // Xe duoc giai phong
      const bookingAfter = booking.findBookingForSource(db, 'RENTAL', rent.id);
      assert(!bookingAfter, 'Booking phai duoc giai phong sau khi nhan lai xe');

      const surchargeId = tx(db, () => orderDomain.requestSurcharge(db, {
        orderId: flow.orderId, amount: 300000,
        reason: 'Tra muon 3 gio', evidence: 'Bien ban nhan lai',
      }, dsp));

      // Phu phi chua duyet chua vao phai thu
      const recPending = orderDomain.receivable(db, flow.orderId);
      assertEqual(recPending.total_due, 3000000, 'Phu phi PENDING chua cong vao phai thu');
      assertEqual(recPending.pending_surcharges, 1, 'Co 1 phu phi cho duyet');

      // Hoan tat khi con phu phi PENDING -> bi chan
      assertThrows(() => tx(db, () => rental.completeRental(db, { rentalId: rent.id }, dsp)),
        'SAL-08', 'Khong hoan tat khi con phu phi PENDING');

      // 5. MGR chap nhan phu phi
      tx(db, () => orderDomain.decideSurcharge(db, {
        surchargeId, decision: 'APPROVED', note: 'Dong y tra muon 3 gio',
      }, base.users.mgr));

      const recApproved = orderDomain.receivable(db, flow.orderId);
      assertEqual(recApproved.total_due, 3300000, 'Phai thu 3.300.000 sau khi duyet');
      assertEqual(recApproved.outstanding, 3300000, 'Con phai thu 3.300.000');

      // DSP hoan tat
      tx(db, () => rental.completeRental(db, { rentalId: rent.id }, dsp));
      const done = rental.loadRental(db, rent.id);
      assertEqual(done.status, 'COMPLETED', 'Ho so thue COMPLETED');
      const orderDone = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(flow.orderId);
      assertEqual(orderDone.status, 'COMPLETED', 'Don COMPLETED');

      // 6. FIN thu du 3.300.000
      tx(db, () => payment.recordPayment(db, {
        orderId: flow.orderId, amount: 3300000, occurredAt: addMinutes(returnAt, 60),
        method: 'CASH', reference: null, note: null,
      }, base.users.fin));

      const recFinal = orderDomain.receivable(db, flow.orderId);
      assertEqual(recFinal.total_collected, 3300000, 'Da thu 3.300.000');
      assertEqual(recFinal.payment_status, 'PAID', 'PAID');

      return `Tra muon ${late.toFixed(1)} gio, phu phi 300.000 chi vao phai thu sau khi MGR duyet`;
    });

  H.suite('E2E-03 Kho nhap nhieu lan xuat tung phan va noi van tai');

  test('E2E-03', 'SAL-02/04/06/07, WHS-01..04/06, TRN-02/03/04, PAY-01/02',
    'Lo 100 kien -> nhap 60+40 -> xuat 30 (ton 70) -> noi van tai xuat 70 -> ton 0 -> dong lo', () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      const sal = base.users.sal;
      const whs = base.users.whs;
      const dsp = base.users.dsp;

      // 1. Don kho va lo voi mot dong 100 kien du kien
      const flow = F.makeOrderFlow(db, base, {
        serviceType: 'WAREHOUSE',
        customerId: base.customers.a,
        payload: { ...F.WAREHOUSE_PAYLOAD, items: [{ item_name: 'Kien hang', unit: 'kien', qty: 100 }] },
        lines: [{ description: 'Phi luu kho', qty_milli: 1000, unit_price: 500000 }],
        actor: sal,
      });

      const lot = warehouse.loadLotByOrder(db, flow.orderId);
      assertEqual(lot.lines.length, 1, 'Lo co mot dong');
      assertEqual(lot.lines[0].expected_qty, 100, 'Du kien 100 kien');
      assertEqual(lot.lines[0].on_hand, 0, 'Chua nhap thi ton 0');
      assertEqual(lot.status, 'WAITING_RECEIPT', 'Lo WAITING_RECEIPT');

      const lineId = lot.lines[0].id;

      // 2. Nhap thuc te 60 roi 40 bang hai phieu POSTED
      const in1 = tx(db, () => warehouse.createInboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 60 }],
        occurredAt: addDays(nowIso(), -5), counterparty: 'Nguoi giao 1',
      }, whs));
      tx(db, () => warehouse.postInbound(db, { docId: in1, occurredAt: addDays(nowIso(), -5) }, whs));

      let stock = warehouse.stockOfLine(db, lineId);
      assertEqual(stock.on_hand, 60, 'Ton sau nhap 60');

      const lotAfterFirstIn = warehouse.loadLot(db, lot.id);
      assertEqual(lotAfterFirstIn.status, 'IN_STORAGE', 'Lo IN_STORAGE sau nhap dau');
      const orderAfterFirstIn = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(flow.orderId);
      assertEqual(orderAfterFirstIn.status, 'IN_PROGRESS', 'Don IN_PROGRESS sau nhap dau');

      const in2 = tx(db, () => warehouse.createInboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 40 }],
        occurredAt: addDays(nowIso(), -4), counterparty: 'Nguoi giao 2',
      }, whs));
      tx(db, () => warehouse.postInbound(db, { docId: in2, occurredAt: addDays(nowIso(), -4) }, whs));

      stock = warehouse.stockOfLine(db, lineId);
      assertEqual(stock.on_hand, 100, 'Ton sau nhap 40 tiep theo');

      // 3. Lap nhap xuat 30 kien: ton van 100
      const out1 = tx(db, () => warehouse.createOutboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 30 }],
        occurredAt: addDays(nowIso(), -3), counterparty: 'Nguoi nhan 1',
      }, whs));

      stock = warehouse.stockOfLine(db, lineId);
      assertEqual(stock.on_hand, 100, 'Ban nhap khong thay doi ton');

      tx(db, () => warehouse.postOutbound(db, { docId: out1, occurredAt: addDays(nowIso(), -3) }, whs));
      stock = warehouse.stockOfLine(db, lineId);
      assertEqual(stock.on_hand, 70, 'Ton 70 sau xuat 30');

      // 4. Don van tai rieng cung khach, diem lay la kho
      const transportFlow = F.makeOrderFlow(db, base, {
        serviceType: 'TRANSPORT',
        customerId: base.customers.a,
        payload: {
          ...F.TRANSPORT_PAYLOAD,
          pickup_address: 'Kho trung chuyen, Q7',
          weight_kg: 700,
        },
        lines: [{ description: 'Cuoc van chuyen', qty_milli: 1000, unit_price: 800000 }],
        actor: sal,
      });

      // Lien ket phieu xuat 70 voi don van tai
      const out2 = tx(db, () => warehouse.createOutboundDraft(db, {
        lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 70 }],
        occurredAt: addDays(nowIso(), -2), counterparty: 'Nguoi nhan 2',
        transportOrderId: transportFlow.orderId,
      }, whs));

      tx(db, () => warehouse.postOutbound(db, { docId: out2, occurredAt: addDays(nowIso(), -2) }, whs));
      stock = warehouse.stockOfLine(db, lineId);
      assertEqual(stock.on_hand, 0, 'Ton 0 sau xuat 70');

      // 5. DSP nhan hang va thuc hien chuyen
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(transportFlow.orderId);
      const start = addDays(nowIso(), -1);
      tx(db, () => transport.assignTrip(db, {
        tripId: trip.id, vehicleId: base.vehicles.small, driverId: base.drivers.d1,
        startAt: start, endAt: addMinutes(start, 180),
      }, dsp));

      tx(db, () => transport.markPickedUp(db, {
        tripId: trip.id, occurredAt: addMinutes(start, 10), senderName: 'Thu kho',
        cargoCondition: 'Nguyen ven', note: null,
      }, dsp));

      // Lien ket khong tu ghi moc nhan hang cua kho
      const lotMid = warehouse.loadLot(db, lot.id);
      assertEqual(lotMid.status, 'IN_STORAGE', 'Lo van IN_STORAGE, lien ket khong tu dong lo');

      tx(db, () => transport.markInTransit(db, { tripId: trip.id, occurredAt: addMinutes(start, 40) }, dsp));
      addEvidence(db, 'transport_trip', trip.id, 'DELIVERY', 'giao-kho.jpg');
      tx(db, () => transport.markDelivered(db, {
        tripId: trip.id, occurredAt: addMinutes(start, 150), receiverName: 'Nguoi nhan', result: 'SUCCESS',
      }, dsp));
      tx(db, () => transport.completeTrip(db, { tripId: trip.id, releasedAt: addMinutes(start, 170) }, dsp));

      // 6. WHS ket thuc lo
      tx(db, () => warehouse.completeLot(db, {
        lotId: lot.id, confirmNoMoreInbound: true,
      }, whs));

      const lotDone = warehouse.loadLot(db, lot.id);
      assertEqual(lotDone.status, 'COMPLETED', 'Lo COMPLETED');
      const orderDone = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(flow.orderId);
      assertEqual(orderDone.status, 'COMPLETED', 'Don kho COMPLETED');

      // Hai don co khoan phai thu rieng
      const recWarehouse = orderDomain.receivable(db, flow.orderId);
      const recTransport = orderDomain.receivable(db, transportFlow.orderId);
      assertEqual(recWarehouse.total_due, 500000, 'Phai thu don kho rieng');
      assertEqual(recTransport.total_due, 800000, 'Phai thu don van tai rieng');
      assert(recWarehouse.total_due !== recTransport.total_due, 'Khong cong chung khoan phai thu hai don');

      // Khong co ton am o bat ky thoi diem
      assert(stock.on_hand >= 0, 'Khong ton am');

      return 'Ton 100 -> 70 -> 0 theo phieu xac nhan; hai don co phai thu rieng';
    });
}

module.exports = { run };
