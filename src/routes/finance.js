'use strict';
/** Thanh toan: PAY-01..04. */

const express = require('express');
const { parseInput } = require('../lib/time');
const { E } = require('../lib/errors');
const { tx } = require('../db');
const { requirePermission } = require('../middleware/auth');
const guards = require('../lib/guards');
const payment = require('../domain/payment');
const orderDomain = require('../domain/order');

module.exports = function financeRoutes(db) {
  const router = express.Router();

  router.get('/', requirePermission('receivable.read'), (req, res) => {
    const filters = {
      customerId: req.query.customer_id ? Number(req.query.customer_id) : null,
      serviceType: req.query.service || null,
      paymentStatus: req.query.payment_status || null,
      overdue: req.query.overdue === '1',
      code: req.query.code || null,
    };
    const allRows = payment.listReceivables(db, filters);
    const summary = payment.summarize(allRows);
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = 8;
    const total = allRows.length;
    const rows = allRows.slice((page - 1) * perPage, page * perPage);
    const customers = db.prepare('SELECT * FROM customers ORDER BY name').all();
    res.render('finance/receivables', {
      title: 'Công nợ', rows, summary, filters, customers,
      page, perPage, total, pages: Math.max(1, Math.ceil(total / perPage)), query: req.query,
    });
  });

  router.get('/orders/:id', requirePermission('payment.read'), (req, res, next) => {
    try {
      const o = orderDomain.loadOrder(db, Number(req.params.id));
      const rec = orderDomain.receivable(db, o.id);
      const history = payment.paymentHistory(db, o.id);
      res.render('finance/order-payments', { title: `Thanh toán ${o.code}`, order: o, receivable: rec, history });
    } catch (err) { next(err); }
  });

  router.post('/orders/:id/payments', requirePermission('payment.write'), (req, res, next) => {
    try {
      const orderId = Number(req.params.id);
      const submitKey = req.body.submit_key || null;

      const result = tx(db, () => {
        return guards.once(db, `PAYMENT_${orderId}`, submitKey, () => {
          return payment.recordPayment(db, {
            orderId,
            amount: req.body.amount,
            occurredAt: parseInput(req.body.occurred_at),
            method: req.body.method,
            reference: req.body.reference,
            note: req.body.note,
          }, req.user);
        });
      });

      if (result && result.replayed) {
        req.flash('info', 'Yêu cầu thanh toán đã được xử lý trước đó (idempotent)');
      } else {
        req.flash('success', 'Đã ghi nhận khoản thu');
      }
      res.redirect(`/app/finance/orders/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/payments/:id/reverse', requirePermission('payment.reverse'), (req, res, next) => {
    try {
      const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id);
      if (!p) throw E.NOT_FOUND('khoản thu');
      tx(db, () => payment.reversePayment(db, {
        paymentId: Number(req.params.id), reason: req.body.reason,
      }, req.user));
      req.flash('success', 'Đã tạo giao dịch đảo');
      res.redirect(`/app/finance/orders/${p.order_id}`);
    } catch (err) { next(err); }
  });

  // PAY-04: cap nhat ngay den han
  router.post('/orders/:id/due-date', requirePermission('due_date.update'), (req, res, next) => {
    try {
      tx(db, () => orderDomain.updateDueDate(db, {
        orderId: Number(req.params.id),
        dueDate: req.body.due_date,
        reason: req.body.reason,
      }, req.user));
      req.flash('success', 'Đã cập nhật ngày đến hạn');
      res.redirect(`/app/finance/orders/${req.params.id}`);
    } catch (err) { next(err); }
  });

  return router;
};
