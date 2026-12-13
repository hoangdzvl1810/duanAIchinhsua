'use strict';
const express = require('express');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { can } = require('../lib/rbac');
const { E } = require('../lib/errors');

module.exports = function opsRoutes(db) {
  const router = express.Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  router.get('/session', (req, res) => res.json({
    user: req.user ? { name: req.user.display_name, mustChangePassword: !!req.user.must_change_password,
      canReadOrders: can(req.user, 'order.read') } : null,
    csrf: res.locals.csrfToken,
  }));

  const orderRead = [requireAuth, requirePermission('order.read')];
  const fields = 'id, code, service_type, status, created_at';
  router.get('/orders', ...orderRead, (req, res) => {
    const raw = req.query.page ?? '1';
    if (typeof raw !== 'string' || !/^[1-9][0-9]{0,5}$/.test(raw)) {
      throw E.VALIDATION('Trang không hợp lệ', 'page');
    }
    const page = Number(raw);
    const rows = db.prepare(`SELECT ${fields} FROM service_orders ORDER BY id DESC LIMIT 51 OFFSET ?`)
      .all((page - 1) * 50);
    res.json({ orders: rows.slice(0, 50), hasMore: rows.length > 50 });
  });
  router.get('/orders/:id', ...orderRead, (req, res) => {
    const id = Number(req.params.id);
    if (!/^[1-9][0-9]*$/.test(req.params.id) || !Number.isSafeInteger(id)) {
      throw E.VALIDATION('Đơn hàng không hợp lệ', 'id');
    }
    const order = db.prepare(`SELECT ${fields}, due_date FROM service_orders WHERE id = ?`).get(id);
    if (!order) throw E.NOT_FOUND('đơn hàng');
    res.json({ order });
  });
  return router;
};
