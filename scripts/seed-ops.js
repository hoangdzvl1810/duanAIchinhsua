'use strict';
/**
 * Seed du lieu van hanh day du de UAT bang tay va xem giao dien.
 * Tao 9 don (moi dich vu 3) o cac trang thai khac nhau, cong no, ton kho.
 * Chay sau scripts/seed.js:  node --experimental-sqlite scripts/seed-ops.js
 */

const dbmod = require('../src/db');
const { tx } = require('../src/db');
const { nowIso, addDays, addMinutes } = require('../src/lib/time');
const sales = require('../src/domain/sales');
const quoteDomain = require('../src/domain/quote');
const orderDomain = require('../src/domain/order');
const transport = require('../src/domain/transport');
const rental = require('../src/domain/rental');
const warehouse = require('../src/domain/warehouse');
const payment = require('../src/domain/payment');

const db = dbmod.getDb();
dbmod.initSchema(db);

const users = {};
for (const u of db.prepare('SELECT * FROM users').all()) {
  u.roles = db.prepare('SELECT role_code FROM user_roles WHERE user_id = ?').all(u.id).map((r) => r.role_code);
  users[u.username] = u;
}

const SAL = users.sal;
const DSP = users.dsp;
const WHS = users.whs;
const FIN = users.fin;
const MGR = users.mgr;

const existing = db.prepare('SELECT COUNT(*) AS c FROM service_orders').get().c;
if (existing > 0) {
  console.log(`Da co ${existing} don. Bo qua. Chay "npm run reset && npm run seed-ops" de tao lai.`);
  process.exit(0);
}

const customers = db.prepare("SELECT * FROM customers WHERE status = 'ACTIVE' ORDER BY id").all();
const vehicles = db.prepare("SELECT * FROM vehicles WHERE status = 'ACTIVE' ORDER BY capacity_kg").all();
const drivers = db.prepare("SELECT * FROM drivers WHERE status = 'ACTIVE' ORDER BY id").all();

function evidence(entityType, entityId, phase, name) {
  db.prepare(`
    INSERT INTO evidence_files (entity_type, entity_id, phase, stored_name, original_name, mime, size_bytes, uploaded_at)
    VALUES (?, ?, ?, ?, ?, 'image/jpeg', 204800, ?)
  `).run(entityType, entityId, phase, `uat-${name}`, name, nowIso());
}

/** Tao yeu cau + bao gia + don. */
function makeOrder({ serviceType, customer, payload, lines, dueDays = 15, source = 'INTERNAL' }) {
  return tx(db, () => {
    const requestId = sales.createRequest(db, {
      service_type: serviceType,
      source,
      customer_name: customer.name,
      contact_name: customer.contact_name,
      phone: customer.phone,
      email: customer.email,
      note: null,
      payload,
    }, SAL);

    sales.linkCustomer(db, requestId, customer.id, SAL);
    sales.assignOwner(db, requestId, SAL.id, SAL);
    sales.addRequestEvent(db, requestId, 'PHONE', 'Da goi trao doi nhu cau voi khach', SAL);

    const quoteId = quoteDomain.createDraft(db, {
      requestId,
      validUntilDate: addDays(nowIso(), 10).slice(0, 10),
      terms: 'Thanh toan trong 15 ngay ke tu ngay xuat hoa don',
      lines,
    }, SAL);

    quoteDomain.sendQuote(db, quoteId, SAL);

    const result = orderDomain.acceptQuoteAndCreateOrder(db, {
      quoteId,
      evidence: 'Email xac nhan chap thuan bao gia cua khach',
      dueDate: addDays(nowIso(), dueDays).slice(0, 10),
    }, SAL);

    return { requestId, quoteId, orderId: result.order.id, order: result.order };
  });
}

let counter = 0;
const day = (n, hour = 8) => {
  const d = new Date(Date.now() + n * 86400000);
  d.setUTCHours(hour - 7, 0, 0, 0);
  return d.toISOString();
};

// ==================================================== VAN TAI (3 don)
console.log('Tao don van tai...');

// T1: hoan tat + thu du (E2E-01)
const t1 = makeOrder({
  serviceType: 'TRANSPORT',
  customer: customers[0],
  payload: {
    pickup_address: '12 Le Loi, Quan 1, TP.HCM',
    delivery_address: 'Kho Binh Duong, Thuan An',
    cargo_desc: 'Hang tieu dung dong goi',
    weight_kg: 1200,
    pickup_at: day(-6),
    volume_note: '4 m3',
    storage_note: null,
  },
  lines: [
    { description: 'Cuoc van chuyen 1.200 kg', qty_milli: 1000, unit_price: 1800000 },
    { description: 'Phi boc xep', qty_milli: 1000, unit_price: 200000 },
  ],
});
{
  const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(t1.orderId);
  tx(db, () => transport.assignTrip(db, {
    tripId: trip.id, vehicleId: vehicles[2].id, driverId: drivers[0].id,
    startAt: day(-6), endAt: day(-6, 12),
  }, DSP));
  tx(db, () => transport.markPickedUp(db, {
    tripId: trip.id, occurredAt: addMinutes(day(-6), 15), senderName: 'Thu kho Le Loi',
    cargoCondition: 'Nguyen ven, du kien', note: null,
  }, DSP));
  tx(db, () => transport.markInTransit(db, { tripId: trip.id, occurredAt: addMinutes(day(-6), 75) }, DSP));
  evidence('transport_trip', trip.id, 'DELIVERY', 'bien-ban-giao-T1.jpg');
  tx(db, () => transport.markDelivered(db, {
    tripId: trip.id, occurredAt: addMinutes(day(-6), 200), receiverName: 'Thu kho Binh Duong', result: 'SUCCESS',
  }, DSP));
  tx(db, () => transport.completeTrip(db, { tripId: trip.id, releasedAt: addMinutes(day(-6), 230) }, DSP));

  // UAT-DATA-07: Giao dich dao thu tien (REVERSED)
  const pRev = tx(db, () => payment.recordPayment(db, {
    orderId: t1.orderId, amount: 500000, occurredAt: addMinutes(day(-5), 30),
    method: 'CASH', reference: null, note: 'Thu nham tien don khac',
  }, FIN));
  tx(db, () => payment.reversePayment(db, {
    paymentId: pRev, reason: 'Nhan vien thu nham ma don, hoan tien mat lai cho khach',
  }, FIN));

  tx(db, () => payment.recordPayment(db, {
    orderId: t1.orderId, amount: 1000000, occurredAt: addMinutes(day(-5), 60),
    method: 'CASH', reference: null, note: 'Khach tra truoc mot phan',
  }, FIN));
  tx(db, () => payment.recordPayment(db, {
    orderId: t1.orderId, amount: 1000000, occurredAt: addMinutes(day(-4), 60),
    method: 'BANK_TRANSFER', reference: 'FT-20261118-001', note: null,
  }, FIN));
}

// T2: dang van chuyen, qua han van hanh
const t2 = makeOrder({
  serviceType: 'TRANSPORT',
  customer: customers[1],
  payload: {
    pickup_address: '45 Nguyen Hue, Quan 1',
    delivery_address: 'KCN Long Hau, Long An',
    cargo_desc: 'Linh kien dien tu',
    weight_kg: 900,
    pickup_at: day(-1),
    volume_note: null,
    storage_note: 'De bang phang, khong am',
  },
  lines: [{ description: 'Cuoc van chuyen 900 kg', qty_milli: 1000, unit_price: 1500000 }],
  dueDays: -2, // da qua han thanh toan
});
{
  const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(t2.orderId);
  tx(db, () => transport.assignTrip(db, {
    tripId: trip.id, vehicleId: vehicles[1].id, driverId: drivers[1].id,
    startAt: day(-1), endAt: day(-1, 10),
  }, DSP));
  tx(db, () => transport.markPickedUp(db, {
    tripId: trip.id, occurredAt: addMinutes(day(-1), 10), senderName: 'Nhan vien kho Minh Phat',
    cargoCondition: 'Du 12 thung', note: null,
  }, DSP));
  tx(db, () => transport.markInTransit(db, { tripId: trip.id, occurredAt: addMinutes(day(-1), 50) }, DSP));
  tx(db, () => transport.addIncident(db, {
    tripId: trip.id, type: 'Ket xe', occurredAt: addMinutes(day(-1), 120),
    description: 'Ket xe tren cao toc, tre 2 gio', handler: 'Tai xe Tran Van Xe', etaFix: 'Trong ngay',
  }, DSP));
}

// T3: chua phan cong
const t3 = makeOrder({
  serviceType: 'TRANSPORT',
  customer: customers[2],
  payload: {
    pickup_address: 'Kho Sai Gon, Quan 7',
    delivery_address: 'Bien Hoa, Dong Nai',
    cargo_desc: 'Hang may mac',
    weight_kg: 3000,
    pickup_at: day(3),
    volume_note: null,
    storage_note: null,
  },
  lines: [{ description: 'Cuoc van chuyen 3.000 kg', qty_milli: 1000, unit_price: 3200000 }],
});

// ==================================================== THUE XE (3 don)
console.log('Tao don thue xe...');

// R1: hoan tat co phu phi duyet (E2E-02)
const r1 = makeOrder({
  serviceType: 'RENTAL',
  customer: customers[1],
  payload: {
    vehicle_type: 'Xe tai trung',
    capacity_kg: 2000,
    start_at: day(-8),
    end_at: day(-7, 17),
    purpose: 'Tu van chuyen hang noi bo',
  },
  lines: [{ description: 'Thue xe 1 ngay', qty_milli: 1000, unit_price: 3000000 }],
});
{
  const rent = rental.loadRentalByOrder(db, r1.orderId);
  tx(db, () => rental.reserveVehicle(db, {
    rentalId: rent.id, vehicleId: vehicles[2].id, startAt: day(-8), endAt: day(-7, 17),
  }, DSP));
  evidence('rental_record', rent.id, 'HANDOVER', 'bien-ban-giao-R1.jpg');
  tx(db, () => rental.handover(db, {
    rentalId: rent.id, occurredAt: addMinutes(day(-8), 20), person: 'Anh Tuan - dai dien khach',
    km: 45200, condition: 'Than xe tot, khong tram xuat', fuel: 'Day binh', accessories: '02 banh du phong, 01 kech',
  }, DSP));
  evidence('rental_record', rent.id, 'RETURN', 'bien-ban-nhan-R1.jpg');
  tx(db, () => rental.recordReturn(db, {
    rentalId: rent.id, occurredAt: addMinutes(day(-7, 17), 180), person: 'Anh Tuan',
    km: 45450, condition: 'Tot, co vet xuat nho o canh sau', fuel: 'Con 1/2 binh', accessories: 'Du',
  }, DSP));

  const sid = tx(db, () => orderDomain.requestSurcharge(db, {
    orderId: r1.orderId, amount: 300000, reason: 'Tra muon 3 gio theo bien ban',
    evidence: 'Bien ban nhan lai xe ngay ' + addDays(nowIso(), -7).slice(0, 10),
  }, DSP));
  tx(db, () => orderDomain.decideSurcharge(db, { surchargeId: sid, decision: 'APPROVED', note: 'Dong y theo bien ban' }, MGR));
  tx(db, () => rental.completeRental(db, { rentalId: rent.id }, DSP));
  tx(db, () => payment.recordPayment(db, {
    orderId: r1.orderId, amount: 3300000, occurredAt: addMinutes(day(-6), 90),
    method: 'BANK_TRANSFER', reference: 'FT-20261117-014', note: 'Thu du gom phu phi tra muon',
  }, FIN));
}

// R2: dang ban giao (HANDED_OVER), qua han tra
const r2 = makeOrder({
  serviceType: 'RENTAL',
  customer: customers[3],
  payload: {
    vehicle_type: 'Xe tai nhe',
    capacity_kg: 1000,
    start_at: day(-3),
    end_at: day(-1, 17),
    purpose: 'Chuyen do dung gia dinh',
  },
  lines: [{ description: 'Thue xe 2 ngay', qty_milli: 2000, unit_price: 700000 }],
});
{
  const rent = rental.loadRentalByOrder(db, r2.orderId);
  tx(db, () => rental.reserveVehicle(db, {
    rentalId: rent.id, vehicleId: vehicles[0].id, startAt: day(-3), endAt: day(-1, 17),
  }, DSP));
  evidence('rental_record', rent.id, 'HANDOVER', 'bien-ban-giao-R2.jpg');
  tx(db, () => rental.handover(db, {
    rentalId: rent.id, occurredAt: addMinutes(day(-3), 30), person: 'Chi Dung',
    km: 88100, condition: 'Tot', fuel: 'Day', accessories: '01 banh du phong',
  }, DSP));
}

// R3: da giu xe, chua ban giao
const r3 = makeOrder({
  serviceType: 'RENTAL',
  customer: customers[0],
  payload: {
    vehicle_type: 'Xe tai nang',
    capacity_kg: 5000,
    start_at: day(4),
    end_at: day(6, 17),
    purpose: 'Van chuyen may moc',
  },
  lines: [{ description: 'Thue xe 2 ngay', qty_milli: 2000, unit_price: 1500000 }],
});
{
  const rent = rental.loadRentalByOrder(db, r3.orderId);
  tx(db, () => rental.reserveVehicle(db, {
    rentalId: rent.id, vehicleId: vehicles[3].id, startAt: day(4), endAt: day(6, 17),
  }, DSP));
}

// ==================================================== KHO (3 don)
console.log('Tao don kho...');

// W1: nhap 2 dot, xuat 1 phan, dang luu (E2E-03 mot phan)
const w1 = makeOrder({
  serviceType: 'WAREHOUSE',
  customer: customers[1],
  payload: {
    cargo_desc: 'Hang cho trung chuyen',
    items: [
      { item_name: 'Kien carton', unit: 'kien', qty: 100 },
      { item_name: 'Hang pallet', unit: 'pallet', qty: 4 },
    ],
    expected_in_at: day(-5),
    expected_out_at: addDays(nowIso(), 10).slice(0, 10),
    weight_kg: 2500,
  },
  lines: [{ description: 'Phi luu kho 10 ngay', qty_milli: 10000, unit_price: 15000 }],
});
{
  const lot = warehouse.loadLotByOrder(db, w1.orderId);
  const kien = lot.lines[0].id;
  const pallet = lot.lines[1].id;

  const in1 = tx(db, () => warehouse.createInboundDraft(db, {
    lotId: lot.id,
    lines: [{ lot_line_id: kien, qty: 60 }, { lot_line_id: pallet, qty: 4 }],
    occurredAt: day(-5), counterparty: 'Nguoi giao dot 1',
  }, WHS));
  tx(db, () => warehouse.postInbound(db, { docId: in1, occurredAt: day(-5) }, WHS));

  const in2 = tx(db, () => warehouse.createInboundDraft(db, {
    lotId: lot.id, lines: [{ lot_line_id: kien, qty: 40 }],
    occurredAt: day(-3), counterparty: 'Nguoi giao dot 2',
  }, WHS));
  tx(db, () => warehouse.postInbound(db, { docId: in2, occurredAt: day(-3) }, WHS));

  const out1 = tx(db, () => warehouse.createOutboundDraft(db, {
    lotId: lot.id, lines: [{ lot_line_id: kien, qty: 30 }],
    occurredAt: day(-1), counterparty: 'Nguoi nhan dot 1',
  }, WHS));
  tx(db, () => warehouse.postOutbound(db, { docId: out1, occurredAt: day(-1) }, WHS));

  // UAT-DATA-06: Chung tu kho dieu chinh ADJUST (giam 5 kien do kiem ke hu hong)
  const in1Lines = db.prepare('SELECT * FROM warehouse_doc_lines WHERE doc_id = ?').all(in1);
  const srcLineKien = in1Lines.find((l) => l.lot_line_id === kien);
  const adjDocId = tx(db, () => warehouse.requestAdjustment(db, {
    sourceDocId: in1,
    lines: [{ source_line_id: srcLineKien.id, qty: 5 }],
    reason: 'Kiem ke phat hien hu hong 5 kien khi boc xep',
  }, WHS));
  tx(db, () => warehouse.decideAdjustment(db, {
    docId: adjDocId, decision: 'APPROVED', note: 'Quan ly kho da xac nhan bien ban hu hong',
  }, MGR));
}

// W2: chi co phieu nhap nhap (DRAFT), chua nhan hang thuc te
const w2 = makeOrder({
  serviceType: 'WAREHOUSE',
  customer: customers[2],
  payload: {
    cargo_desc: 'Hang cho xuat khau',
    items: [{ item_name: 'Thung go', unit: 'thung', qty: 50 }],
    expected_in_at: day(1),
    expected_out_at: null,
    weight_kg: null,
  },
  lines: [{ description: 'Phi luu kho', qty_milli: 1000, unit_price: 800000 }],
});
{
  const lot = warehouse.loadLotByOrder(db, w2.orderId);
  tx(db, () => warehouse.createInboundDraft(db, {
    lotId: lot.id, lines: [{ lot_line_id: lot.lines[0].id, qty: 45 }],
    occurredAt: day(1), counterparty: 'Nguoi giao du kien',
  }, WHS));
}

// W3: da dong (ton 0, hoan tat)
const w3 = makeOrder({
  serviceType: 'WAREHOUSE',
  customer: customers[0],
  payload: {
    cargo_desc: 'Hang qua canh',
    items: [{ item_name: 'Bao tai', unit: 'bao', qty: 200 }],
    expected_in_at: day(-12),
    expected_out_at: addDays(nowIso(), -6).slice(0, 10),
    weight_kg: 5000,
  },
  lines: [{ description: 'Phi luu kho 5 ngay', qty_milli: 5000, unit_price: 10000 }],
});
{
  const lot = warehouse.loadLotByOrder(db, w3.orderId);
  const lineId = lot.lines[0].id;
  const inD = tx(db, () => warehouse.createInboundDraft(db, {
    lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 200 }],
    occurredAt: day(-12), counterparty: 'Nguoi giao',
  }, WHS));
  tx(db, () => warehouse.postInbound(db, { docId: inD, occurredAt: day(-12) }, WHS));
  const outD = tx(db, () => warehouse.createOutboundDraft(db, {
    lotId: lot.id, lines: [{ lot_line_id: lineId, qty: 200 }],
    occurredAt: day(-7), counterparty: 'Nguoi nhan',
  }, WHS));
  tx(db, () => warehouse.postOutbound(db, { docId: outD, occurredAt: day(-7) }, WHS));
  tx(db, () => warehouse.completeLot(db, { lotId: lot.id, confirmNoMoreInbound: true }, WHS));
}

// ==================================================== YEU CAU CHUA XU LY
console.log('Tao yeu cau dang cho...');

tx(db, () => {
  const id = sales.createRequest(db, {
    service_type: 'TRANSPORT', source: 'WEBSITE',
    customer_name: 'Cong ty Bao Bia Xanh', contact_name: 'Chi Hanh',
    phone: '0967111222', email: 'hanh@baobiaxanh.vn', note: 'Can gap trong tuan nay',
    payload: {
      pickup_address: 'Kho Thu Duc', delivery_address: 'Nha Be',
      cargo_desc: 'Bao bia', weight_kg: 500,
      pickup_at: day(2), volume_note: null, storage_note: null,
    },
  }, null);
  const { generateToken } = require('../src/routes/public');
  const { raw, hash } = generateToken();
  db.prepare('UPDATE service_requests SET lookup_token_hash = ?, token_issued_at = ? WHERE id = ?')
    .run(hash, nowIso(), id);
  console.log(`  Yeu cau website #${id}: ma tra cuu = ${raw}`);
});

tx(db, () => {
  sales.createRequest(db, {
    service_type: 'RENTAL', source: 'INTERNAL',
    customer_name: 'Doi tac Van Tai Phat', contact_name: 'Anh Phat',
    phone: '0938555666', email: null, note: 'Goi lai sau 14h',
    payload: {
      vehicle_type: 'Xe tai trung', capacity_kg: 2000,
      start_at: day(5), end_at: day(7), purpose: 'Van chuyen noi bo',
    },
  }, SAL);
});

// UAT-DATA-04: Yeu cau CLOSED_LOST co ly do
tx(db, () => {
  const reqId = sales.createRequest(db, {
    service_type: 'TRANSPORT', source: 'INTERNAL',
    customer_name: 'Cong ty Co phan Thuy San Nam Viet', contact_name: 'Anh Nam',
    phone: '0908123456', email: 'nam@namviet.vn', note: 'Can van chuyen ca tra xuat khau',
    payload: {
      pickup_address: 'An Giang', delivery_address: 'Cang Cat Lai, TP.HCM',
      cargo_desc: 'Thung dong lanh', weight_kg: 8000,
      pickup_at: day(10), volume_note: null, storage_note: 'Yeu cau xe dong lanh -18 do C',
    },
  }, SAL);
  sales.linkCustomer(db, reqId, customers[0].id, SAL);
  sales.changeRequestStatus(db, reqId, 'CLOSED_LOST', SAL, 'Khach huy do da ky hop dong voi doi tac xe lanh chuyen dung khac');
  console.log(`  Yeu cau CLOSED_LOST #${reqId}`);
});

// UAT-DATA-04: Yeu cau thieu thong tin can lam ro (CLARIFYING)
tx(db, () => {
  const reqId = sales.createRequest(db, {
    service_type: 'TRANSPORT', source: 'WEBSITE',
    customer_name: 'Dai ly vat lieu xay dung Phuong Nam', contact_name: 'Anh Phuong',
    phone: '0918777888', email: 'vlxdphuongnam@gmail.com', note: 'Can cho sat thep cong trinh',
    payload: {
      pickup_address: 'Nha may thep Pomina, Ba Ria', delivery_address: 'Cong trinh Quan 9',
      cargo_desc: 'Sat cuon va thep cay', weight_kg: 5000,
      pickup_at: day(4), volume_note: 'Chua do chieu dai cay thep', storage_note: null,
    },
  }, null);
  sales.changeRequestStatus(db, reqId, 'CLARIFYING', SAL, 'Can khach lam ro chieu dai thanh thep de bo tri loai ro-mooc phu hop');
  sales.addRequestEvent(db, reqId, 'PHONE', 'Da goi dien nhung khach bao dang kiem tra lai voi chi huy truong cong trinh', SAL);
  console.log(`  Yeu cau CLARIFYING #${reqId}`);
});

// UAT-DATA-04: Yeu cau website co token het han
tx(db, () => {
  const reqId = sales.createRequest(db, {
    service_type: 'TRANSPORT', source: 'WEBSITE',
    customer_name: 'Cong ty Co phan Giay Sai Gon', contact_name: 'Chi Thao',
    phone: '0903112233', email: 'thao@saogonpaper.com', note: 'Gui yeu cau tu thang truoc',
    payload: {
      pickup_address: 'KCN My Xuan A, BRVT', delivery_address: 'Tong kho Binh Tan',
      cargo_desc: 'Giay cuon cong nghiep', weight_kg: 3500,
      pickup_at: day(-15), volume_note: null, storage_note: null,
    },
  }, null);
  const { generateToken } = require('../src/routes/public');
  const { raw, hash } = generateToken();
  db.prepare('UPDATE service_requests SET lookup_token_hash = ?, token_issued_at = ?, token_expires_at = ? WHERE id = ?')
    .run(hash, addDays(nowIso(), -30), addDays(nowIso(), -23), reqId);
  console.log(`  Yeu cau token het han #${reqId}`);
});

// ==================================================== BAO GIA CHO PHAN HOI
console.log('Tao bao gia dang cho phan hoi...');

tx(db, () => {
  const reqId = sales.createRequest(db, {
    service_type: 'TRANSPORT', source: 'WEBSITE',
    customer_name: 'Cong ty Go An Cuong', contact_name: 'Anh Dung',
    phone: '0912333444', email: null, note: null,
    payload: {
      pickup_address: 'KCN Tan Tao', delivery_address: 'Binh Chanh',
      cargo_desc: 'Van go', weight_kg: 2500,
      pickup_at: day(6), volume_note: null, storage_note: null,
    },
  }, null);
  sales.linkCustomer(db, reqId, customers[2].id, SAL);
  const q = quoteDomain.createDraft(db, {
    requestId: reqId,
    validUntilDate: addDays(nowIso(), 7).slice(0, 10),
    terms: 'Gia chua bao gom thue',
    lines: [{ description: 'Cuoc van chuyen 2.500 kg', qty_milli: 1000, unit_price: 2600000 }],
  }, SAL);
  quoteDomain.sendQuote(db, q, SAL);
});

// Bao gia het hieu luc
tx(db, () => {
  const reqId = sales.createRequest(db, {
    service_type: 'TRANSPORT', source: 'INTERNAL',
    customer_name: 'Cong ty Det May Thanh Cong', contact_name: 'Chi Lan',
    phone: '0977888999', email: null, note: null,
    payload: {
      pickup_address: 'Tan Binh', delivery_address: 'Cu Chi',
      cargo_desc: 'Vai cuon', weight_kg: 1800,
      pickup_at: day(4), volume_note: null, storage_note: null,
    },
  }, SAL);
  sales.linkCustomer(db, reqId, customers[1].id, SAL);
  const q = quoteDomain.createDraft(db, {
    requestId: reqId,
    validUntilDate: addDays(nowIso(), 3).slice(0, 10),
    terms: null,
    lines: [{ description: 'Cuoc van chuyen', qty_milli: 1000, unit_price: 1900000 }],
  }, SAL);
  quoteDomain.sendQuote(db, q, SAL);
  db.prepare('UPDATE quotes SET valid_until = ? WHERE id = ?').run(addDays(nowIso(), -2), q);
});

// Bao gia da bi tu choi
tx(db, () => {
  const reqId = sales.createRequest(db, {
    service_type: 'RENTAL', source: 'INTERNAL',
    customer_name: 'Ca nhan Anh Khoa', contact_name: 'Anh Khoa',
    phone: '0903999888', email: null, note: null,
    payload: {
      vehicle_type: 'Xe tai nhe', capacity_kg: 1000,
      start_at: day(8), end_at: day(9), purpose: 'Chuyen nha',
    },
  }, SAL);
  sales.linkCustomer(db, reqId, customers[3].id, SAL);
  const q = quoteDomain.createDraft(db, {
    requestId: reqId,
    validUntilDate: addDays(nowIso(), 7).slice(0, 10),
    terms: null,
    lines: [{ description: 'Thue xe 1 ngay', qty_milli: 1000, unit_price: 900000 }],
  }, SAL);
  quoteDomain.sendQuote(db, q, SAL);
  quoteDomain.rejectQuote(db, q, 'Khach chon nha xe khac gia re hon', SAL);
});

// UAT-DATA-05: Bao gia co nhieu phien ban (v1 REJECTED, v2 SENT)
tx(db, () => {
  const reqId = sales.createRequest(db, {
    service_type: 'TRANSPORT', source: 'INTERNAL',
    customer_name: 'Cong ty TNHH Nhua Duy Tan', contact_name: 'Anh Tuan',
    phone: '0988776655', email: 'tuan@duytan.com', note: 'Can van chuyen dinh ky',
    payload: {
      pickup_address: 'Nha may Nhua Duy Tan, Binh Tan', delivery_address: 'Kho Long An',
      cargo_desc: 'Hat nhua va san pham gia dung', weight_kg: 4000,
      pickup_at: day(5), volume_note: null, storage_note: null,
    },
  }, SAL);
  sales.linkCustomer(db, reqId, customers[1].id, SAL);

  // Phien ban 1 (v1)
  const q1 = quoteDomain.createDraft(db, {
    requestId: reqId,
    validUntilDate: addDays(nowIso(), 5).slice(0, 10),
    terms: 'Thanh toan 100% sau khi giao hang',
    lines: [
      { description: 'Cuoc van chuyen 4.000 kg (v1)', qty_milli: 1000, unit_price: 4500000 },
      { description: 'Phi boc xep 2 dau', qty_milli: 1000, unit_price: 500000 },
    ],
  }, SAL);
  quoteDomain.sendQuote(db, q1, SAL);
  quoteDomain.rejectQuote(db, q1, 'Khach bao don gia cuoc 4.5tr qua cao, de nghi giam con 4tr', SAL);

  // Phien ban 2 (v2 - dieu chinh gia)
  const q2 = quoteDomain.createDraft(db, {
    requestId: reqId,
    validUntilDate: addDays(nowIso(), 10).slice(0, 10),
    terms: 'Thanh toan 100% trong 15 ngay sau giao hang (Chinh sach uu dai v2)',
    lines: [
      { description: 'Cuoc van chuyen 4.000 kg (v2 - giam gia)', qty_milli: 1000, unit_price: 4000000 },
      { description: 'Phi boc xep 2 dau', qty_milli: 1000, unit_price: 400000 },
    ],
  }, SAL);
  quoteDomain.sendQuote(db, q2, SAL);
  console.log(`  Bao gia da phien ban cho req #${reqId}: v1 #${q1} (REJECTED), v2 #${q2} (SENT)`);
});

// ==================================================== KET QUA
const stats = {
  requests: db.prepare('SELECT COUNT(*) AS c FROM service_requests').get().c,
  quotes: db.prepare('SELECT COUNT(*) AS c FROM quotes').get().c,
  orders: db.prepare('SELECT COUNT(*) AS c FROM service_orders').get().c,
  payments: db.prepare('SELECT COUNT(*) AS c FROM payments').get().c,
  lots: db.prepare('SELECT COUNT(*) AS c FROM warehouse_lots').get().c,
  docs: db.prepare('SELECT COUNT(*) AS c FROM warehouse_documents').get().c,
  bookings: db.prepare('SELECT COUNT(*) AS c FROM resource_bookings').get().c,
  audit: db.prepare('SELECT COUNT(*) AS c FROM audit_log').get().c,
};

console.log('');
console.log('Seed van hanh xong:');
for (const [k, v] of Object.entries(stats)) console.log(`  ${k}: ${v}`);

const byStatus = db.prepare(`
  SELECT service_type, status, COUNT(*) AS c FROM service_orders
  GROUP BY service_type, status ORDER BY service_type, status
`).all();
console.log('');
console.log('Don theo dich vu/trang thai:');
for (const r of byStatus) console.log(`  ${r.service_type.padEnd(10)} ${r.status.padEnd(12)} ${r.c}`);

// Tong hop cong no
let outstanding = 0;
for (const o of db.prepare("SELECT id FROM service_orders WHERE status <> 'CANCELLED'").all()) {
  outstanding += orderDomain.receivable(db, o.id).outstanding;
}
console.log('');
console.log(`Tong con phai thu: ${outstanding.toLocaleString('vi-VN')} d`);
