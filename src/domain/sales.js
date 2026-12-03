'use strict';
/**
 * Khach hang (SAL-01) va yeu cau dich vu (SAL-02, SAL-03, PUB-02).
 */

const { nowIso } = require('../lib/time');
const { nextCode } = require('../lib/ids');
const { E, ruleError } = require('../lib/errors');
const V = require('../lib/validate');
const text = require('../lib/text');
const audit = require('../lib/audit');

// ---------------------------------------------------------------- Customer

function createCustomer(db, input, actor) {
  const type = V.oneOf(input.type, ['INDIVIDUAL', 'BUSINESS'], 'type', 'Loại khách');
  const name = V.str(input.name, 'name', 'Tên khách hàng');
  const contactName = V.str(input.contact_name, 'contact_name', 'Người liên hệ');
  const ph = V.phone(input.phone);
  const email = V.email(input.email);
  const address = V.note(input.address, 'address', 'Dia chi', 500);

  const now = nowIso();
  const code = nextCode(db, 'CUSTOMER', now);
  const info = db.prepare(`
    INSERT INTO customers
      (code, type, name, name_norm, contact_name, phone, phone_norm, email, address, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
  `).run(code, type, name, text.deaccent(name), contactName, ph.raw, ph.norm, email, address, now, now);

  const id = Number(info.lastInsertRowid);
  audit.record(db, {
    entityType: 'customer', entityId: id, action: 'CREATE', actor,
    after: { code, name, contact_name: contactName, phone: ph.raw, status: 'ACTIVE' },
  });
  return id;
}

/**
 * SAL-01: khi dien thoai/email trung ho so co san, canh bao va cho nhan vien
 * chon ho so hoac xac nhan tao rieng voi ly do. KHONG tu gop.
 */
function findDuplicateCandidates(db, { phone, email }) {
  const norm = phone ? V.phone(phone).norm : null;
  const out = [];
  if (norm) {
    out.push(...db.prepare('SELECT * FROM customers WHERE phone_norm = ?').all(norm));
  }
  if (email) {
    out.push(...db.prepare('SELECT * FROM customers WHERE lower(email) = lower(?)').all(email));
  }
  const seen = new Set();
  return out.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
}

function updateCustomer(db, id, input, actor) {
  const before = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!before) throw E.NOT_FOUND('khách hàng');

  // P1-6: form gui 'type' (required) nhung UPDATE truoc day bo quen cot nay
  const type = V.oneOf(input.type, ['INDIVIDUAL', 'BUSINESS'], 'type', 'Loại khách');
  const name = V.str(input.name, 'name', 'Tên khách hàng');
  const contactName = V.str(input.contact_name, 'contact_name', 'Người liên hệ');
  const ph = V.phone(input.phone);
  const email = V.email(input.email);
  const address = V.note(input.address, 'address', 'Dia chi', 500);

  db.prepare(`
    UPDATE customers SET type = ?, name = ?, name_norm = ?, contact_name = ?, phone = ?, phone_norm = ?,
      email = ?, address = ?, updated_at = ? WHERE id = ?
  `).run(type, name, text.deaccent(name), contactName, ph.raw, ph.norm, email, address, nowIso(), id);

  const after = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  const d = audit.diff(before, after);
  audit.record(db, {
    entityType: 'customer', entityId: id, action: 'UPDATE', actor,
    before: d.before, after: d.after,
  });
}

/** BR-16: ngung hoat dong, khong xoa; lich su van xem duoc. */
function deactivateCustomer(db, id, actor) {
  const before = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!before) throw E.NOT_FOUND('khách hàng');
  db.prepare("UPDATE customers SET status = 'INACTIVE', updated_at = ? WHERE id = ?").run(nowIso(), id);
  audit.record(db, {
    entityType: 'customer', entityId: id, action: 'DEACTIVATE', actor,
    before: { status: before.status }, after: { status: 'INACTIVE' },
  });
}

// --------------------------------------------------------- Service request

const SERVICE_TYPES = ['TRANSPORT', 'RENTAL', 'WAREHOUSE'];

/**
 * Truong bat buoc bo sung theo dich vu (PUB-02).
 * Tra ve payload da kiem tra.
 */
function validateServicePayload(serviceType, raw) {
  const p = raw || {};
  if (serviceType === 'TRANSPORT') {
    return {
      pickup_address: V.str(p.pickup_address, 'pickup_address', 'Điểm lấy hàng'),
      delivery_address: V.str(p.delivery_address, 'delivery_address', 'Điểm giao hàng'),
      cargo_desc: V.str(p.cargo_desc, 'cargo_desc', 'Tên/mô tả hàng'),
      weight_kg: V.weightKg(p.weight_kg, 'weight_kg', 'Khối lượng ước tính'),
      pickup_at: V.str(p.pickup_at, 'pickup_at', 'Thời gian lấy dự kiến'),
      volume_note: V.note(p.volume_note, 'volume_note', 'Thể tích', 200),
      storage_note: V.note(p.storage_note, 'storage_note', 'Yêu cầu bảo quản', 500),
    };
  }
  if (serviceType === 'RENTAL') {
    const startAt = V.str(p.start_at, 'start_at', 'Bắt đầu dự kiến');
    const endAt = V.str(p.end_at, 'end_at', 'Kết thúc dự kiến');
    if (!(new Date(endAt) > new Date(startAt))) {
      throw E.VALIDATION('Thời gian kết thúc phải sau thời gian bắt đầu', 'end_at');
    }
    return {
      vehicle_type: V.str(p.vehicle_type, 'vehicle_type', 'Loại xe mong muốn'),
      capacity_kg: V.positiveInt(p.capacity_kg, 'capacity_kg', 'Tải trọng mong muốn'),
      start_at: startAt,
      end_at: endAt,
      purpose: V.str(p.purpose, 'purpose', 'Mục đích sử dụng'),
    };
  }
  // WAREHOUSE
  const items = Array.isArray(p.items) ? p.items : [];
  if (items.length === 0) {
    throw E.VALIDATION('Cần ít nhất một dòng số lượng hàng', 'items');
  }
  const parsedItems = items.map((it, i) => ({
    item_name: V.str(it.item_name, `items[${i}].item_name`, `Tên hàng dòng ${i + 1}`),
    unit: V.str(it.unit, `items[${i}].unit`, `Đơn vị dòng ${i + 1}`, { max: 40 }),
    qty: V.positiveInt(it.qty, `items[${i}].qty`, `Số lượng dòng ${i + 1}`),
  }));
  return {
    cargo_desc: V.str(p.cargo_desc, 'cargo_desc', 'Tên/mô tả hàng'),
    items: parsedItems,
    expected_in_at: V.str(p.expected_in_at, 'expected_in_at', 'Thời gian nhập dự kiến'),
    expected_out_at: V.note(p.expected_out_at, 'expected_out_at', 'Thời gian xuất dự kiến', 60),
    weight_kg: p.weight_kg ? V.weightKg(p.weight_kg, 'weight_kg', 'Khối lượng') : null,
  };
}

/**
 * Tao yeu cau. Nguon WEBSITE khong tu tao khach hang chinh thuc (PUB-02).
 */
function createRequest(db, input, actor) {
  const serviceType = V.oneOf(input.service_type, SERVICE_TYPES, 'service_type', 'Loại dịch vụ');
  const source = V.oneOf(input.source || 'INTERNAL', ['WEBSITE', 'INTERNAL'], 'source', 'Nguon');
  const customerName = V.str(input.customer_name, 'customer_name', 'Tên khách hàng');
  const contactName = V.str(input.contact_name, 'contact_name', 'Người liên hệ');
  const ph = V.phone(input.phone);
  const email = V.email(input.email);
  const note = V.note(input.note, 'note', 'Ghi chu');
  const payload = validateServicePayload(serviceType, input.payload);

  const now = nowIso();
  const code = nextCode(db, 'REQUEST', now);
  const info = db.prepare(`
    INSERT INTO service_requests
      (code, service_type, source, customer_name, contact_name, phone, email, note,
       payload_json, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?, ?)
  `).run(code, serviceType, source, customerName, contactName, ph.raw, email, note,
    JSON.stringify(payload), now, now);

  const id = Number(info.lastInsertRowid);
  audit.record(db, {
    entityType: 'service_request', entityId: id, action: 'CREATE', actor,
    after: { code, service_type: serviceType, source, status: 'NEW' },
  });
  return id;
}

/** Chuyen trang thai yeu cau theo muc 4.1 SRS. */
const REQUEST_TRANSITIONS = {
  NEW: ['CLARIFYING', 'CLOSED_LOST'],
  CLARIFYING: ['QUOTING', 'CLOSED_LOST'],
  QUOTING: ['CLARIFYING', 'CLOSED_LOST', 'CONFIRMED'],
  CONFIRMED: [],
  CLOSED_LOST: [],
};

function changeRequestStatus(db, id, next, actor, reason) {
  const before = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(id);
  if (!before) throw E.NOT_FOUND('yeu cau');
  const allowed = REQUEST_TRANSITIONS[before.status] || [];
  if (!allowed.includes(next)) {
    throw E.INVALID_STATE(`Không thể chuyển yêu cầu từ ${before.status} sang ${next}`);
  }
  if (next === 'CLOSED_LOST' && !reason) {
    throw E.VALIDATION('Dong khong tiep can can ly do', 'reason');
  }
  db.prepare('UPDATE service_requests SET status = ?, closed_reason = ?, updated_at = ? WHERE id = ?')
    .run(next, next === 'CLOSED_LOST' ? reason : before.closed_reason, nowIso(), id);
  audit.record(db, {
    entityType: 'service_request', entityId: id, action: 'STATUS_CHANGE', actor,
    before: { status: before.status }, after: { status: next }, reason,
  });
}

/** SAL-02: gan khach hang ACTIVE truoc khi phat hanh bao gia. */
function linkCustomer(db, requestId, customerId, actor) {
  const req = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(requestId);
  if (!req) throw E.NOT_FOUND('yeu cau');
  const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  if (!cust) throw E.NOT_FOUND('khách hàng');
  if (cust.status !== 'ACTIVE') {
    throw ruleError('BR-16', 'Không thể gán khách hàng đã ngừng hoạt động');
  }
  db.prepare('UPDATE service_requests SET customer_id = ?, updated_at = ? WHERE id = ?')
    .run(customerId, nowIso(), requestId);
  audit.record(db, {
    entityType: 'service_request', entityId: requestId, action: 'LINK_CUSTOMER', actor,
    before: { customer_id: req.customer_id }, after: { customer_id: customerId },
  });
}

/** SAL-03: gan nguoi phu trach ACTIVE co vai tro SAL. */
function assignOwner(db, requestId, userId, actor) {
  const req = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(requestId);
  if (!req) throw E.NOT_FOUND('yeu cau');
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!u || u.status !== 'ACTIVE') throw E.VALIDATION('Nguoi phu trach phai dang ACTIVE', 'assigned_to');
  const hasSal = db.prepare("SELECT 1 FROM user_roles WHERE user_id = ? AND role_code = 'SAL'").get(userId);
  if (!hasSal) throw E.VALIDATION('Người phụ trách phải có vai trò SAL', 'assigned_to');

  db.prepare('UPDATE service_requests SET assigned_to = ?, updated_at = ? WHERE id = ?')
    .run(userId, nowIso(), requestId);
  audit.record(db, {
    entityType: 'service_request', entityId: requestId, action: 'ASSIGN_OWNER', actor,
    before: { assigned_to: req.assigned_to }, after: { assigned_to: userId },
  });
}

/** SAL-03: nhat ky trao doi, khong sua/xoa, chi bo sung dinh chinh. */
function addRequestEvent(db, requestId, kind, noteText, actor) {
  const req = db.prepare('SELECT id FROM service_requests WHERE id = ?').get(requestId);
  if (!req) throw E.NOT_FOUND('yeu cau');
  const kindV = V.oneOf(kind, ['PHONE', 'EMAIL', 'MEETING', 'NOTE', 'CORRECTION', 'CLARIFY'],
    'kind', 'Kênh liên hệ');
  const noteV = V.note(noteText, 'note', 'Nội dung', 2000);
  if (!noteV) throw E.VALIDATION('Nội dung trao đổi là bắt buộc', 'note');
  db.prepare('INSERT INTO request_events (request_id, kind, note, actor_id, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(requestId, kindV, noteV, actor ? actor.id : null, nowIso());
}

module.exports = {
  SERVICE_TYPES,
  createCustomer, findDuplicateCandidates, updateCustomer, deactivateCustomer,
  validateServicePayload, createRequest, changeRequestStatus, linkCustomer, assignOwner,
  addRequestEvent, REQUEST_TRANSITIONS,
};
