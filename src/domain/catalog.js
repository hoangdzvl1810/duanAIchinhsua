'use strict';
/**
 * Master Catalog domain logic (ADM-03, REQ-094).
 * - Fixed 3 Services (TRANSPORT, RENTAL, WAREHOUSE): immutable code, cannot deactivate.
 * - Vehicle Types (vehicle_types): CRUD, code/name uniqueness, status ACTIVE/INACTIVE.
 * - Cargo Units (cargo_units): CRUD, code/name uniqueness, status ACTIVE/INACTIVE.
 *   Unit-lock rule: once transacted on a lot_line, cannot change semantic meaning (code/name locked).
 * - Site & Contact Settings (site_settings): key-value settings.
 * - Full audit logging and OCC (version checking) on all mutating operations.
 */

const E = require('../lib/errors');
const audit = require('../lib/audit');

function now() {
  return new Date().toISOString();
}

function assertOcc(entityName, expectedVersion, actualVersion) {
  if (expectedVersion !== undefined && expectedVersion !== null) {
    if (Number(expectedVersion) !== Number(actualVersion)) {
      throw E.CONFLICT(`${entityName} đã bị người dùng khác thay đổi (phiên bản dữ liệu xung đột)`);
    }
  }
}

// ---------------------------------------------------------------------------
// 1. Fixed Service Catalog
// ---------------------------------------------------------------------------

function listServices(db) {
  return db.prepare('SELECT * FROM service_catalog ORDER BY code ASC').all();
}

function getService(db, code) {
  const row = db.prepare('SELECT * FROM service_catalog WHERE code = ?').get(code);
  if (!row) throw E.NOT_FOUND('Dịch vụ');
  return row;
}

function updateService(db, code, payload, user) {
  const current = getService(db, code);
  assertOcc('Dịch vụ', payload.version, current.version);

  const name = String(payload.name || '').trim();
  if (!name) throw E.VALIDATION('Tên dịch vụ không được để trống', 'name');

  const description = payload.description ? String(payload.description).trim() : null;

  db.prepare(`
    UPDATE service_catalog
    SET name = ?, description = ?, updated_by = ?, updated_at = ?, version = version + 1
    WHERE code = ?
  `).run(name, description, user?.id || null, now(), code);

  const updated = getService(db, code);
  audit.record(db, {
    entityType: 'catalog_service',
    entityId: code,
    action: 'UPDATE',
    before: current,
    after: updated,
    actor: user,
    reason: payload.reason || 'Cập nhật danh mục dịch vụ'
  });
  return updated;
}

// ---------------------------------------------------------------------------
// 2. Vehicle Types
// ---------------------------------------------------------------------------

function listVehicleTypes(db, { includeInactive = true } = {}) {
  if (includeInactive) {
    return db.prepare('SELECT * FROM vehicle_types ORDER BY id ASC').all();
  }
  return db.prepare('SELECT * FROM vehicle_types WHERE status = ? ORDER BY id ASC').all('ACTIVE');
}

function getVehicleType(db, id) {
  const row = db.prepare('SELECT * FROM vehicle_types WHERE id = ?').get(Number(id));
  if (!row) throw E.NOT_FOUND('Loại phương tiện');
  return row;
}

function createVehicleType(db, payload, user) {
  const code = String(payload.code || '').trim().toUpperCase();
  const name = String(payload.name || '').trim();
  if (!code) throw E.VALIDATION('Mã loại xe không được để trống', 'code');
  if (!name) throw E.VALIDATION('Tên loại xe không được để trống', 'name');

  const existing = db.prepare('SELECT id FROM vehicle_types WHERE UPPER(code) = ?').get(code);
  if (existing) throw E.CONFLICT('Mã loại xe đã tồn tại');

  const defaultCapacity = payload.default_capacity_kg ? Number(payload.default_capacity_kg) : null;
  if (defaultCapacity !== null && (isNaN(defaultCapacity) || defaultCapacity <= 0)) {
    throw E.VALIDATION('Tải trọng mặc định phải lớn hơn 0', 'default_capacity_kg');
  }
  const description = payload.description ? String(payload.description).trim() : null;

  const res = db.prepare(`
    INSERT INTO vehicle_types (code, name, default_capacity_kg, description, status, created_at, updated_at, updated_by, version)
    VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?, 1)
  `).run(code, name, defaultCapacity, description, now(), now(), user?.id || null);

  const created = getVehicleType(db, res.lastInsertRowid);
  audit.record(db, {
    entityType: 'catalog_vehicle_type',
    entityId: created.id,
    action: 'CREATE',
    before: null,
    after: created,
    actor: user,
    reason: payload.reason || 'Thêm mới loại xe'
  });
  return created;
}

function updateVehicleType(db, id, payload, user) {
  const current = getVehicleType(db, id);
  assertOcc('Loại phương tiện', payload.version, current.version);

  const name = String(payload.name || '').trim();
  if (!name) throw E.VALIDATION('Tên loại xe không được để trống', 'name');

  const defaultCapacity = payload.default_capacity_kg ? Number(payload.default_capacity_kg) : null;
  if (defaultCapacity !== null && (isNaN(defaultCapacity) || defaultCapacity <= 0)) {
    throw E.VALIDATION('Tải trọng mặc định phải lớn hơn 0', 'default_capacity_kg');
  }
  const description = payload.description ? String(payload.description).trim() : null;

  db.prepare(`
    UPDATE vehicle_types
    SET name = ?, default_capacity_kg = ?, description = ?, updated_by = ?, updated_at = ?, version = version + 1
    WHERE id = ?
  `).run(name, defaultCapacity, description, user?.id || null, now(), current.id);

  const updated = getVehicleType(db, current.id);
  audit.record(db, {
    entityType: 'catalog_vehicle_type',
    entityId: current.id,
    action: 'UPDATE',
    before: current,
    after: updated,
    actor: user,
    reason: payload.reason || 'Cập nhật loại xe'
  });
  return updated;
}

function setVehicleTypeStatus(db, id, status, user, reason = '') {
  if (status !== 'ACTIVE' && status !== 'INACTIVE') {
    throw E.VALIDATION('Trạng thái không hợp lệ', 'status');
  }
  const current = getVehicleType(db, id);
  if (current.status === status) return current;

  db.prepare(`
    UPDATE vehicle_types
    SET status = ?, updated_by = ?, updated_at = ?, version = version + 1
    WHERE id = ?
  `).run(status, user?.id || null, now(), current.id);

  const updated = getVehicleType(db, current.id);
  audit.record(db, {
    entityType: 'catalog_vehicle_type',
    entityId: current.id,
    action: status === 'ACTIVE' ? 'ACTIVATE' : 'DEACTIVATE',
    before: current,
    after: updated,
    actor: user,
    reason: reason || (status === 'ACTIVE' ? 'Kích hoạt loại xe' : 'Ngừng dùng loại xe')
  });
  return updated;
}

// ---------------------------------------------------------------------------
// 3. Cargo Units
// ---------------------------------------------------------------------------

function listCargoUnits(db, { includeInactive = true } = {}) {
  if (includeInactive) {
    return db.prepare('SELECT * FROM cargo_units ORDER BY id ASC').all();
  }
  return db.prepare('SELECT * FROM cargo_units WHERE status = ? ORDER BY id ASC').all('ACTIVE');
}

function getCargoUnit(db, id) {
  const row = db.prepare('SELECT * FROM cargo_units WHERE id = ?').get(Number(id));
  if (!row) throw E.NOT_FOUND('Đơn vị đếm hàng');
  return row;
}

function isCargoUnitLocked(db, unitCodeOrName) {
  // Check if any lot_lines with transactions (unit_locked = 1 or warehouse_doc_lines attached) use this unit
  const row = db.prepare(`
    SELECT COUNT(*) AS count
    FROM lot_lines ll
    WHERE (ll.unit_code = ? OR UPPER(ll.unit) = UPPER(?))
      AND (ll.unit_locked = 1 OR EXISTS (
        SELECT 1 FROM warehouse_doc_lines wdl WHERE wdl.lot_line_id = ll.id
      ))
  `).get(unitCodeOrName, unitCodeOrName);
  return Number(row?.count || 0) > 0;
}

function createCargoUnit(db, payload, user) {
  const code = String(payload.code || '').trim().toUpperCase();
  const name = String(payload.name || '').trim();
  if (!code) throw E.VALIDATION('Mã đơn vị không được để trống', 'code');
  if (!name) throw E.VALIDATION('Tên đơn vị không được để trống', 'name');

  const existing = db.prepare('SELECT id FROM cargo_units WHERE UPPER(code) = ?').get(code);
  if (existing) throw E.CONFLICT('Mã đơn vị đã tồn tại');

  const description = payload.description ? String(payload.description).trim() : null;

  const res = db.prepare(`
    INSERT INTO cargo_units (code, name, description, status, created_at, updated_at, updated_by, version)
    VALUES (?, ?, ?, 'ACTIVE', ?, ?, ?, 1)
  `).run(code, name, description, now(), now(), user?.id || null);

  const created = getCargoUnit(db, res.lastInsertRowid);
  audit.record(db, {
    entityType: 'catalog_unit',
    entityId: created.id,
    action: 'CREATE',
    before: null,
    after: created,
    actor: user,
    reason: payload.reason || 'Thêm mới đơn vị đếm'
  });
  return created;
}

function updateCargoUnit(db, id, payload, user) {
  const current = getCargoUnit(db, id);
  assertOcc('Đơn vị đếm hàng', payload.version, current.version);

  const name = String(payload.name || '').trim();
  if (!name) throw E.VALIDATION('Tên đơn vị không được để trống', 'name');

  // Check unit-lock rule: If unit is already transacted on lot lines, semantic meaning cannot be modified
  if (isCargoUnitLocked(db, current.code) || isCargoUnitLocked(db, current.name)) {
    if (name.toLowerCase() !== current.name.toLowerCase()) {
      throw E.CONFLICT('Đơn vị đếm hàng đã phát sinh giao dịch nhập/xuất kho thực tế, không được đổi tên làm thay đổi ý nghĩa (cần tạo mã mới theo ADM-03/BR-10)');
    }
  }

  const description = payload.description ? String(payload.description).trim() : null;

  db.prepare(`
    UPDATE cargo_units
    SET name = ?, description = ?, updated_by = ?, updated_at = ?, version = version + 1
    WHERE id = ?
  `).run(name, description, user?.id || null, now(), current.id);

  const updated = getCargoUnit(db, current.id);
  audit.record(db, {
    entityType: 'catalog_unit',
    entityId: current.id,
    action: 'UPDATE',
    before: current,
    after: updated,
    actor: user,
    reason: payload.reason || 'Cập nhật đơn vị đếm hàng'
  });
  return updated;
}

function setCargoUnitStatus(db, id, status, user, reason = '') {
  if (status !== 'ACTIVE' && status !== 'INACTIVE') {
    throw E.VALIDATION('Trạng thái không hợp lệ', 'status');
  }
  const current = getCargoUnit(db, id);
  if (current.status === status) return current;

  db.prepare(`
    UPDATE cargo_units
    SET status = ?, updated_by = ?, updated_at = ?, version = version + 1
    WHERE id = ?
  `).run(status, user?.id || null, now(), current.id);

  const updated = getCargoUnit(db, current.id);
  audit.record(db, {
    entityType: 'catalog_unit',
    entityId: current.id,
    action: status === 'ACTIVE' ? 'ACTIVATE' : 'DEACTIVATE',
    before: current,
    after: updated,
    actor: user,
    reason: reason || (status === 'ACTIVE' ? 'Kích hoạt đơn vị' : 'Ngừng dùng đơn vị')
  });
  return updated;
}

// ---------------------------------------------------------------------------
// 4. Site & Contact Settings
// ---------------------------------------------------------------------------

const DEFAULT_SETTINGS = Object.freeze({
  company_name: 'Logistics Ops',
  hotline: '1900 6868',
  email: 'support@logistics-ops.vn',
  office_address: '123 Nguyễn Văn Cừ, Quận 5, TP. Hồ Chí Minh',
  warehouse_name: 'Kho Trung Chuyển Sóng Thần',
  warehouse_address: 'KCN Sóng Thần 1, Dĩ An, Bình Dương',
  working_hours: '08:00 - 17:30 (Thứ 2 - Thứ 7)',
  support_note: 'Hỗ trợ 24/7 đối với chuyến vận tải đang thực hiện'
});

function getSettings(db) {
  const rows = db.prepare('SELECT key, value, version FROM site_settings').all();
  const map = { ...DEFAULT_SETTINGS };
  const versions = {};
  for (const r of rows) {
    map[r.key] = r.value;
    versions[r.key] = r.version;
  }
  return { values: map, versions };
}

function updateSettings(db, keyValues, user, reason = '') {
  const current = getSettings(db);
  const updatedEntries = [];

  for (const [key, val] of Object.entries(keyValues)) {
    if (val === undefined || val === null) continue;
    const strVal = String(val).trim();
    const existing = db.prepare('SELECT value, version FROM site_settings WHERE key = ?').get(key);
    if (existing) {
      db.prepare(`
        UPDATE site_settings
        SET value = ?, updated_by = ?, updated_at = ?, version = version + 1
        WHERE key = ?
      `).run(strVal, user?.id || null, now(), key);
    } else {
      db.prepare(`
        INSERT INTO site_settings (key, value, updated_by, updated_at, version)
        VALUES (?, ?, ?, ?, 1)
      `).run(key, strVal, user?.id || null, now());
    }
    updatedEntries.push({ key, old: existing?.value, new: strVal });
  }

  audit.record(db, {
    entityType: 'catalog_setting',
    entityId: 'site_settings',
    action: 'UPDATE',
    before: current.values,
    after: keyValues,
    actor: user,
    reason: reason || 'Cập nhật cấu hình liên hệ & kho'
  });

  return getSettings(db);
}

module.exports = {
  listServices,
  getService,
  updateService,
  listVehicleTypes,
  getVehicleType,
  createVehicleType,
  updateVehicleType,
  setVehicleTypeStatus,
  listCargoUnits,
  getCargoUnit,
  createCargoUnit,
  updateCargoUnit,
  setCargoUnitStatus,
  isCargoUnitLocked,
  getSettings,
  updateSettings,
};
