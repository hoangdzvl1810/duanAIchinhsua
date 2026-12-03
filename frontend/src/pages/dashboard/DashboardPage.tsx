// ============================================================================
// ADM-05 & ADM-06: DASHBOARD TỔNG QUAN & XUẤT BÁO CÁO CSV THEO QUYỀN
// - Phân biệt cực kỳ rõ ràng 2 nhóm:
//   (A) Chỉ số Snapshot tức thời tại thời điểm xem (Asia/Ho_Chi_Minh)
//   (B) Chỉ số Phát sinh theo khoảng ngày chọn (Từ ngày .. Đến ngày)
// - Bấm vào bất kỳ thẻ chỉ số nào mở ngay Modal danh sách chi tiết tương ứng (Drill-down)
// - Nút xuất CSV (ADM-06) theo bộ lọc và kiểm tra chặt quyền hiện hành
// ============================================================================

import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  CalendarRange,
  Clock,
  CreditCard,
  Download,
  Truck,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import { computeOrderReceivable, getLotLineActualStock } from '../../mocks/mockApi';
import {
  formatDateTimeVN,
  formatDateVN,
  formatSnapshotTimeVN,
  formatVnd,
} from '../../utils/format';
import { canExportKind, type ExportReportKind, hasPermission } from '../../utils/rbac';
import { downloadCsvReport } from '../../utils/csvExport';
import { Modal } from '../../components/ui/Modal';
import { ServiceTypeBadge, StatusBadge } from '../../components/ui/StatusBadge';
import { AlertChip } from '../../components/ui/AlertChip';
import { relDate } from '../../mocks/seedData';

type DrilldownKey =
  | 'SNAPSHOT_ACTIVE_ORDERS'
  | 'SNAPSHOT_OVERDUE_OPS'
  | 'SNAPSHOT_STORAGE_LOTS'
  | 'SNAPSHOT_RECEIVABLES'
  | 'PERIOD_NEW_ORDERS'
  | 'PERIOD_COMPLETED_ORDERS'
  | 'PERIOD_COLLECTED_PAYMENTS'
  | 'PERIOD_NEW_REQUESTS';

export const DashboardPage: React.FC = () => {
  const { db, activeRoles, currentUser, snapshotAt, pushToast } = useAppStore();
  const navigate = useNavigate();

  const [fromDate, setFromDate] = useState(() => relDate(-14));
  const [toDate, setToDate] = useState(() => relDate(7));
  const [drilldown, setDrilldown] = useState<DrilldownKey | null>(null);

  const nowMs = Date.now();
  const rangeStartMs = fromDate ? new Date(`${fromDate}T00:00:00+07:00`).getTime() : 0;
  const rangeEndMs = toDate
    ? new Date(`${toDate}T23:59:59+07:00`).getTime()
    : Number.MAX_SAFE_INTEGER;

  // --- (A) TÍNH CHỈ SỐ SNAPSHOT TẠI THỜI ĐIỂM XEM ---
  const snapshotMetrics = useMemo(() => {
    const activeOrders = db.serviceOrders.filter(
      (o) => o.status === 'CONFIRMED' || o.status === 'IN_PROGRESS'
    );
    const overdueTrips = db.trips.filter(
      (t) =>
        !['DELIVERED', 'COMPLETED', 'CANCELLED'].includes(t.status) &&
        new Date(t.plannedEnd).getTime() < nowMs
    );
    const lateRentals = db.rentals.filter(
      (r) => r.status === 'HANDED_OVER' && new Date(r.periodEnd).getTime() < nowMs
    );
    const activeLots = db.warehouseLots.filter((l) => l.status === 'IN_STORAGE');
    const receivableItems = db.serviceOrders
      .map((o) => computeOrderReceivable(db, o.id))
      .filter((x) => x !== null && x.remainingAmount > 0);
    const totalOutstanding = receivableItems.reduce(
      (sum, r) => sum + (r?.remainingAmount ?? 0),
      0
    );
    const overdueReceivableCount = receivableItems.filter((r) => r?.isOverdue).length;

    return {
      activeOrders,
      overdueTrips,
      lateRentals,
      activeLots,
      receivableItems,
      totalOutstanding,
      overdueReceivableCount,
    };
  }, [db, nowMs]);

  // --- (B) TÍNH CHỈ SỐ PHÁT SINH THEO KHOẢNG NGÀY CHỌN ---
  const periodMetrics = useMemo(() => {
    const newRequests = db.serviceRequests.filter((r) => {
      const ms = new Date(r.createdAt).getTime();
      return ms >= rangeStartMs && ms <= rangeEndMs;
    });
    const newOrders = db.serviceOrders.filter((o) => {
      const ms = new Date(o.createdAt).getTime();
      return ms >= rangeStartMs && ms <= rangeEndMs && o.status !== 'CANCELLED';
    });
    const completedOrders = db.serviceOrders.filter((o) => {
      if (o.status !== 'COMPLETED' || !o.completedAt) return false;
      const ms = new Date(o.completedAt).getTime();
      return ms >= rangeStartMs && ms <= rangeEndMs;
    });
    const collectedPayments = db.payments.filter((p) => {
      if (p.isReversalEntry || p.status !== 'POSTED') return false;
      const ms = new Date(p.occurredAt).getTime();
      return ms >= rangeStartMs && ms <= rangeEndMs;
    });
    const collectedTotal = collectedPayments.reduce((s, p) => s + p.amount, 0);

    return {
      newRequests,
      newOrders,
      completedOrders,
      collectedPayments,
      collectedTotal,
    };
  }, [db, rangeStartMs, rangeEndMs]);

  // --- XUẤT CSV THEO BỘ LỌC & QUYỀN HIỆN HÀNH (ADM-06) ---
  const handleExportCsv = (kind: ExportReportKind) => {
    if (!canExportKind(activeRoles, kind)) {
      pushToast({
        type: 'error',
        title: 'Vai trò hiện tại không có quyền xuất báo cáo này (403)',
      });
      return;
    }

    const actor = currentUser?.displayName ?? 'Người dùng nội bộ';
    const filterDesc = `Khoảng ngày lọc: ${formatDateVN(fromDate)} đến ${formatDateVN(toDate)}`;

    if (kind === 'orders') {
      downloadCsvReport({
        filename: `bao-cao-don-dich-vu-${fromDate}-${toDate}.csv`,
        reportTitle: 'BÁO CÁO DANH SÁCH ĐƠN DỊCH VỤ',
        exportedBy: actor,
        activeRoles,
        filterSummary: filterDesc,
        headers: [
          'Mã đơn',
          'Dịch vụ',
          'Khách hàng',
          'Trạng thái đơn',
          'Giá trị báo giá chốt (VND)',
          'Hạn thanh toán',
          'Ngày tạo (ICT)',
        ],
        rows: periodMetrics.newOrders.map((o) => {
          const c = db.customers.find((x) => x.id === o.customerId);
          return [
            o.code,
            o.serviceType,
            c?.name ?? '',
            o.status,
            o.quotedAmount,
            formatDateVN(o.dueDate),
            formatDateTimeVN(o.createdAt),
          ];
        }),
      });
    } else if (kind === 'receivables') {
      const list = db.serviceOrders
        .map((o) => computeOrderReceivable(db, o.id))
        .filter((x) => x !== null);
      downloadCsvReport({
        filename: `bao-cao-cong-no-snapshot.csv`,
        reportTitle: 'BÁO CÁO CÔNG NỢ PHẢI THU (SNAPSHOT)',
        exportedBy: actor,
        activeRoles,
        filterSummary: 'Snapshot công nợ toàn bộ đơn hiện hành',
        headers: [
          'Mã đơn',
          'Khách hàng',
          'Dịch vụ',
          'Tổng phải thu (VND)',
          'Đã thu ròng (VND)',
          'Còn phải thu (VND)',
          'Trạng thái TT',
          'Hạn thanh toán',
          'Quá hạn',
        ],
        rows: list.map((s) => [
          s!.order.code,
          s!.customer.name,
          s!.order.serviceType,
          s!.totalReceivable,
          s!.netPaid,
          s!.remainingAmount,
          s!.paymentStatus,
          formatDateVN(s!.order.dueDate),
          s!.isOverdue ? `Quá hạn ${s!.daysOverdue} ngày` : 'Trong hạn',
        ]),
      });
    } else if (kind === 'schedule') {
      downloadCsvReport({
        filename: `bao-cao-lich-xe-dieu-phoi.csv`,
        reportTitle: 'BÁO CÁO LỊCH ĐẶT PHƯƠNG TIỆN & TÀI XẾ',
        exportedBy: actor,
        activeRoles,
        filterSummary: filterDesc,
        headers: ['Mã nguồn', 'Phân hệ', 'Biển số xe', 'Trạng thái giữ lịch', 'Bắt đầu', 'Kết thúc'],
        rows: db.bookings.map((b) => {
          const v = db.vehicles.find((x) => x.id === b.vehicleId);
          return [
            b.sourceCode,
            b.sourceType,
            v?.plate ?? '',
            b.status,
            formatDateTimeVN(b.startAt),
            formatDateTimeVN(b.endAt),
          ];
        }),
      });
    } else if (kind === 'stock') {
      downloadCsvReport({
        filename: `bao-cao-ton-kho-theo-don-vi.csv`,
        reportTitle: 'BÁO CÁO TỒN KHO THEO LÔ & ĐƠN VỊ ĐẾM ĐỘC LẬP (BR-10)',
        exportedBy: actor,
        activeRoles,
        filterSummary: 'Snapshot tồn thực tế từng dòng hàng (không cộng gộp đơn vị)',
        headers: [
          'Mã Lô',
          'Mã Đơn',
          'Trạng thái Lô',
          'Mã SKU',
          'Mặt hàng',
          'Đơn vị đếm',
          'Dự kiến',
          'Đã nhập',
          'Đã xuất',
          'Điều chỉnh',
          'Tồn thực tế',
        ],
        rows: db.warehouseLots.flatMap((lot) =>
          lot.lines.map((ln) => [
            lot.code,
            lot.orderCode,
            lot.status,
            ln.itemCode,
            ln.itemName,
            ln.unitName,
            ln.expectedQty,
            ln.inboundPostedQty,
            ln.outboundPostedQty,
            ln.adjustedNetQty,
            getLotLineActualStock(ln),
          ])
        ),
      });
    }

    pushToast({
      type: 'success',
      title: 'Đã xuất tệp CSV thành công (UTF-8 BOM)',
      message: 'Tệp báo cáo đã bao gồm dòng metadata người xuất, vai trò và bộ lọc.',
    });
  };

  return (
    <div className="space-y-6">
      {/* Header & Thanh Xuất CSV ADM-06 */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Dashboard Điều hành & Báo cáo Tổng hợp (ADM-05 / ADM-06)
          </h1>
          <p className="text-xs text-slate-600">
            Phân tách minh bạch <strong>Chỉ số Snapshot tức thời</strong> và <strong>Chỉ số Phát sinh theo kỳ lọc</strong>. Bấm vào từng thẻ chỉ số để mở danh sách chi tiết.
          </p>
        </div>

        {/* Khối nút Xuất CSV theo quyền hiện hành */}
        <div className="flex flex-wrap items-center gap-1.5">
          {canExportKind(activeRoles, 'orders') && (
            <button
              type="button"
              onClick={() => handleExportCsv('orders')}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 text-blue-600" />
              CSV Đơn dịch vụ
            </button>
          )}
          {canExportKind(activeRoles, 'receivables') && (
            <button
              type="button"
              onClick={() => handleExportCsv('receivables')}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 text-emerald-600" />
              CSV Công nợ
            </button>
          )}
          {canExportKind(activeRoles, 'schedule') && (
            <button
              type="button"
              onClick={() => handleExportCsv('schedule')}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 text-indigo-600" />
              CSV Lịch xe
            </button>
          )}
          {canExportKind(activeRoles, 'stock') && (
            <button
              type="button"
              onClick={() => handleExportCsv('stock')}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 text-amber-600" />
              CSV Tồn kho
            </button>
          )}
        </div>
      </div>

      {/* PHẦN 1: CHỈ SỐ SNAPSHOT TẠI THỜI ĐIỂM XEM */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-slate-900 text-white">
              <Activity className="h-3.5 w-3.5" />
            </span>
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
              A. Chỉ số Snapshot Tức thời tại Thời điểm Xem
            </h2>
          </div>
          <span className="text-[11px] font-mono-num text-slate-500">
            Mốc Snapshot: {formatSnapshotTimeVN(snapshotAt)} (Không phụ thuộc bộ lọc ngày)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => setDrilldown('SNAPSHOT_ACTIVE_ORDERS')}
            className="cursor-pointer group rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-blue-500"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold">Đơn đang triển khai</span>
              <ArrowUpRight className="h-4 w-4 text-slate-400 group-hover:text-blue-600" />
            </div>
            <p className="mt-2 font-mono-num text-2xl font-bold text-slate-900">
              {snapshotMetrics.activeOrders.length}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              CONFIRMED + IN_PROGRESS • Bấm xem danh sách
            </p>
          </button>

          <button
            type="button"
            onClick={() => setDrilldown('SNAPSHOT_OVERDUE_OPS')}
            className="cursor-pointer group rounded-xl border border-rose-200 bg-rose-50/40 p-4 text-left transition-colors hover:border-rose-500"
          >
            <div className="flex items-center justify-between text-xs text-rose-800">
              <span className="font-semibold flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                Cảnh báo quá hạn vận hành
              </span>
              <ArrowUpRight className="h-4 w-4 text-rose-400 group-hover:text-rose-700" />
            </div>
            <p className="mt-2 font-mono-num text-2xl font-bold text-rose-600">
              {snapshotMetrics.overdueTrips.length + snapshotMetrics.lateRentals.length}
            </p>
            <p className="mt-1 text-[11px] text-rose-800/80">
              {snapshotMetrics.overdueTrips.length} chuyến trễ • {snapshotMetrics.lateRentals.length}{' '}
              thuê xe quá giờ trả
            </p>
          </button>

          <button
            type="button"
            onClick={() => setDrilldown('SNAPSHOT_STORAGE_LOTS')}
            className="cursor-pointer group rounded-xl border border-amber-200 bg-amber-50/30 p-4 text-left transition-colors hover:border-amber-500"
          >
            <div className="flex items-center justify-between text-xs text-amber-900">
              <span className="font-semibold flex items-center gap-1">
                <Boxes className="h-3.5 w-3.5 text-amber-600" />
                Lô hàng đang lưu kho
              </span>
              <ArrowUpRight className="h-4 w-4 text-amber-500" />
            </div>
            <p className="mt-2 font-mono-num text-2xl font-bold text-slate-900">
              {snapshotMetrics.activeLots.length} lô
            </p>
            <p className="mt-1 text-[11px] text-slate-600">
              Trạng thái IN_STORAGE • Tách biệt đơn vị đếm
            </p>
          </button>

          <button
            type="button"
            onClick={() => setDrilldown('SNAPSHOT_RECEIVABLES')}
            className="cursor-pointer group rounded-xl border border-blue-200 bg-blue-50/30 p-4 text-left transition-colors hover:border-blue-500"
          >
            <div className="flex items-center justify-between text-xs text-blue-900">
              <span className="font-semibold flex items-center gap-1">
                <CreditCard className="h-3.5 w-3.5 text-blue-600" />
                Tổng Dư nợ phải thu hiện hữu
              </span>
              <ArrowUpRight className="h-4 w-4 text-blue-500" />
            </div>
            <p className="mt-2 font-mono-num text-xl font-bold text-blue-700">
              {hasPermission(activeRoles, 'finance.read')
                ? formatVnd(snapshotMetrics.totalOutstanding)
                : 'Ẩn theo quyền'}
            </p>
            <p className="mt-1 text-[11px] text-slate-600">
              {snapshotMetrics.overdueReceivableCount} đơn đang quá hạn thanh toán
            </p>
          </button>
        </div>
      </section>

      {/* PHẦN 2: CHỈ SỐ PHÁT SINH THEO KHOẢNG NGÀY CHỌN */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-blue-600 text-white">
              <CalendarRange className="h-3.5 w-3.5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                B. Chỉ số Phát sinh theo Khoảng ngày Lọc
              </h2>
              <p className="text-[11px] text-slate-500">
                Thay đổi bộ lọc ngày bên phải để tính lại lưu lượng phát sinh trong kỳ
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600">Kỳ báo cáo:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-num"
            />
            <span className="text-slate-400">→</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-num"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => setDrilldown('PERIOD_NEW_REQUESTS')}
            className="cursor-pointer group rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left hover:border-blue-500 hover:bg-white transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="font-semibold">Yêu cầu mới tiếp nhận trong kỳ</span>
              <ArrowUpRight className="h-4 w-4 text-slate-400 group-hover:text-blue-600" />
            </div>
            <p className="mt-2 font-mono-num text-2xl font-bold text-slate-900">
              {periodMetrics.newRequests.length}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Từ {formatDateVN(fromDate)} đến {formatDateVN(toDate)}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setDrilldown('PERIOD_NEW_ORDERS')}
            className="cursor-pointer group rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left hover:border-blue-500 hover:bg-white transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="font-semibold">Đơn xác nhận mới trong kỳ</span>
              <ArrowUpRight className="h-4 w-4 text-slate-400 group-hover:text-blue-600" />
            </div>
            <p className="mt-2 font-mono-num text-2xl font-bold text-slate-900">
              {periodMetrics.newOrders.length}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Bấm để mở danh sách đơn phát sinh</p>
          </button>

          <button
            type="button"
            onClick={() => setDrilldown('PERIOD_COMPLETED_ORDERS')}
            className="cursor-pointer group rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left hover:border-emerald-500 hover:bg-white transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="font-semibold">Đơn hoàn tất trong kỳ</span>
              <ArrowUpRight className="h-4 w-4 text-slate-400 group-hover:text-emerald-600" />
            </div>
            <p className="mt-2 font-mono-num text-2xl font-bold text-emerald-700">
              {periodMetrics.completedOrders.length}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Nghiệm thu hoàn tất (COMPLETED)</p>
          </button>

          <button
            type="button"
            onClick={() => setDrilldown('PERIOD_COLLECTED_PAYMENTS')}
            className="cursor-pointer group rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left hover:border-emerald-500 hover:bg-white transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="font-semibold">Thực thu ròng trong kỳ</span>
              <ArrowUpRight className="h-4 w-4 text-slate-400 group-hover:text-emerald-600" />
            </div>
            <p className="mt-2 font-mono-num text-xl font-bold text-emerald-700">
              {hasPermission(activeRoles, 'finance.read')
                ? formatVnd(periodMetrics.collectedTotal)
                : 'Ẩn theo quyền'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {periodMetrics.collectedPayments.length} phiếu thu POSTED hợp lệ
            </p>
          </button>
        </div>
      </section>

      {/* Lối tắt phân hệ nhanh */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
        <div
          onClick={() => navigate('/app/dispatch')}
          className="cursor-pointer flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 hover:border-blue-400"
        >
          <div className="flex items-center gap-3">
            <Truck className="h-5 w-5 text-blue-600" />
            <div>
              <p className="font-bold text-slate-900">Điều phối Vận tải & Lịch xe</p>
              <p className="text-slate-500">{db.trips.length} chuyến • Kiểm tra trùng lịch</p>
            </div>
          </div>
          <ArrowUpRight className="h-4 w-4 text-slate-400" />
        </div>

        <div
          onClick={() => navigate('/app/warehouse')}
          className="cursor-pointer flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 hover:border-blue-400"
        >
          <div className="flex items-center gap-3">
            <Boxes className="h-5 w-5 text-amber-600" />
            <div>
              <p className="font-bold text-slate-900">Kho Trung chuyển & WHS-05</p>
              <p className="text-slate-500">{db.warehouseLots.length} lô lưu kho theo đơn vị</p>
            </div>
          </div>
          <ArrowUpRight className="h-4 w-4 text-slate-400" />
        </div>

        <div
          onClick={() => navigate('/app/finance')}
          className="cursor-pointer flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 hover:border-blue-400"
        >
          <div className="flex items-center gap-3">
            <CreditCard className="h-5 w-5 text-emerald-600" />
            <div>
              <p className="font-bold text-slate-900">Đối soát Công nợ & Thanh toán</p>
              <p className="text-slate-500">Ghi thu CK / Tiền mặt & Đảo bút toán</p>
            </div>
          </div>
          <ArrowUpRight className="h-4 w-4 text-slate-400" />
        </div>
      </div>

      {/* Modal Drill-down khi bấm vào bất kỳ chỉ số nào */}
      <Modal
        open={Boolean(drilldown)}
        onClose={() => setDrilldown(null)}
        title="Danh sách Chi tiết Chỉ số (Dashboard Drill-down)"
        size="xl"
      >
        <div className="space-y-3 text-xs">
          {(drilldown === 'SNAPSHOT_ACTIVE_ORDERS' ||
            drilldown === 'PERIOD_NEW_ORDERS' ||
            drilldown === 'PERIOD_COMPLETED_ORDERS') && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border border-slate-200">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2">Mã Đơn</th>
                    <th className="px-3 py-2">Dịch vụ</th>
                    <th className="px-3 py-2">Trạng thái</th>
                    <th className="px-3 py-2 text-right">Giá trị chốt</th>
                    <th className="px-3 py-2">Hạn TT</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(drilldown === 'SNAPSHOT_ACTIVE_ORDERS'
                    ? snapshotMetrics.activeOrders
                    : drilldown === 'PERIOD_NEW_ORDERS'
                    ? periodMetrics.newOrders
                    : periodMetrics.completedOrders
                  ).map((o) => {
                    const rec = computeOrderReceivable(db, o.id);
                    return (
                      <tr key={o.id} className="h-[48px] hover:bg-slate-50/80">
                        <td className="px-3 py-2 font-mono-num font-bold align-middle">{o.code}</td>
                        <td className="px-3 py-2 align-middle">
                          <ServiceTypeBadge serviceType={o.serviceType} />
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap align-middle">
                          <div className="flex items-center gap-1.5">
                            <StatusBadge status={o.status} />
                            {rec?.isOverdue && (
                              <AlertChip
                                icon={Clock}
                                label="Trễ"
                                tone="danger"
                                tooltip={`Quá hạn thanh toán ${rec.daysOverdue} ngày (Hạn: ${formatDateVN(o.dueDate)})`}
                              />
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num align-middle">
                          {formatVnd(o.quotedAmount)}
                        </td>
                        <td className="px-3 py-2 font-mono-num align-middle">{formatDateVN(o.dueDate)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {drilldown === 'SNAPSHOT_OVERDUE_OPS' && (
            <div className="space-y-2">
              {snapshotMetrics.overdueTrips.map((t) => (
                <div
                  key={t.id}
                  className="rounded-lg border border-rose-200 bg-rose-50/50 p-3 flex items-center justify-between"
                >
                  <span>
                    <strong className="font-mono-num">{t.code}</strong> (Chuyến vận tải) —{' '}
                    {t.pickupAddress} → {t.deliveryAddress}
                  </span>
                  <span className="font-mono-num text-rose-700 font-semibold">
                    Quá hạn giao: {formatDateTimeVN(t.plannedEnd)}
                  </span>
                </div>
              ))}
              {snapshotMetrics.lateRentals.map((r) => (
                <div
                  key={r.id}
                  className="rounded-lg border border-rose-200 bg-rose-50/50 p-3 flex items-center justify-between"
                >
                  <span>
                    <strong className="font-mono-num">{r.code}</strong> (Thuê xe tự lái) —{' '}
                    {r.requestedVehicleType}
                  </span>
                  <span className="font-mono-num text-rose-700 font-semibold">
                    Quá hạn trả xe: {formatDateTimeVN(r.periodEnd)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {drilldown === 'SNAPSHOT_STORAGE_LOTS' && (
            <div className="space-y-2">
              {snapshotMetrics.activeLots.map((lot) => (
                <div key={lot.id} className="rounded-lg border border-slate-200 p-3 space-y-1">
                  <p className="font-bold">
                    <span className="font-mono-num">{lot.code}</span> ({lot.orderCode}) —{' '}
                    {lot.cargoDesc}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {lot.lines.map((ln) => (
                      <span
                        key={ln.id}
                        className="rounded bg-blue-50 border border-blue-200 px-2 py-0.5 font-mono-num font-semibold text-blue-800"
                      >
                        {ln.itemName}: {getLotLineActualStock(ln)} {ln.unitName}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {drilldown === 'SNAPSHOT_RECEIVABLES' && (
            <div className="space-y-2">
              {snapshotMetrics.receivableItems.map((s) => (
                <div
                  key={s!.order.id}
                  className="rounded-lg border border-slate-200 p-3 flex items-center justify-between"
                >
                  <div>
                    <p className="font-bold">
                      <span className="font-mono-num">{s!.order.code}</span> — {s!.customer.name}
                    </p>
                    <p className="text-slate-500">Hạn TT: {formatDateVN(s!.order.dueDate)}</p>
                  </div>
                  <span className="font-mono-num font-bold text-rose-600">
                    Còn nợ: {formatVnd(s!.remainingAmount)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {drilldown === 'PERIOD_NEW_REQUESTS' && (
            <div className="space-y-2">
              {periodMetrics.newRequests.map((r) => (
                <div
                  key={r.id}
                  className="rounded-lg border border-slate-200 p-3 flex items-center justify-between"
                >
                  <div>
                    <span className="font-mono-num font-bold">{r.code}</span> — {r.customerName}
                  </div>
                  <StatusBadge status={r.status} />
                </div>
              ))}
            </div>
          )}

          {drilldown === 'PERIOD_COLLECTED_PAYMENTS' && (
            <div className="space-y-2">
              {periodMetrics.collectedPayments.map((p) => (
                <div
                  key={p.id}
                  className="rounded-lg border border-slate-200 p-3 flex items-center justify-between"
                >
                  <div>
                    <span className="font-mono-num font-bold">{p.code}</span> ({p.orderCode}) •{' '}
                    {p.method}
                  </div>
                  <span className="font-mono-num font-bold text-emerald-700">
                    +{formatVnd(p.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
