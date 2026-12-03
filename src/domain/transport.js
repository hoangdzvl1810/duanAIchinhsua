'use strict';
/**
 * Van tai: TRN-01..05.
 * BR-06 (hoan tat != thanh toan), BR-07/08/09 (lich, nguon luc),
 * BR-15/16/17 (huy, khong xoa, audit).
 */

const { nowIso, overlaps, validRange, fmtDateTime } = require('../lib/time');
const { E, ruleError } = require('../lib/errors');
const V = require('../lib/validate');
const audit = require('../lib/audit');
const booking = require('./booking');

// ------------------------------------------------- Xe va tai xe (TRN-01)

/** Bien so duy nhat sau chuan hoa viet hoa, khoang trang, dau phan cach. */
function normalizePlate(plate) {
  return String(plate || '').toUpperCase().replace(/[\s.\-]/g, '');
}

function createVehicle(db, input, actor) {
  const plate = V.str(input.plate, 'plate', 'Biển số', { max: 40 });
  const norm = normalizePlate(plate);
  if (!norm) throw E.VALIDATION('Biển số không hợp lệ', 'plate');
  const dup = db.prepare('SELECT id FROM vehicles WHERE plate_norm = ?').get(norm);
  if (dup) throw E.CONFLICT(`Biển số ${plate} đã tồn tại`);

  const type = V.str(input.type, 'type', 'Loai xe', { max: 100 });
  const capacity = V.positiveInt(input.capacity_kg, 'capacity_kg', 'Tải trọng');
  const desc = V.note(input.description, 'description', 'Mô tả', 500);

  const info = db.prepare(`
    INSERT INTO vehicles (plate, plate_norm, type, capacity_kg, description, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?)
  `).run(plate, norm, type, capacity, desc, nowIso());
  const id = Number(info.lastInsertRowid);
  audit.record(db, {
    entityType: 'vehicle', entityId: id, action: 'CREATE', actor,
    after: { plate, type, capacity_kg: capacity, status: 'ACTIVE' },
  });
  return id;
}

/**
 * TRN-01: khi chuyen xe sang khong san sang ma con lich tuong lai,
 * hien thi cac lich can xu ly; khong cho hoan tat truoc khi go/doi.
 */
function updateVehicleStatus(db, { vehicleId, status, reason }, actor) {
  const v = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(vehicleId);
  if (!v) throw E.NOT_FOUND('xe');
  const s = V.oneOf(status, ['ACTIVE', 'MAINTENANCE', 'INACTIVE'], 'status', 'Trạng thái');

  if (s !== 'ACTIVE') {
    const future = booking.listActiveBookings(db, { vehicleId, from: nowIso() });
    const inUse = future.filter((b) => b.status === 'IN_USE');
    if (inUse.length > 0) {
      throw ruleError('BR-09',
        `Xe ${v.plate} đang được sử dụng thực tế, không thể chuyển sang ${s} để bỏ qua quy trình kết thúc`);
    }
    if (future.length > 0) {
      const err = ruleError('BR-08',
        `Xe ${v.plate} còn ${future.length} lịch tương lai. Phải gỡ/đổi các phân công trước khi chuyển sang ${s}`);
      err.details = { conflicts: future.map((b) => ({
        booking_id: b.id, start_at: b.start_at, end_at: b.end_at,
        source_type: b.source_type, source_id: b.source_id,
      })) };
      throw err;
    }
  }

  db.prepare('UPDATE vehicles SET status = ? WHERE id = ?').run(s, vehicleId);
  audit.record(db, {
    entityType: 'vehicle', entityId: vehicleId, action: 'STATUS_CHANGE', actor,
    before: { status: v.status }, after: { status: s }, reason,
  });
}

function createDriver(db, input, actor) {
  const code = V.str(input.code, 'code', 'Mã tài xế', { max: 40 });
  const dup = db.prepare('SELECT id FROM drivers WHERE code = ?').get(code);
  if (dup) throw E.CONFLICT(`Mã tài xế ${code} đã tồn tại`);
  const name = V.str(input.name, 'name', 'Tên tài xế');
  const ph = V.phone(input.phone, 'phone', 'Điện thoại tài xế');
  const info = db.prepare(`
    INSERT INTO drivers (code, name, phone, status, created_at) VALUES (?, ?, ?, 'ACTIVE', ?)
  `).run(code, name, ph.raw, nowIso());
  const id = Number(info.lastInsertRowid);
  audit.record(db, {
    entityType: 'driver', entityId: id, action: 'CREATE', actor,
    after: { code, name, status: 'ACTIVE' },
  });
  return id;
}

function updateDriverStatus(db, { driverId, status, reason }, actor) {
  const d = db.prepare('SELECT * FROM drivers WHERE id = ?').get(driverId);
  if (!d) throw E.NOT_FOUND('tai xe');
  const s = V.oneOf(status, ['ACTIVE', 'INACTIVE'], 'status', 'Trạng thái');
  if (s === 'INACTIVE') {
    const future = booking.listActiveBookings(db, { driverId, from: nowIso() });
    const inUse = future.filter((b) => b.status === 'IN_USE');
    if (inUse.length > 0) {
      throw ruleError('BR-09', `Tài xế ${d.name} đang thực hiện chuyến, không thể chuyển INACTIVE`);
    }
    if (future.length > 0) {
      const err = ruleError('BR-08',
        `Tài xế ${d.name} còn ${future.length} lịch tương lai. Phải gỡ/đổi trước khi chuyển INACTIVE`);
      err.details = { conflicts: future.map((b) => ({ booking_id: b.id, start_at: b.start_at, end_at: b.end_at })) };
      throw err;
    }
  }
  db.prepare('UPDATE drivers SET status = ? WHERE id = ?').run(s, driverId);
  audit.record(db, {
    entityType: 'driver', entityId: driverId, action: 'STATUS_CHANGE', actor,
    before: { status: d.status }, after: { status: s }, reason,
  });
}

// ------------------------------------------- Phan cong (TRN-02)

function loadTrip(db, id) {
  const t = db.prepare(`
    SELECT t.*, v.plate AS vehicle_plate, v.type AS vehicle_type, v.capacity_kg AS vehicle_capacity,
           d.name AS driver_name, d.code AS driver_code, d.phone AS driver_phone
    FROM transport_trips t
    LEFT JOIN vehicles v ON v.id = t.vehicle_id
    LEFT JOIN drivers d ON d.id = t.driver_id
    WHERE t.id = ?
  `).get(id);
  if (!t) throw E.NOT_FOUND('chuyen');
  t.order = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(t.order_id);
  t.incidents = db.prepare('SELECT * FROM trip_incidents WHERE trip_id = ? ORDER BY id DESC').all(id);
  t.evidence = db.prepare("SELECT * FROM evidence_files WHERE entity_type = 'transport_trip' AND entity_id = ?")
    .all(id);
  t.booking = booking.findBookingForSource(db, 'TRANSPORT', id);
  return t;
}

/**
 * TRN-02: phan cong xe + tai xe. Chi tu UNASSIGNED.
 * Kiem tra tai trong, trang thai, trung lich voi ca van tai va thue (BR-07/08).
 * Tu choi thi khong tao booking mot phan.
 */
function assignTrip(db, { tripId, vehicleId, driverId, startAt, endAt }, actor) {
  const t = loadTrip(db, tripId);
  if (t.status !== 'UNASSIGNED') {
    throw E.INVALID_STATE(`Chỉ chuyến UNASSIGNED mới được phân công; chuyến đang ${t.status}`);
  }
  if (!validRange(startAt, endAt)) {
    throw E.VALIDATION('Khoảng lịch không hợp lệ: kết thúc phải lớn hơn bắt đầu', 'end_at');
  }

  const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(vehicleId);
  // BR-08: du tai trong theo khoi luong khai bao
  booking.assertVehicleEligible(vehicle, t.weight_kg);

  const driver = db.prepare('SELECT * FROM drivers WHERE id = ?').get(driverId);
  booking.assertDriverEligible(driver);

  const bookingId = booking.createBooking(db, {
    vehicleId, driverId, startAt, endAt, sourceType: 'TRANSPORT', sourceId: tripId, actor,
  });

  db.prepare(`
    UPDATE transport_trips SET vehicle_id = ?, driver_id = ?, planned_start = ?, planned_end = ?,
      status = 'ASSIGNED' WHERE id = ?
  `).run(vehicleId, driverId, startAt, endAt, tripId);

  audit.record(db, {
    entityType: 'transport_trip', entityId: tripId, action: 'ASSIGN', actor,
    before: { status: 'UNASSIGNED', vehicle_id: t.vehicle_id, driver_id: t.driver_id },
    after: { status: 'ASSIGNED', vehicle_id: vehicleId, driver_id: driverId, start_at: startAt, end_at: endAt },
  });
  return bookingId;
}

/**
 * TRN-02: doi hoac go phan cong. Chi truoc PICKED_UP.
 * Doi thanh cong giai phong lich cu va giu lich moi nhat quan;
 * doi that bai giu nguyen phan cong cu.
 */
function reassignTrip(db, { tripId, vehicleId, driverId, startAt, endAt, reason }, actor) {
  const t = loadTrip(db, tripId);
  if (t.status !== 'ASSIGNED') {
    throw E.INVALID_STATE(`Chi duoc doi phan cong truoc PICKED_UP; chuyen dang ${t.status}`);
  }
  const r = V.str(reason, 'reason', 'Lý do đổi phân công', { max: 2000 });
  if (!validRange(startAt, endAt)) {
    throw E.VALIDATION('Khoảng lịch không hợp lệ', 'end_at');
  }

  const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(vehicleId);
  booking.assertVehicleEligible(vehicle, t.weight_kg);
  const driver = db.prepare('SELECT * FROM drivers WHERE id = ?').get(driverId);
  booking.assertDriverEligible(driver);

  const oldBooking = t.booking;
  // Kiem tra xung dot, loai tru booking cua chinh chuyen nay
  const conflicts = booking.findConflicts(db, {
    vehicleId, driverId, startAt, endAt, excludeBookingId: oldBooking ? oldBooking.id : null,
  });
  if (conflicts.length > 0) {
    // That bai: giu nguyen phan cong cu
    const c = conflicts[0];
    const which = c.vehicle_id === vehicleId ? `Xe ${c.plate}` : `Tài xế ${c.driver_name}`;
    const srcName = c.source_type === 'TRANSPORT' ? `chuyến #${c.source_id}` : `đơn thuê #${c.source_id}`;
    const detail = c.status === 'IN_USE'
      ? `đang thực hiện ${srcName} từ ${fmtDateTime(c.start_at)} chưa hoàn tất/chưa trả (BR-09)`
      : `trùng lịch giữ ${srcName} (${fmtDateTime(c.start_at)} → ${fmtDateTime(c.end_at)})`;
    throw ruleError('BR-07',
      `${which} ${detail} (booking #${c.id}). Phân công cũ được giữ nguyên`);
  }

  if (oldBooking) booking.releaseBooking(db, oldBooking.id, 'Đổi phân công: ' + r);
  const newBookingId = booking.createBooking(db, {
    vehicleId, driverId, startAt, endAt, sourceType: 'TRANSPORT', sourceId: tripId, actor,
  });

  db.prepare(`
    UPDATE transport_trips SET vehicle_id = ?, driver_id = ?, planned_start = ?, planned_end = ?
    WHERE id = ?
  `).run(vehicleId, driverId, startAt, endAt, tripId);

  audit.record(db, {
    entityType: 'transport_trip', entityId: tripId, action: 'REASSIGN', actor,
    before: { vehicle_id: t.vehicle_id, driver_id: t.driver_id, start_at: t.planned_start, end_at: t.planned_end },
    after: { vehicle_id: vehicleId, driver_id: driverId, start_at: startAt, end_at: endAt },
    reason: r,
  });
  return newBookingId;
}

/** TRN-02: go phan cong, ve UNASSIGNED, giai phong lich. */
function unassignTrip(db, { tripId, reason }, actor) {
  const t = loadTrip(db, tripId);
  if (t.status !== 'ASSIGNED') {
    throw E.INVALID_STATE(`Chi duoc go phan cong truoc PICKED_UP; chuyen dang ${t.status}`);
  }
  const r = V.str(reason, 'reason', 'Lý do gỡ phân công', { max: 2000 });
  if (t.booking) booking.releaseBooking(db, t.booking.id, 'Gỡ phân công: ' + r);
  db.prepare(`
    UPDATE transport_trips SET vehicle_id = NULL, driver_id = NULL, status = 'UNASSIGNED' WHERE id = ?
  `).run(tripId);
  audit.record(db, {
    entityType: 'transport_trip', entityId: tripId, action: 'UNASSIGN', actor,
    before: { status: 'ASSIGNED', vehicle_id: t.vehicle_id, driver_id: t.driver_id },
    after: { status: 'UNASSIGNED', vehicle_id: null, driver_id: null }, reason: r,
  });
}

// ---------------------------------- Nhan hang / van chuyen (TRN-03)

/**
 * TRN-03: chi ASSIGNED moi ghi PICKED_UP.
 * BR-09: kiem tra xe/tai xe chua dang thuc hien viec khac.
 * Neu khoi luong thuc te vuot tai trong xe: khong xac nhan, giu ASSIGNED.
 */
function markPickedUp(db, { tripId, occurredAt, senderName, cargoCondition, note }, actor) {
  const t = loadTrip(db, tripId);
  if (t.status !== 'ASSIGNED') {
    throw E.INVALID_STATE(`Chỉ chuyến ASSIGNED mới ghi nhận nhận hàng; chuyến đang ${t.status}`);
  }
  if (!t.vehicle_id || !t.driver_id) {
    throw E.INVALID_STATE('Chuyến chưa được phân công xe/tài xế');
  }

  const at = V.actualTime(occurredAt, 'occurred_at', 'Thời điểm nhận hàng', nowIso());
  const sender = V.str(senderName, 'sender_name', 'Người bàn giao', { max: 200 });
  const cond = V.note(cargoCondition, 'cargo_condition', 'Tình trạng hàng', 500);
  // P1-1: route truyen note dang object { weight_kg_actual, text } (de kiem tai
  // trong) nhung van phai luu duoc ghi chu van ban vao audit - khong duoc de
  // V.note() bien object thanh "[object Object]". Van nhan note la chuoi/null
  // de tuong thich nguoc voi cac noi goi cu.
  const noteObj = note && typeof note === 'object' ? note : { text: note };
  const n = V.note(noteObj.text, 'note', 'Ghi chú chênh lệch', 2000);

  // TRN-03: khoi luong thuc te vuot tai trong => khong xac nhan
  if (noteObj.weight_kg_actual) {
    const actual = V.weightKg(noteObj.weight_kg_actual, 'weight_kg_actual', 'Khối lượng thực tế');
    const v = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(t.vehicle_id);
    if (actual > v.capacity_kg) {
      throw ruleError('BR-08',
        `Khoi luong thuc te ${actual} kg vuot tai trong xe ${v.plate} (${v.capacity_kg} kg). `
        + 'Giữ ASSIGNED để điều phối đổi nguồn lực');
    }
  }

  // BR-09: xe/tai xe chua dang thuc hien viec khac (ca van tai lan thue xe)
  const activeInUse = db.prepare(`
    SELECT * FROM resource_bookings
    WHERE status = 'IN_USE' AND (vehicle_id = ? OR driver_id = ?)
      AND NOT (source_type = 'TRANSPORT' AND source_id = ?)
  `).all(t.vehicle_id, t.driver_id, tripId);
  if (activeInUse.length > 0) {
    throw ruleError('BR-09',
      'Xe hoặc tài xế đang thực hiện một lượt khác (vận tải hoặc thuê xe) chưa hoàn tất/chưa nhận lại thực tế. Không thể bắt đầu chuyến này');
  }

  if (t.booking) booking.markInUse(db, t.booking.id);

  db.prepare(`
    UPDATE transport_trips SET status = 'PICKED_UP', picked_up_at = ?, sender_name = ? WHERE id = ?
  `).run(at, sender, tripId);

  // TRN-03: nhan hang lam don IN_PROGRESS
  db.prepare("UPDATE service_orders SET status = 'IN_PROGRESS', updated_at = ? WHERE id = ? AND status = 'CONFIRMED'")
    .run(nowIso(), t.order_id);

  audit.record(db, {
    entityType: 'transport_trip', entityId: tripId, action: 'PICKED_UP', actor,
    before: { status: 'ASSIGNED' }, after: { status: 'PICKED_UP', picked_up_at: at },
    reason: [cond, n].filter(Boolean).join(' | ') || null,
  });
}

/** TRN-03: chi PICKED_UP moi chuyen IN_TRANSIT. */
function markInTransit(db, { tripId, occurredAt }, actor) {
  const t = loadTrip(db, tripId);
  if (t.status !== 'PICKED_UP') {
    throw E.INVALID_STATE(`Chi chuyen PICKED_UP moi chuyen IN_TRANSIT; chuyen dang ${t.status}`);
  }
  const at = V.actualTime(occurredAt, 'occurred_at', 'Thời điểm bắt đầu vận chuyển', nowIso(), t.picked_up_at);
  db.prepare("UPDATE transport_trips SET status = 'IN_TRANSIT' WHERE id = ?").run(tripId);
  audit.record(db, {
    entityType: 'transport_trip', entityId: tripId, action: 'IN_TRANSIT', actor,
    before: { status: 'PICKED_UP' }, after: { status: 'IN_TRANSIT', at },
  });
}

// ---------------------------------- Giao hang / hoan tat (TRN-04)

/**
 * TRN-04: chi IN_TRANSIT moi xac nhan DELIVERED.
 * Can thoi diem giao, nguoi nhan, ket qua giao va it nhat mot tep bang chung.
 * Giao khong thanh cong: giu IN_TRANSIT va tao su co.
 */
function markDelivered(db, { tripId, occurredAt, receiverName, result, evidenceIds }, actor) {
  const t = loadTrip(db, tripId);
  if (t.status !== 'IN_TRANSIT') {
    throw E.INVALID_STATE(`Chi chuyen IN_TRANSIT moi xac nhan giao hang; chuyen dang ${t.status}`);
  }

  const res = V.oneOf(result, ['SUCCESS', 'FAILED'], 'result', 'Kết quả giao');
  if (res === 'FAILED') {
    throw ruleError('TRN-04', 'Giao khong thanh cong: giu IN_TRANSIT va tao su co (TRN-05)');
  }

  const at = V.actualTime(occurredAt, 'occurred_at', 'Thời điểm giao hàng', nowIso(), t.picked_up_at);
  const receiver = V.str(receiverName, 'receiver_name', 'Người nhận', { max: 200 });

  const files = db.prepare(`
    SELECT COUNT(*) AS c FROM evidence_files
    WHERE entity_type = 'transport_trip' AND entity_id = ? AND phase = 'DELIVERY'
  `).get(tripId).c;
  const provided = Array.isArray(evidenceIds) ? evidenceIds.length : 0;
  if (files + provided === 0) {
    throw ruleError('TRN-04', 'Cần ít nhất một tệp bằng chứng giao hàng (PDF/JPG/PNG)');
  }

  db.prepare(`
    UPDATE transport_trips SET status = 'DELIVERED', delivered_at = ?, receiver_name = ? WHERE id = ?
  `).run(at, receiver, tripId);

  audit.record(db, {
    entityType: 'transport_trip', entityId: tripId, action: 'DELIVERED', actor,
    before: { status: 'IN_TRANSIT' }, after: { status: 'DELIVERED', delivered_at: at, receiver },
  });
}

/**
 * TRN-04: DELIVERED -> COMPLETED khi du bang chung va khong con phu phi PENDING.
 * BR-06: hoan tat khong phu thuoc da thu du tien hay chua.
 */
function completeTrip(db, { tripId, releasedAt }, actor) {
  const t = loadTrip(db, tripId);
  if (t.status !== 'DELIVERED') {
    throw E.INVALID_STATE(`Chỉ chuyến DELIVERED mới hoàn tất; chuyến đang ${t.status}`);
  }

  const pending = db.prepare(`
    SELECT COUNT(*) AS c FROM order_surcharges WHERE order_id = ? AND status = 'PENDING'
  `).get(t.order_id).c;
  if (pending > 0) {
    throw ruleError('SAL-08', `Còn ${pending} đề nghị phụ phí PENDING, phải xử lý trước khi hoàn tất`);
  }

  const released = V.actualTime(releasedAt, 'released_at', 'Thời điểm giải phóng xe/tài xế', nowIso(), t.delivered_at);

  db.prepare(`
    UPDATE transport_trips SET status = 'COMPLETED', completed_at = ?, released_at = ? WHERE id = ?
  `).run(nowIso(), released, tripId);

  if (t.booking) booking.releaseBooking(db, t.booking.id, 'Hoàn tất chuyến');

  db.prepare("UPDATE service_orders SET status = 'COMPLETED', updated_at = ? WHERE id = ?")
    .run(nowIso(), t.order_id);

  audit.record(db, {
    entityType: 'transport_trip', entityId: tripId, action: 'COMPLETE', actor,
    before: { status: 'DELIVERED' }, after: { status: 'COMPLETED', released_at: released },
  });
  audit.record(db, {
    entityType: 'service_order', entityId: t.order_id, action: 'STATUS_CHANGE', actor,
    before: { status: 'IN_PROGRESS' }, after: { status: 'COMPLETED' },
  });
}

// -------------------------------------- Su co / tre (TRN-05)

function addIncident(db, { tripId, type, occurredAt, description, handler, etaFix }, actor) {
  const t = loadTrip(db, tripId);
  if (['COMPLETED', 'CANCELLED'].includes(t.status)) {
    throw E.INVALID_STATE('Không ghi sự cố cho chuyến đã kết thúc');
  }
  const ty = V.str(type, 'type', 'Loại sự cố', { max: 100 });
  const at = V.actualTime(occurredAt, 'occurred_at', 'Thời điểm sự cố', nowIso());
  const desc = V.str(description, 'description', 'Mô tả', { max: 2000 });
  const h = V.note(handler, 'handler', 'Người xử lý', 200);
  const eta = V.note(etaFix, 'eta_fix', 'Dự kiến khắc phục', 200);

  const info = db.prepare(`
    INSERT INTO trip_incidents (trip_id, type, occurred_at, description, handler, eta_fix, status, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)
  `).run(tripId, ty, at, desc, h, eta, actor ? actor.id : null, nowIso());
  audit.record(db, {
    entityType: 'transport_trip', entityId: tripId, action: 'INCIDENT_OPEN', actor,
    after: { incident_id: Number(info.lastInsertRowid), type: ty }, reason: desc,
  });
  return Number(info.lastInsertRowid);
}

function resolveIncident(db, { incidentId, resolution }, actor) {
  const inc = db.prepare('SELECT * FROM trip_incidents WHERE id = ?').get(incidentId);
  if (!inc) throw E.NOT_FOUND('su co');
  if (inc.status !== 'OPEN') throw E.INVALID_STATE('Su co da duoc dong');
  const res = V.str(resolution, 'resolution', 'Kết quả xử lý', { max: 2000 });
  db.prepare("UPDATE trip_incidents SET status = 'RESOLVED', resolution = ? WHERE id = ?")
    .run(res, incidentId);
  audit.record(db, {
    entityType: 'transport_trip', entityId: inc.trip_id, action: 'INCIDENT_RESOLVE', actor,
    before: { status: 'OPEN' }, after: { status: 'RESOLVED' }, reason: res,
  });
}

/**
 * TRN-05: cap nhat thoi gian ket thuc du kien. Kiem tra lai lich;
 * neu chong lich tiep theo, giu lich dang co va hien thi booking xung dot.
 */
function extendPlan(db, { tripId, plannedEnd, reason }, actor) {
  const t = loadTrip(db, tripId);
  if (['COMPLETED', 'CANCELLED'].includes(t.status)) {
    throw E.INVALID_STATE('Không đổi lịch chuyến đã kết thúc');
  }
  if (!validRange(t.planned_start, plannedEnd)) {
    throw E.VALIDATION('Thời gian kết thúc phải sau bắt đầu', 'planned_end');
  }
  const r = V.str(reason, 'reason', 'Lý do đổi lịch', { max: 2000 });

  const conflicts = booking.futureConflicts(db, {
    vehicleId: t.vehicle_id,
    driverId: t.driver_id,
    startAt: t.planned_start,
    endAt: plannedEnd,
    excludeBookingId: t.booking ? t.booking.id : null,
  });

  if (conflicts.length > 0) {
    const err = ruleError('BR-09',
      `Kéo dài sẽ chồng ${conflicts.length} lịch tiếp theo. Lịch hiện tại được giữ nguyên; `
      + 'điều phối cần dời/đi booking tương lai');
    err.details = { conflicts: conflicts.map((c) => ({
      booking_id: c.id, start_at: c.start_at, end_at: c.end_at,
      source_type: c.source_type, source_id: c.source_id,
    })) };
    throw err;
  }

  if (t.booking) {
    db.prepare('UPDATE resource_bookings SET end_at = ? WHERE id = ?').run(plannedEnd, t.booking.id);
  }
  db.prepare('UPDATE transport_trips SET planned_end = ? WHERE id = ?').run(plannedEnd, tripId);
  audit.record(db, {
    entityType: 'transport_trip', entityId: tripId, action: 'EXTEND_PLAN', actor,
    before: { planned_end: t.planned_end }, after: { planned_end: plannedEnd }, reason: r,
  });
}

/** Co qua han van hanh (TRN-05): hien tai vuot ket thuc cam ket ma chua ket thuc. */
function isOperationallyOverdue(trip, atIso = nowIso()) {
  if (['DELIVERED', 'COMPLETED', 'CANCELLED'].includes(trip.status)) return false;
  return new Date(atIso).getTime() > new Date(trip.planned_end).getTime();
}

module.exports = {
  normalizePlate, createVehicle, updateVehicleStatus, createDriver, updateDriverStatus,
  loadTrip, assignTrip, reassignTrip, unassignTrip,
  markPickedUp, markInTransit, markDelivered, completeTrip,
  addIncident, resolveIncident, extendPlan, isOperationallyOverdue,
};
