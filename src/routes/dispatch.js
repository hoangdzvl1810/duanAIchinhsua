'use strict';
/** Dieu phoi: van tai TRN-01..05 va thue xe RNT-01..05. */

const express = require('express');
const { nowIso, fmtDate, requireInput } = require('../lib/time');
const { E } = require('../lib/errors');
const { tx } = require('../db');
const { requirePermission } = require('../middleware/auth');
const transport = require('../domain/transport');
const rental = require('../domain/rental');
const booking = require('../domain/booking');
const orderDomain = require('../domain/order');

module.exports = function dispatchRoutes(db) {
  const router = express.Router();

  // ------------------------------------------------- Xe / tai xe
  router.get('/vehicles', requirePermission('vehicle.read'), (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = 8;
    const allVehicles = db.prepare('SELECT * FROM vehicles ORDER BY plate').all();
    const total = allVehicles.length;
    const vehicles = allVehicles.slice((page - 1) * perPage, page * perPage);
    const drivers = db.prepare('SELECT * FROM drivers ORDER BY code').all();
    res.render('dispatch/vehicles', {
      title: 'Đội xe và tài xế', vehicles, drivers,
      page, perPage, total, pages: Math.max(1, Math.ceil(total / perPage)), query: req.query,
    });
  });

  router.post('/vehicles', requirePermission('vehicle.write'), (req, res, next) => {
    try {
      tx(db, () => transport.createVehicle(db, req.body, req.user));
      req.flash('success', 'Đã thêm xe');
      res.redirect('/app/dispatch/vehicles');
    } catch (err) { next(err); }
  });

  router.post('/vehicles/:id/status', requirePermission('vehicle.write'), (req, res, next) => {
    try {
      tx(db, () => transport.updateVehicleStatus(db, {
        vehicleId: Number(req.params.id), status: req.body.status, reason: req.body.reason,
      }, req.user));
      req.flash('success', 'Đã cập nhật trạng thái xe');
      res.redirect('/app/dispatch/vehicles');
    } catch (err) {
      if (err.details && err.details.conflicts) {
        req.flash('error', err.message);
        return res.redirect('/app/dispatch/vehicles');
      }
      return next(err);
    }
  });

  router.post('/drivers', requirePermission('driver.write'), (req, res, next) => {
    try {
      tx(db, () => transport.createDriver(db, req.body, req.user));
      req.flash('success', 'Đã thêm tài xế');
      res.redirect('/app/dispatch/vehicles');
    } catch (err) { next(err); }
  });

  router.post('/drivers/:id/status', requirePermission('driver.write'), (req, res, next) => {
    try {
      tx(db, () => transport.updateDriverStatus(db, {
        driverId: Number(req.params.id), status: req.body.status, reason: req.body.reason,
      }, req.user));
      req.flash('success', 'Đã cập nhật trạng thái tài xế');
      res.redirect('/app/dispatch/vehicles');
    } catch (err) {
      if (err.details && err.details.conflicts) {
        req.flash('error', err.message);
        return res.redirect('/app/dispatch/vehicles');
      }
      return next(err);
    }
  });

  // ------------------------------------------------------ Lich nguon luc
  router.get('/schedule', requirePermission('vehicle.read'), (req, res) => {
    const bookings = booking.listActiveBookings(db, {});
    const vehicles = db.prepare('SELECT * FROM vehicles ORDER BY plate').all();
    res.render('dispatch/schedule', { title: 'Lịch nguồn lực', bookings, vehicles });
  });

  // ---------------------------------------------------------- Van tai
  router.get('/trips', requirePermission('trip.read'), (req, res) => {
    const status = String(req.query.status || '').trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = 8;
    const where = ['1=1'];
    const args = [];
    if (status) { where.push('t.status = ?'); args.push(status); }

    const total = db.prepare(`
      SELECT COUNT(*) AS c
      FROM transport_trips t
      WHERE ${where.join(' AND ')}
    `).get(...args).c;

    const trips = db.prepare(`
      SELECT t.*, o.code AS order_code, c.name AS customer_name, v.plate, d.name AS driver_name
      FROM transport_trips t
      JOIN service_orders o ON o.id = t.order_id
      JOIN customers c ON c.id = o.customer_id
      LEFT JOIN vehicles v ON v.id = t.vehicle_id
      LEFT JOIN drivers d ON d.id = t.driver_id
      WHERE ${where.join(' AND ')} ORDER BY t.id DESC LIMIT ? OFFSET ?
    `).all(...args, perPage, (page - 1) * perPage).map((t) => ({ ...t, overdue: transport.isOperationallyOverdue(t) }));

    res.render('dispatch/trips', {
      title: 'Chuyến vận tải', trips, status,
      page, perPage, total, pages: Math.max(1, Math.ceil(total / perPage)), query: req.query,
    });
  });

  router.get('/trips/:id', requirePermission('trip.read'), (req, res, next) => {
    try {
      const t = transport.loadTrip(db, Number(req.params.id));
      const excludeId = t.booking ? t.booking.id : null;
      const rawVehicles = db.prepare("SELECT * FROM vehicles WHERE status = 'ACTIVE' ORDER BY capacity_kg, plate").all();
      const vehicles = rawVehicles.map((v) => {
        const enoughCap = v.capacity_kg >= t.weight_kg;
        const conflicts = booking.findConflicts(db, {
          vehicleId: v.id, driverId: null, startAt: t.planned_start, endAt: t.planned_end, excludeBookingId: excludeId,
        });
        return {
          ...v,
          enoughCap,
          conflict: conflicts[0] || null,
          ready: enoughCap && conflicts.length === 0,
        };
      }).sort((a, b) => Number(b.ready) - Number(a.ready) || a.capacity_kg - b.capacity_kg);

      const rawDrivers = db.prepare("SELECT * FROM drivers WHERE status = 'ACTIVE' ORDER BY name").all();
      const drivers = rawDrivers.map((d) => {
        const conflicts = booking.findConflicts(db, {
          vehicleId: -1, driverId: d.id, startAt: t.planned_start, endAt: t.planned_end, excludeBookingId: excludeId,
        });
        return {
          ...d,
          conflict: conflicts[0] || null,
          ready: conflicts.length === 0,
        };
      }).sort((a, b) => Number(b.ready) - Number(a.ready) || a.name.localeCompare(b.name));

      const activeBookings = booking.listActiveBookings(db, {});
      const evidence = db.prepare(`
        SELECT * FROM evidence_files WHERE entity_type = 'transport_trip' AND entity_id = ? ORDER BY id
      `).all(t.id);
      res.render('dispatch/trip-detail', {
        title: `Chuyến ${t.order.code}`, trip: t, vehicles, drivers, evidence, activeBookings,
        overdue: transport.isOperationallyOverdue(t),
      });
    } catch (err) { next(err); }
  });

  router.post('/trips/:id/assign', requirePermission('trip.assign'), (req, res, next) => {
    try {
      tx(db, () => transport.assignTrip(db, {
        tripId: Number(req.params.id),
        vehicleId: Number(req.body.vehicle_id),
        driverId: Number(req.body.driver_id),
        startAt: requireInput(req.body.start_at, 'start_at', 'Thoi gian bat dau'),
        endAt: requireInput(req.body.end_at, 'end_at', 'Thoi gian ket thuc'),
      }, req.user));
      req.flash('success', 'Đã phân công xe và tài xế');
      res.redirect(`/app/dispatch/trips/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/trips/:id/reassign', requirePermission('trip.assign'), (req, res, next) => {
    try {
      tx(db, () => transport.reassignTrip(db, {
        tripId: Number(req.params.id),
        vehicleId: Number(req.body.vehicle_id),
        driverId: Number(req.body.driver_id),
        startAt: requireInput(req.body.start_at, 'start_at', 'Thoi gian bat dau'),
        endAt: requireInput(req.body.end_at, 'end_at', 'Thoi gian ket thuc'),
        reason: req.body.reason,
      }, req.user));
      req.flash('success', 'Đã đổi phân công');
      res.redirect(`/app/dispatch/trips/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/trips/:id/unassign', requirePermission('trip.assign'), (req, res, next) => {
    try {
      tx(db, () => transport.unassignTrip(db, {
        tripId: Number(req.params.id), reason: req.body.reason,
      }, req.user));
      req.flash('success', 'Đã gỡ phân công');
      res.redirect(`/app/dispatch/trips/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/trips/:id/pickup', requirePermission('trip.progress'), (req, res, next) => {
    try {
      tx(db, () => transport.markPickedUp(db, {
        tripId: Number(req.params.id),
        occurredAt: requireInput(req.body.occurred_at, 'occurred_at', 'Thời điểm nhận hàng'),
        senderName: req.body.sender_name,
        cargoCondition: req.body.cargo_condition,
        note: { weight_kg_actual: req.body.weight_kg_actual, text: req.body.note },
      }, req.user));
      req.flash('success', 'Đã ghi nhận nhận hàng');
      res.redirect(`/app/dispatch/trips/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/trips/:id/transit', requirePermission('trip.progress'), (req, res, next) => {
    try {
      tx(db, () => transport.markInTransit(db, {
        tripId: Number(req.params.id),
        occurredAt: requireInput(req.body.occurred_at, 'occurred_at', 'Thời điểm bắt đầu vận chuyển'),
      }, req.user));
      req.flash('success', 'Đã chuyển sang đang vận chuyển');
      res.redirect(`/app/dispatch/trips/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/trips/:id/deliver', requirePermission('trip.progress'), (req, res, next) => {
    try {
      tx(db, () => transport.markDelivered(db, {
        tripId: Number(req.params.id),
        occurredAt: requireInput(req.body.occurred_at, 'occurred_at', 'Thời điểm giao hàng'),
        receiverName: req.body.receiver_name,
        result: req.body.result || 'SUCCESS',
      }, req.user));
      req.flash('success', 'Đã xác nhận giao hàng');
      res.redirect(`/app/dispatch/trips/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/trips/:id/complete', requirePermission('trip.complete'), (req, res, next) => {
    try {
      tx(db, () => transport.completeTrip(db, {
        tripId: Number(req.params.id),
        releasedAt: requireInput(req.body.released_at, 'released_at', 'Thoi diem giai phong nguon luc'),
      }, req.user));
      req.flash('success', 'Đã hoàn tất chuyến');
      res.redirect(`/app/dispatch/trips/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/trips/:id/incidents', requirePermission('trip.incident'), (req, res, next) => {
    try {
      tx(db, () => transport.addIncident(db, {
        tripId: Number(req.params.id),
        type: req.body.type,
        occurredAt: requireInput(req.body.occurred_at, 'occurred_at', 'Thoi diem xay ra su co'),
        description: req.body.description,
        handler: req.body.handler,
        etaFix: req.body.eta_fix,
      }, req.user));
      req.flash('success', 'Đã ghi sự cố');
      res.redirect(`/app/dispatch/trips/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/incidents/:id/resolve', requirePermission('trip.incident'), (req, res, next) => {
    try {
      const inc = db.prepare('SELECT * FROM trip_incidents WHERE id = ?').get(req.params.id);
      if (!inc) throw E.NOT_FOUND('su co');
      tx(db, () => transport.resolveIncident(db, {
        incidentId: Number(req.params.id), resolution: req.body.resolution,
      }, req.user));
      req.flash('success', 'Đã đóng sự cố');
      res.redirect(`/app/dispatch/trips/${inc.trip_id}`);
    } catch (err) { next(err); }
  });

  router.post('/trips/:id/extend', requirePermission('trip.assign'), (req, res, next) => {
    try {
      tx(db, () => transport.extendPlan(db, {
        tripId: Number(req.params.id),
        plannedEnd: requireInput(req.body.planned_end, 'planned_end', 'Thoi gian ket thuc du kien'),
        reason: req.body.reason,
      }, req.user));
      req.flash('success', 'Đã cập nhật thời gian kết thúc dự kiến');
      res.redirect(`/app/dispatch/trips/${req.params.id}`);
    } catch (err) {
      if (err.details && err.details.conflicts) {
        req.flash('error', err.message);
        return res.redirect(`/app/dispatch/trips/${req.params.id}`);
      }
      return next(err);
    }
  });

  // ---------------------------------------------------------- Thue xe
  router.get('/rentals', requirePermission('rental.read'), (req, res) => {
    const status = String(req.query.status || '').trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = 8;
    const where = ['1=1'];
    const args = [];
    if (status) { where.push('r.status = ?'); args.push(status); }

    const total = db.prepare(`
      SELECT COUNT(*) AS c
      FROM rental_records r
      WHERE ${where.join(' AND ')}
    `).get(...args).c;

    const rentals = db.prepare(`
      SELECT r.*, o.code AS order_code, c.name AS customer_name, v.plate
      FROM rental_records r
      JOIN service_orders o ON o.id = r.order_id
      JOIN customers c ON c.id = o.customer_id
      LEFT JOIN vehicles v ON v.id = r.vehicle_id
      WHERE ${where.join(' AND ')} ORDER BY r.id DESC LIMIT ? OFFSET ?
    `).all(...args, perPage, (page - 1) * perPage).map((r) => ({ ...r, overdue: rental.isOverdueReturn(r), late_hours: rental.lateHours(r) }));

    res.render('dispatch/rentals', {
      title: 'Đơn thuê xe', rentals, status,
      page, perPage, total, pages: Math.max(1, Math.ceil(total / perPage)), query: req.query,
    });
  });

  router.get('/rentals/:id', requirePermission('rental.read'), (req, res, next) => {
    try {
      const r = rental.loadRental(db, Number(req.params.id));
      const eligible = (r.status === 'UNASSIGNED' || r.status === 'RESERVED')
        ? rental.eligibleVehicles(db, { startAt: r.period_start, endAt: r.period_end, ignoreBookingId: r.booking_id })
        : [];
      const evidence = db.prepare(`
        SELECT * FROM evidence_files WHERE entity_type = 'rental_record' AND entity_id = ? ORDER BY id
      `).all(r.id);
      res.render('dispatch/rental-detail', {
        title: `Hồ sơ thuê ${r.order.code}`, rental: r, eligible, evidence,
        overdue: rental.isOverdueReturn(r), lateHours: rental.lateHours(r),
      });
    } catch (err) { next(err); }
  });

  router.post('/rentals/:id/reserve', requirePermission('rental.reserve'), (req, res, next) => {
    try {
      tx(db, () => rental.reserveVehicle(db, {
        rentalId: Number(req.params.id),
        vehicleId: Number(req.body.vehicle_id),
        startAt: requireInput(req.body.start_at, 'start_at', 'Thoi gian bat dau'),
        endAt: requireInput(req.body.end_at, 'end_at', 'Thoi gian ket thuc'),
      }, req.user));
      req.flash('success', 'Đã giữ xe');
      res.redirect(`/app/dispatch/rentals/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/rentals/:id/change', requirePermission('rental.reserve'), (req, res, next) => {
    try {
      tx(db, () => rental.changeReservation(db, {
        rentalId: Number(req.params.id),
        vehicleId: Number(req.body.vehicle_id),
        startAt: requireInput(req.body.start_at, 'start_at', 'Thoi gian bat dau'),
        endAt: requireInput(req.body.end_at, 'end_at', 'Thoi gian ket thuc'),
        reason: req.body.reason,
        customerNote: req.body.customer_note,
      }, req.user));
      req.flash('success', 'Đã đổi xe/khung giờ');
      res.redirect(`/app/dispatch/rentals/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/rentals/:id/release', requirePermission('rental.reserve'), (req, res, next) => {
    try {
      tx(db, () => rental.releaseReservation(db, {
        rentalId: Number(req.params.id), reason: req.body.reason,
      }, req.user));
      req.flash('success', 'Đã bỏ giữ xe');
      res.redirect(`/app/dispatch/rentals/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/rentals/:id/handover', requirePermission('rental.handover'), (req, res, next) => {
    try {
      tx(db, () => rental.handover(db, {
        rentalId: Number(req.params.id),
        occurredAt: requireInput(req.body.occurred_at, 'occurred_at', 'Thời điểm bàn giao'),
        person: req.body.person,
        km: req.body.km,
        condition: req.body.condition,
        fuel: req.body.fuel,
        accessories: req.body.accessories,
      }, req.user));
      req.flash('success', 'Đã ghi biên bản bàn giao');
      res.redirect(`/app/dispatch/rentals/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/rentals/:id/return', requirePermission('rental.return'), (req, res, next) => {
    try {
      tx(db, () => rental.recordReturn(db, {
        rentalId: Number(req.params.id),
        occurredAt: requireInput(req.body.occurred_at, 'occurred_at', 'Thoi diem nhan lai xe'),
        person: req.body.person,
        km: req.body.km,
        condition: req.body.condition,
        fuel: req.body.fuel,
        accessories: req.body.accessories,
      }, req.user));
      req.flash('success', 'Đã ghi nhận trả xe');
      res.redirect(`/app/dispatch/rentals/${req.params.id}`);
    } catch (err) { next(err); }
  });

  router.post('/rentals/:id/complete', requirePermission('rental.complete'), (req, res, next) => {
    try {
      tx(db, () => rental.completeRental(db, { rentalId: Number(req.params.id) }, req.user));
      req.flash('success', 'Đã hoàn tất hồ sơ thuê');
      res.redirect(`/app/dispatch/rentals/${req.params.id}`);
    } catch (err) { next(err); }
  });

  return router;
};
