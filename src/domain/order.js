'use strict';
/**
 * Don dich vu: BR-05 (mot yeu cau -> toi da mot don, nguyen tu),
 * BR-06 (hoan thanh van hanh != thanh toan), BR-13 (phai thu), BR-15 (huy).
 */

const { nowIso, parseLocalDate, isOverdue, fmtDate } = require('../lib/time');
const { nextCode } = require('../lib/ids');
const { E, ruleError } = require('../lib/errors');
const V = require('../lib/validate');
const audit = require('../lib/audit');
const quoteDomain = require('./quote');

// ------------------------------------------------------ Tao don tu bao gia

/**
 * SAL-06 + BR-05: ghi nhan ACCEPTED va tao dung MOT don CONFIRMED.
 * PHAI goi trong transaction: neu khong the tao don thi khong de thao tac
 * bao thanh cong mot phan.
 */
function acceptQuoteAndCreateOrder(db, { quoteId, evidence, dueDate, committedStart, committedEnd }, actor) {
  const q = quoteDomain.loadQuote(db, quoteId);

  // BR-05: tao lai cung yeu cau tra ve don da co
  const existing = db.prepare('SELECT * FROM service_orders WHERE quote_id = ?').get(quoteId);
  if (existing) return { order: existing, created: false };

  const req = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(q.request_id);
  if (!req) throw E.NOT_FOUND('yeu cau');

  const already = db.prepare(`
    SELECT o.* FROM service_orders o
    JOIN quotes qq ON qq.id = o.quote_id
    WHERE qq.request_id = ?
  `).get(q.request_id);
  if (already) return { order: already, created: false };

  const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.customer_id);
  if (!cust) throw E.VALIDATION('Yêu cầu chưa gán khách hàng', 'customer_id');
  if (cust.status !== 'ACTIVE') {
    throw ruleError('BR-16', 'Không thể tạo đơn cho khách hàng đã ngừng hoạt động');
  }

  const due = parseLocalDate(dueDate);
  if (!due) throw E.VALIDATION('Ngày đến hạn thanh toán không hợp lệ', 'due_date');

  const accepted = quoteDomain.markAccepted(db, quoteId, evidence, actor);

  const now = nowIso();
  const code = nextCode(db, 'ORDER', now);
  const snapshot = {
    quote_code: accepted.code,
    quote_version: accepted.version,
    total_amount: accepted.total_amount,
    terms: accepted.terms,
    valid_until: accepted.valid_until,
    lines: accepted.lines.map((l) => ({
      description: l.description, qty_milli: l.qty_milli,
      unit_price: l.unit_price, amount: l.amount,
    })),
    customer: { code: cust.code, name: cust.name, contact_name: cust.contact_name, phone: cust.phone },
    request_code: req.code,
    service_payload: JSON.parse(req.payload_json),
  };

  const info = db.prepare(`
    INSERT INTO service_orders
      (code, customer_id, service_type, quote_id, quote_version, snapshot_json,
       committed_start, committed_end, status, due_date, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, ?, ?)
  `).run(code, cust.id, req.service_type, quoteId, accepted.version, JSON.stringify(snapshot),
    committedStart || null, committedEnd || null, due, now, now);
  const orderId = Number(info.lastInsertRowid);

  // Ban ghi van hanh khoi tao dung loai (SAL-06)
  initOperationalRecord(db, { orderId, serviceType: req.service_type, payload: snapshot.service_payload, snapshot });

  // Yeu cau -> CONFIRMED
  db.prepare("UPDATE service_requests SET status = 'CONFIRMED', updated_at = ? WHERE id = ?")
    .run(now, req.id);
  audit.record(db, {
    entityType: 'service_request', entityId: req.id, action: 'STATUS_CHANGE', actor,
    before: { status: req.status }, after: { status: 'CONFIRMED' },
  });

  audit.record(db, {
    entityType: 'service_order', entityId: orderId, action: 'CREATE', actor,
    after: { code, service_type: req.service_type, quote_id: quoteId, total_amount: accepted.total_amount },
  });

  return { order: db.prepare('SELECT * FROM service_orders WHERE id = ?').get(orderId), created: true };
}

/** Khoi tao ban ghi van hanh: chuyen UNASSIGNED, thue UNASSIGNED, kho WAITING_RECEIPT. */
function initOperationalRecord(db, { orderId, serviceType, payload, snapshot }) {
  const now = nowIso();
  if (serviceType === 'TRANSPORT') {
    db.prepare(`
      INSERT INTO transport_trips
        (order_id, pickup_address, delivery_address, sender_name, cargo_desc, weight_kg,
         planned_start, planned_end, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'UNASSIGNED', ?)
    `).run(orderId,
      payload.pickup_address || '',
      payload.delivery_address || '',
      snapshot.customer.contact_name,
      payload.cargo_desc || 'Hàng hóa',
      payload.weight_kg || 1,
      payload.pickup_at || now,
      payload.pickup_at ? new Date(new Date(payload.pickup_at).getTime() + 4 * 3600000).toISOString() : now,
      now);
  } else if (serviceType === 'RENTAL') {
    db.prepare(`
      INSERT INTO rental_records (order_id, period_start, period_end, status, created_at)
      VALUES (?, ?, ?, 'UNASSIGNED', ?)
    `).run(orderId, payload.start_at || now, payload.end_at || now, now);
  } else {
    const code = nextCode(db, 'LOT', now);
    const cust = db.prepare(`
      SELECT c.* FROM customers c JOIN service_orders o ON o.customer_id = c.id WHERE o.id = ?
    `).get(orderId);
    const info = db.prepare(`
      INSERT INTO warehouse_lots
        (code, order_id, customer_id, expected_in_at, expected_out_at, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'WAITING_RECEIPT', ?)
    `).run(code, orderId, cust.id, payload.expected_in_at || null, payload.expected_out_at || null, now);
    const lotId = Number(info.lastInsertRowid);
    const insLine = db.prepare(`
      INSERT INTO lot_lines (lot_id, line_no, item_code, item_name, unit, expected_qty)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    (payload.items || []).forEach((it, i) => {
      insLine.run(lotId, i + 1, `HH${String(i + 1).padStart(3, '0')}`, it.item_name, it.unit, it.qty);
    });
    audit.record(db, {
      entityType: 'warehouse_lot', entityId: lotId, action: 'CREATE', actor: null,
      after: { code, order_id: orderId, lines: (payload.items || []).length },
    });
  }
}

// ------------------------------------------------------------- Truy van

function loadOrder(db, id) {
  const o = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(id);
  if (!o) throw E.NOT_FOUND('đơn hàng');
  o.customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(o.customer_id);
  o.snapshot = JSON.parse(o.snapshot_json);
  o.surcharges = db.prepare('SELECT * FROM order_surcharges WHERE order_id = ? ORDER BY id').all(id);
  o.quote = db.prepare('SELECT * FROM quotes WHERE id = ?').get(o.quote_id);
  return o;
}

// ------------------------------------------------- BR-13: so tien phai thu

/**
 * BR-13: tong phai thu = gia bao gia da chot + phu phi da duoc MGR chap nhan.
 * Tong da thu = cac khoan thu hop le tru cac khoan dao tuong ung.
 * Don huy hop le co phai thu hieu luc bang 0.
 */
function receivable(db, orderId) {
  const o = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(orderId);
  if (!o) throw E.NOT_FOUND('đơn hàng');

  const quoteAmount = o.snapshot_json ? JSON.parse(o.snapshot_json).total_amount : 0;

  const approved = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS s FROM order_surcharges
    WHERE order_id = ? AND status = 'APPROVED'
  `).get(orderId).s;

  const pendingSurcharges = db.prepare(`
    SELECT COUNT(*) AS c FROM order_surcharges WHERE order_id = ? AND status = 'PENDING'
  `).get(orderId).c;

  // BR-13: tong da thu = cac khoan thu hop le tru cac khoan dao tuong ung.
  // Khoan goc bi dao chuyen status REVERSED (khong con tinh);
  // ban ghi dao la ban ghi ky thuat nen bi loai hoan toan.
  const collected = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS s FROM payments
    WHERE order_id = ? AND status = 'POSTED' AND reversal_of_id IS NULL
  `).get(orderId).s;

  const cancelled = o.status === 'CANCELLED';
  const totalDue = cancelled ? 0 : quoteAmount + approved;
  const totalCollected = collected;
  const outstanding = cancelled ? 0 : Math.max(0, totalDue - totalCollected);

  let paymentStatus;
  if (cancelled) paymentStatus = 'NOT_APPLICABLE';
  else if (totalCollected === 0) paymentStatus = 'UNPAID';
  else if (totalCollected < totalDue) paymentStatus = 'PARTIALLY_PAID';
  else paymentStatus = 'PAID';

  return {
    order_id: orderId,
    quote_amount: quoteAmount,
    approved_surcharges: approved,
    pending_surcharges: pendingSurcharges,
    total_due: totalDue,
    total_collected: totalCollected,
    outstanding,
    payment_status: paymentStatus,
    overdue: !cancelled && isOverdue(o.due_date, outstanding, nowIso()),
    due_date: o.due_date,
  };
}

// ------------------------------------------------------ Phu phi (SAL-08)

function requestSurcharge(db, { orderId, amount, reason, evidence }, actor) {
  const o = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(orderId);
  if (!o) throw E.NOT_FOUND('đơn hàng');
  if (o.status === 'COMPLETED' || o.status === 'CANCELLED') {
    throw E.INVALID_STATE('Không tạo thêm phụ phí sau khi đơn đã hoàn tất hoặc hủy');
  }
  const amt = V.positiveInt(amount, 'amount', 'Số tiền phụ phí');
  const r = V.str(reason, 'reason', 'Ly do');
  const ev = V.note(evidence, 'evidence', 'Bằng chứng', 2000);

  const info = db.prepare(`
    INSERT INTO order_surcharges (order_id, amount, reason, evidence, status, requested_by, created_at)
    VALUES (?, ?, ?, ?, 'PENDING', ?, ?)
  `).run(orderId, amt, r, ev, actor ? actor.id : null, nowIso());
  const id = Number(info.lastInsertRowid);
  audit.record(db, {
    entityType: 'order_surcharge', entityId: id, action: 'REQUEST', actor,
    after: { order_id: orderId, amount: amt, status: 'PENDING' }, reason: r,
  });
  return id;
}

/** MGR chap nhan/tu choi. Duyet lai khong cong tien lan hai. */
function decideSurcharge(db, { surchargeId, decision, note }, actor) {
  const s = db.prepare('SELECT * FROM order_surcharges WHERE id = ?').get(surchargeId);
  if (!s) throw E.NOT_FOUND('phu phi');
  if (s.status !== 'PENDING') {
    throw E.INVALID_STATE(`Phụ phí đã được xử lý (${s.status})`);
  }
  const d = V.oneOf(decision, ['APPROVED', 'REJECTED'], 'decision', 'Quyết định');
  const n = V.note(note, 'note', 'Ghi chu', 2000);
  db.prepare(`
    UPDATE order_surcharges SET status = ?, decided_by = ?, decided_note = ?, decided_at = ?
    WHERE id = ? AND status = 'PENDING'
  `).run(d, actor ? actor.id : null, n, nowIso(), surchargeId);
  audit.record(db, {
    entityType: 'order_surcharge', entityId: surchargeId, action: d, actor,
    before: { status: 'PENDING' }, after: { status: d }, reason: n,
  });
}

// ------------------------------------------------------- Huy don (BR-15)

/**
 * BR-15: chi huy don chua bat dau thuc hien va chua co khoan thu hieu luc.
 * Neu da giu lich thi giai phong lich cung thao tac huy.
 */
function assertCancellable(db, orderId) {
  const o = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(orderId);
  if (!o) throw E.NOT_FOUND('đơn hàng');
  if (o.status === 'CANCELLED') throw E.INVALID_STATE('Đơn đã hủy');
  if (o.status === 'COMPLETED') throw E.INVALID_STATE('Đơn đã hoàn tất, không thể hủy');

  const collected = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS s FROM payments WHERE order_id = ? AND status = 'POSTED'
  `).get(orderId).s;
  if (collected > 0) {
    throw ruleError('BR-15', 'Đơn đã có khoản thu hiệu lực, không thể hủy bằng quy trình chuẩn');
  }

  const pendingSurcharge = db.prepare(`
    SELECT COUNT(*) AS c FROM order_surcharges
    WHERE order_id = ? AND status IN ('PENDING','APPROVED')
  `).get(orderId).c;
  if (pendingSurcharge > 0) {
    throw ruleError('BR-15', 'Còn phụ phí PENDING/APPROVED, phải xử lý trước khi hủy');
  }

  const started = startedWork(db, o);
  if (started) {
    throw ruleError('BR-15', `Đơn đã bắt đầu thực hiện (${started}), không thể hủy bằng quy trình chuẩn`);
  }
  return o;
}

/** Don da bat dau thuc hien chua? Tra ve mo ta hoac null. */
function startedWork(db, order) {
  if (order.service_type === 'TRANSPORT') {
    const t = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(order.id);
    if (t && ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED'].includes(t.status)) {
      return `chuyến ${t.status}`;
    }
  } else if (order.service_type === 'RENTAL') {
    const r = db.prepare('SELECT * FROM rental_records WHERE order_id = ?').get(order.id);
    if (r && ['HANDED_OVER', 'RETURNED', 'COMPLETED'].includes(r.status)) {
      return `hồ sơ thuê ${r.status}`;
    }
  } else {
    const posted = db.prepare(`
      SELECT COUNT(*) AS c FROM warehouse_documents d
      JOIN warehouse_lots l ON l.id = d.lot_id
      WHERE l.order_id = ? AND d.status = 'POSTED'
    `).get(order.id).c;
    if (posted > 0) return 'đã có phiếu kho xác nhận';
  }
  return null;
}

function cancelOrder(db, { orderId, reason }, actor) {
  const o = assertCancellable(db, orderId);
  const r = V.str(reason, 'reason', 'Lý do hủy', { max: 2000 });
  const now = nowIso();

  db.prepare(`
    UPDATE service_orders SET status = 'CANCELLED', cancelled_reason = ?, cancelled_by = ?,
      cancelled_at = ?, updated_at = ? WHERE id = ?
  `).run(r, actor ? actor.id : null, now, now, orderId);

  // Dua ban ghi van hanh ve CANCELLED + giai phong lich
  if (o.service_type === 'TRANSPORT') {
    const t = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(orderId);
    if (t) {
      db.prepare("UPDATE transport_trips SET status = 'CANCELLED' WHERE id = ?").run(t.id);
      const b = db.prepare(`
        SELECT * FROM resource_bookings WHERE source_type = 'TRANSPORT' AND source_id = ?
          AND status IN ('HELD','IN_USE')
      `).get(t.id);
      if (b) {
        db.prepare("UPDATE resource_bookings SET status = 'RELEASED', released_at = ?, release_reason = ? WHERE id = ?")
          .run(now, 'Hủy đơn ' + o.code, b.id);
      }
    }
  } else if (o.service_type === 'RENTAL') {
    const rr = db.prepare('SELECT * FROM rental_records WHERE order_id = ?').get(orderId);
    if (rr) {
      db.prepare("UPDATE rental_records SET status = 'CANCELLED' WHERE id = ?").run(rr.id);
      const b = db.prepare(`
        SELECT * FROM resource_bookings WHERE source_type = 'RENTAL' AND source_id = ?
          AND status IN ('HELD','IN_USE')
      `).get(rr.id);
      if (b) {
        db.prepare("UPDATE resource_bookings SET status = 'RELEASED', released_at = ?, release_reason = ? WHERE id = ?")
          .run(now, 'Hủy đơn ' + o.code, b.id);
      }
    }
  } else {
    const lot = db.prepare('SELECT * FROM warehouse_lots WHERE order_id = ?').get(orderId);
    if (lot) db.prepare("UPDATE warehouse_lots SET status = 'CANCELLED' WHERE id = ?").run(lot.id);
  }

  audit.record(db, {
    entityType: 'service_order', entityId: orderId, action: 'CANCEL', actor,
    before: { status: o.status }, after: { status: 'CANCELLED' }, reason: r,
  });
}

/** PAY-04: cap nhat ngay den han voi ly do va audit. */
function updateDueDate(db, { orderId, dueDate, reason }, actor) {
  const o = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(orderId);
  if (!o) throw E.NOT_FOUND('đơn hàng');
  if (o.status === 'CANCELLED') throw E.INVALID_STATE('Đơn đã hủy');
  const due = parseLocalDate(dueDate);
  if (!due) throw E.VALIDATION('Ngày đến hạn không hợp lệ', 'due_date');
  const r = V.str(reason, 'reason', 'Lý do thay đổi');
  db.prepare('UPDATE service_orders SET due_date = ?, updated_at = ? WHERE id = ?')
    .run(due, nowIso(), orderId);
  audit.record(db, {
    entityType: 'service_order', entityId: orderId, action: 'UPDATE_DUE_DATE', actor,
    before: { due_date: fmtDate(o.due_date) }, after: { due_date: fmtDate(due) }, reason: r,
  });
}

module.exports = {
  acceptQuoteAndCreateOrder, initOperationalRecord, loadOrder, receivable,
  requestSurcharge, decideSurcharge, assertCancellable, cancelOrder, updateDueDate, startedWork,
};
