// ============================================================================
// SAL-06 & SAL-08: DANH SÁCH & CHI TIẾT ĐƠN DỊCH VỤ + PHỤ PHÍ + HỦY ĐƠN
// - Hiển thị RIÊNG BIỆT:
//   (1) Trạng thái chung của đơn (CONFIRMED / IN_PROGRESS / COMPLETED / CANCELLED)
//   (2) Trạng thái vận hành chi tiết từng dịch vụ (Chuyến / Thuê xe / Lô kho)
//   (3) Tóm tắt công nợ của đơn
// - Phụ phí (PENDING / APPROVED / REJECTED): đề xuất kèm bằng chứng PDF/JPG/PNG <= 5MB
//   và luồng phê duyệt/từ chối của MGR
// - Đề xuất hủy đơn (SAL) & Chốt hủy đơn bắt buộc nhập lý do (MGR)
// ============================================================================

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  Clock,
  Eye,
  FilePlus,
  Paperclip,
  Search,
  X,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type {
  EvidenceFile,
  OrderStatus,
  OrderSurcharge,
  ServiceOrder,
  ServiceType,
} from '../../types/domain';
import { ServiceTypeBadge, StatusBadge } from '../../components/ui/StatusBadge';
import { AlertChip } from '../../components/ui/AlertChip';
import { Modal } from '../../components/ui/Modal';
import { PaginationBar, usePagination } from '../../components/ui/PaginationBar';
import { ReasonConfirmModal } from '../../components/ui/ReasonConfirmModal';
import { FileEvidencePicker } from '../../components/ui/FileEvidencePicker';
import { computeOrderReceivable, getLotLineActualStock } from '../../mocks/mockApi';
import { formatBytes, formatDateTimeVN, formatDateVN, formatVnd } from '../../utils/format';
import { canProposeSurcharge, hasPermission } from '../../utils/rbac';

export const OrdersPage: React.FC = () => {
  const { db, setDb, activeRoles, currentUser, pushToast, appendAudit } = useAppStore();

  const canDecideSurcharge = hasPermission(activeRoles, 'surcharge.decide');
  const canRequestCancel = hasPermission(activeRoles, 'order.cancel_request');
  const canConfirmCancel = hasPermission(activeRoles, 'order.cancel');

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | OrderStatus>('ALL');
  const [serviceFilter, setServiceFilter] = useState<'ALL' | ServiceType>('ALL');
  const [onlyPendingApproval, setOnlyPendingApproval] = useState(false);
  const [detailOrderId, setDetailOrderId] = useState<number | null>(null);

  // Form đề xuất phụ phí
  const [surchargeAmount, setSurchargeAmount] = useState('');
  const [surchargeReason, setSurchargeReason] = useState('');
  const [surchargeEvidence, setSurchargeEvidence] = useState<EvidenceFile | null>(null);
  const [surchargeError, setSurchargeError] = useState('');

  // Duyệt / từ chối phụ phí bởi MGR
  const [decideTarget, setDecideTarget] = useState<{
    surcharge: OrderSurcharge;
    decision: 'APPROVED' | 'REJECTED';
  } | null>(null);

  // Hủy đơn
  const [cancelReqTarget, setCancelReqTarget] = useState<ServiceOrder | null>(null);
  const [confirmCancelTarget, setConfirmCancelTarget] = useState<ServiceOrder | null>(null);

  /** Lấy trạng thái vận hành chuyên biệt của từng dịch vụ (Tách biệt khỏi OrderStatus) */
  const getOperationalStatus = (order: ServiceOrder): { code: string; detail: string } => {
    if (order.serviceType === 'TRANSPORT') {
      const trip = db.trips.find((t) => t.orderId === order.id);
      return trip
        ? { code: trip.status, detail: `Chuyến ${trip.code}` }
        : { code: 'UNASSIGNED', detail: 'Chưa tạo chuyến' };
    }
    if (order.serviceType === 'RENTAL') {
      const rent = db.rentals.find((r) => r.orderId === order.id);
      return rent
        ? { code: rent.status, detail: `Hồ sơ thuê ${rent.code}` }
        : { code: 'UNASSIGNED', detail: 'Chưa gán xe' };
    }
    const lot = db.warehouseLots.find((l) => l.orderId === order.id);
    return lot
      ? { code: lot.status, detail: `Lô kho ${lot.code}` }
      : { code: 'WAITING_RECEIPT', detail: 'Chờ mở lô' };
  };

  // Nếu chỉ là DSP đơn thuần, chỉ xem đơn TRANSPORT | RENTAL theo ma trận RBAC
  const scopedOrders = useMemo(() => {
    const isOnlyDsp =
      activeRoles.includes('DSP') &&
      !activeRoles.some((r) => r === 'SAL' || r === 'FIN' || r === 'MGR');
    return db.serviceOrders.filter((o) => {
      if (isOnlyDsp && o.serviceType === 'WAREHOUSE') return false;
      return true;
    });
  }, [db.serviceOrders, activeRoles]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scopedOrders.filter((o) => {
      if (statusFilter !== 'ALL' && o.status !== statusFilter) return false;
      if (serviceFilter !== 'ALL' && o.serviceType !== serviceFilter) return false;
      if (onlyPendingApproval) {
        const hasPendingSur = db.surcharges.some(
          (s) => s.orderId === o.id && s.status === 'PENDING'
        );
        const hasPendingCancel = o.cancelRequest?.status === 'PENDING';
        if (!hasPendingSur && !hasPendingCancel) return false;
      }
      if (!q) return true;
      const cust = db.customers.find((c) => c.id === o.customerId);
      return (
        o.code.toLowerCase().includes(q) ||
        o.quoteCode.toLowerCase().includes(q) ||
        (cust?.name ?? '').toLowerCase().includes(q)
      );
    });
  }, [scopedOrders, statusFilter, serviceFilter, onlyPendingApproval, query, db.surcharges, db.customers]);

  const pagination = usePagination(filtered, 6);

  const selectedOrder = useMemo(
    () => db.serviceOrders.find((o) => o.id === detailOrderId) ?? null,
    [db.serviceOrders, detailOrderId]
  );

  const handleProposeSurcharge = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    const amt = Math.round(Number(surchargeAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      setSurchargeError('Số tiền phụ phí phải là số nguyên dương (VND).');
      return;
    }
    if (surchargeReason.trim().length < 8) {
      setSurchargeError('Vui lòng nhập lý do phát sinh phụ phí rõ ràng (>= 8 ký tự).');
      return;
    }
    if (!surchargeEvidence) {
      setSurchargeError('Bắt buộc đính kèm tệp bằng chứng (PDF/JPG/PNG <= 5MB) cho đề xuất phụ phí.');
      return;
    }

    const newSur: OrderSurcharge = {
      id: db.surcharges.length + 1,
      orderId: selectedOrder.id,
      amount: amt,
      reason: surchargeReason.trim(),
      status: 'PENDING',
      evidenceFile: surchargeEvidence,
      requestedBy: currentUser?.displayName ?? 'Nhân viên',
      requestedRole: activeRoles[0] ?? 'SAL',
      createdAt: new Date().toISOString(),
    };

    setDb((prev) => ({ ...prev, surcharges: [newSur, ...prev.surcharges] }));
    appendAudit({
      entityType: 'SURCHARGE',
      entityId: `${selectedOrder.code} / SUR-${newSur.id}`,
      action: 'SURCHARGE_REQUESTED',
      beforeSnapshot: null,
      afterSnapshot: { amount: amt, status: 'PENDING' },
      reason: newSur.reason,
    });
    setSurchargeAmount('');
    setSurchargeReason('');
    setSurchargeEvidence(null);
    setSurchargeError('');
    pushToast({
      type: 'success',
      title: 'Đã gửi đề xuất phụ phí chờ Quản lý (MGR) duyệt',
      message: `${formatVnd(amt)} • Chưa cộng vào công nợ cho tới khi APPROVED.`,
    });
  };

  const handleDecideSurcharge = (note: string) => {
    if (!decideTarget) return;
    const { surcharge, decision } = decideTarget;
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      surcharges: prev.surcharges.map((s) =>
        s.id === surcharge.id
          ? {
              ...s,
              status: decision,
              decidedBy: currentUser?.displayName ?? 'MGR',
              decidedNote: note,
              decidedAt: nowIso,
            }
          : s
      ),
    }));
    appendAudit({
      entityType: 'SURCHARGE',
      entityId: `SUR-${surcharge.id}`,
      action: `SURCHARGE_${decision}`,
      beforeSnapshot: { status: 'PENDING', amount: surcharge.amount },
      afterSnapshot: { status: decision, amount: surcharge.amount },
      reason: note,
    });
    pushToast({
      type: decision === 'APPROVED' ? 'success' : 'warning',
      title:
        decision === 'APPROVED'
          ? `Đã phê duyệt phụ phí ${formatVnd(surcharge.amount)}`
          : 'Đã từ chối đề xuất phụ phí',
      message:
        decision === 'APPROVED'
          ? 'Khoản phụ phí đã được cộng vào Tổng phải thu của đơn.'
          : 'Khoản từ chối không tính vào công nợ.',
    });
    setDecideTarget(null);
  };

  const handleProposeCancel = (reason: string) => {
    if (!cancelReqTarget) return;
    setDb((prev) => ({
      ...prev,
      serviceOrders: prev.serviceOrders.map((o) =>
        o.id === cancelReqTarget.id
          ? {
              ...o,
              cancelRequest: {
                requestedBy: currentUser?.displayName ?? 'SAL',
                requestedAt: new Date().toISOString(),
                reason,
                status: 'PENDING',
              },
            }
          : o
      ),
    }));
    pushToast({
      type: 'info',
      title: `Đã gửi đề xuất hủy đơn ${cancelReqTarget.code}`,
      message: 'Đang chờ Quản lý (MGR) xem xét chốt hủy.',
    });
    setCancelReqTarget(null);
  };

  const handleConfirmCancelOrder = (reason: string) => {
    if (!confirmCancelTarget) return;
    // Kiểm tra điều kiện chặn hủy theo nghiệp vụ (BR-15)
    if (confirmCancelTarget.serviceType === 'TRANSPORT') {
      const trip = db.trips.find((t) => t.orderId === confirmCancelTarget.id);
      if (trip && ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED'].includes(trip.status)) {
        pushToast({
          type: 'error',
          title: 'Không thể hủy đơn vận tải đã nhận/giao hàng',
          message: `Chuyến ${trip.code} đang ở trạng thái ${trip.status}.`,
        });
        setConfirmCancelTarget(null);
        return;
      }
    }
    if (confirmCancelTarget.serviceType === 'RENTAL') {
      const rent = db.rentals.find((r) => r.orderId === confirmCancelTarget.id);
      if (rent && ['HANDED_OVER', 'RETURNED', 'COMPLETED'].includes(rent.status)) {
        pushToast({
          type: 'error',
          title: 'Không thể hủy đơn thuê xe đã bàn giao',
          message: `Hồ sơ thuê ${rent.code} đang ở trạng thái ${rent.status}.`,
        });
        setConfirmCancelTarget(null);
        return;
      }
    }
    if (confirmCancelTarget.serviceType === 'WAREHOUSE') {
      const lot = db.warehouseLots.find((l) => l.orderId === confirmCancelTarget.id);
      const hasStock = lot?.lines.some((ln) => getLotLineActualStock(ln) > 0);
      if (hasStock) {
        pushToast({
          type: 'error',
          title: 'Không thể hủy đơn kho đang còn hàng tồn thực tế > 0',
          message: 'Cần xuất kho hết tồn thực tế trước khi đóng/hủy.',
        });
        setConfirmCancelTarget(null);
        return;
      }
    }

    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      serviceOrders: prev.serviceOrders.map((o) =>
        o.id === confirmCancelTarget.id
          ? {
              ...o,
              status: 'CANCELLED',
              cancelledReason: reason,
              cancelledBy: currentUser?.displayName ?? 'MGR',
              cancelledAt: nowIso,
              cancelRequest: o.cancelRequest
                ? { ...o.cancelRequest, status: 'APPROVED' }
                : null,
            }
          : o
      ),
      trips: prev.trips.map((t) =>
        t.orderId === confirmCancelTarget.id ? { ...t, status: 'CANCELLED' } : t
      ),
      rentals: prev.rentals.map((r) =>
        r.orderId === confirmCancelTarget.id ? { ...r, status: 'CANCELLED' } : r
      ),
      warehouseLots: prev.warehouseLots.map((l) =>
        l.orderId === confirmCancelTarget.id ? { ...l, status: 'CANCELLED' } : l
      ),
      bookings: prev.bookings.map((b) => {
        const trip = prev.trips.find((t) => t.orderId === confirmCancelTarget.id);
        const rent = prev.rentals.find((r) => r.orderId === confirmCancelTarget.id);
        if (
          (b.sourceType === 'TRANSPORT' && trip && b.sourceId === trip.id) ||
          (b.sourceType === 'RENTAL' && rent && b.sourceId === rent.id)
        ) {
          return { ...b, status: 'RELEASED', releasedAt: nowIso, releaseReason: reason };
        }
        return b;
      }),
    }));

    appendAudit({
      entityType: 'SERVICE_ORDER',
      entityId: confirmCancelTarget.code,
      action: 'ORDER_CANCELLED',
      beforeSnapshot: { status: confirmCancelTarget.status },
      afterSnapshot: { status: 'CANCELLED', paymentStatus: 'NOT_APPLICABLE' },
      reason,
    });

    pushToast({
      type: 'warning',
      title: `Đã hủy đơn dịch vụ ${confirmCancelTarget.code}`,
      message: 'Đã giải phóng lịch nguồn lực và chuyển công nợ sang NOT_APPLICABLE.',
    });
    setConfirmCancelTarget(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Danh sách & Chi tiết Đơn dịch vụ (SAL-06 • Service Orders)
          </h1>
          <p className="text-xs text-slate-600">
            Hiển thị <strong>riêng biệt</strong> Trạng thái chung của đơn, Trạng thái chi tiết từng phân hệ dịch vụ và Tóm tắt công nợ.
          </p>
        </div>
      </div>

      {/* Bộ lọc */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo mã ORD, mã báo giá QUO, tên khách hàng..."
            className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
          />
        </div>
        <select
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value as 'ALL' | ServiceType)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
        >
          <option value="ALL">Mọi dịch vụ</option>
          <option value="TRANSPORT">Vận tải hàng hóa</option>
          <option value="RENTAL">Thuê xe tự lái</option>
          <option value="WAREHOUSE">Kho trung chuyển</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | OrderStatus)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
        >
          <option value="ALL">Mọi trạng thái chung</option>
          <option value="CONFIRMED">CONFIRMED — Đã xác nhận</option>
          <option value="IN_PROGRESS">IN_PROGRESS — Đang thực hiện</option>
          <option value="COMPLETED">COMPLETED — Hoàn tất</option>
          <option value="CANCELLED">CANCELLED — Đã hủy</option>
        </select>
        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-xs font-medium text-amber-900">
          <input
            type="checkbox"
            checked={onlyPendingApproval}
            onChange={(e) => setOnlyPendingApproval(e.target.checked)}
            className="rounded border-amber-400 text-amber-600"
          />
          <span>Có Phụ phí / Đề xuất hủy chờ MGR duyệt</span>
        </label>
      </div>

      {/* Bảng đơn dịch vụ */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Mã Đơn</th>
                <th className="px-3.5 py-2.5 font-semibold">Khách hàng & Dịch vụ</th>
                <th className="px-3.5 py-2.5 font-semibold">Trạng thái Chung & Cảnh báo</th>
                <th className="px-3.5 py-2.5 font-semibold">Trạng thái Vận hành riêng</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Phải thu / Còn lại</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagination.pagedItems.map((o) => {
                const cust = db.customers.find((c) => c.id === o.customerId);
                const op = getOperationalStatus(o);
                const rec = computeOrderReceivable(db, o.id);
                const pendingSurCount = db.surcharges.filter(
                  (s) => s.orderId === o.id && s.status === 'PENDING'
                ).length;

                return (
                  <tr key={o.id} className="h-[56px] hover:bg-slate-50/80">
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      <p className="font-mono-num font-bold text-slate-900 leading-tight">{o.code}</p>
                      <p className="font-mono-num text-[10px] text-slate-500 leading-tight mt-0.5">
                        Từ {o.quoteCode}
                      </p>
                    </td>
                    <td className="px-3.5 py-2 max-w-[230px] align-middle">
                      <p className="font-semibold text-slate-900 truncate leading-tight">{cust?.name ?? '—'}</p>
                      <div className="mt-0.5">
                        <ServiceTypeBadge serviceType={o.serviceType} />
                      </div>
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={o.status} />
                        {pendingSurCount > 0 && (
                          <AlertChip
                            icon={AlertTriangle}
                            label={pendingSurCount}
                            tone="warning"
                            tooltip={`${pendingSurCount} khoản phụ phí đang chờ MGR phê duyệt`}
                          />
                        )}
                        {o.cancelRequest?.status === 'PENDING' && (
                          <AlertChip
                            icon={Ban}
                            label="Chờ hủy"
                            tone="danger"
                            tooltip={`Đang có đề xuất hủy đơn chờ MGR xét duyệt: ${o.cancelRequest.reason}`}
                          />
                        )}
                        {rec?.isOverdue && (
                          <AlertChip
                            icon={Clock}
                            label="Nợ trễ"
                            tone="danger"
                            tooltip={`Quá hạn thanh toán ${rec.daysOverdue} ngày (Hạn: ${formatDateVN(o.dueDate)})`}
                          />
                        )}
                      </div>
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      <StatusBadge status={op.code} />
                      <p className="text-[10px] text-slate-500 font-mono-num leading-tight mt-0.5 truncate max-w-[175px]">
                        {op.detail}
                      </p>
                    </td>
                    <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                      {rec && (
                        <>
                          <p className="font-mono-num font-bold text-slate-900 leading-tight">
                            {formatVnd(rec.totalReceivable)}
                          </p>
                          <p
                            className={`font-mono-num text-[11px] leading-tight mt-0.5 ${
                              rec.remainingAmount > 0 ? 'text-rose-600 font-semibold' : 'text-emerald-600'
                            }`}
                          >
                            Còn lại: {formatVnd(rec.remainingAmount)}
                          </p>
                        </>
                      )}
                    </td>
                    <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                      <button
                        type="button"
                        onClick={() => {
                          setDetailOrderId(o.id);
                          setSurchargeError('');
                        }}
                        className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Chi tiết & Phụ phí
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <PaginationBar
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          totalItems={pagination.totalItems}
          startIndex={pagination.startIndex}
          endIndex={pagination.endIndex}
          onPageChange={pagination.setPage}
          unitLabel="đơn dịch vụ"
        />
      </div>

      {/* Modal Chi tiết Đơn dịch vụ + Phụ phí + Hủy đơn */}
      <Modal
        open={Boolean(selectedOrder)}
        onClose={() => setDetailOrderId(null)}
        title={`Chi tiết Đơn dịch vụ — ${selectedOrder?.code}`}
        subtitle={
          selectedOrder
            ? `Chốt từ báo giá ${selectedOrder.quoteCode} (v${selectedOrder.quoteVersion}) • Hạn thanh toán: ${formatDateVN(
                selectedOrder.dueDate
              )}`
            : ''
        }
        size="2xl"
      >
        {selectedOrder &&
          (() => {
            const op = getOperationalStatus(selectedOrder);
            const rec = computeOrderReceivable(db, selectedOrder.id)!;
            const orderSurcharges = db.surcharges.filter((s) => s.orderId === selectedOrder.id);
            const allowSurchargeReq =
              selectedOrder.status !== 'CANCELLED' &&
              canProposeSurcharge(activeRoles, selectedOrder.serviceType);

            return (
              <div className="space-y-5 text-xs">
                {/* 3 KHỐI TÁCH BIỆT RÕ RÀNG: TRẠNG THÁI ĐƠN vs TRẠNG THÁI DỊCH VỤ vs TÓM TẮT CÔNG NỢ */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase text-slate-500">
                      1. Trạng thái chung của Đơn
                    </p>
                    <StatusBadge status={selectedOrder.status} size="sm" showCode />
                    <p className="text-[11px] text-slate-500">
                      Tạo lúc: {formatDateTimeVN(selectedOrder.createdAt)}
                    </p>
                  </div>

                  <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5 space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase text-blue-700">
                      2. Trạng thái Vận hành Dịch vụ
                    </p>
                    <div className="flex items-center gap-1.5">
                      <ServiceTypeBadge serviceType={selectedOrder.serviceType} />
                      <StatusBadge status={op.code} size="sm" />
                    </div>
                    <p className="text-[11px] text-slate-600 font-mono-num">{op.detail}</p>
                  </div>

                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-1">
                    <p className="text-[11px] font-semibold uppercase text-emerald-800">
                      3. Tóm tắt Công nợ Đơn
                    </p>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600">Tổng phải thu:</span>
                      <strong className="font-mono-num text-slate-900">
                        {formatVnd(rec.totalReceivable)}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600">Đã thu ròng:</span>
                      <strong className="font-mono-num text-emerald-700">
                        {formatVnd(rec.netPaid)}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between border-t border-emerald-200/70 pt-1">
                      <span className="font-semibold text-slate-800">Còn phải thu:</span>
                      <strong className="font-mono-num text-sm text-rose-600">
                        {formatVnd(rec.remainingAmount)}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* Cảnh báo hủy / đề xuất hủy */}
                {selectedOrder.cancelledReason && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-900">
                    <strong>Đơn đã bị hủy bởi {selectedOrder.cancelledBy}:</strong>{' '}
                    {selectedOrder.cancelledReason}
                  </div>
                )}

                {selectedOrder.cancelRequest?.status === 'PENDING' &&
                  selectedOrder.status !== 'CANCELLED' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-950">
                      <div>
                        <p className="font-bold">
                          Đang có đề xuất hủy đơn từ {selectedOrder.cancelRequest.requestedBy}:
                        </p>
                        <p className="mt-0.5">{selectedOrder.cancelRequest.reason}</p>
                      </div>
                      {canConfirmCancel && (
                        <button
                          type="button"
                          onClick={() => setConfirmCancelTarget(selectedOrder)}
                          className="cursor-pointer rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                        >
                          MGR Xem xét & Chốt hủy đơn
                        </button>
                      )}
                    </div>
                  )}

                {/* Thanh hành động hủy đơn */}
                {selectedOrder.status !== 'CANCELLED' && selectedOrder.status !== 'COMPLETED' && (
                  <div className="flex items-center justify-end gap-2">
                    {canRequestCancel && !selectedOrder.cancelRequest && (
                      <button
                        type="button"
                        onClick={() => setCancelReqTarget(selectedOrder)}
                        className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        SAL Đề xuất hủy đơn
                      </button>
                    )}
                    {canConfirmCancel && (
                      <button
                        type="button"
                        onClick={() => setConfirmCancelTarget(selectedOrder)}
                        className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        MGR Chốt hủy đơn
                      </button>
                    )}
                  </div>
                )}

                {/* PHỤ PHÍ PHÁT SINH & LUỒNG DUYỆT MGR */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 border-t border-slate-200 pt-4">
                  <div className="lg:col-span-7 space-y-2.5">
                    <h4 className="font-bold text-slate-900">
                      Danh sách Phụ phí phát sinh ({orderSurcharges.length})
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Chỉ các khoản phụ phí <strong>APPROVED</strong> mới được cộng vào phải thu; <strong>PENDING</strong> và <strong>REJECTED</strong> không tính công nợ.
                    </p>

                    <div className="space-y-2">
                      {orderSurcharges.map((s) => (
                        <div
                          key={s.id}
                          className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono-num text-sm font-bold text-slate-900">
                              +{formatVnd(s.amount)}
                            </span>
                            <StatusBadge status={s.status} showCode />
                          </div>
                          <p className="text-slate-800">{s.reason}</p>
                          {s.evidenceFile && (
                            <div className="inline-flex items-center gap-1.5 rounded bg-slate-100 px-2 py-1 text-[11px] text-slate-700">
                              <Paperclip className="h-3 w-3 text-blue-600" />
                              <span>{s.evidenceFile.originalName}</span>
                              <span className="font-mono-num text-slate-400">
                                ({formatBytes(s.evidenceFile.sizeBytes)})
                              </span>
                            </div>
                          )}
                          <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                            <span>
                              Đề xuất bởi: {s.requestedBy} ({s.requestedRole})
                            </span>
                            {s.decidedBy && (
                              <span>
                                Quyết định bởi {s.decidedBy}: "{s.decidedNote}"
                              </span>
                            )}
                          </div>

                          {canDecideSurcharge && s.status === 'PENDING' && (
                            <div className="flex items-center justify-end gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setDecideTarget({ surcharge: s, decision: 'APPROVED' })
                                }
                                className="cursor-pointer inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                              >
                                <Check className="h-3 w-3" />
                                MGR Phê duyệt
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDecideTarget({ surcharge: s, decision: 'REJECTED' })
                                }
                                className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                <X className="h-3 w-3" />
                                Từ chối
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                      {orderSurcharges.length === 0 && (
                        <div className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-slate-400">
                          Đơn này chưa phát sinh khoản phụ phí nào.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Form đề xuất phụ phí mới kèm bằng chứng <= 5MB */}
                  <div className="lg:col-span-5">
                    {allowSurchargeReq ? (
                      <form
                        onSubmit={handleProposeSurcharge}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                      >
                        <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                          <FilePlus className="h-4 w-4 text-blue-600" />
                          Đề xuất Phụ phí mới (SAL-08)
                        </h4>
                        {surchargeError && (
                          <p className="rounded bg-rose-50 border border-rose-200 p-2 text-rose-700 font-medium">
                            {surchargeError}
                          </p>
                        )}
                        <div>
                          <label className="block font-semibold text-slate-800">
                            Số tiền phụ phí đề xuất (VND) *
                          </label>
                          <input
                            type="number"
                            step="10000"
                            min="1000"
                            value={surchargeAmount}
                            onChange={(e) => setSurchargeAmount(e.target.value)}
                            placeholder="VD: 300000"
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-num text-xs"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-800">
                            Lý do phát sinh phụ phí *
                          </label>
                          <textarea
                            rows={2}
                            value={surchargeReason}
                            onChange={(e) => setSurchargeReason(e.target.value)}
                            placeholder="VD: Phí lưu ca chờ bốc hàng quá giờ thỏa thuận..."
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                          />
                        </div>

                        <FileEvidencePicker
                          required
                          uploadedBy={currentUser?.displayName ?? 'SAL'}
                          entityType="SURCHARGE"
                          entityId={selectedOrder.id}
                          phase="SURCHARGE"
                          value={surchargeEvidence}
                          onChange={setSurchargeEvidence}
                        />

                        <button
                          type="submit"
                          className="w-full cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                        >
                          Gửi đề xuất chờ MGR phê duyệt
                        </button>
                      </form>
                    ) : (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-slate-500">
                        Vai trò hiện tại không có quyền đề xuất phụ phí cho dịch vụ này hoặc đơn đã hủy.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
      </Modal>

      {/* Modal MGR Duyệt / Từ chối Phụ phí */}
      <ReasonConfirmModal
        open={Boolean(decideTarget)}
        onClose={() => setDecideTarget(null)}
        onConfirm={handleDecideSurcharge}
        title={
          decideTarget?.decision === 'APPROVED'
            ? 'Phê duyệt Khoản Phụ phí (APPROVED)'
            : 'Từ chối Đề xuất Phụ phí (REJECTED)'
        }
        entityLabel={
          decideTarget ? `Phụ phí ${formatVnd(decideTarget.surcharge.amount)}` : ''
        }
        consequenceWarning={
          decideTarget?.decision === 'APPROVED'
            ? 'Sau khi phê duyệt, số tiền phụ phí sẽ cộng trực tiếp vào Tổng phải thu của đơn dịch vụ.'
            : 'Khoản phụ phí bị từ chối sẽ được giữ nguyên lịch sử để đối chiếu nhưng không cộng vào số phải thu.'
        }
        reasonLabel="Ghi chú phê duyệt / từ chối của Quản lý (MGR)"
        confirmLabel={
          decideTarget?.decision === 'APPROVED' ? 'Xác nhận APPROVED' : 'Xác nhận REJECTED'
        }
        tone={decideTarget?.decision === 'APPROVED' ? 'warning' : 'danger'}
      />

      {/* Modal SAL Đề xuất hủy đơn */}
      <ReasonConfirmModal
        open={Boolean(cancelReqTarget)}
        onClose={() => setCancelReqTarget(null)}
        onConfirm={handleProposeCancel}
        title="Đề xuất Hủy Đơn dịch vụ lên Quản lý (MGR)"
        entityLabel={cancelReqTarget?.code}
        consequenceWarning="Đơn chưa bị hủy ngay cho tới khi Quản lý (MGR) phê duyệt chốt hủy."
        confirmLabel="Gửi đề xuất hủy"
        tone="warning"
      />

      {/* Modal MGR Chốt hủy đơn */}
      <ReasonConfirmModal
        open={Boolean(confirmCancelTarget)}
        onClose={() => setConfirmCancelTarget(null)}
        onConfirm={handleConfirmCancelOrder}
        title="Chốt Hủy Đơn dịch vụ (Thao tác bất biến)"
        entityLabel={confirmCancelTarget?.code}
        consequenceWarning="Đơn sẽ chuyển vĩnh viễn sang trạng thái CANCELLED, giải phóng toàn bộ lịch giữ xe/tài xế, hủy lô kho chờ nhập và đặt trạng thái thanh toán về NOT_APPLICABLE."
        confirmLabel="Xác nhận Hủy đơn vĩnh viễn"
        tone="danger"
      />
    </div>
  );
};
