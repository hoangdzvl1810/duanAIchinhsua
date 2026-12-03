'use strict';
/**
 * Booking nguon luc dung chung cho van tai va thue xe.
 * Quy tac: BR-07 (khoang [start, end), chong lich), BR-08 (xe ACTIVE du tai
 * trong, tai xe ACTIVE), BR-09 (xe chua tra thuc te thi van chan viec sau).
 *
 * BR-09 duoc hien thuc bang quy uoc: booking dang IN_USE chiem [start, +vo cung)
 * cho muc dich kiem tra xung dot. Vi vay du gio ket thuc du kien da qua, xe
 * van chan moi booking bat dau sau no.
 */

const { nowIso, overlaps, fmtDateTime } = require('../lib/time');
const { ruleError, E } = require('../lib/errors');

const ACTIVE_BOOKING_STATUSES = ['HELD', 'IN_USE'];

/**
 * Tim booking xung dot cho mot xe hoac tai xe trong khoang [startAt, endAt).
 * @returns {Array<object>} danh sach booking xung dot
 */
function findConflicts(db, { vehicleId, driverId, startAt, endAt, excludeBookingId = null }) {
  const rows = db.prepare(`
    SELECT b.*, v.plate, d.name AS driver_name
    FROM resource_bookings b
    JOIN vehicles v ON v.id = b.vehicle_id
    LEFT JOIN drivers d ON d.id = b.driver_id
    WHERE b.status IN ('HELD','IN_USE')
      AND (b.vehicle_id = ? OR (? IS NOT NULL AND b.driver_id = ?))
      AND (? IS NULL OR b.id <> ?)
  `).all(vehicleId, driverId, driverId, excludeBookingId, excludeBookingId);

  return rows.filter((b) => {
    // BR-09: dang su dung thuc te => chiem den vo cung
    if (b.status === 'IN_USE') {
      return new Date(endAt).getTime() > new Date(b.start_at).getTime();
    }
    return overlaps(startAt, endAt, b.start_at, b.end_at);
  });
}

/** Xe co du dieu kien de giu/phan cong khong (BR-08). */
function assertVehicleEligible(vehicle, weightKg = null) {
  if (!vehicle) throw E.NOT_FOUND('xe');
  if (vehicle.status !== 'ACTIVE') {
    throw ruleError('BR-08', `Xe ${vehicle.plate} đang ở trạng thái ${vehicle.status}, không thể giữ/phân công`);
  }
  if (weightKg !== null && vehicle.capacity_kg < weightKg) {
    throw ruleError('BR-08',
      `Xe ${vehicle.plate} tải trọng ${vehicle.capacity_kg} kg không đủ cho ${weightKg} kg`);
  }
}

/** Tai xe co du dieu kien khong (BR-08). */
function assertDriverEligible(driver) {
  if (!driver) throw E.NOT_FOUND('tai xe');
  if (driver.status !== 'ACTIVE') {
    throw ruleError('BR-08', `Tài xế ${driver.name} không ở trạng thái ACTIVE`);
  }
}

/**
 * Tao booking. PHAI goi trong transaction (tx) de chong canh tranh.
 * Nem loi neu xung dot, va khong tao booking mot phan.
 */
function createBooking(db, { vehicleId, driverId = null, startAt, endAt, sourceType, sourceId, actor }) {
  const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(vehicleId);
  assertVehicleEligible(vehicle);

  let driver = null;
  if (driverId) {
    driver = db.prepare('SELECT * FROM drivers WHERE id = ?').get(driverId);
    assertDriverEligible(driver);
  }

  const conflicts = findConflicts(db, { vehicleId, driverId, startAt, endAt });
  if (conflicts.length > 0) {
    const c = conflicts[0];
    const which = c.vehicle_id === vehicleId ? `Xe ${c.plate}` : `Tài xế ${c.driver_name}`;
    const srcName = c.source_type === 'TRANSPORT' ? `chuyến vận tải #${c.source_id}` : `đơn thuê xe #${c.source_id}`;
    if (c.status === 'IN_USE') {
      throw ruleError('BR-07',
        `${which} đang bận thực hiện ${srcName} (bắt đầu ${fmtDateTime(c.start_at)}, chưa hoàn tất/chưa trả xe) nên chặn mọi lịch sau thời điểm đó theo BR-09 (booking #${c.id})`);
    }
    throw ruleError('BR-07',
      `${which} đã có lịch giữ trùng tại ${srcName} trong khoảng ${fmtDateTime(c.start_at)} → ${fmtDateTime(c.end_at)} (booking #${c.id})`);
  }

  const info = db.prepare(`
    INSERT INTO resource_bookings
      (vehicle_id, driver_id, start_at, end_at, source_type, source_id, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'HELD', ?)
  `).run(vehicleId, driverId, startAt, endAt, sourceType, sourceId, nowIso());

  return Number(info.lastInsertRowid);
}

/** Chuyen booking sang dang su dung thuc te (BR-09 bat dau tinh tu day). */
function markInUse(db, bookingId) {
  db.prepare("UPDATE resource_bookings SET status = 'IN_USE' WHERE id = ? AND status = 'HELD'")
    .run(bookingId);
}

/** Giai phong booking khi xe/tai xe thuc su duoc tra. */
function releaseBooking(db, bookingId, reason) {
  db.prepare(`
    UPDATE resource_bookings
    SET status = 'RELEASED', released_at = ?, release_reason = ?
    WHERE id = ? AND status IN ('HELD','IN_USE')
  `).run(nowIso(), reason || null, bookingId);
}

function findBookingForSource(db, sourceType, sourceId) {
  return db.prepare(`
    SELECT * FROM resource_bookings
    WHERE source_type = ? AND source_id = ? AND status IN ('HELD','IN_USE')
    ORDER BY id DESC LIMIT 1
  `).get(sourceType, sourceId);
}

/** Lich cua mot xe/tai xe dang hoat dong, de hien thi. */
function listActiveBookings(db, { vehicleId = null, driverId = null, from = null, to = null } = {}) {
  const where = ["b.status IN ('HELD','IN_USE')"];
  const args = [];
  if (vehicleId) { where.push('b.vehicle_id = ?'); args.push(vehicleId); }
  if (driverId) { where.push('b.driver_id = ?'); args.push(driverId); }
  if (from) { where.push('b.end_at > ?'); args.push(from); }
  if (to) { where.push('b.start_at < ?'); args.push(to); }
  return db.prepare(`
    SELECT b.*, v.plate, v.type AS vehicle_type, d.name AS driver_name
    FROM resource_bookings b
    JOIN vehicles v ON v.id = b.vehicle_id
    LEFT JOIN drivers d ON d.id = b.driver_id
    WHERE ${where.join(' AND ')}
    ORDER BY b.start_at
  `).all(...args);
}

/**
 * BR-09 / TRN-05: khi keo dai ke hoach lam chong lich tuong lai,
 * tra ve cac booking xung dot de dieu phoi xu ly. KHONG tu ghi de.
 */
function futureConflicts(db, { vehicleId, driverId, startAt, endAt, excludeBookingId }) {
  return findConflicts(db, { vehicleId, driverId, startAt, endAt, excludeBookingId });
}

module.exports = {
  findConflicts, assertVehicleEligible, assertDriverEligible, createBooking,
  markInUse, releaseBooking, findBookingForSource, listActiveBookings, futureConflicts,
  ACTIVE_BOOKING_STATUSES,
};
