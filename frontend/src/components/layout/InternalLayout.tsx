// ============================================================================
// INTERNAL ENTERPRISE APP SHELL — Chuẩn hóa cho màn hình 1366x768 (không tràn ngang)
// Sidebar lọc tự động theo quyền hiện tại, Topbar hiển thị đa vai trò, thời gian
// cập nhật Snapshot (Asia/Ho_Chi_Minh) và cảnh báo phiên / thao tác chờ xử lý.
// ============================================================================

import React, { useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Boxes,
  CalendarClock,
  ClipboardList,
  Clock,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Globe,
  Inbox,
  KeyRound,
  Lock,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Truck,
  Users,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import { hasPermission, type PermissionKey, ROLE_META } from '../../utils/rbac';
import { formatSnapshotTimeVN, getTodayDateVN } from '../../utils/format';
import { computeOrderReceivable } from '../../mocks/mockApi';

interface NavItemConfig {
  to: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  permission: PermissionKey;
  badgeCount?: number;
  badgeTone?: 'amber' | 'rose' | 'blue';
  end?: boolean;
}

interface NavGroupConfig {
  groupLabel: string;
  items: NavItemConfig[];
}

export const InternalLayout: React.FC = () => {
  const [collapsed, setCollapsed] = useState(false);
  const navigate = useNavigate();
  const {
    db,
    currentUser,
    activeRoles,
    snapshotAt,
    sessionRemainingMinutes,
    sessionExpiredBanner,
    refreshSnapshot,
    renewSession,
    logoutToPublic,
  } = useAppStore();

  // Tính nhanh các chỉ số cảnh báo vận hành để gắn badge trực quan trên menu & topbar
  const counters = useMemo(() => {
    const newRequests = db.serviceRequests.filter((r) => r.status === 'NEW').length;
    const pendingSurcharges = db.surcharges.filter((s) => s.status === 'PENDING').length;
    const pendingCancelOrders = db.serviceOrders.filter(
      (o) => o.status !== 'CANCELLED' && o.cancelRequest?.status === 'PENDING'
    ).length;
    const pendingWhAdjusts = db.warehouseDocs.filter(
      (d) => d.docType === 'ADJUST' && d.adjustmentApprovalStatus === 'PENDING_APPROVAL'
    ).length;
    const nowMs = Date.now();
    const overdueTrips = db.trips.filter(
      (t) =>
        !['DELIVERED', 'COMPLETED', 'CANCELLED'].includes(t.status) &&
        new Date(t.plannedEnd).getTime() < nowMs
    ).length;
    const lateRentals = db.rentals.filter(
      (r) => r.status === 'HANDED_OVER' && new Date(r.periodEnd).getTime() < nowMs
    ).length;
    const today = getTodayDateVN();
    const overdueReceivables = db.serviceOrders.filter((o) => {
      if (o.status === 'CANCELLED' || today <= o.dueDate) return false;
      const rec = computeOrderReceivable(db, o.id);
      return rec ? rec.remainingAmount > 0 : false;
    }).length;

    return {
      newRequests,
      pendingSurcharges,
      pendingCancelOrders,
      pendingWhAdjusts,
      overdueTrips,
      lateRentals,
      overdueReceivables,
    };
  }, [db]);

  const navGroups: NavGroupConfig[] = useMemo(
    () => [
      {
        groupLabel: 'Tổng quan & Điều hành',
        items: [
          {
            to: '/app',
            label: 'Dashboard Tổng quan',
            icon: BarChart3,
            permission: 'dashboard.read',
            end: true,
          },
        ],
      },
      {
        groupLabel: 'Kinh doanh & Đơn hàng',
        items: [
          {
            to: '/app/requests',
            label: 'Hộp yêu cầu dịch vụ',
            icon: Inbox,
            permission: 'request.read',
            badgeCount: counters.newRequests,
            badgeTone: 'blue',
          },
          {
            to: '/app/quotes',
            label: 'Báo giá & Phiên bản',
            icon: FileText,
            permission: 'quote.read',
          },
          {
            to: '/app/orders',
            label: 'Đơn dịch vụ & Phụ phí',
            icon: ClipboardList,
            permission: 'order.read',
            badgeCount: counters.pendingSurcharges + counters.pendingCancelOrders,
            badgeTone: 'amber',
          },
          {
            to: '/app/customers',
            label: 'Khách hàng (CRM)',
            icon: Users,
            permission: 'customer.read',
          },
        ],
      },
      {
        groupLabel: 'Vận tải & Thuê xe',
        items: [
          {
            to: '/app/dispatch',
            label: 'Lịch & Điều phối chuyến',
            icon: CalendarClock,
            permission: 'trip.read',
            badgeCount: counters.overdueTrips,
            badgeTone: 'rose',
          },
          {
            to: '/app/rentals',
            label: 'Thuê xe không tài xế',
            icon: KeyRound,
            permission: 'rental.read',
            badgeCount: counters.lateRentals,
            badgeTone: 'rose',
          },
          {
            to: '/app/fleet',
            label: 'Đội xe & Tài xế',
            icon: Truck,
            permission: 'vehicle.read',
          },
        ],
      },
      {
        groupLabel: 'Kho trung chuyển',
        items: [
          {
            to: '/app/warehouse',
            label: 'Lô kho & Nhập/Xuất',
            icon: Boxes,
            permission: 'warehouse.read',
            badgeCount: counters.pendingWhAdjusts,
            badgeTone: 'amber',
          },
        ],
      },
      {
        groupLabel: 'Tài chính & Công nợ',
        items: [
          {
            to: '/app/finance',
            label: 'Theo dõi Thanh toán',
            icon: CreditCard,
            permission: 'finance.read',
            badgeCount: counters.overdueReceivables,
            badgeTone: 'rose',
          },
        ],
      },
      {
        groupLabel: 'Quản trị & Kiểm toán',
        items: [
          {
            to: '/app/cms',
            label: 'Quản trị CMS Công khai',
            icon: BookOpen,
            permission: 'cms.manage',
          },
          {
            to: '/app/admin/users',
            label: 'Tài khoản & Phân quyền',
            icon: Users,
            permission: 'user.manage',
          },
          {
            to: '/app/admin/catalog',
            label: 'Danh mục dùng chung',
            icon: Sliders,
            permission: 'catalog.manage',
          },
          {
            to: '/app/admin/audit',
            label: 'Nhật ký Audit Log',
            icon: FileSpreadsheet,
            permission: 'audit.read',
          },
        ],
      },
    ],
    [counters]
  );

  // Lọc menu theo hợp quyền hiện tại
  const filteredGroups = useMemo(
    () =>
      navGroups
        .map((g) => ({
          ...g,
          items: g.items.filter((item) => hasPermission(activeRoles, item.permission)),
        }))
        .filter((g) => g.items.length > 0),
    [activeRoles, navGroups]
  );

  const isGuestOnly = activeRoles.length === 1 && activeRoles[0] === 'GST';

  return (
    <div className="flex h-screen w-full overflow-hidden bg-slate-50 text-slate-900">
      {/* Sidebar bên trái — thu gọn gọn gàng cho 1366x768 */}
      <aside
        className={`flex shrink-0 flex-col border-r border-slate-200 bg-slate-900 text-slate-200 transition-all duration-200 ${
          collapsed ? 'w-16' : 'w-56'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-slate-800 px-3">
          {!collapsed && (
            <Link to="/app" className="flex items-center gap-2 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-600 text-white">
                <Truck className="h-4 w-4" />
              </div>
              <div className="truncate">
                <span className="block text-sm font-bold text-white leading-none">ViệtLogix</span>
                <span className="block text-[10px] text-slate-400 mt-0.5">Enterprise TMS</span>
              </div>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="cursor-pointer rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white mx-auto"
            title={collapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-4">
          {filteredGroups.map((group) => (
            <div key={group.groupLabel}>
              {!collapsed && (
                <p className="px-2.5 mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {group.groupLabel}
                </p>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      title={collapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        `group flex items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                          isActive
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                        }`
                      }
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="h-4 w-4 shrink-0" />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </span>
                      {!collapsed && item.badgeCount && item.badgeCount > 0 ? (
                        <span
                          className={`ml-1.5 rounded-full px-1.5 py-0.2 text-[10px] font-mono-num font-bold ${
                            item.badgeTone === 'rose'
                              ? 'bg-rose-500 text-white'
                              : item.badgeTone === 'amber'
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-blue-400 text-slate-950'
                          }`}
                        >
                          {item.badgeCount}
                        </span>
                      ) : null}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Liên kết chuyển ra Website công khai */}
        <div className="border-t border-slate-800 p-2">
          <Link
            to="/"
            className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
            title="Mở Cổng Website Công khai"
          >
            <Globe className="h-4 w-4 shrink-0 text-blue-400" />
            {!collapsed && <span className="truncate">Cổng Website Công khai</span>}
          </Link>
        </div>
      </aside>

      {/* Khối nội dung bên phải */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Topbar cố định */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="hidden xl:flex items-center gap-1.5 text-xs text-slate-600 truncate">
              <span className="font-semibold text-slate-900 truncate">
                {currentUser ? currentUser.displayName : 'Khách chưa đăng nhập'}
              </span>
              {activeRoles.length > 1 && (
                <span className="rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                  Đa vai trò ({activeRoles.length})
                </span>
              )}
            </div>

            {/* Chỉ báo thời gian Snapshot chuẩn Asia/Ho_Chi_Minh */}
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span className="hidden sm:inline">Snapshot:</span>
              <span className="font-mono-num font-semibold text-slate-800">
                {formatSnapshotTimeVN(snapshotAt)}
              </span>
              <span className="hidden md:inline text-[10px] text-slate-400">(ICT)</span>
              <button
                type="button"
                onClick={refreshSnapshot}
                className="cursor-pointer ml-1 rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                title="Cập nhật lại dữ liệu Snapshot tức thời"
              >
                <RefreshCw className="h-3 w-3" />
              </button>
            </div>

            {/* Cảnh báo nhanh cho MGR / DSP / FIN */}
            {activeRoles.includes('MGR') &&
              counters.pendingSurcharges + counters.pendingWhAdjusts > 0 && (
                <span className="hidden lg:inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800">
                  <AlertTriangle className="h-3 w-3 text-amber-600" />
                  {counters.pendingSurcharges + counters.pendingWhAdjusts} đề xuất chờ MGR duyệt
                </span>
              )}
          </div>

          {/* Khu vực Tài khoản, Vai trò hiện tại & Nút Đăng xuất */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div
              className={`hidden md:flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                sessionRemainingMinutes <= 5
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
              title="Thời gian tự động hết phiên sau 30 phút không tương tác"
            >
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              <span>Phiên:</span>
              <span className="font-mono-num font-semibold">{sessionRemainingMinutes}p</span>
            </div>

            {currentUser && (
              <div className="hidden sm:flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
                <span className="font-medium text-slate-700 max-w-[150px] truncate">
                  {currentUser.displayName}
                </span>
                <div className="flex items-center gap-1">
                  {activeRoles.map((r) => (
                    <span
                      key={r}
                      className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${ROLE_META[r].badgeClass}`}
                    >
                      {r}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                logoutToPublic();
                navigate('/login');
              }}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:border-rose-300 hover:bg-rose-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </header>

        {/* Banner cảnh báo sắp hết phiên (3 phút) */}
        {sessionRemainingMinutes > 0 && sessionRemainingMinutes <= 5 && !sessionExpiredBanner && (
          <div className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                <strong>Cảnh báo phiên làm việc:</strong> Phiên hiện tại sẽ tự động hết hạn sau{' '}
                <strong>{sessionRemainingMinutes} phút</strong> không tương tác (quy định tối đa 30 phút).
              </span>
            </div>
            <button
              type="button"
              onClick={renewSession}
              className="cursor-pointer shrink-0 rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Tiếp tục phiên (30 phút)
            </button>
          </div>
        )}

        {/* Màn chắn hết phiên sau 30 phút */}
        {sessionExpiredBanner && (
          <div className="flex items-center justify-between gap-3 border-b border-rose-200 bg-rose-600 px-4 py-2.5 text-xs text-white">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 shrink-0" />
              <span>
                <strong>Phiên làm việc đã hết hạn sau 30 phút không hoạt động.</strong> Mọi thao tác ghi dữ liệu đã tạm khóa để bảo vệ an toàn thông tin.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="cursor-pointer rounded-md bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              >
                Đăng nhập lại
              </button>
              <button
                type="button"
                onClick={renewSession}
                className="cursor-pointer rounded-md border border-white/40 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/10"
              >
                Khôi phục nhanh (Demo)
              </button>
            </div>
          </div>
        )}

        {/* Khu vực nội dung trang chính */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-4 lg:p-5">
          {isGuestOnly ? (
            <div className="mx-auto max-w-lg mt-12 rounded-xl border border-rose-200 bg-white p-6 text-center shadow-xs">
              <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
              <h2 className="mt-3 text-base font-bold text-slate-900">
                Yêu cầu xác thực tài khoản nội bộ (403 / 401)
              </h2>
              <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                Bạn hiện chưa đăng nhập tài khoản nội bộ. Vui lòng đăng nhập để truy cập hệ thống quản lý theo phân quyền được cấp.
              </p>
              <div className="mt-4 flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Đi tới Đăng nhập
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Về Trang chủ Công khai
                </button>
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-[1440px]">
              {/* Hiển thị dải quyền hiệu lực khi dùng Đa vai trò */}
              {activeRoles.length > 1 && (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-1.5 text-[11px] text-indigo-900">
                  <span>
                    <strong>Chế độ Đa vai trò đang bật:</strong> Quyền thao tác hiện tại là hợp (Union) của{' '}
                    {activeRoles.map((r) => `${r} (${ROLE_META[r].name})`).join(' + ')}.
                  </span>
                </div>
              )}
              <Outlet />
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
