'use strict';
/**
 * Kho trung chuyen: WHS-01..06.
 * BR-10 (don vi dem co dinh, khong quy doi), BR-11 (ton = nhap - xuat da
 * xac nhan; chong ton am), BR-12 (dieu chinh co phe duyet MGR).
 */

const { nowIso, daysBetweenHcm } = require('../lib/time');
const { nextCode } = require('../lib/ids');
const { E, ruleError } = require('../lib/errors');
const V = require('../lib/validate');
const audit = require('../lib/audit');

// ------------------------------------------------------------- Truy van

function loadLot(db, id) {
  const lot = db.prepare('SELECT * FROM warehouse_lots WHERE id = ?').get(id);
  if (!lot) throw E.NOT_FOUND('lo hang');
  lot.order = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(lot.order_id);
  lot.customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(lot.customer_id);
  lot.lines = db.prepare('SELECT * FROM lot_lines WHERE lot_id = ? ORDER BY line_no').all(id)
    .map((l) => ({ ...l, ...stockOfLine(db, l.id) }));
  return lot;
}

function loadLotByOrder(db, orderId) {
  const lot = db.prepare('SELECT * FROM warehouse_lots WHERE order_id = ?').get(orderId);
  if (!lot) throw E.NOT_FOUND('lo hang');
  return loadLot(db, lot.id);
}

/**
 * BR-11: ton theo dong hang = tong nhap da xac nhan - tong xuat da xac nhan.
 * Ban nhap khong thay doi ton.
 * Dieu chinh: ADJUST nguon la phieu IN => giam ton; nguon la phieu OUT => tang ton.
 */
function stockOfLine(db, lotLineId) {
  const inbound = db.prepare(`
    SELECT COALESCE(SUM(l.qty), 0) AS q FROM warehouse_doc_lines l
    JOIN warehouse_documents d ON d.id = l.doc_id
    WHERE l.lot_line_id = ? AND d.status = 'POSTED' AND d.doc_type = 'IN'
  `).get(lotLineId).q;

  const outbound = db.prepare(`
    SELECT COALESCE(SUM(l.qty), 0) AS q FROM warehouse_doc_lines l
    JOIN warehouse_documents d ON d.id = l.doc_id
    WHERE l.lot_line_id = ? AND d.status = 'POSTED' AND d.doc_type = 'OUT'
  `).get(lotLineId).q;

  // Dieu chinh: giam nhap hoac hoan lai xuat
  const adjDown = db.prepare(`
    SELECT COALESCE(SUM(l.qty), 0) AS q FROM warehouse_doc_lines l
    JOIN warehouse_documents d ON d.id = l.doc_id
    JOIN warehouse_documents src ON src.id = d.source_doc_id
    WHERE l.lot_line_id = ? AND d.status = 'POSTED' AND d.doc_type = 'ADJUST' AND src.doc_type = 'IN'
  `).get(lotLineId).q;

  const adjUp = db.prepare(`
    SELECT COALESCE(SUM(l.qty), 0) AS q FROM warehouse_doc_lines l
    JOIN warehouse_documents d ON d.id = l.doc_id
    JOIN warehouse_documents src ON src.id = d.source_doc_id
    WHERE l.lot_line_id = ? AND d.status = 'POSTED' AND d.doc_type = 'ADJUST' AND src.doc_type = 'OUT'
  `).get(lotLineId).q;

  // P2-2: da xoa 2 bien chet posted_in/posted_out. Cong thuc on_hand duoi day
  // da dung BR-12: ADJUST nguon IN giam ton, nguon OUT tang ton.
  return {
    qty_in: inbound,
    qty_out: outbound,
    qty_adjust_down: adjDown,
    qty_adjust_up: adjUp,
    on_hand: inbound - outbound - adjDown + adjUp,
  };
}

/** Tong ton cua lo (chi cong trong cung mot don vi). */
function lotStock(db, lotId) {
  const lines = db.prepare('SELECT * FROM lot_lines WHERE lot_id = ?').all(lotId);
  const perLine = lines.map((l) => ({ ...l, ...stockOfLine(db, l.id) }));
  return { lines: perLine, total_on_hand: perLine.reduce((a, l) => a + l.on_hand, 0) };
}

// --------------------------------------------------- Phieu nhap (WHS-02)

/**
 * WHS-02: lap phieu nhap DRAFT. Chi tu don chua COMPLETED/CANCELLED.
 * It nhat mot dong, so luong nguyen duong dung don vi cua lo.
 */
function createInboundDraft(db, { lotId, lines, occurredAt, counterparty, note }, actor) {
  const lot = loadLot(db, lotId);
  if (['COMPLETED', 'CANCELLED'].includes(lot.order.status)) {
    throw E.INVALID_STATE('Không lập phiếu nhập cho đơn đã hoàn tất hoặc hủy');
  }
  const parsed = parseDocLines(db, lot, lines);

  const now = nowIso();
  const code = nextCode(db, 'DOC_IN', now);
  const info = db.prepare(`
    INSERT INTO warehouse_documents
      (code, doc_type, lot_id, status, counterparty, occurred_at, created_by, created_at)
    VALUES (?, 'IN', ?, 'DRAFT', ?, ?, ?, ?)
  `).run(code, lotId, counterparty || null, occurredAt || null, actor ? actor.id : null, now);
  const docId = Number(info.lastInsertRowid);
  insertDocLines(db, docId, parsed);

  audit.record(db, {
    entityType: 'warehouse_document', entityId: docId, action: 'CREATE_DRAFT', actor,
    after: { code, doc_type: 'IN', lot_id: lotId, lines: parsed.length },
  });
  return docId;
}

function parseDocLines(db, lot, lines) {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw E.VALIDATION('Phiếu phải có ít nhất một dòng', 'lines');
  }
  return lines.map((l, i) => {
    const lotLineId = Number(l.lot_line_id);
    const lotLine = db.prepare('SELECT * FROM lot_lines WHERE id = ? AND lot_id = ?').get(lotLineId, lot.id);
    if (!lotLine) {
      throw E.VALIDATION(`Dòng ${i + 1}: dòng hàng không thuộc lô này`, `lines[${i}].lot_line_id`);
    }
    const qty = V.positiveInt(l.qty, `lines[${i}].qty`, `Số lượng dòng ${i + 1}`);
    return { lot_line_id: lotLineId, qty, note: V.note(l.note, `lines[${i}].note`, 'Ghi chu', 500) };
  });
}

function insertDocLines(db, docId, parsed) {
  const stmt = db.prepare(`
    INSERT INTO warehouse_doc_lines (doc_id, lot_line_id, qty, note) VALUES (?, ?, ?, ?)
  `);
  for (const l of parsed) stmt.run(docId, l.lot_line_id, l.qty, l.note || null);
}

/** Chi DRAFT duoc sua/huy (WHS-02). */
function updateDraft(db, { docId, lines, counterparty, occurredAt }, actor) {
  const doc = db.prepare('SELECT * FROM warehouse_documents WHERE id = ?').get(docId);
  if (!doc) throw E.NOT_FOUND('chứng từ kho');
  if (doc.status !== 'DRAFT') {
    throw E.INVALID_STATE(`Chỉ chứng từ DRAFT được sửa; chứng từ đang ${doc.status}`);
  }
  const lot = loadLot(db, doc.lot_id);
  const parsed = parseDocLines(db, lot, lines);
  db.prepare('DELETE FROM warehouse_doc_lines WHERE doc_id = ?').run(docId);
  insertDocLines(db, docId, parsed);
  db.prepare('UPDATE warehouse_documents SET counterparty = ?, occurred_at = ? WHERE id = ?')
    .run(counterparty || null, occurredAt || null, docId);
  audit.record(db, {
    entityType: 'warehouse_document', entityId: docId, action: 'UPDATE_DRAFT', actor,
    after: { lines: parsed.length },
  });
}

function cancelDraft(db, { docId, reason }, actor) {
  const doc = db.prepare('SELECT * FROM warehouse_documents WHERE id = ?').get(docId);
  if (!doc) throw E.NOT_FOUND('chứng từ kho');
  if (doc.status !== 'DRAFT') {
    throw E.INVALID_STATE('Chi huy duoc chung tu DRAFT; chung tu da xac nhan khong sua/xoa (BR-11)');
  }
  const r = V.str(reason, 'reason', 'Lý do hủy', { max: 2000 });
  db.prepare("UPDATE warehouse_documents SET status = 'CANCELLED', reason = ? WHERE id = ?").run(r, docId);
  audit.record(db, {
    entityType: 'warehouse_document', entityId: docId, action: 'CANCEL_DRAFT', actor,
    before: { status: 'DRAFT' }, after: { status: 'CANCELLED' }, reason: r,
  });
}

/**
 * WHS-02: xac nhan phieu nhap.
 * Tang ton dung MOT lan; xac nhan lai khong tang lan nua.
 * Nhap dau tien chuyen don IN_PROGRESS va lo IN_STORAGE.
 */
function postInbound(db, { docId, occurredAt }, actor) {
  const doc = db.prepare('SELECT * FROM warehouse_documents WHERE id = ?').get(docId);
  if (!doc) throw E.NOT_FOUND('chứng từ kho');
  if (doc.doc_type !== 'IN') throw E.INVALID_STATE('Khong phai phieu nhap');
  if (doc.status === 'POSTED') {
    // Gui lai cung phieu: tra ket qua da ghi nhan, khong tang ton
    return { alreadyPosted: true, doc };
  }
  if (doc.status !== 'DRAFT') {
    throw E.INVALID_STATE(`Chứng từ đang ${doc.status}, không thể xác nhận`);
  }

  const lot = loadLot(db, doc.lot_id);
  if (['COMPLETED', 'CANCELLED'].includes(lot.order.status)) {
    throw E.INVALID_STATE('Đơn đã hoàn tất hoặc hủy, không thể xác nhận phiếu nhập');
  }

  const at = V.actualTime(occurredAt || doc.occurred_at, 'occurred_at', 'Thời điểm nhập', nowIso());
  const now = nowIso();

  db.prepare("UPDATE warehouse_documents SET status = 'POSTED', posted_at = ?, occurred_at = ? WHERE id = ?")
    .run(now, at, docId);

  // Nhap dau tien: don IN_PROGRESS, lo IN_STORAGE
  if (lot.status === 'WAITING_RECEIPT') {
    db.prepare("UPDATE warehouse_lots SET status = 'IN_STORAGE', first_in_at = ? WHERE id = ?")
      .run(at, lot.id);
    db.prepare("UPDATE service_orders SET status = 'IN_PROGRESS', updated_at = ? WHERE id = ? AND status = 'CONFIRMED'")
      .run(now, lot.order_id);
    audit.record(db, {
      entityType: 'service_order', entityId: lot.order_id, action: 'STATUS_CHANGE', actor,
      before: { status: 'CONFIRMED' }, after: { status: 'IN_PROGRESS' },
    });
  }

  audit.record(db, {
    entityType: 'warehouse_document', entityId: docId, action: 'POST_IN', actor,
    before: { status: 'DRAFT' }, after: { status: 'POSTED', occurred_at: at },
  });
  return { alreadyPosted: false, doc };
}

// --------------------------------------------------- Phieu xuat (WHS-03)

function createOutboundDraft(db, { lotId, lines, occurredAt, counterparty, transportOrderId }, actor) {
  const lot = loadLot(db, lotId);
  if (['COMPLETED', 'CANCELLED'].includes(lot.order.status)) {
    throw E.INVALID_STATE('Không lập phiếu xuất cho đơn đã hoàn tất hoặc hủy');
  }
  const parsed = parseDocLines(db, lot, lines);

  // WHS-04: chi lien ket toi don van tai cung khach, chua CANCELLED, diem lay la kho
  if (transportOrderId) {
    assertLinkableTransport(db, lot, transportOrderId);
  }

  const now = nowIso();
  const code = nextCode(db, 'DOC_OUT', now);
  const info = db.prepare(`
    INSERT INTO warehouse_documents
      (code, doc_type, lot_id, status, counterparty, occurred_at, transport_order_id, created_by, created_at)
    VALUES (?, 'OUT', ?, 'DRAFT', ?, ?, ?, ?, ?)
  `).run(code, lotId, counterparty || null, occurredAt || null, transportOrderId || null,
    actor ? actor.id : null, now);
  const docId = Number(info.lastInsertRowid);
  insertDocLines(db, docId, parsed);

  audit.record(db, {
    entityType: 'warehouse_document', entityId: docId, action: 'CREATE_DRAFT', actor,
    after: { code, doc_type: 'OUT', lot_id: lotId, lines: parsed.length },
  });
  return docId;
}

function assertLinkableTransport(db, lot, transportOrderId) {
  const o = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(transportOrderId);
  if (!o) throw E.NOT_FOUND('đơn vận tải');
  if (o.service_type !== 'TRANSPORT') {
    throw E.VALIDATION('Chỉ liên kết tới đơn vận tải', 'transport_order_id');
  }
  if (o.customer_id !== lot.customer_id) {
    throw ruleError('WHS-04', 'Chỉ liên kết phiếu xuất tới đơn vận tải cùng khách hàng');
  }
  if (o.status === 'CANCELLED') {
    throw ruleError('WHS-04', 'Không liên kết tới đơn vận tải đã hủy');
  }
  const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(transportOrderId);
  if (trip) {
    const payload = JSON.parse(o.snapshot_json).service_payload;
    const pickup = String(payload.pickup_address || '').toLowerCase();
    if (!pickup.includes('kho')) {
      throw ruleError('WHS-04', 'Điểm lấy của đơn vận tải phải là kho');
    }
  }
  // Mot phieu xuat lien ket toi da mot don van tai (cot don le)
}

/**
 * WHS-03: xac nhan phieu xuat. Tung dong phai con du ton tai thoi diem ghi nhan.
 * Hai phieu cung xuat canh tranh: chi xac nhan nhung giao dich con du hang.
 */
function postOutbound(db, { docId, occurredAt }, actor) {
  const doc = db.prepare('SELECT * FROM warehouse_documents WHERE id = ?').get(docId);
  if (!doc) throw E.NOT_FOUND('chứng từ kho');
  if (doc.doc_type !== 'OUT') throw E.INVALID_STATE('Khong phai phieu xuat');
  if (doc.status === 'POSTED') return { alreadyPosted: true, doc };
  if (doc.status !== 'DRAFT') throw E.INVALID_STATE(`Chứng từ đang ${doc.status}, không thể xác nhận`);

  const lot = loadLot(db, doc.lot_id);
  if (['COMPLETED', 'CANCELLED'].includes(lot.order.status)) {
    throw E.INVALID_STATE('Đơn đã hoàn tất hoặc hủy, không thể xác nhận phiếu xuất');
  }

  const lines = db.prepare('SELECT * FROM warehouse_doc_lines WHERE doc_id = ?').all(docId);
  const shortages = [];
  for (const l of lines) {
    const stock = stockOfLine(db, l.lot_line_id);
    if (stock.on_hand < l.qty) {
      const ll = db.prepare('SELECT * FROM lot_lines WHERE id = ?').get(l.lot_line_id);
      shortages.push({ lot_line_id: l.lot_line_id, item: ll.item_name, want: l.qty, on_hand: stock.on_hand });
    }
  }
  if (shortages.length > 0) {
    const err = ruleError('BR-11', 'Không đủ tồn để xác nhận phiếu xuất. Phiếu vẫn ở trạng thái DRAFT');
    err.details = { shortages };
    throw err;
  }

  const at = V.actualTime(occurredAt || doc.occurred_at, 'occurred_at', 'Thời điểm xuất', nowIso());
  db.prepare("UPDATE warehouse_documents SET status = 'POSTED', posted_at = ?, occurred_at = ? WHERE id = ?")
    .run(nowIso(), at, docId);

  audit.record(db, {
    entityType: 'warehouse_document', entityId: docId, action: 'POST_OUT', actor,
    before: { status: 'DRAFT' }, after: { status: 'POSTED', occurred_at: at },
  });
  return { alreadyPosted: false, doc };
}

// ------------------------------------- Dieu chinh chung tu (WHS-05, BR-12)

/**
 * WHS-05: de nghi dieu chinh. Gioi han: chi sua sai so luong tren phieu cua
 * don con IN_PROGRESS. Khong chuyen hang giua lo/khach, doi don vi, mo lai don.
 */
function requestAdjustment(db, { sourceDocId, lines, reason }, actor) {
  const src = db.prepare('SELECT * FROM warehouse_documents WHERE id = ?').get(sourceDocId);
  if (!src) throw E.NOT_FOUND('chứng từ nguồn');
  if (src.status !== 'POSTED') {
    throw E.INVALID_STATE('Chỉ điều chỉnh chứng từ đã xác nhận (POSTED)');
  }
  if (!['IN', 'OUT'].includes(src.doc_type)) {
    throw E.INVALID_STATE('Không điều chỉnh chứng từ điều chỉnh');
  }

  const lot = loadLot(db, src.lot_id);
  if (lot.order.status !== 'IN_PROGRESS') {
    throw E.INVALID_STATE('Chi dieu chinh khi don con IN_PROGRESS');
  }

  const r = V.str(reason, 'reason', 'Lý do điều chỉnh', { max: 2000 });
  if (!Array.isArray(lines) || lines.length === 0) {
    throw E.VALIDATION('Cần ít nhất một dòng điều chỉnh', 'lines');
  }

  const srcLines = db.prepare('SELECT * FROM warehouse_doc_lines WHERE doc_id = ?').all(sourceDocId);
  const parsed = lines.map((l, i) => {
    const srcLineId = Number(l.source_line_id);
    const srcLine = srcLines.find((s) => s.id === srcLineId);
    if (!srcLine) throw E.VALIDATION(`Dòng ${i + 1}: dòng nguồn không thuộc chứng từ này`, 'lines');
    const qty = V.positiveInt(l.qty, `lines[${i}].qty`, `Số lượng điều chỉnh dòng ${i + 1}`);
    // BR-12: khong vuot so luong con duoc dieu chinh cua nguon
    const already = db.prepare(`
      SELECT COALESCE(SUM(l.qty), 0) AS q FROM warehouse_doc_lines l
      JOIN warehouse_documents d ON d.id = l.doc_id
      WHERE d.source_doc_id = ? AND l.source_line_id = ? AND d.status IN ('DRAFT','POSTED')
    `).get(sourceDocId, srcLineId).q;
    const remaining = srcLine.qty - already;
    if (qty > remaining) {
      throw ruleError('BR-12',
        `Dòng ${i + 1}: số lượng điều chỉnh ${qty} vượt phần còn được điều chỉnh của nguồn (${remaining})`);
    }
    return { lot_line_id: srcLine.lot_line_id, qty, source_line_id: srcLineId };
  });

  const now = nowIso();
  const code = nextCode(db, 'DOC_ADJ', now);
  const info = db.prepare(`
    INSERT INTO warehouse_documents
      (code, doc_type, lot_id, status, source_doc_id, reason, created_by, created_at)
    VALUES (?, 'ADJUST', ?, 'DRAFT', ?, ?, ?, ?)
  `).run(code, src.lot_id, sourceDocId, r, actor ? actor.id : null, now);
  const docId = Number(info.lastInsertRowid);

  const stmt = db.prepare(`
    INSERT INTO warehouse_doc_lines (doc_id, lot_line_id, qty, source_line_id) VALUES (?, ?, ?, ?)
  `);
  for (const l of parsed) stmt.run(docId, l.lot_line_id, l.qty, l.source_line_id);

  audit.record(db, {
    entityType: 'warehouse_document', entityId: docId, action: 'REQUEST_ADJUST', actor,
    after: { code, source_doc_id: sourceDocId, lines: parsed.length }, reason: r,
  });
  return docId;
}

/**
 * WHS-05: MGR chap nhan/tu choi. Khi chap nhan, kiem tra lai ton va phan con
 * dieu chinh duoc cua nguon theo BR-12; khong du dieu kien thi khong POSTED.
 */
function decideAdjustment(db, { docId, decision, note }, actor) {
  const doc = db.prepare('SELECT * FROM warehouse_documents WHERE id = ?').get(docId);
  if (!doc) throw E.NOT_FOUND('chứng từ điều chỉnh');
  if (doc.doc_type !== 'ADJUST') throw E.INVALID_STATE('Khong phai chung tu dieu chinh');
  if (doc.status !== 'DRAFT') {
    throw E.INVALID_STATE(`Chứng từ điều chỉnh đã được xử lý (${doc.status})`);
  }
  const d = V.oneOf(decision, ['APPROVED', 'REJECTED'], 'decision', 'Quyết định');
  const n = V.note(note, 'note', 'Ghi chu', 2000);

  if (d === 'REJECTED') {
    db.prepare("UPDATE warehouse_documents SET status = 'CANCELLED', approved_by = ?, approved_at = ?, reason = ? WHERE id = ?")
      .run(actor ? actor.id : null, nowIso(), n || doc.reason, docId);
    audit.record(db, {
      entityType: 'warehouse_document', entityId: docId, action: 'ADJUST_REJECTED', actor,
      before: { status: 'DRAFT' }, after: { status: 'CANCELLED' }, reason: n,
    });
    return;
  }

  const src = db.prepare('SELECT * FROM warehouse_documents WHERE id = ?').get(doc.source_doc_id);
  if (!src || src.status !== 'POSTED') {
    throw ruleError('BR-12', 'Chứng từ nguồn không còn ở trạng thái POSTED');
  }
  const lot = loadLot(db, doc.lot_id);
  if (lot.order.status !== 'IN_PROGRESS') {
    throw E.INVALID_STATE('Don khong con IN_PROGRESS, khong the dieu chinh');
  }

  const lines = db.prepare('SELECT * FROM warehouse_doc_lines WHERE doc_id = ?').all(docId);
  const srcLines = db.prepare('SELECT * FROM warehouse_doc_lines WHERE doc_id = ?').all(src.id);

  for (const l of lines) {
    const srcLine = srcLines.find((s) => s.id === l.source_line_id);
    if (!srcLine) throw ruleError('BR-12', 'Dòng nguồn không hợp lệ');

    // BR-12: cong don cac lan dieu chinh khong vuot luong nguon
    const already = db.prepare(`
      SELECT COALESCE(SUM(l.qty), 0) AS q FROM warehouse_doc_lines l
      JOIN warehouse_documents d ON d.id = l.doc_id
      WHERE d.source_doc_id = ? AND l.source_line_id = ? AND d.status = 'POSTED'
    `).get(src.id, l.source_line_id).q;
    if (already + l.qty > srcLine.qty) {
      throw ruleError('BR-12', `Cong don dieu chinh vuot luong nguon cho dong #${l.source_line_id}`);
    }

    // BR-12: dieu chinh giam ton phai kiem tra du ton
    if (src.doc_type === 'IN') {
      const stock = stockOfLine(db, l.lot_line_id);
      if (stock.on_hand < l.qty) {
        const err = ruleError('BR-12',
          `Khong du ton de dieu chinh giam nhap: con ${stock.on_hand}, can giam ${l.qty}`);
        err.details = { on_hand: stock.on_hand, requested: l.qty };
        throw err;
      }
    }
  }

  db.prepare(`
    UPDATE warehouse_documents SET status = 'POSTED', approved_by = ?, approved_at = ?,
      posted_at = ? WHERE id = ? AND status = 'DRAFT'
  `).run(actor ? actor.id : null, nowIso(), nowIso(), docId);

  audit.record(db, {
    entityType: 'warehouse_document', entityId: docId, action: 'ADJUST_APPROVED', actor,
    before: { status: 'DRAFT' }, after: { status: 'POSTED' }, reason: n,
  });
}

// ------------------------------------------------- Ket thuc (WHS-06)

/** WHS-06: chi lo IN_STORAGE co moi dong ton = 0 moi duoc ket thuc. */
function completeLot(db, { lotId, confirmNoMoreInbound }, actor) {
  const lot = loadLot(db, lotId);
  if (lot.status !== 'IN_STORAGE') {
    throw E.INVALID_STATE(`Chi lo IN_STORAGE moi ket thuc; lo dang ${lot.status}`);
  }
  if (!confirmNoMoreInbound) {
    throw E.VALIDATION('Cần xác nhận không còn đợt nhận hàng tiếp theo', 'confirm_no_more_inbound');
  }

  const remaining = lot.lines.filter((l) => l.on_hand !== 0);
  if (remaining.length > 0) {
    const err = ruleError('WHS-06',
      `Còn ${remaining.length} dòng còn tồn, không thể kết thúc`);
    err.details = { lines: remaining.map((l) => ({ item: l.item_name, on_hand: l.on_hand })) };
    throw err;
  }

  const drafts = db.prepare(`
    SELECT COUNT(*) AS c FROM warehouse_documents WHERE lot_id = ? AND status = 'DRAFT'
  `).get(lotId).c;
  if (drafts > 0) {
    throw ruleError('WHS-06', `Còn ${drafts} chứng từ nháp, không thể kết thúc`);
  }

  const pendingSurcharge = db.prepare(`
    SELECT COUNT(*) AS c FROM order_surcharges WHERE order_id = ? AND status = 'PENDING'
  `).get(lot.order_id).c;
  if (pendingSurcharge > 0) {
    throw ruleError('WHS-06', `Còn ${pendingSurcharge} phụ phí PENDING, không thể kết thúc`);
  }

  const now = nowIso();
  db.prepare("UPDATE warehouse_lots SET status = 'COMPLETED', completed_at = ?, completed_by = ? WHERE id = ?")
    .run(now, actor ? actor.id : null, lotId);
  db.prepare("UPDATE service_orders SET status = 'COMPLETED', updated_at = ? WHERE id = ?")
    .run(now, lot.order_id);

  audit.record(db, {
    entityType: 'warehouse_lot', entityId: lotId, action: 'COMPLETE', actor,
    before: { status: 'IN_STORAGE' }, after: { status: 'COMPLETED' },
  });
  audit.record(db, {
    entityType: 'service_order', entityId: lot.order_id, action: 'STATUS_CHANGE', actor,
    before: { status: 'IN_PROGRESS' }, after: { status: 'COMPLETED' },
  });
}

/** WHS-04: tuoi lo = so ngay lich da luu tinh toi hien tai (lo con ton). */
function lotAgeDays(lot, atIso = nowIso()) {
  if (!lot.first_in_at) return 0;
  return daysBetweenHcm(lot.first_in_at, atIso);
}

module.exports = {
  loadLot, loadLotByOrder, stockOfLine, lotStock,
  createInboundDraft, updateDraft, cancelDraft, postInbound,
  createOutboundDraft, postOutbound,
  requestAdjustment, decideAdjustment,
  completeLot, lotAgeDays, assertLinkableTransport,
};
