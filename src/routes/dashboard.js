'use strict';
/** Dashboard (ADM-05) va trang chu noi bo. */

const express = require('express');
const { nowIso, fmtDate } = require('../lib/time');
const orderDomain = require('../domain/order');
const transport = require('../domain/transport');
const rental = require('../domain/rental');
const { can } = require('../lib/rbac');

module.exports = function dashboardRoutes(db) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const user = req.user;
    const stats = {};

    if (can(user, 'request.read')) {
      stats.requests_new = db.prepare("SELECT COUNT(*) AS c FROM service_requests WHERE status = 'NEW'").get().c;
      stats.requests_unassigned = db.prepare(
        "SELECT COUNT(*) AS c FROM service_requests WHERE assigned_to IS NULL AND status IN ('NEW','CLARIFYING','QUOTING')"
      ).get().c;
    }

    if (can(user, 'order.read')) {
      stats.orders_by_status = db.prepare(`
        SELECT status, COUNT(*) AS c FROM service_orders GROUP BY status
      `).all();
      stats.orders_by_service = db.prepare(`
        SELECT service_type, status, COUNT(*) AS c FROM service_orders GROUP BY service_type, status
      `).all();
    }

    if (can(user, 'trip.read')) {
      stats.trips_active = db.prepare(`
        SELECT COUNT(*) AS c FROM transport_trips WHERE status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT')
      `).get().c;
      const trips = db.prepare(`
        SELECT * FROM transport_trips WHERE status NOT IN ('COMPLETED','CANCELLED')
      `).all();
      stats.trips_overdue = trips.filter((t) => transport.isOperationallyOverdue(t)).length;
    }

    if (can(user, 'rental.read')) {
      stats.rentals_active = db.prepare(`
        SELECT COUNT(*) AS c FROM rental_records WHERE status IN ('RESERVED','HANDED_OVER')
      `).get().c;
      const rentals = db.prepare(`
        SELECT * FROM rental_records WHERE status = 'HANDED_OVER'
      `).all();
      stats.rentals_overdue = rentals.filter((r) => rental.isOverdueReturn(r)).length;
    }

    if (can(user, 'vehicle.read')) {
      stats.vehicles = db.prepare(`
        SELECT status, COUNT(*) AS c FROM vehicles GROUP BY status
      `).all();
    }

    if (can(user, 'lot.read')) {
      stats.lots_in_storage = db.prepare(
        "SELECT COUNT(*) AS c FROM warehouse_lots WHERE status = 'IN_STORAGE'"
      ).get().c;
    }

    if (can(user, 'receivable.read')) {
      const rows = db.prepare("SELECT id FROM service_orders WHERE status <> 'CANCELLED'").all();
      let outstanding = 0;
      let overdue = 0;
      for (const r of rows) {
        const rec = orderDomain.receivable(db, r.id);
        outstanding += rec.outstanding;
        if (rec.overdue) overdue += 1;
      }
      stats.total_outstanding = outstanding;
      stats.overdue_orders = overdue;
    }

    res.render('dashboard', {
      title: 'Tổng quan',
      stats,
      snapshotAt: nowIso(),
      today: fmtDate(nowIso()),
    });
  });

  return router;
};
