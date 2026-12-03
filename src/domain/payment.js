'use strict';
/**
 * Thanh toan: PAY-01..04.
 * BR-13 (phai thu, khong thu vuot, khong so du am),
 * BR-14 (khoan thu da xac nhan khong sua/xoa; dao toan bo, toi da mot lan).
 */

const { nowIso, isOverdue, fmtDate } = require('../lib/time');
const { nextCode } = require('../lib/ids');
const { E, ruleError } = require('../lib/errors');
const V = require('../lib/validate');
const audit = require('../lib/audit');
const orderDomain = require('./order');

/** PAY-02: ghi nhan thu tien. */
function recordPayment(db, { orderId, amount, occurredAt, method, reference, note }, actor) {
  const o = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(orderId);
  if (!o) throw E.NOT_FOUND('đơn hàng');

  // PAY-02: chi thu cho don CONFIRMED/IN_PROGRESS/COMPLETED con so phai thu
  if (o.status === 'CANCELLED') {
    throw ruleError('BR-13', 'Khong thu tien cho don da huy');
  }
  if (!['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(o.status)) {
    throw E.INVALID_STATE(`Không thể thu tiền cho đơn ở trạng thái ${o.status}`);
  }

  const amt = V.positiveInt(amount, 'amount', 'Số tiền thu');
  const at = V.actualTime(occurredAt, 'occurred_at', 'Thời điểm thu', nowIso());
  const m = V.oneOf(method, ['CASH', 'BANK_TRANSFER'], 'method', 'Phương thức');
  const ref = V.note(reference, 'reference', 'Tham chiếu', 200);
  const n = V.note(note, 'note', 'Ghi chu', 2000);

  // PAY-02: BANK_TRANSFER bat buoc tham chieu chung tu
  if (m === 'BANK_TRANSFER' && !ref) {
    throw E.VALIDATION('Chuyển khoản bắt buộc có tham chiếu chứng từ', 'reference');
  }

  // BR-13: khong nhan khoan thu vuot so con phai thu
  const rec = orderDomain.receivable(db, orderId);
  if (amt > rec.outstanding) {
    throw ruleError('BR-13',
      `Số tiền thu ${amt} vượt số còn phải thu ${rec.outstanding}`);
  }

  // PAY-02: mot tham chieu chuyen khoan da dung tren cung don => tu choi
  if (m === 'BANK_TRANSFER' && ref) {
    const dup = db.prepare(`
      SELECT * FROM payments
      WHERE order_id = ? AND method = 'BANK_TRANSFER' AND reference = ? AND status = 'POSTED'
    `).get(orderId, ref);
    if (dup) {
      const err = ruleError('BR-13',
        `Tham chieu "${ref}" da duoc dung cho giao dich ${dup.code}. Kiem tra lai truoc khi ghi moi`);
      err.details = { existing_payment: dup.code, existing_id: dup.id };
      throw err;
    }
  }

  const now = nowIso();
  const code = nextCode(db, 'PAYMENT', now);
  const info = db.prepare(`
    INSERT INTO payments
      (code, order_id, amount, occurred_at, method, reference, note, status, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?)
  `).run(code, orderId, amt, at, m, ref, n, actor ? actor.id : null, now);
  const id = Number(info.lastInsertRowid);

  audit.record(db, {
    entityType: 'payment', entityId: id, action: 'POST', actor,
    after: { code, order_id: orderId, amount: amt, method: m, reference: ref },
  });
  return id;
}

/**
 * PAY-03: dao khoan thu nhap sai.
 * Tao ban ghi dao TOAN BO khoan goc, giu nguyen ban goc va lien ket hai ban.
 * Khong dao mot phan, khong dao khoan dao. Toi da mot lan moi khoan goc.
 */
function reversePayment(db, { paymentId, reason }, actor) {
  const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  if (!p) throw E.NOT_FOUND('khoản thu');
  if (p.status !== 'POSTED') {
    throw ruleError('BR-14', 'Chỉ đảo được khoản thu đang POSTED');
  }
  if (p.reversal_of_id) {
    throw ruleError('BR-14', 'Không được đảo một khoản đảo');
  }
  const existing = db.prepare('SELECT * FROM payments WHERE reversal_of_id = ?').get(paymentId);
  if (existing) {
    throw ruleError('BR-14', `Khoản thu này đã được đảo bởi giao dịch ${existing.code}`);
  }
  const r = V.str(reason, 'reason', 'Lý do đảo', { max: 2000 });

  const now = nowIso();
  const code = nextCode(db, 'REVERSAL', now);
  const info = db.prepare(`
    INSERT INTO payments
      (code, order_id, amount, occurred_at, method, reference, note, status,
       reversal_of_id, reason, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?, ?, ?)
  `).run(code, p.order_id, p.amount, now, p.method, p.reference,
    `Đảo khoản thu ${p.code}`, paymentId, r, actor ? actor.id : null, now);
  const reversalId = Number(info.lastInsertRowid);

  db.prepare("UPDATE payments SET status = 'REVERSED', reversed_by_id = ? WHERE id = ?")
    .run(reversalId, paymentId);

  audit.record(db, {
    entityType: 'payment', entityId: paymentId, action: 'REVERSE', actor,
    before: { status: 'POSTED' }, after: { status: 'REVERSED', reversal_code: code }, reason: r,
  });
  return reversalId;
}

/**
 * BR-13: tong da thu = cac khoan thu hop le tru cac khoan dao tuong ung.
 * Khoan goc bi dao chuyen status REVERSED nen khong con duoc tinh;
 * ban ghi dao la ban ghi ky thuat nen bi loai hoan toan.
 */
function collectedOf(db, orderId) {
  return db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS s FROM payments
    WHERE order_id = ? AND status = 'POSTED' AND reversal_of_id IS NULL
  `).get(orderId).s;
}

/** PAY-04: danh sach cong no voi bo loc. */
function listReceivables(db, filters = {}) {
  const where = ["o.status <> 'CANCELLED'"];
  const args = [];
  if (filters.customerId) { where.push('o.customer_id = ?'); args.push(filters.customerId); }
  if (filters.serviceType) { where.push('o.service_type = ?'); args.push(filters.serviceType); }
  if (filters.code) { where.push('o.code LIKE ?'); args.push(`%${filters.code}%`); }

  const rows = db.prepare(`
    SELECT o.*, c.name AS customer_name, c.code AS customer_code
    FROM service_orders o JOIN customers c ON c.id = o.customer_id
    WHERE ${where.join(' AND ')}
    ORDER BY o.due_date, o.id
  `).all(...args);

  const enriched = rows.map((o) => {
    const rec = orderDomain.receivable(db, o.id);
    return { ...o, ...rec };
  });

  let out = enriched;
  if (filters.paymentStatus) {
    out = out.filter((r) => r.payment_status === filters.paymentStatus);
  }
  if (filters.overdue === true || filters.overdue === 'true') {
    out = out.filter((r) => r.overdue);
  }
  return out;
}

/** PAY-04: tong hop tren cung tap don theo bo loc. Khong tinh don CANCELLED. */
function summarize(rows) {
  return {
    count: rows.length,
    total_due: rows.reduce((a, r) => a + r.total_due, 0),
    total_collected: rows.reduce((a, r) => a + r.total_collected, 0),
    total_outstanding: rows.reduce((a, r) => a + r.outstanding, 0),
    overdue_count: rows.filter((r) => r.overdue).length,
  };
}

/** PAY-04: chuoi thu/dao cua mot don. */
function paymentHistory(db, orderId) {
  return db.prepare(`
    SELECT p.*, u.display_name AS created_by_name
    FROM payments p LEFT JOIN users u ON u.id = p.created_by
    WHERE p.order_id = ? ORDER BY p.id
  `).all(orderId);
}

module.exports = {
  recordPayment, reversePayment, collectedOf, listReceivables, summarize, paymentHistory,
};
