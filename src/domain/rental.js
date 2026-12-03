'use strict';
/**
 * Cho thue xe: RNT-01..05.
 * BR-06, BR-07/08/09 (lich dung chung voi van tai), BR-13, BR-15..17.
 */

const { nowIso, validRange, hoursBetween } = require('../lib/time');
const { E, ruleError } = require('../lib/errors');
const V = require('../lib/validate');
const audit = require('../lib/audit');
const booking = require('./booking');

function loadRental(db, id) {
  const r = db.prepare(`
    SELECT r.*, v.plate AS vehicle_plate, v.type AS vehicle_type, v.capacity_kg AS vehicle_capacity
    FROM rental_records r
    LEFT JOIN vehicles v ON v.id = r.vehicle_id
    WHERE r.id = ?
  `).get(id);
  if (!r) throw E.NOT_FOUND('hồ sơ thuê');
  r.order = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(r.order_id);
  r.evidence = db.prepare("SELECT * FROM evidence_files WHERE entity_type = 'rental_record' AND entity_id = ?")
    .all(id);
  r.booking = booking.findBookingForSource(db, 'RENTAL', id);
  return r;
}

function loadRentalByOrder(db, orderId) {
  const r = db.prepare('SELECT * FROM rental_records WHERE order_id = ?').get(orderId);
  if (!r) throw E.NOT_FOUND('hồ sơ thuê');
  return loadRental(db, r.id);
}

/** RNT-01: danh sach xe du dieu kien cho khoang [start, end). */
function eligibleVehicles(db, { startAt, endAt, capacityKg = null, vehicleType = null, ignoreBookingId = null }) {
  if (!validRange(startAt, endAt)) {
    throw E.VALIDATION('Khoảng thời gian không hợp lệ', 'end_at');
  }
  const rows = db.prepare("SELECT * FROM vehicles WHERE status = 'ACTIVE' ORDER BY capacity_kg, plate").all();
  return rows.filter((v) => {
    if (capacityKg && v.capacity_kg < capacityKg) return false;
    if (vehicleType && v.type !== vehicleType) return false;
    // BR-07: khong chong ca lich thue lan lich van tai
    const conflicts = booking.findConflicts(db, { vehicleId: v.id, driverId: null, startAt, endAt, ignoreBookingId });
    return conflicts.length === 0;
  });
}

/**
 * RNT-01: giu xe. Chi tu don thue CONFIRMED, chuyen UNASSIGNED -> RESERVED.
 * Bam lai / gui dong thoi khong tao hai booking.
 */
function reserveVehicle(db, { rentalId, vehicleId, startAt, endAt }, actor) {
  const r = loadRental(db, rentalId);
  if (r.status !== 'UNASSIGNED') {
    throw E.INVALID_STATE(`Chỉ hồ sơ UNASSIGNED mới được giữ xe; hồ sơ đang ${r.status}`);
  }
  if (!validRange(startAt, endAt)) {
    throw E.VALIDATION('Khoảng thuê không hợp lệ: kết thúc phải sau bắt đầu', 'end_at');
  }
  const order = r.order;
  if (!order || order.status !== 'CONFIRMED') {
    throw E.INVALID_STATE('Chi giu xe cho don da xac nhan (CONFIRMED)');
  }

  const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(vehicleId);
  booking.assertVehicleEligible(vehicle);

  const bookingId = booking.createBooking(db, {
    vehicleId, driverId: null, startAt, endAt, sourceType: 'RENTAL', sourceId: rentalId, actor,
  });

  db.prepare(`
    UPDATE rental_records SET vehicle_id = ?, period_start = ?, period_end = ?, status = 'RESERVED'
    WHERE id = ?
  `).run(vehicleId, startAt, endAt, rentalId);

  audit.record(db, {
    entityType: 'rental_record', entityId: rentalId, action: 'RESERVE', actor,
    before: { status: 'UNASSIGNED', vehicle_id: r.vehicle_id },
    after: { status: 'RESERVED', vehicle_id: vehicleId, start_at: startAt, end_at: endAt },
  });
  return bookingId;
}

/**
 * RNT-02: doi xe/khung gio. Chi RESERVED.
 * Khong mat booking cu neu giu moi that bai.
 */
function changeReservation(db, { rentalId, vehicleId, startAt, endAt, reason, customerNote }, actor) {
  const r = loadRental(db, rentalId);
  if (r.status !== 'RESERVED') {
    throw E.INVALID_STATE(`Chỉ hồ sơ RESERVED mới được đổi xe/khung giờ; hồ sơ đang ${r.status}`);
  }
  const reasonV = V.str(reason, 'reason', 'Lý do đổi', { max: 2000 });
  const noteV = V.note(customerNote, 'customer_note', 'Ghi chú trao đổi với khách', 2000);
  if (!validRange(startAt, endAt)) throw E.VALIDATION('Khoảng thuê không hợp lệ', 'end_at');

  const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(vehicleId);
  booking.assertVehicleEligible(vehicle);

  const oldBooking = r.booking;
  const conflicts = booking.findConflicts(db, {
    vehicleId, driverId: null, startAt, endAt, excludeBookingId: oldBooking ? oldBooking.id : null,
  });
  if (conflicts.length > 0) {
    const c = conflicts[0];
    throw ruleError('BR-07',
      `Xe ${vehicle.plate} da co lich trung (booking #${c.id}). Booking cu duoc giu nguyen`);
  }

  if (oldBooking) booking.releaseBooking(db, oldBooking.id, 'Đổi giữ xe: ' + reasonV);
  booking.createBooking(db, {
    vehicleId, driverId: null, startAt, endAt, sourceType: 'RENTAL', sourceId: rentalId, actor,
  });

  db.prepare('UPDATE rental_records SET vehicle_id = ?, period_start = ?, period_end = ? WHERE id = ?')
    .run(vehicleId, startAt, endAt, rentalId);

  audit.record(db, {
    entityType: 'rental_record', entityId: rentalId, action: 'CHANGE_RESERVATION', actor,
    before: { vehicle_id: r.vehicle_id, start_at: r.period_start, end_at: r.period_end },
    after: { vehicle_id: vehicleId, start_at: startAt, end_at: endAt },
    reason: [reasonV, noteV].filter(Boolean).join(' | '),
  });
}

/** RNT-02: bo giu xe, ve UNASSIGNED, CHUA huy don. */
function releaseReservation(db, { rentalId, reason }, actor) {
  const r = loadRental(db, rentalId);
  if (r.status !== 'RESERVED') {
    throw E.INVALID_STATE(`Chỉ hồ sơ RESERVED mới được bỏ giữ; hồ sơ đang ${r.status}`);
  }
  const reasonV = V.str(reason, 'reason', 'Lý do bỏ giữ', { max: 2000 });
  if (r.booking) booking.releaseBooking(db, r.booking.id, 'Bỏ giữ: ' + reasonV);
  db.prepare(`
    UPDATE rental_records SET vehicle_id = NULL, status = 'UNASSIGNED' WHERE id = ?
  `).run(rentalId);
  audit.record(db, {
    entityType: 'rental_record', entityId: rentalId, action: 'RELEASE_RESERVATION', actor,
    before: { status: 'RESERVED', vehicle_id: r.vehicle_id },
    after: { status: 'UNASSIGNED', vehicle_id: null }, reason: reasonV,
  });
}

/**
 * RNT-03: ban giao xe. Chi RESERVED.
 * BR-09: xe phai san sang thuc te; khong ban giao lan hai khi chua nhan lai.
 */
function handover(db, { rentalId, occurredAt, person, km, condition, fuel, accessories }, actor) {
  const r = loadRental(db, rentalId);
  if (r.status !== 'RESERVED') {
    throw E.INVALID_STATE(`Chỉ hồ sơ RESERVED mới bàn giao; hồ sơ đang ${r.status}`);
  }
  const at = V.actualTime(occurredAt, 'occurred_at', 'Thời điểm bàn giao', nowIso());
  const p = V.str(person, 'person', 'Người nhận xe', { max: 200 });
  const kmV = V.nonNegativeInt(km, 'km', 'Số kilomet');
  const cond = V.str(condition, 'condition', 'Tình trạng thân xe', { max: 500 });
  const fuelV = V.note(fuel, 'fuel', 'Nhiên liệu', 100);
  const acc = V.note(accessories, 'accessories', 'Phụ kiện', 1000);

  const files = db.prepare(`
    SELECT COUNT(*) AS c FROM evidence_files
    WHERE entity_type = 'rental_record' AND entity_id = ? AND phase = 'HANDOVER'
  `).get(rentalId).c;
  if (files === 0) {
    throw ruleError('RNT-03', 'Cần ít nhất một ảnh/biên bản bàn giao');
  }

  // BR-09: xe chua duoc nhan lai hoac dang thuc hien chuyen van tai thi khong ban giao tiep
  const stillOut = db.prepare(`
    SELECT * FROM resource_bookings
    WHERE status = 'IN_USE' AND vehicle_id = ?
      AND NOT (source_type = 'RENTAL' AND source_id = ?)
  `).all(r.vehicle_id, rentalId);
  if (stillOut.length > 0) {
    throw ruleError('BR-09',
      `Xe đang được sử dụng thực tế (bàn giao thuê hoặc đang chạy chuyến vận tải). Không thể bàn giao tiếp`);
  }

  // RNT-03: giao ngoai khung da giu phai dieu chinh booking truoc
  const b = r.booking;
  if (b && new Date(at).getTime() < new Date(b.start_at).getTime()) {
    throw ruleError('RNT-03', 'Thời điểm bàn giao nằm ngoài khung đã giữ. Cần điều chỉnh booking trước');
  }

  if (b) booking.markInUse(db, b.id);

  db.prepare(`
    UPDATE rental_records SET status = 'HANDED_OVER', handover_at = ?, handover_by = ?,
      handover_person = ?, handover_km = ?, handover_condition = ?, handover_fuel = ?,
      handover_accessories = ? WHERE id = ?
  `).run(at, actor ? actor.id : null, p, kmV, cond, fuelV, acc, rentalId);

  db.prepare("UPDATE service_orders SET status = 'IN_PROGRESS', updated_at = ? WHERE id = ? AND status = 'CONFIRMED'")
    .run(nowIso(), r.order_id);

  audit.record(db, {
    entityType: 'rental_record', entityId: rentalId, action: 'HANDOVER', actor,
    before: { status: 'RESERVED' },
    after: { status: 'HANDED_OVER', handover_at: at, handover_km: kmV, person: p },
  });
}

/** RNT-04: ghi nhan tra xe. Chi HANDED_OVER. */
function recordReturn(db, { rentalId, occurredAt, person, km, condition, fuel, accessories }, actor) {
  const r = loadRental(db, rentalId);
  if (r.status !== 'HANDED_OVER') {
    throw E.INVALID_STATE(`Chi ho so HANDED_OVER moi ghi nhan tra; ho so dang ${r.status}`);
  }
  const at = V.actualTime(occurredAt, 'occurred_at', 'Thời điểm trả xe', nowIso(), r.handover_at);
  const p = V.str(person, 'person', 'Người trả xe', { max: 200 });
  const kmV = V.nonNegativeInt(km, 'km', 'Số kilomet khi trả');
  if (kmV < r.handover_km) {
    throw ruleError('RNT-04', `Kilomet tra (${kmV}) khong duoc nho hon kilomet giao (${r.handover_km})`);
  }
  const cond = V.str(condition, 'condition', 'Tình trạng khi trả', { max: 500 });
  const fuelV = V.note(fuel, 'fuel', 'Nhiên liệu', 100);
  const acc = V.note(accessories, 'accessories', 'Phụ kiện', 1000);

  const files = db.prepare(`
    SELECT COUNT(*) AS c FROM evidence_files
    WHERE entity_type = 'rental_record' AND entity_id = ? AND phase = 'RETURN'
  `).get(rentalId).c;
  if (files === 0) {
    throw ruleError('RNT-04', 'Cần ít nhất một ảnh/biên bản nhận lại xe');
  }

  db.prepare(`
    UPDATE rental_records SET status = 'RETURNED', return_at = ?, return_by = ?,
      return_person = ?, return_km = ?, return_condition = ?, return_fuel = ?,
      return_accessories = ?, returned_at = ? WHERE id = ?
  `).run(at, actor ? actor.id : null, p, kmV, cond, fuelV, acc, nowIso(), rentalId);

  // RNT-04: giai phong xe tai thoi diem thuc te
  if (r.booking) booking.releaseBooking(db, r.booking.id, 'Đã nhận lại xe');

  audit.record(db, {
    entityType: 'rental_record', entityId: rentalId, action: 'RETURN', actor,
    before: { status: 'HANDED_OVER' },
    after: { status: 'RETURNED', return_at: at, return_km: kmV, person: p },
  });
}

/** RNT-04: so gio tra muon so voi ket thuc booking. Khong tu tinh tien phat. */
function lateHours(r) {
  if (!r.return_at || !r.period_end) return 0;
  const h = hoursBetween(r.period_end, r.return_at);
  return h > 0 ? h : 0;
}

/** RNT-05: RETURNED -> COMPLETED. Can du hai bien ban, khong con phu phi PENDING. */
function completeRental(db, { rentalId }, actor) {
  const r = loadRental(db, rentalId);
  if (r.status !== 'RETURNED') {
    throw E.INVALID_STATE(`Chỉ hồ sơ RETURNED mới chốt hoàn tất; hồ sơ đang ${r.status}`);
  }
  if (!r.handover_at || !r.return_at) {
    throw ruleError('RNT-05', 'Cần đủ biên bản bàn giao và biên bản nhận lại');
  }
  const pending = db.prepare(`
    SELECT COUNT(*) AS c FROM order_surcharges WHERE order_id = ? AND status = 'PENDING'
  `).get(r.order_id).c;
  if (pending > 0) {
    throw ruleError('SAL-08', `Còn ${pending} đề nghị phụ phí PENDING, phải xử lý trước khi hoàn tất`);
  }

  db.prepare("UPDATE rental_records SET status = 'COMPLETED', completed_at = ? WHERE id = ?")
    .run(nowIso(), rentalId);
  db.prepare("UPDATE service_orders SET status = 'COMPLETED', updated_at = ? WHERE id = ?")
    .run(nowIso(), r.order_id);

  audit.record(db, {
    entityType: 'rental_record', entityId: rentalId, action: 'COMPLETE', actor,
    before: { status: 'RETURNED' }, after: { status: 'COMPLETED' },
  });
  audit.record(db, {
    entityType: 'service_order', entityId: r.order_id, action: 'STATUS_CHANGE', actor,
    before: { status: 'IN_PROGRESS' }, after: { status: 'COMPLETED' },
  });
}

/** RNT-04: co qua han khi dang HANDED_OVER va da qua gio hen tra. */
function isOverdueReturn(r, atIso = nowIso()) {
  if (r.status !== 'HANDED_OVER') return false;
  return new Date(atIso).getTime() > new Date(r.period_end).getTime();
}

module.exports = {
  loadRental, loadRentalByOrder, eligibleVehicles, reserveVehicle, changeReservation,
  releaseReservation, handover, recordReturn, lateHours, completeRental, isOverdueReturn,
};
