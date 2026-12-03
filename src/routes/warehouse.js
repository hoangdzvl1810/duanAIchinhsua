'use strict';
/** Kho: WHS-01..06. */

const express = require('express');
const { E } = require('../lib/errors');
const { tx } = require('../db');
const { requirePermission } = require('../middleware/auth');
const warehouse = require('../domain/warehouse');
const orderDomain = require('../domain/order');

module.exports = function warehouseRoutes(db) {
  const router = express.Router();

  router.get('/lots', requirePermission('lot.read'), (req, res) => {
    const status = String(req.query.status || '').trim();
    const q = String(req.query.q || '').trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = 8;
    const where = ['1=1'];
    const args = [];
    if (status) { where.push('l.status = ?'); args.push(status); }
    if (q) { where.push('(l.code LIKE ? OR c.name LIKE ?)'); args.push(`%${q}%`, `%${q}%`); }

    const total = db.prepare(`
      SELECT COUNT(*) AS c
      FROM warehouse_lots l
      JOIN service_orders o ON o.id = l.order_id
      JOIN customers c ON c.id = l.customer_id
      WHERE ${where.join(' AND ')}
    `).get(...args).c;

    const lots = db.prepare(`
      SELECT l.*, o.code AS order_code, c.name AS customer_name
      FROM warehouse_lots l
      JOIN service_orders o ON o.id = l.order_id
      JOIN customers c ON c.id = l.customer_id
      WHERE ${where.join(' AND ')} ORDER BY l.id DESC LIMIT ? OFFSET ?
    `).all(...args, perPage, (page - 1) * perPage).map((l) => {
      const stock = warehouse.lotStock(db, l.id);
      return { ...l, total_on_hand: stock.total_on_hand, age_days: warehouse.lotAgeDays(l) };
    });

    res.render('warehouse/lots', {
      title: 'Lô hàng', lots, status, q,
      page, perPage, total, pages: Math.max(1, Math.ceil(total / perPage)), query: req.query,
    });
  });

  router.get('/lots/:id', requirePermission('lot.read'), (req, res, next) => {
    try {
      const lot = warehouse.loadLot(db, Number(req.params.id));
      const docs = db.prepare(`
        SELECT d.*, u.display_name AS created_by_name, a.display_name AS approved_by_name
        FROM warehouse_documents d
        LEFT JOIN users u ON u.id = d.created_by
        LEFT JOIN users a ON a.id = d.approved_by
        WHERE d.lot_id = ? ORDER BY d.id
      `).all(lot.id);
      const docLines = {};
      for (const d of docs) {
        docLines[d.id] = db.prepare(`
          SELECT dl.*, ll.item_name, ll.unit FROM warehouse_doc_lines dl
          JOIN lot_lines ll ON ll.id = dl.lot_line_id WHERE dl.doc_id = ?
        `).all(d.id);
      }
      // Don van tai cung khach de lien ket phieu xuat
      const transportOrders = db.prepare(`
        SELECT o.* FROM service_orders o
        WHERE o.service_type = 'TRANSPORT' AND o.customer_id = ? AND o.status <> 'CANCELLED'
        ORDER BY o.id DESC
      `).all(lot.customer_id);

      res.render('warehouse/lot-detail', {
        title: `Lô ${lot.code}`, lot, docs, docLines, transportOrders,
        ageDays: warehouse.lotAgeDays(lot),
      });
    } catch (err) { next(err); }
  });

  router.post('/lots/:id/inbound', requirePermission('whdoc.write'), (req, res, next) => {
    try {
      const lines = parseLines(req.body);
      const id = tx(db, () => warehouse.createInboundDraft(db, {
        lotId: Number(req.params.id),
        lines,
        occurredAt: req.body.occurred_at ? new Date(req.body.occurred_at).toISOString() : null,
        counterparty: req.body.counterparty,
      }, req.user));
      req.flash('success', 'Đã lập phiếu nhập (DRAFT)');
      res.redirect(`/app/warehouse/docs/${id}`);
    } catch (err) { next(err); }
  });

  router.post('/lots/:id/outbound', requirePermission('whdoc.write'), (req, res, next) => {
    try {
      const lines = parseLines(req.body);
      const id = tx(db, () => warehouse.createOutboundDraft(db, {
        lotId: Number(req.params.id),
        lines,
        occurredAt: req.body.occurred_at ? new Date(req.body.occurred_at).toISOString() : null,
        counterparty: req.body.counterparty,
        transportOrderId: req.body.transport_order_id ? Number(req.body.transport_order_id) : null,
      }, req.user));
      req.flash('success', 'Đã lập phiếu xuất (DRAFT)');
      res.redirect(`/app/warehouse/docs/${id}`);
    } catch (err) { next(err); }
  });

  router.get('/docs/:id', requirePermission('whdoc.read'), (req, res, next) => {
    try {
      const doc = db.prepare('SELECT * FROM warehouse_documents WHERE id = ?').get(req.params.id);
      if (!doc) throw E.NOT_FOUND('chứng từ kho');
      const lot = warehouse.loadLot(db, doc.lot_id);
      const lines = db.prepare(`
        SELECT dl.*, ll.item_name, ll.unit, ll.expected_qty,
               (SELECT COALESCE(SUM(x.qty),0) FROM warehouse_doc_lines x
                JOIN warehouse_documents xd ON xd.id = x.doc_id
                WHERE xd.source_doc_id = ? AND x.source_line_id = dl.id AND xd.status IN ('DRAFT','POSTED')) AS adjusted_qty
        FROM warehouse_doc_lines dl
        JOIN lot_lines ll ON ll.id = dl.lot_line_id WHERE dl.doc_id = ?
      `).all(doc.id, doc.id);
      const source = doc.source_doc_id
        ? db.prepare('SELECT * FROM warehouse_documents WHERE id = ?').get(doc.source_doc_id)
        : null;
      res.render('warehouse/doc-detail', { title: `Chứng từ ${doc.code}`, doc, lot, lines, source });
    } catch (err) { next(err); }
  });

  router.post('/docs/:id/update', requirePermission('whdoc.write'), (req, res, next) => {
    try {
      tx(db, () => warehouse.updateDraft(db, {
        docId: Number(req.params.id),
        lines: parseLines(req.body),
        counterparty: req.body.counterparty,
        occurredAt: req.body.occurred_at ? new Date(req.body.occurred_at).toISOString() : null,
      }, req.user));
      req.flash('success', 'Đã cập nhật phiếu');
      res.redirect(`/app/warehouse/docs/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/docs/:id/cancel', requirePermission('whdoc.write'), (req, res, next) => {
    try {
      tx(db, () => warehouse.cancelDraft(db, {
        docId: Number(req.params.id), reason: req.body.reason,
      }, req.user));
      req.flash('success', 'Đã hủy phiếu nhập');
      res.redirect(`/app/warehouse/docs/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/docs/:id/post', requirePermission('whdoc.post'), (req, res, next) => {
    try {
      const doc = db.prepare('SELECT * FROM warehouse_documents WHERE id = ?').get(req.params.id);
      if (!doc) throw E.NOT_FOUND('chứng từ kho');
      const occurredAt = req.body.occurred_at ? new Date(req.body.occurred_at).toISOString() : null;

      const result = tx(db, () => (doc.doc_type === 'IN'
        ? warehouse.postInbound(db, { docId: doc.id, occurredAt }, req.user)
        : warehouse.postOutbound(db, { docId: doc.id, occurredAt }, req.user)));

      req.flash('success', result.alreadyPosted
        ? 'Phiếu này đã được xác nhận trước đó, không tăng/giảm tồn lần nữa'
        : 'Đã xác nhận phiếu');
      res.redirect(`/app/warehouse/docs/${req.params.id}`);
    } catch (err) {
      if (err.details && err.details.shortages) {
        req.flash('error', err.message);
        return res.redirect(`/app/warehouse/docs/${req.params.id}`);
      }
      return next(err);
    }
  });

  // WHS-05: de nghi dieu chinh
  router.post('/docs/:id/adjust', requirePermission('whdoc.adjust_request'), (req, res, next) => {
    try {
      const lines = [];
      const srcLineIds = [].concat(req.body.source_line_id || []);
      const qtys = [].concat(req.body.qty || []);
      for (let i = 0; i < srcLineIds.length; i += 1) {
        if (!srcLineIds[i]) continue;
        lines.push({ source_line_id: srcLineIds[i], qty: qtys[i] });
      }
      const id = tx(db, () => warehouse.requestAdjustment(db, {
        sourceDocId: Number(req.params.id), lines, reason: req.body.reason,
      }, req.user));
      req.flash('success', 'Đã gửi đề nghị điều chỉnh, chờ quản lý duyệt');
      res.redirect(`/app/warehouse/docs/${id}`);
    } catch (err) { next(err); }
  });

  // WHS-05: MGR duyet
  router.post('/docs/:id/adjust-decision', requirePermission('whdoc.adjust_approve'), (req, res, next) => {
    try {
      tx(db, () => warehouse.decideAdjustment(db, {
        docId: Number(req.params.id),
        decision: req.body.decision,
        note: req.body.note,
      }, req.user));
      req.flash('success', 'Đã xử lý đề nghị điều chỉnh');
      res.redirect(`/app/warehouse/docs/${req.params.id}`);
    } catch (err) { next(err); }
  });

  // WHS-06: ket thuc
  router.post('/lots/:id/complete', requirePermission('lot.complete'), (req, res, next) => {
    try {
      tx(db, () => warehouse.completeLot(db, {
        lotId: Number(req.params.id),
        confirmNoMoreInbound: req.body.confirm_no_more_inbound === '1',
      }, req.user));
      req.flash('success', 'Đã kết thúc dịch vụ kho');
      res.redirect(`/app/warehouse/lots/${req.params.id}`);
    } catch (err) { next(err); }
  });

  return router;
};

function parseLines(body) {
  const lotLineIds = [].concat(body.lot_line_id || []);
  const qtys = [].concat(body.qty || []);
  const notes = [].concat(body.line_note || []);
  const out = [];
  for (let i = 0; i < lotLineIds.length; i += 1) {
    if (!lotLineIds[i]) continue;
    out.push({ lot_line_id: lotLineIds[i], qty: qtys[i], note: notes[i] });
  }
  return out;
}
