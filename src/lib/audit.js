'use strict';
/**
 * Audit (BR-17, ADM-04).
 * Moi lan doi trang thai/gia tri/phan cong/chung tu/quyen deu ghi:
 * nguoi thuc hien, thoi gian, doi tuong, hanh dong, gia tri truoc/sau, ly do.
 * Khong co API/UI sua/xoa audit.
 */

const { nowIso } = require('./time');

/**
 * @param {object} db
 * @param {object} entry
 * @param {string} entry.entityType
 * @param {string|number} entry.entityId
 * @param {string} entry.action
 * @param {object|null} entry.actor {id, display_name}
 * @param {object|null} entry.before
 * @param {object|null} entry.after
 * @param {string|null} entry.reason
 */
function record(db, entry) {
  const stmt = db.prepare(`
    INSERT INTO audit_log
      (entity_type, entity_id, action, actor_id, actor_name, before_json, after_json, reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    entry.entityType,
    String(entry.entityId),
    entry.action,
    entry.actor ? entry.actor.id : null,
    entry.actor ? entry.actor.display_name : 'system',
    entry.before ? JSON.stringify(entry.before) : null,
    entry.after ? JSON.stringify(entry.after) : null,
    entry.reason || null,
    nowIso()
  );
}

/** Chi giu cac truong thay doi de audit gon va khong lo du lieu thua. */
function diff(before, after) {
  if (!before || !after) return { before: before || null, after: after || null };
  const b = {};
  const a = {};
  let changed = false;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const k of keys) {
    const bv = before[k];
    const av = after[k];
    if (JSON.stringify(bv) !== JSON.stringify(av)) {
      b[k] = bv === undefined ? null : bv;
      a[k] = av === undefined ? null : av;
      changed = true;
    }
  }
  return changed ? { before: b, after: a } : { before: null, after: null };
}

function normalizePlate(v) {
  return String(v || '').toUpperCase().replace(/[\s.\-]/g, '');
}

/**
 * Giai ma nghiep vu (KH-, YC-, BG-, DH-, LO-, PN-/PX-/DC-/NK-/XK-, TT-, DT-, TX-, bien so, danh muc)
 * thanh danh sach { entityType, entityId }.
 */
function resolveCodeTarget(db, rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return [];

  const matches = [];
  const pushRows = (entityType, rows) => {
    for (const r of rows) {
      if (r && r.id !== undefined && r.id !== null) {
        matches.push({ entityType, entityId: String(r.id) });
      }
    }
  };

  if (code.startsWith('KH-')) {
    pushRows('customer', db.prepare('SELECT id FROM customers WHERE UPPER(code) = ?').all(code));
  } else if (code.startsWith('YC-')) {
    pushRows('service_request', db.prepare('SELECT id FROM service_requests WHERE UPPER(code) = ?').all(code));
  } else if (code.startsWith('BG-')) {
    pushRows('quote', db.prepare('SELECT id FROM quotes WHERE UPPER(code) = ?').all(code));
  } else if (code.startsWith('DH-')) {
    pushRows('service_order', db.prepare('SELECT id FROM service_orders WHERE UPPER(code) = ?').all(code));
  } else if (code.startsWith('LO-')) {
    pushRows('warehouse_lot', db.prepare('SELECT id FROM warehouse_lots WHERE UPPER(code) = ?').all(code));
  } else if (/^(PN|PX|DC|NK|XK)-/.test(code)) {
    pushRows('warehouse_document', db.prepare('SELECT id FROM warehouse_documents WHERE UPPER(code) = ?').all(code));
  } else if (/^(TT|DT)-/.test(code)) {
    pushRows('payment', db.prepare('SELECT id FROM payments WHERE UPPER(code) = ?').all(code));
  } else if (code.startsWith('TX-')) {
    pushRows('driver', db.prepare('SELECT id FROM drivers WHERE UPPER(code) = ?').all(code));
  } else {
    const plateNorm = normalizePlate(code);
    if (plateNorm) {
      pushRows('vehicle', db.prepare(
        'SELECT id FROM vehicles WHERE plate_norm = ? OR UPPER(plate) = ?'
      ).all(plateNorm, code));
    }
    try {
      const svc = db.prepare('SELECT code FROM service_catalog WHERE UPPER(code) = ?').all(code);
      for (const s of svc) matches.push({ entityType: 'catalog_service', entityId: String(s.code) });
    } catch { /* bang co the chua ton tai trong test don gian */ }
    try {
      pushRows('catalog_vehicle_type', db.prepare('SELECT id FROM vehicle_types WHERE UPPER(code) = ?').all(code));
    } catch { /* ignore */ }
    try {
      pushRows('catalog_unit', db.prepare('SELECT id FROM cargo_units WHERE UPPER(code) = ?').all(code));
    } catch { /* ignore */ }
  }

  return matches;
}

function list(db, filters = {}) {
  const where = [];
  const args = [];
  if (filters.entityType) { where.push('entity_type = ?'); args.push(filters.entityType); }
  if (filters.entityId) { where.push('entity_id = ?'); args.push(String(filters.entityId)); }
  if (filters.actorId) { where.push('actor_id = ?'); args.push(filters.actorId); }
  if (filters.action) { where.push('action = ?'); args.push(filters.action); }
  if (filters.from) { where.push('created_at >= ?'); args.push(filters.from); }
  if (filters.to) { where.push('created_at <= ?'); args.push(filters.to); }

  if (filters.code && String(filters.code).trim() !== '') {
    const targets = resolveCodeTarget(db, filters.code);
    if (targets.length === 0) return [];
    const grouped = new Map();
    for (const t of targets) {
      if (!grouped.has(t.entityType)) grouped.set(t.entityType, []);
      grouped.get(t.entityType).push(t.entityId);
    }
    const clauses = [];
    for (const [et, ids] of grouped.entries()) {
      clauses.push(`(entity_type = ? AND entity_id IN (${ids.map(() => '?').join(', ')}))`);
      args.push(et, ...ids);
    }
    where.push(`(${clauses.join(' OR ')})`);
  }

  const sql = `SELECT * FROM audit_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
               ORDER BY id DESC LIMIT ?`;
  args.push(filters.limit || 200);
  return db.prepare(sql).all(...args);
}

/**
 * Tra ve duong dan noi bo cho ban ghi audit (ADM-04).
 */
function entityLink(entityType, entityId, db = null) {
  const id = String(entityId ?? '').trim();
  if (!id) return null;
  switch (entityType) {
    case 'customer': return `/app/sales/customers/${id}`;
    case 'service_request': return `/app/sales/requests/${id}`;
    case 'quote': return `/app/sales/quotes/${id}`;
    case 'service_order': return `/app/sales/orders/${id}`;
    case 'transport_trip': return `/app/dispatch/trips/${id}`;
    case 'rental_record': return `/app/dispatch/rentals/${id}`;
    case 'warehouse_lot': return `/app/warehouse/lots/${id}`;
    case 'warehouse_document': return `/app/warehouse/docs/${id}`;
    case 'vehicle':
    case 'driver': return '/app/dispatch/vehicles';
    case 'user': return '/app/admin/users';
    case 'content_page': return '/app/admin/content';
    case 'catalog_service':
    case 'catalog_vehicle_type':
    case 'catalog_unit':
    case 'catalog_setting': return '/app/admin/catalog';
    case 'order_surcharge': {
      if (db) {
        try {
          const row = db.prepare('SELECT order_id FROM order_surcharges WHERE id = ?').get(Number(id));
          if (row && row.order_id) return `/app/sales/orders/${row.order_id}`;
        } catch { /* ignore */ }
      }
      return null;
    }
    case 'payment': {
      if (db) {
        try {
          const row = db.prepare('SELECT order_id FROM payments WHERE id = ?').get(Number(id));
          if (row && row.order_id) return `/app/finance/orders/${row.order_id}`;
        } catch { /* ignore */ }
      }
      return '/app/finance';
    }
    default: return null;
  }
}

module.exports = { record, diff, list, entityLink, resolveCodeTarget };
