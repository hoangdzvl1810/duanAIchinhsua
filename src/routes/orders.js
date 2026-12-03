'use strict';
/**
 * Hanh dong tren don dich vu, mount o goc '/app' (P0-2, P0-3).
 *
 * Vi sao tach rieng: view sales/order-detail.ejs gui form toi
 * /app/orders/:id/... (khong nam duoi /app/sales) nen khong the dat trong
 * routes/sales.js (router do mount o '/app/sales').
 */

const express = require('express');
const { tx } = require('../db');
const { requirePermission } = require('../middleware/auth');
const { E } = require('../lib/errors');
const orderDomain = require('../domain/order');

module.exports = function orderActionRoutes(db) {
  const router = express.Router();

  // BR-15 / SAL-09: MGR huy don truoc khi bat dau thuc hien.
  router.post('/orders/:id/cancel', requirePermission('order.cancel'), (req, res, next) => {
    try {
      const orderId = Number(req.params.id);
      tx(db, () => orderDomain.cancelOrder(db, { orderId, reason: req.body.reason }, req.user));
      req.flash('success', 'Da huy don');
      res.redirect(`/app/sales/orders/${orderId}`);
    } catch (err) { next(err); }
  });

  // SAL-08: MGR duyet/tu choi phu phi dang PENDING (neu khong co duong nay
  // don se vinh vien khong hoan tat duoc - completeTrip/completeRental/completeLot deu chan).
  router.post('/orders/:id/surcharges/:surchargeId/decide',
    requirePermission('surcharge.decide'), (req, res, next) => {
      try {
        const orderId = Number(req.params.id);
        const surchargeId = Number(req.params.surchargeId);
        const s = db.prepare('SELECT * FROM order_surcharges WHERE id = ?').get(surchargeId);
        if (!s || s.order_id !== orderId) throw E.NOT_FOUND('phu phi');
        tx(db, () => orderDomain.decideSurcharge(db, {
          surchargeId,
          decision: req.body.decision,
          note: req.body.note,
        }, req.user));
        req.flash('success', 'Da ghi nhan quyet dinh phu phi');
        res.redirect(`/app/sales/orders/${orderId}`);
      } catch (err) { next(err); }
    });

  return router;
};
