'use strict';
/** Kinh doanh: SAL-01..09. */

const express = require('express');
const { nowIso, fmtDate, parseLocalDate } = require('../lib/time');
const { E, ruleError } = require('../lib/errors');
const { tx } = require('../db');
const { requirePermission } = require('../middleware/auth');
const guards = require('../lib/guards');
const V = require('../lib/validate');
const text = require('../lib/text');
const sales = require('../domain/sales');
const quoteDomain = require('../domain/quote');
const orderDomain = require('../domain/order');
const audit = require('../lib/audit');
const pdf = require('../lib/pdf');

module.exports = function salesRoutes(db) {
  const router = express.Router();

  // ------------------------------------------------------- Khach hang
  router.get('/customers', requirePermission('customer.read'), (req, res) => {
    const q = String(req.query.q || '').trim();
    const status = String(req.query.status || '').trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = 8;

    const where = ['1=1'];
    const args = [];
    if (q) {
      where.push('(name LIKE ? OR name_norm LIKE ? OR code LIKE ? OR phone LIKE ?)');
      args.push(`%${q}%`, `%${text.key(q)}%`, `%${q}%`, `%${q}%`);
    }
    if (status) { where.push('status = ?'); args.push(status); }

    const total = db.prepare(`SELECT COUNT(*) AS c FROM customers WHERE ${where.join(' AND ')}`).get(...args).c;
    const rows = db.prepare(`
      SELECT * FROM customers WHERE ${where.join(' AND ')}
      ORDER BY id DESC LIMIT ? OFFSET ?
    `).all(...args, perPage, (page - 1) * perPage);

    res.render('sales/customers', {
      title: 'Khách hàng', rows, q, status,
      page, perPage, total, pages: Math.max(1, Math.ceil(total / perPage)), query: req.query,
    });
  });

  router.get('/customers/new', requirePermission('customer.write'), (req, res) => {
    res.render('sales/customer-form', { title: 'Thêm khách hàng', customer: null, dupes: [], values: {} });
  });

  router.post('/customers', requirePermission('customer.write'), (req, res, next) => {
    try {
      const dupes = sales.findDuplicateCandidates(db, { phone: req.body.phone, email: req.body.email });
      // SAL-01: canh bao va cho chon ho so hoac xac nhan tao rieng voi ly do
      if (dupes.length > 0 && !req.body.duplicate_ack) {
        return res.status(409).render('sales/customer-form', {
          title: 'Thêm khách hàng', customer: null, dupes, values: req.body,
          error: 'Điện thoại/email trùng hồ sơ có sẵn. Chọn hồ sơ bên dưới hoặc xác nhận tạo riêng.',
        });
      }
      if (dupes.length > 0 && req.body.duplicate_ack === 'create' && !String(req.body.duplicate_reason || '').trim()) {
        return res.status(400).render('sales/customer-form', {
          title: 'Thêm khách hàng', customer: null, dupes, values: req.body,
          error: 'Phải nhập lý do khi tạo hồ sơ riêng trùng thông tin liên hệ.',
        });
      }

      const id = tx(db, () => {
        const newId = sales.createCustomer(db, req.body, req.user);
        if (dupes.length > 0) {
          audit.record(db, {
            entityType: 'customer', entityId: newId, action: 'CREATE_DUPLICATE_ACK', actor: req.user,
            after: { duplicate_of: dupes.map((d) => d.code) },
            reason: req.body.duplicate_reason,
          });
        }
        return newId;
      });
      req.flash('success', 'Đã tạo khách hàng');
      return res.redirect(`/app/sales/customers/${id}`);
    } catch (err) {
      if (err.code === 'VALIDATION' || err.status === 400) {
        return res.status(400).render('sales/customer-form', {
          title: 'Thêm khách hàng', customer: null, dupes: [], values: req.body, error: err.message,
        });
      }
      return next(err);
    }
  });

  router.get('/customers/:id', requirePermission('customer.read'), (req, res, next) => {
    try {
      const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id);
      if (!c) throw E.NOT_FOUND('khách hàng');
      const requests = db.prepare('SELECT * FROM service_requests WHERE customer_id = ? ORDER BY id DESC').all(c.id);
      const orders = db.prepare('SELECT * FROM service_orders WHERE customer_id = ? ORDER BY id DESC').all(c.id);
      res.render('sales/customer-detail', { title: c.name, customer: c, requests, orders });
    } catch (err) { next(err); }
  });

  router.get('/customers/:id/edit', requirePermission('customer.write'), (req, res, next) => {
    try {
      const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id);
      if (!c) throw E.NOT_FOUND('khách hàng');
      res.render('sales/customer-form', {
        title: 'Sửa khách hàng',
        customer: c,
        duplicates: [],
        values: c,
        fieldErrors: {},
      });
    } catch (err) { next(err); }
  });

  router.post('/customers/:id', requirePermission('customer.write'), (req, res, next) => {
    try {
      tx(db, () => sales.updateCustomer(db, Number(req.params.id), req.body, req.user));
      req.flash('success', 'Đã cập nhật khách hàng');
      res.redirect(`/app/sales/customers/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/customers/:id/deactivate', requirePermission('customer.write'), (req, res, next) => {
    try {
      tx(db, () => sales.deactivateCustomer(db, Number(req.params.id), req.user));
      req.flash('success', 'Đã ngừng hoạt động hồ sơ khách hàng (lịch sử vẫn giữ nguyên)');
      res.redirect(`/app/sales/customers/${req.params.id}`);
    } catch (err) { next(err); }
  });

  // ---------------------------------------------------------- Yeu cau
  router.get('/requests', requirePermission('request.read'), (req, res) => {
    const q = String(req.query.q || '').trim();
    const status = String(req.query.status || '').trim();
    const service = String(req.query.service || '').trim();
    const unassigned = req.query.unassigned === '1';
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = 8;

    const where = ['1=1'];
    const args = [];
    if (q) {
      where.push('(code LIKE ? OR customer_name LIKE ? OR phone LIKE ?)');
      args.push(`%${q}%`, `%${text.key(q)}%`, `%${q}%`);
    }
    if (status) { where.push('status = ?'); args.push(status); }
    if (service) { where.push('service_type = ?'); args.push(service); }
    if (unassigned) where.push('assigned_to IS NULL');

    const total = db.prepare(`SELECT COUNT(*) AS c FROM service_requests WHERE ${where.join(' AND ')}`).get(...args).c;
    const rows = db.prepare(`
      SELECT r.*, u.display_name AS owner_name
      FROM service_requests r LEFT JOIN users u ON u.id = r.assigned_to
      WHERE ${where.join(' AND ')}
      ORDER BY r.id DESC LIMIT ? OFFSET ?
    `).all(...args, perPage, (page - 1) * perPage);

    res.render('sales/requests', {
      title: 'Yeu cau dich vu', rows, q, status, service, unassigned,
      page, perPage, total, pages: Math.max(1, Math.ceil(total / perPage)), query: req.query,
    });
  });

  router.get('/requests/new', requirePermission('request.write'), (req, res) => {
    const serviceType = String(req.query.service_type || '').toUpperCase();
    const values = serviceType ? { service_type: serviceType } : {};
    res.render('sales/request-new', { title: 'Nhập yêu cầu nội bộ', values, error: null });
  });

  router.post('/requests', requirePermission('request.write'), (req, res, next) => {
    try {
      const payload = buildInternalPayload(req.body);
      const id = tx(db, () => sales.createRequest(db, {
        service_type: req.body.service_type,
        source: 'INTERNAL',
        customer_name: req.body.customer_name,
        contact_name: req.body.contact_name,
        phone: req.body.phone,
        email: req.body.email,
        note: req.body.note,
        payload,
      }, req.user));
      if (req.body.ai_run_id) {
        try {
          const decision = ['ACCEPTED', 'EDITED', 'REJECTED'].includes(String(req.body.ai_decision || '').toUpperCase())
            ? String(req.body.ai_decision).toUpperCase()
            : 'ACCEPTED';
          require('../ai/gateway').recordFeedback(db, {
            runId: Number(req.body.ai_run_id),
            decision,
            note: `Applied to request #${id}`,
            actor: req.user,
          });
        } catch { /* khong chan tao yeu cau neu feedback loi */ }
      }
      req.flash('success', 'Đã tạo yêu cầu nội bộ');
      res.redirect(`/app/sales/requests/${id}`);
    } catch (err) {
      if (err.status === 400 || err.code === 'VALIDATION') {
        return res.status(400).render('sales/request-new', {
          title: 'Nhập yêu cầu nội bộ', values: req.body, error: err.message,
        });
      }
      return next(err);
    }
  });

  router.get('/requests/:id', requirePermission('request.read'), (req, res, next) => {
    try {
      const r = db.prepare(`
        SELECT r.*, u.display_name AS owner_name FROM service_requests r
        LEFT JOIN users u ON u.id = r.assigned_to WHERE r.id = ?
      `).get(req.params.id);
      if (!r) throw E.NOT_FOUND('yeu cau');
      const events = db.prepare(`
        SELECT e.*, u.display_name AS actor_name FROM request_events e
        LEFT JOIN users u ON u.id = e.actor_id WHERE e.request_id = ? ORDER BY e.id
      `).all(r.id);
      const quotes = quoteDomain.quotesOfRequest(db, r.id);
      const order = db.prepare(`
        SELECT o.* FROM service_orders o JOIN quotes q ON q.id = o.quote_id WHERE q.request_id = ?
      `).get(r.id);
      const customers = db.prepare("SELECT * FROM customers WHERE status = 'ACTIVE' ORDER BY name").all();
      const salUsers = db.prepare(`
        SELECT u.* FROM users u JOIN user_roles r ON r.user_id = u.id
        WHERE r.role_code = 'SAL' AND u.status = 'ACTIVE' ORDER BY u.display_name
      `).all();
      res.render('sales/request-detail', {
        title: `Yêu cầu ${r.code}`, request: r, events, quotes, order, customers, salUsers,
      });
    } catch (err) { next(err); }
  });

  router.post('/requests/:id/link-customer', requirePermission('request.write'), (req, res, next) => {
    try {
      tx(db, () => sales.linkCustomer(db, Number(req.params.id), Number(req.body.customer_id), req.user));
      req.flash('success', 'Đã gán khách hàng');
      res.redirect(`/app/sales/requests/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/requests/:id/assign', requirePermission('request.assign'), (req, res, next) => {
    try {
      tx(db, () => sales.assignOwner(db, Number(req.params.id), Number(req.body.assigned_to), req.user));
      req.flash('success', 'Đã phân công người phụ trách');
      res.redirect(`/app/sales/requests/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/requests/:id/events', requirePermission('request.write'), (req, res, next) => {
    try {
      tx(db, () => sales.addRequestEvent(db, Number(req.params.id), req.body.kind, req.body.note, req.user));
      req.flash('success', 'Đã ghi nhận trao đổi');
      res.redirect(`/app/sales/requests/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/requests/:id/status', requirePermission('request.write'), (req, res, next) => {
    try {
      tx(db, () => sales.changeRequestStatus(db, Number(req.params.id), req.body.status, req.user, req.body.reason));
      req.flash('success', 'Đã chuyển trạng thái yêu cầu');
      res.redirect(`/app/sales/requests/${req.params.id}`);
    } catch (err) { next(err); }
  });

  // SAL-02: thu hoi/cap lai token tra cuu (NFR-03)
  router.post('/requests/:id/reissue-token', requirePermission('request.reissue_token'), (req, res, next) => {
    try {
      const verification = V.str(req.body.verification, 'verification', 'Cách xác minh', { max: 2000 });
      const reason = V.str(req.body.reason, 'reason', 'Ly do', { max: 2000 });
      const { generateToken } = require('./public');
      const { raw, hash } = generateToken();

      tx(db, () => {
        const r = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(req.params.id);
        if (!r) throw E.NOT_FOUND('yeu cau');
        db.prepare(`
          UPDATE service_requests SET lookup_token_hash = ?, token_issued_at = ?, token_revoked_at = NULL
          WHERE id = ?
        `).run(hash, nowIso(), r.id);
        audit.record(db, {
          entityType: 'service_request', entityId: r.id, action: 'REISSUE_TOKEN', actor: req.user,
          reason: `${reason} | Xac minh: ${verification}`,
        });
      });

      const r = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(req.params.id);
      res.render('sales/token-reissued', { title: 'Cấp lại mã tra cứu', request: r, token: raw });
    } catch (err) { next(err); }
  });

  // --------------------------------------------------------- Bao gia
  router.get('/requests/:id/quotes/new', requirePermission('quote.write'), (req, res, next) => {
    try {
      const r = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(req.params.id);
      if (!r) throw E.NOT_FOUND('yeu cau');
      res.render('sales/quote-form', {
        title: 'Lập báo giá', request: r, quote: null,
        lines: [{ description: '', qty: '1', unit_price: '' }],
        validUntil: '', terms: '', error: null,
      });
    } catch (err) { next(err); }
  });

  router.post('/requests/:id/quotes', requirePermission('quote.write'), (req, res, next) => {
    try {
      const lines = parseQuoteLines(req.body);
      const id = tx(db, () => quoteDomain.createDraft(db, {
        requestId: Number(req.params.id),
        validUntilDate: req.body.valid_until,
        terms: req.body.terms,
        lines,
      }, req.user));
      req.flash('success', 'Đã tạo bản nháp báo giá');
      res.redirect(`/app/sales/quotes/${id}`);
    } catch (err) {
      if (err.status === 400 || err.status === 422) {
        const r = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(req.params.id);
        return res.status(err.status).render('sales/quote-form', {
          title: 'Lập báo giá', request: r, quote: null,
          lines: parseQuoteLinesRaw(req.body),
          validUntil: req.body.valid_until || '', terms: req.body.terms || '',
          error: err.message,
        });
      }
      return next(err);
    }
  });

  router.get('/quotes/:id', requirePermission('quote.read'), (req, res, next) => {
    try {
      const q = quoteDomain.loadQuote(db, Number(req.params.id));
      const r = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(q.request_id);
      const order = db.prepare('SELECT * FROM service_orders WHERE quote_id = ?').get(q.id);

      // Support format=pdf query parameter or normal HTML render
      if (req.query.format === 'pdf') {
        const customer = (r && r.customer_id) ? db.prepare('SELECT * FROM customers WHERE id = ?').get(r.customer_id) : null;
        const pdfBuffer = pdf.generateQuotePdf({ quote: q, customer, lines: q.lines || [] });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${q.code || 'Bao_gia'}.pdf"`);
        return res.send(pdfBuffer);
      }

      res.render('sales/quote-detail', { title: `Báo giá ${q.code}`, quote: q, request: r, order });
    } catch (err) { next(err); }
  });

  router.get('/quotes/:id/pdf', requirePermission('quote.read'), (req, res, next) => {
    try {
      const q = quoteDomain.loadQuote(db, Number(req.params.id));
      const r = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(q.request_id);
      const customer = (r && r.customer_id) ? db.prepare('SELECT * FROM customers WHERE id = ?').get(r.customer_id) : null;
      const pdfBuffer = pdf.generateQuotePdf({ quote: q, customer, lines: q.lines || [] });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${q.code || 'Bao_gia'}.pdf"`);
      return res.send(pdfBuffer);
    } catch (err) { next(err); }
  });

  router.get('/quotes/:id/print', requirePermission('quote.read'), (req, res, next) => {
    try {
      const q = quoteDomain.loadQuote(db, Number(req.params.id));
      const r = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(q.request_id);
      const customer = (r && r.customer_id) ? db.prepare('SELECT * FROM customers WHERE id = ?').get(r.customer_id) : null;
      res.render('sales/quote-print', { title: `In báo giá ${q.code}`, quote: q, request: r, customer });
    } catch (err) { next(err); }
  });

  router.get('/quotes/:id/edit', requirePermission('quote.write'), (req, res, next) => {
    try {
      const q = quoteDomain.loadQuote(db, Number(req.params.id));
      if (q.status !== 'DRAFT') {
        req.flash('error', 'Chỉ báo giá DRAFT được sửa');
        return res.redirect(`/app/sales/quotes/${q.id}`);
      }
      const r = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(q.request_id);
      res.render('sales/quote-form', {
        title: `Sửa báo giá ${q.code}`, request: r, quote: q,
        lines: q.lines.map((l) => ({
          description: l.description,
          qty: String(l.qty_milli / 1000),
          unit_price: String(l.unit_price),
        })),
        validUntil: fmtDate(q.valid_until), terms: q.terms || '', error: null,
      });
    } catch (err) { next(err); }
  });

  router.post('/quotes/:id', requirePermission('quote.write'), (req, res, next) => {
    try {
      tx(db, () => quoteDomain.updateDraft(db, Number(req.params.id), {
        validUntilDate: req.body.valid_until,
        terms: req.body.terms,
        lines: parseQuoteLines(req.body),
      }, req.user));
      req.flash('success', 'Đã cập nhật báo giá');
      res.redirect(`/app/sales/quotes/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/quotes/:id/send', requirePermission('quote.send'), (req, res, next) => {
    try {
      tx(db, () => quoteDomain.sendQuote(db, Number(req.params.id), req.user));
      req.flash('success', 'Đã phát hành báo giá');
      res.redirect(`/app/sales/quotes/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/quotes/:id/reject', requirePermission('quote.write'), (req, res, next) => {
    try {
      tx(db, () => quoteDomain.rejectQuote(db, Number(req.params.id), req.body.reason, req.user));
      req.flash('success', 'Đã ghi nhận từ chối');
      res.redirect(`/app/sales/quotes/${req.params.id}`);
    } catch (err) { next(err); }
  });

  // SAL-06: xac nhan va tao don (BR-05 nguyen tu)
  router.post('/quotes/:id/accept', requirePermission('quote.accept'), (req, res, next) => {
    try {
      function safeIso(val, fieldName, label) {
        if (!val || !String(val).trim()) return null;
        const d = new Date(val);
        if (isNaN(d.getTime())) {
          throw E.VALIDATION(`${label} không hợp lệ`, fieldName);
        }
        return d.toISOString();
      }

      const committedStart = safeIso(req.body.committed_start, 'committed_start', 'Thời gian cam kết bắt đầu');
      const committedEnd = safeIso(req.body.committed_end, 'committed_end', 'Thời gian cam kết kết thúc');

      const result = tx(db, () => orderDomain.acceptQuoteAndCreateOrder(db, {
        quoteId: Number(req.params.id),
        evidence: req.body.evidence,
        dueDate: req.body.due_date,
        committedStart,
        committedEnd,
      }, req.user));
      req.flash('success', result.created ? 'Da tao don dich vu' : 'Đơn đã tồn tại cho báo giá này');
      res.redirect(`/app/sales/orders/${result.order.id}`);
    } catch (err) { next(err); }
  });

  // ------------------------------------------------------------ Don
  router.get('/orders', requirePermission('order.read'), (req, res) => {
    const q = String(req.query.q || '').trim();
    const status = String(req.query.status || '').trim();
    const service = String(req.query.service || '').trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = 8;

    const where = ['1=1'];
    const args = [];
    if (q) { where.push('(o.code LIKE ? OR c.name LIKE ? OR c.name_norm LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${text.key(q)}%`); }
    if (status) { where.push('o.status = ?'); args.push(status); }
    if (service) { where.push('o.service_type = ?'); args.push(service); }

    const total = db.prepare(`
      SELECT COUNT(*) AS c FROM service_orders o JOIN customers c ON c.id = o.customer_id
      WHERE ${where.join(' AND ')}
    `).get(...args).c;
    const rows = db.prepare(`
      SELECT o.*, c.name AS customer_name FROM service_orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE ${where.join(' AND ')} ORDER BY o.id DESC LIMIT ? OFFSET ?
    `).all(...args, perPage, (page - 1) * perPage).map((o) => ({
      ...o, receivable: orderDomain.receivable(db, o.id),
    }));

    res.render('sales/orders', {
      title: 'Đơn dịch vụ', rows, q, status, service,
      page, perPage, total, pages: Math.max(1, Math.ceil(total / perPage)), query: req.query,
    });
  });

  router.get('/orders/:id', requirePermission('order.read'), (req, res, next) => {
    try {
      const o = orderDomain.loadOrder(db, Number(req.params.id));
      const rec = orderDomain.receivable(db, o.id);
      const trip = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(o.id);
      const rent = db.prepare('SELECT * FROM rental_records WHERE order_id = ?').get(o.id);
      const lot = db.prepare('SELECT * FROM warehouse_lots WHERE order_id = ?').get(o.id);
      const payments = db.prepare(`
        SELECT p.*, u.display_name AS created_by_name FROM payments p
        LEFT JOIN users u ON u.id = p.created_by WHERE p.order_id = ? ORDER BY p.id
      `).all(o.id);
      const history = audit.list(db, { entityType: 'service_order', entityId: o.id, limit: 100 });
      res.render('sales/order-detail', {
        title: `Đơn ${o.code}`, order: o, receivable: rec, trip, rent, lot, payments, history,
      });
    } catch (err) { next(err); }
  });

  // SAL-08: de nghi phu phi
  router.post('/orders/:id/surcharges', requirePermission('surcharge.request'), (req, res, next) => {
    try {
      tx(db, () => orderDomain.requestSurcharge(db, {
        orderId: Number(req.params.id),
        amount: req.body.amount,
        reason: req.body.reason,
        evidence: req.body.evidence,
      }, req.user));
      req.flash('success', 'Đã gửi đề nghị phụ phí');
      res.redirect(`/app/sales/orders/${req.params.id}`);
    } catch (err) { next(err); }
  });

  // SAL-09: de nghi huy
  router.post('/orders/:id/cancel-request', requirePermission('order.cancel_request'), (req, res, next) => {
    try {
      tx(db, () => {
        const o = orderDomain.assertCancellable(db, Number(req.params.id));
        audit.record(db, {
          entityType: 'service_order', entityId: o.id, action: 'CANCEL_REQUESTED', actor: req.user,
          reason: V.str(req.body.reason, 'reason', 'Lý do hủy', { max: 2000 }),
        });
      });
      req.flash('success', 'Đã gửi đề nghị hủy đơn đến quản lý');
      res.redirect(`/app/sales/orders/${req.params.id}`);
    } catch (err) { next(err); }
  });

  return router;
};

function buildInternalPayload(body) {
  const serviceType = String(body.service_type || '').toUpperCase();
  if (serviceType === 'TRANSPORT') {
    return {
      pickup_address: body.pickup_address,
      delivery_address: body.delivery_address,
      cargo_desc: body.cargo_desc,
      weight_kg: body.weight_kg,
      pickup_at: body.pickup_at ? new Date(body.pickup_at).toISOString() : '',
      volume_note: body.volume_note,
      storage_note: body.storage_note,
    };
  }
  if (serviceType === 'RENTAL') {
    return {
      vehicle_type: body.vehicle_type,
      capacity_kg: body.capacity_kg,
      start_at: body.start_at ? new Date(body.start_at).toISOString() : '',
      end_at: body.end_at ? new Date(body.end_at).toISOString() : '',
      purpose: body.purpose,
    };
  }
  const items = [];
  const names = [].concat(body.item_name || []);
  const units = [].concat(body.item_unit || []);
  const qtys = [].concat(body.item_qty || []);
  for (let i = 0; i < names.length; i += 1) {
    if (String(names[i] || '').trim() === '') continue;
    items.push({ item_name: names[i], unit: units[i], qty: qtys[i] });
  }
  return {
    cargo_desc: body.cargo_desc,
    items,
    expected_in_at: body.expected_in_at ? new Date(body.expected_in_at).toISOString() : '',
    expected_out_at: body.expected_out_at || '',
    weight_kg: body.weight_kg || null,
  };
}

/** Doc dong bao gia tu form: qty la so thap phan -> milli. */
function parseQuoteLines(body) {
  const descs = [].concat(body.line_description || []);
  const qtys = [].concat(body.line_qty || []);
  const prices = [].concat(body.line_unit_price || []);
  const out = [];
  for (let i = 0; i < descs.length; i += 1) {
    if (String(descs[i] || '').trim() === '') continue;
    const qtyNum = Number(String(qtys[i] || '').replace(',', '.'));
    // P1-8: parseVndInput tra null cho chuoi rac; neu de nguyen thi
    // nonNegativeInt(null) = Number('') = 0 => don gia am tham thanh 0.
    const unitPrice = require('../lib/money').parseVndInput(prices[i]);
    if (unitPrice === null) {
      throw E.VALIDATION(`Don gia dong ${i + 1} khong hop le`, 'line_unit_price');
    }
    out.push({
      description: descs[i],
      qty_milli: Number.isFinite(qtyNum) ? Math.round(qtyNum * 1000) : 0,
      unit_price: unitPrice,
    });
  }
  return out;
}

function parseQuoteLinesRaw(body) {
  const descs = [].concat(body.line_description || []);
  const qtys = [].concat(body.line_qty || []);
  const prices = [].concat(body.line_unit_price || []);
  const out = [];
  for (let i = 0; i < descs.length; i += 1) {
    out.push({ description: descs[i] || '', qty: qtys[i] || '', unit_price: prices[i] || '' });
  }
  return out.length ? out : [{ description: '', qty: '1', unit_price: '' }];
}
