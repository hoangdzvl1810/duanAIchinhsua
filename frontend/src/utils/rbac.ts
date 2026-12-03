// ============================================================================
// MA TRẬN PHÂN QUYỀN ĐA VAI TRÒ (RBAC) — ĐỒNG BỘ SRS MỤC 2
// Quyền hiệu lực = Hợp (Union) tất cả vai trò đang kích hoạt của tài khoản.
// MGR không mặc nhiên thay thế SAL/DSP/WHS/FIN nếu không giữ vai trò đó.
// ============================================================================

import type { RoleCode, ServiceType } from '../types/domain';

export const ROLE_META: Record<
  RoleCode,
  { code: RoleCode; name: string; shortDesc: string; badgeClass: string }
> = {
  GST: {
    code: 'GST',
    name: 'Khách công khai',
    shortDesc: 'Xem cổng dịch vụ, gửi yêu cầu & tra cứu tiến độ bằng token',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  SAL: {
    code: 'SAL',
    name: 'Kinh doanh',
    shortDesc: 'Khách hàng, tiếp nhận yêu cầu, lập báo giá, sinh đơn & đề xuất phụ phí',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  DSP: {
    code: 'DSP',
    name: 'Điều phối',
    shortDesc: 'Đội xe, tài xế, lịch nguồn lực, điều phối chuyến & thuê xe tự lái',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  WHS: {
    code: 'WHS',
    name: 'Nhân viên kho',
    shortDesc: 'Quản lý lô hàng, phiếu nhập/xuất từng phần, yêu cầu điều chỉnh & đóng lô',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  FIN: {
    code: 'FIN',
    name: 'Theo dõi thanh toán',
    shortDesc: 'Quản lý công nợ, ghi thu tiền mặt/CK, đảo khoản thu & hạn thanh toán',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  MGR: {
    code: 'MGR',
    name: 'Quản lý',
    shortDesc: 'Duyệt phụ phí, duyệt điều chỉnh kho, chốt hủy đơn, xem báo cáo & Audit',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  ADM: {
    code: 'ADM',
    name: 'Quản trị hệ thống',
    shortDesc: 'Tài khoản, đa vai trò, danh mục dùng chung, CMS cổng công khai & Audit',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

export type PermissionKey =
  | 'public.browse'
  | 'customer.read'
  | 'customer.write'
  | 'request.read'
  | 'request.write'
  | 'quote.read'
  | 'quote.write'
  | 'order.read'
  | 'order.cancel_request'
  | 'order.cancel'
  | 'surcharge.request'
  | 'surcharge.decide'
  | 'vehicle.read'
  | 'vehicle.write'
  | 'trip.read'
  | 'trip.manage'
  | 'rental.read'
  | 'rental.manage'
  | 'warehouse.read'
  | 'warehouse.write'
  | 'warehouse.adjust_approve'
  | 'finance.read'
  | 'finance.write'
  | 'finance.reverse'
  | 'duedate.update'
  | 'cms.manage'
  | 'user.manage'
  | 'catalog.manage'
  | 'audit.read'
  | 'dashboard.read'
  | 'report.export';

export const PERMISSION_MATRIX: Record<PermissionKey, RoleCode[]> = {
  'public.browse': ['GST', 'SAL', 'DSP', 'WHS', 'FIN', 'MGR', 'ADM'],
  'customer.read': ['SAL', 'FIN', 'MGR'],
  'customer.write': ['SAL'],
  'request.read': ['SAL', 'MGR'],
  'request.write': ['SAL'],
  'quote.read': ['SAL', 'FIN', 'MGR'],
  'quote.write': ['SAL'],
  'order.read': ['SAL', 'DSP', 'FIN', 'MGR'],
  'order.cancel_request': ['SAL'],
  'order.cancel': ['MGR'],
  'surcharge.request': ['SAL', 'DSP', 'WHS'],
  'surcharge.decide': ['MGR'],
  'vehicle.read': ['DSP', 'SAL', 'MGR'],
  'vehicle.write': ['DSP'],
  'trip.read': ['DSP', 'SAL', 'MGR'],
  'trip.manage': ['DSP'],
  'rental.read': ['DSP', 'SAL', 'MGR'],
  'rental.manage': ['DSP'],
  'warehouse.read': ['WHS', 'SAL', 'DSP', 'MGR'],
  'warehouse.write': ['WHS'],
  'warehouse.adjust_approve': ['MGR'],
  'finance.read': ['FIN', 'SAL', 'MGR'],
  'finance.write': ['FIN'],
  'finance.reverse': ['FIN'],
  'duedate.update': ['FIN', 'SAL'],
  'cms.manage': ['ADM'],
  'user.manage': ['ADM'],
  'catalog.manage': ['ADM'],
  'audit.read': ['ADM', 'MGR'],
  'dashboard.read': ['SAL', 'DSP', 'WHS', 'FIN', 'MGR', 'ADM'],
  'report.export': ['SAL', 'DSP', 'WHS', 'FIN', 'MGR', 'ADM'],
};

export function hasPermission(roles: RoleCode[], perm: PermissionKey): boolean {
  const allowed = PERMISSION_MATRIX[perm];
  return roles.some((r) => allowed.includes(r));
}

export function hasAnyPermission(roles: RoleCode[], perms: PermissionKey[]): boolean {
  return perms.some((p) => hasPermission(roles, p));
}

/**
 * Kiểm tra quyền đề xuất phụ phí theo loại dịch vụ của đơn (SAL-08):
 * - SAL: mọi loại dịch vụ
 * - DSP: Vận tải & Thuê xe
 * - WHS: Kho trung chuyển
 */
export function canProposeSurcharge(roles: RoleCode[], serviceType: ServiceType): boolean {
  if (roles.includes('SAL')) return true;
  if (roles.includes('DSP') && (serviceType === 'TRANSPORT' || serviceType === 'RENTAL')) {
    return true;
  }
  if (roles.includes('WHS') && serviceType === 'WAREHOUSE') {
    return true;
  }
  return false;
}

export type ExportReportKind = 'orders' | 'receivables' | 'schedule' | 'stock';

export function canExportKind(roles: RoleCode[], kind: ExportReportKind): boolean {
  if (!hasPermission(roles, 'report.export')) return false;
  switch (kind) {
    case 'orders':
      return hasPermission(roles, 'order.read');
    case 'receivables':
      return hasPermission(roles, 'finance.read');
    case 'schedule':
      return hasPermission(roles, 'vehicle.read');
    case 'stock':
      return hasPermission(roles, 'warehouse.read');
    default:
      return false;
  }
}
