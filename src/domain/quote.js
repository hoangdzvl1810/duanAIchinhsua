'use strict';
/**
 * Bao gia: BR-03 (tinh tien), BR-04 (phien ban, hieu luc), SAL-04, SAL-05.
 */

const { nowIso, isExpired, endOfDayHcm, toDate } = require('../lib/time');
const { nextCode } = require('../lib/ids');
const { E, ruleError } = require('../lib/errors');
const { lineAmount, sumLines } = require('../lib/money');
const V = require('../lib/validate');
const audit = require('../lib/audit');

/** Trang thai hien thi: SENT qua han => EXPIRED (tinh khi doc, BR-04). */
function effectiveStatus(quote, atIso = nowIso()) {
  if (quote.status === 'SENT' && isExpired(quote.valid_until, atIso)) return 'EXPIRED';
  return quote.status;
}

function loadQuote(db, id) {
  const q = db.prepare('SELECT * FROM quotes WHERE id = ?').get(id);
  if (!q) throw E.NOT_FOUND('bao gia');
  q.lines = db.prepare('SELECT * FROM quote_lines WHERE quote_id = ? ORDER BY line_no').all(id);
  q.effective_status = effectiveStatus(q);
  return q;
}

function quotesOfRequest(db, requestId) {
  return db.prepare('SELECT * FROM quotes WHERE request_id = ? ORDER BY version DESC').all(requestId)
    .map((q) => ({ ...q, effective_status: effectiveStatus(q) }));
}

/**
 * BR-04: doc ngay hieu luc (tinh den 23:59:59 gio VN) va bat buoc chua qua.
 * Dung chung cho createDraft va updateDraft de khong lech nghiep vu (P1-7).
 */
function assertValidUntil(dateText) {
  const validUntil = endOfDayHcm(dateText);
  if (!validUntil) throw E.VALIDATION('Ngày hết hiệu lực không hợp lệ', 'valid_until');
  if (toDate(validUntil).getTime() < Date.now()) {
    throw E.VALIDATION('Hạn hiệu lực phải chưa qua', 'valid_until');
  }
  return validUntil;
}

/**
 * SAL-04: tao DRAFT. Tinh dong va tong theo BR-03.
 * PHAI goi trong transaction.
 */
function createDraft(db, { requestId, validUntilDate, terms, lines }, actor) {
  const req = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(requestId);
  if (!req) throw E.NOT_FOUND('yeu cau');
  if (req.status === 'CLOSED_LOST') {
    throw E.INVALID_STATE('Yêu cầu đã đóng, không thể lập báo giá');
  }
  if (!req.customer_id) {
    throw E.VALIDATION('Phải đối chiếu và gán khách hàng ACTIVE trước khi phát hành báo giá', 'customer_id');
  }

  // SAL-05: sau khi da co ban ACCEPTED va don, khong phat hanh them ban de thay gia chot
  const accepted = db.prepare("SELECT * FROM quotes WHERE request_id = ? AND status = 'ACCEPTED'").get(requestId);
  if (accepted) {
    throw ruleError('BR-05', 'Yêu cầu đã có báo giá được chấp thuận; phát sinh xử lý theo phụ phí (SAL-08)');
  }

  const validUntil = assertValidUntil(validUntilDate);

  const parsed = V.quoteLines(lines);
  const withAmounts = parsed.map((l) => ({ ...l, amount: lineAmount(l.qty_milli, l.unit_price) }));
  const total = sumLines(withAmounts);

  const now = nowIso();
  const prev = db.prepare('SELECT MAX(version) AS v FROM quotes WHERE request_id = ?').get(requestId);
  const version = (prev.v || 0) + 1;
  const code = nextCode(db, 'QUOTE', now);

  const info = db.prepare(`
    INSERT INTO quotes (code, request_id, version, valid_until, terms, total_amount, status, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?)
  `).run(code, requestId, version, validUntil, terms || null, total, actor ? actor.id : null, now);
  const quoteId = Number(info.lastInsertRowid);

  const insLine = db.prepare(`
    INSERT INTO quote_lines (quote_id, line_no, description, qty_milli, unit_price, amount)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const l of withAmounts) {
    insLine.run(quoteId, l.line_no, l.description, l.qty_milli, l.unit_price, l.amount);
  }

  audit.record(db, {
    entityType: 'quote', entityId: quoteId, action: 'CREATE_DRAFT', actor,
    after: { code, version, total_amount: total, valid_until: validUntil, lines: withAmounts.length },
  });
  return quoteId;
}

/** Chi DRAFT duoc sua (muc 4.1). */
function updateDraft(db, quoteId, { validUntilDate, terms, lines }, actor) {
  const q = loadQuote(db, quoteId);
  if (q.status !== 'DRAFT') {
    throw E.INVALID_STATE(`Chỉ báo giá DRAFT được sửa; bản này đang ${q.status}`);
  }
  // P1-7: ap dung cung dieu kien voi createDraft, neu khong se tao duoc ban
  // nhap khong bao gio phat hanh duoc (sendQuote se nem BR-04).
  const validUntil = assertValidUntil(validUntilDate);

  const parsed = V.quoteLines(lines);
  const withAmounts = parsed.map((l) => ({ ...l, amount: lineAmount(l.qty_milli, l.unit_price) }));
  const total = sumLines(withAmounts);

  db.prepare('DELETE FROM quote_lines WHERE quote_id = ?').run(quoteId);
  const insLine = db.prepare(`
    INSERT INTO quote_lines (quote_id, line_no, description, qty_milli, unit_price, amount)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const l of withAmounts) {
    insLine.run(quoteId, l.line_no, l.description, l.qty_milli, l.unit_price, l.amount);
  }
  db.prepare('UPDATE quotes SET valid_until = ?, terms = ?, total_amount = ? WHERE id = ?')
    .run(validUntil, terms || null, total, quoteId);

  audit.record(db, {
    entityType: 'quote', entityId: quoteId, action: 'UPDATE_DRAFT', actor,
    before: { total_amount: q.total_amount, valid_until: q.valid_until },
    after: { total_amount: total, valid_until: validUntil },
  });
}

/**
 * SAL-04: phat hanh DRAFT -> SENT.
 * BR-04: ban SENT cu (neu co) chuyen SUPERSEDED.
 */
function sendQuote(db, quoteId, actor) {
  const q = loadQuote(db, quoteId);
  if (q.status !== 'DRAFT') {
    throw E.INVALID_STATE(`Chỉ báo giá DRAFT được phát hành; bản này đang ${q.status}`);
  }
  if (toDate(q.valid_until).getTime() < Date.now()) {
    throw ruleError('BR-04', 'Hạn hiệu lực đã qua, không thể phát hành');
  }
  if (q.lines.length === 0) {
    throw E.VALIDATION('Báo giá phải có ít nhất một dòng phí', 'lines');
  }

  // BR-04: moi yeu cau chi co mot ban dang cho phan hoi
  const pending = db.prepare(`
    SELECT * FROM quotes WHERE request_id = ? AND status = 'SENT' AND id <> ?
  `).all(q.request_id, quoteId);
  for (const p of pending) {
    db.prepare("UPDATE quotes SET status = 'SUPERSEDED' WHERE id = ?").run(p.id);
    audit.record(db, {
      entityType: 'quote', entityId: p.id, action: 'SUPERSEDE', actor,
      before: { status: 'SENT' }, after: { status: 'SUPERSEDED' },
      reason: `Phát hành phiên bản ${q.version} của báo giá ${q.code}`,
    });
  }

  db.prepare("UPDATE quotes SET status = 'SENT', sent_at = ? WHERE id = ?").run(nowIso(), quoteId);
  audit.record(db, {
    entityType: 'quote', entityId: quoteId, action: 'SEND', actor,
    before: { status: 'DRAFT' }, after: { status: 'SENT' },
  });

  // SAL-04: phat hanh chuyen yeu cau sang QUOTING
  const req = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(q.request_id);
  if (req.status === 'NEW' || req.status === 'CLARIFYING') {
    db.prepare("UPDATE service_requests SET status = 'QUOTING', updated_at = ? WHERE id = ?")
      .run(nowIso(), q.request_id);
    audit.record(db, {
      entityType: 'service_request', entityId: q.request_id, action: 'STATUS_CHANGE', actor,
      before: { status: req.status }, after: { status: 'QUOTING' },
    });
  }
}

/**
 * BR-04: chi ban SENT, chua qua ngay hieu luc, chua bi thay the moi duoc
 * ghi nhan ACCEPTED hoac REJECTED. Ap dung ca khi goi API truc tiep.
 */
function assertAcceptable(q, atIso = nowIso()) {
  if (q.status === 'DRAFT') {
    throw ruleError('BR-04', 'Không thể chấp thuận bản nháp (DRAFT)');
  }
  if (q.status === 'SUPERSEDED') {
    throw ruleError('BR-04', 'Bản báo giá này đã bị phiên bản mới thay thế');
  }
  if (q.status === 'REJECTED') {
    throw ruleError('BR-04', 'Bản báo giá này đã bị từ chối');
  }
  if (q.status === 'ACCEPTED') {
    throw ruleError('BR-04', 'Bản báo giá này đã được chấp thuận');
  }
  if (q.status !== 'SENT') {
    throw ruleError('BR-04', `Trạng thái ${q.status} không thể chấp thuận`);
  }
  if (isExpired(q.valid_until, atIso)) {
    throw ruleError('BR-04', 'Báo giá đã hết hiệu lực');
  }
}

function rejectQuote(db, quoteId, reason, actor) {
  const q = loadQuote(db, quoteId);
  assertAcceptable(q);
  const r = V.note(reason, 'reason', 'Lý do từ chối', 2000);
  db.prepare("UPDATE quotes SET status = 'REJECTED' WHERE id = ?").run(quoteId);
  audit.record(db, {
    entityType: 'quote', entityId: quoteId, action: 'REJECT', actor,
    before: { status: 'SENT' }, after: { status: 'REJECTED' }, reason: r,
  });
}

/** Danh dau ACCEPTED. Chi goi tu order.acceptQuoteAndCreateOrder (nguyen tu). */
function markAccepted(db, quoteId, evidence, actor) {
  const q = loadQuote(db, quoteId);
  assertAcceptable(q);
  const ev = V.str(evidence, 'evidence', 'Bằng chứng chấp thuận', { max: 2000 });
  db.prepare(`
    UPDATE quotes SET status = 'ACCEPTED', accepted_evidence = ?, accepted_at = ?, accepted_by = ?
    WHERE id = ?
  `).run(ev, nowIso(), actor ? actor.id : null, quoteId);
  audit.record(db, {
    entityType: 'quote', entityId: quoteId, action: 'ACCEPT', actor,
    before: { status: 'SENT' }, after: { status: 'ACCEPTED' }, reason: ev,
  });
  return loadQuote(db, quoteId);
}

module.exports = {
  effectiveStatus, loadQuote, quotesOfRequest, createDraft, updateDraft,
  sendQuote, assertAcceptable, rejectQuote, markAccepted,
};
