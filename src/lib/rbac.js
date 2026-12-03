'use strict';
/**
 * Ma tran quyen theo SRS muc 2.
 * Quyen hieu luc = tong quyen cua tat ca vai tro duoc gan.
 * MGR KHONG thay the SAL/DSP/WHS/FIN neu chua duoc gan vai tro do.
 * ADM khong mac nhien co quyen doc/sua giao dich kinh doanh.
 */

const ROLES = {
  GST: 'Khách truy cập',
  SAL: 'Kinh doanh',
  DSP: 'Điều phối',
  WHS: 'Nhân viên kho',
  FIN: 'Theo dõi thanh toán',
  MGR: 'Quản lý',
  ADM: 'Quản trị hệ thống',
};

/**
 * Moi quyen la mot chuoi hanh dong nghiep vu.
 * Dung o backend, khong chi an nut tren UI (SRS muc 2).
 */
const PERMISSIONS = {
  // Cong khai
  'public.browse': ['GST', 'SAL', 'DSP', 'WHS', 'FIN', 'MGR', 'ADM'],
  'public.submit_request': ['GST', 'SAL', 'DSP', 'WHS', 'FIN', 'MGR', 'ADM'],
  'public.lookup': ['GST', 'SAL', 'DSP', 'WHS', 'FIN', 'MGR', 'ADM'],

  // Kinh doanh (SAL)
  'customer.read': ['SAL', 'FIN', 'MGR'],
  'customer.write': ['SAL'],
  'request.read': ['SAL', 'MGR'],
  'request.write': ['SAL'],
  'request.assign': ['SAL'],
  'request.reissue_token': ['SAL'],
  'quote.read': ['SAL', 'FIN', 'MGR'],
  'quote.write': ['SAL'],
  'quote.send': ['SAL'],
  'quote.accept': ['SAL'],
  'order.read': ['SAL', 'DSP', 'FIN', 'MGR'],
  'order.cancel': ['MGR'],
  'order.cancel_request': ['SAL'],
  'surcharge.request': ['SAL', 'DSP', 'WHS'],
  'surcharge.decide': ['MGR'],

  // Van tai (DSP)
  'vehicle.read': ['DSP', 'SAL', 'MGR'],
  'vehicle.write': ['DSP'],
  'driver.read': ['DSP', 'SAL', 'MGR'],
  'driver.write': ['DSP'],
  'trip.read': ['DSP', 'SAL', 'MGR'],
  'trip.assign': ['DSP'],
  'trip.progress': ['DSP'],
  'trip.complete': ['DSP'],
  'trip.incident': ['DSP'],

  // Thue xe (DSP)
  'rental.read': ['DSP', 'SAL', 'MGR'],
  'rental.reserve': ['DSP'],
  'rental.handover': ['DSP'],
  'rental.return': ['DSP'],
  'rental.complete': ['DSP'],

  // Kho (WHS)
  'lot.read': ['WHS', 'SAL', 'DSP', 'MGR'],
  'lot.write': ['WHS'],
  'whdoc.read': ['WHS', 'SAL', 'DSP', 'MGR'],
  'whdoc.write': ['WHS'],
  'whdoc.post': ['WHS'],
  'whdoc.adjust_request': ['WHS'],
  'whdoc.adjust_approve': ['MGR'],
  'lot.complete': ['WHS'],

  // Thanh toan (FIN)
  'payment.read': ['FIN', 'SAL', 'MGR'],
  'payment.write': ['FIN'],
  'payment.reverse': ['FIN'],
  'receivable.read': ['FIN', 'SAL', 'MGR'],
  'due_date.update': ['FIN', 'SAL'],

  // Quan tri (ADM / MGR)
  'user.manage': ['ADM'],
  'catalog.manage': ['ADM'],
  'content.manage': ['ADM'],
  'audit.read': ['MGR', 'ADM'],
  'dashboard.read': ['MGR', 'SAL', 'DSP', 'WHS', 'FIN', 'ADM'],
  'report.export': ['ADM', 'MGR', 'SAL', 'DSP', 'WHS', 'FIN'],

  // Stage 2 AI (SRI & OKA)
  'ai.sri.use': ['SAL', 'MGR'],
  'ai.oka.use': ['SAL', 'DSP', 'WHS', 'FIN', 'MGR', 'ADM'],
  'ai.monitor.read': ['MGR', 'ADM'],
  'ai.knowledge.manage': ['ADM', 'MGR'],
};

function rolesOf(user) {
  return user && Array.isArray(user.roles) ? user.roles : [];
}

/** Kiem tra mot quyen. Tra ve boolean. */
function can(user, permission) {
  const allowed = PERMISSIONS[permission];
  if (!allowed) throw new Error('Quyền không được định nghĩa: ' + permission);
  const roles = rolesOf(user);
  return roles.some((r) => allowed.includes(r));
}

/** Kiem tra nhieu quyen cung luc (tat ca). */
function canAll(user, permissions) {
  return permissions.every((p) => can(user, p));
}

/** Kiem tra bat ky quyen nao. */
function canAny(user, permissions) {
  return permissions.some((p) => can(user, p));
}

/** Tra ve danh sach quyen cua user, de render menu. */
function permissionsOf(user) {
  const out = [];
  for (const [perm, roles] of Object.entries(PERMISSIONS)) {
    if (rolesOf(user).some((r) => roles.includes(r))) out.push(perm);
  }
  return out;
}

/**
 * SAL-08: Kiem tra quyen de nghi phu phi theo loai dich vu don hang.
 * - SAL: ca 3 loai dich vu
 * - DSP: TRANSPORT | RENTAL
 * - WHS: WAREHOUSE
 */
function canRequestSurchargeForService(user, serviceType) {
  if (!can(user, 'surcharge.request')) return false;
  const roles = rolesOf(user);
  if (roles.includes('SAL')) return true;
  if (roles.includes('DSP') && (serviceType === 'TRANSPORT' || serviceType === 'RENTAL')) return true;
  if (roles.includes('WHS') && serviceType === 'WAREHOUSE') return true;
  return false;
}

/**
 * Kiem tra quyen xem chi tiet don dich vu tai /app/sales/orders/:id.
 * - SAL, FIN, MGR: tat ca don
 * - DSP: chi don TRANSPORT | RENTAL
 * - WHS, ADM: false (WHS xem don kho qua lo va chuyen noi qua /app/warehouse/linked-transport/:orderId)
 */
function canViewOrderDetail(user, order) {
  if (!can(user, 'order.read')) return false;
  const roles = rolesOf(user);
  if (roles.some((r) => r === 'SAL' || r === 'FIN' || r === 'MGR')) return true;
  if (roles.includes('DSP')) {
    return !!order && (order.service_type === 'TRANSPORT' || order.service_type === 'RENTAL');
  }
  return false;
}

/**
 * ADM-05: Kiem tra quyen truy cap tung chi so drill-down tren dashboard.
 */
function canAccessDashboardMetric(user, metric) {
  if (!can(user, 'dashboard.read')) return false;
  if (metric === 'orders_new' || metric === 'orders_completed') {
    return can(user, 'order.read');
  }
  if (metric === 'payments' || metric === 'outstanding') {
    return can(user, 'receivable.read');
  }
  return false;
}

/**
 * ADM-06: Kiem tra quyen xuat CSV theo tung loai bao cao.
 */
function canExportReportKind(user, kind) {
  if (!can(user, 'report.export')) return false;
  if (kind === 'orders') return can(user, 'order.read');
  if (kind === 'receivables') return can(user, 'receivable.read');
  if (kind === 'schedule') return can(user, 'vehicle.read');
  if (kind === 'stock') return can(user, 'lot.read');
  return false;
}

module.exports = {
  ROLES,
  PERMISSIONS,
  can,
  canAll,
  canAny,
  permissionsOf,
  canRequestSurchargeForService,
  canViewOrderDetail,
  canAccessDashboardMetric,
  canExportReportKind,
};
