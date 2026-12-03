// ============================================================================
// PAY-01..04: THEO DÕI THANH TOÁN & CÔNG NỢ (FIN, SAL, MGR)
// - Lọc theo KH, dịch vụ, trạng thái thanh toán (UNPAID / PARTIALLY_PAID / PAID /
//   NOT_APPLICABLE cho đơn hủy), hạn thanh toán, cờ Quá hạn & mã đơn.
// - Thanh tổng hợp (Summary Ribbon): Phải thu / Đã thu / Còn lại trên tập lọc hiện tại.
// - Chi tiết công nợ đơn: Báo giá chốt + Phụ phí APPROVED (giải thích rõ phụ phí
//   PENDING/REJECTED không tính vào phải thu), Ghi thu CASH / BANK_TRANSFER (bắt buộc
//   mã tham chiếu), Đảo toàn phần 1 lần (REVERSED - chỉ FIN, không sửa/xóa gốc),
//   và Cập nhật ngày đến hạn thanh toán kèm lý do (SAL hoặc FIN).
// ============================================================================

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  CreditCard,
  Eye,
  History,
  Info,
  RotateCcw,
  Search,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type {
  OrderReceivableSummary,
  PaymentMethod,
  PaymentRecord,
  ReceivableStatus,
  ServiceType,
} from '../../types/domain';
import { ServiceTypeBadge, StatusBadge } from '../../components/ui/StatusBadge';
import { AlertChip } from '../../components/ui/AlertChip';
import { Modal } from '../../components/ui/Modal';
import { PaginationBar, usePagination } from '../../components/ui/PaginationBar';
import { ReasonConfirmModal } from '../../components/ui/ReasonConfirmModal';
import { computeOrderReceivable } from '../../mocks/mockApi';
import { formatDateTimeVN, formatDateVN, formatVnd } from '../../utils/format';
import { hasPermission } from '../../utils/rbac';

export const FinancePage: React.FC = () => {
  const { db, setDb, activeRoles, currentUser, pushToast, appendAudit } = useAppStore();

  const canRecordPayment = hasPermission(activeRoles, 'finance.write');
  const canReversePayment = hasPermission(activeRoles, 'finance.reverse');
  const canUpdateDueDate = hasPermission(activeRoles, 'duedate.update');

  const [codeQuery, setCodeQuery] = useState('');
  const [customerFilter, setCustomerFilter] = useState('ALL');
  const [serviceFilter, setServiceFilter] = useState<'ALL' | ServiceType>('ALL');
  const [payStatusFilter, setPayStatusFilter] = useState<'ALL' | ReceivableStatus>('ALL');
  const [dueToFilter, setDueToFilter] = useState('');
  const [onlyOverdue, setOnlyOverdue] = useState(false);

  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);

  // Ghi nhận thu tiền
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('BANK_TRANSFER');
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState('');

  // Đảo khoản thu (REVERSED)
  const [reverseTarget, setReverseTarget] = useState<PaymentRecord | null>(null);

  // Đổi ngày đến hạn thanh toán
  const [dueDateModalOpen, setDueDateModalOpen] = useState(false);
  const [newDueDate, setNewDueDate] = useState('');
  const [pendingDueDateReason, setPendingDueDateReason] = useState(false);

  const allSummaries: OrderReceivableSummary[] = useMemo(() => {
    return db.serviceOrders
      .map((o) => computeOrderReceivable(db, o.id))
      .filter((x): x is OrderReceivableSummary => x !== null);
  }, [db]);

  const filteredSummaries = useMemo(() => {
    const q = codeQuery.trim().toLowerCase();
    return allSummaries.filter((item) => {
      if (customerFilter !== 'ALL' && String(item.customer.id) !== customerFilter) return false;
      if (serviceFilter !== 'ALL' && item.order.serviceType !== serviceFilter) return false;
      if (payStatusFilter !== 'ALL' && item.paymentStatus !== payStatusFilter) return false;
      if (dueToFilter && item.order.dueDate > dueToFilter) return false;
      if (onlyOverdue && !item.isOverdue) return false;
      if (q && !item.order.code.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [
    allSummaries,
    customerFilter,
    serviceFilter,
    payStatusFilter,
    dueToFilter,
    onlyOverdue,
    codeQuery,
  ]);

  const financePagination = usePagination(filteredSummaries, 6);

  // Thanh tổng hợp trên tập lọc hiện tại
  const ribbonTotals = useMemo(() => {
    return filteredSummaries.reduce(
      (acc, s) => {
        acc.receivable += s.totalReceivable;
        acc.paid += s.netPaid;
        acc.remaining += s.remainingAmount;
        if (s.isOverdue) acc.overdueCount += 1;
        return acc;
      },
      { receivable: 0, paid: 0, remaining: 0, overdueCount: 0 }
    );
  }, [filteredSummaries]);

  const selectedSummary = useMemo(
    () => (selectedOrderId ? computeOrderReceivable(db, selectedOrderId) : null),
    [db, selectedOrderId]
  );

  const openOrderFinance = (s: OrderReceivableSummary) => {
    setSelectedOrderId(s.order.id);
    setPayAmount(s.remainingAmount > 0 ? String(s.remainingAmount) : '');
    setPayRef('');
    setPayNote('');
    setPayError('');
    setNewDueDate(s.order.dueDate);
  };

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSummary || !canRecordPayment) return;
    if (selectedSummary.order.status === 'CANCELLED') {
      setPayError('Đơn đã hủy (NOT_APPLICABLE), không thể ghi nhận thu tiền.');
      return;
    }

    const amt = Math.round(Number(payAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      setPayError('Số tiền thu phải là số nguyên dương (VND).');
      return;
    }
    if (amt > selectedSummary.remainingAmount) {
      setPayError(
        `Không cho phép thu vượt số còn phải thu (${formatVnd(selectedSummary.remainingAmount)}).`
      );
      return;
    }
    if (payMethod === 'BANK_TRANSFER' && payRef.trim().length < 4) {
      setPayError('Phương thức Chuyển khoản (BANK_TRANSFER) BẮT BUỘC nhập Mã tham chiếu ngân hàng.');
      return;
    }

    const nowIso = new Date().toISOString();
    const nextId = db.payments.length + 1;
    const code = `PAY-2026-${String(nextId).padStart(3, '0')}`;

    const newPay: PaymentRecord = {
      id: nextId,
      code,
      orderId: selectedSummary.order.id,
      orderCode: selectedSummary.order.code,
      amount: amt,
      isReversalEntry: false,
      occurredAt: nowIso,
      method: payMethod,
      reference: payMethod === 'BANK_TRANSFER' ? payRef.trim() : null,
      note: payNote.trim() || null,
      status: 'POSTED',
      reversalOfId: null,
      reversedById: null,
      reason: null,
      createdBy: currentUser?.displayName ?? 'FIN',
      createdAt: nowIso,
    };

    setDb((prev) => ({ ...prev, payments: [newPay, ...prev.payments] }));
    appendAudit({
      entityType: 'PAYMENT',
      entityId: code,
      action: 'PAYMENT_RECORDED',
      beforeSnapshot: { remainingAmount: selectedSummary.remainingAmount },
      afterSnapshot: {
        code,
        amount: amt,
        method: payMethod,
        reference: newPay.reference,
        remainingAfter: selectedSummary.remainingAmount - amt,
      },
      reason: payNote.trim() || null,
    });

    setPayAmount('');
    setPayRef('');
    setPayNote('');
    setPayError('');
    pushToast({
      type: 'success',
      title: `Đã ghi nhận phiếu thu ${code}`,
      message: `${formatVnd(amt)} (${payMethod})`,
    });
  };

  const handleConfirmReverse = (reason: string) => {
    if (!reverseTarget || !canReversePayment) return;
    if (reverseTarget.status === 'REVERSED' || reverseTarget.isReversalEntry) return;

    const nowIso = new Date().toISOString();
    const revEntryId = db.payments.length + 1;
    const revCode = `${reverseTarget.code}-REV`;

    const reversalRecord: PaymentRecord = {
      id: revEntryId,
      code: revCode,
      orderId: reverseTarget.orderId,
      orderCode: reverseTarget.orderCode,
      amount: -reverseTarget.amount,
      isReversalEntry: true,
      occurredAt: nowIso,
      method: reverseTarget.method,
      reference: reverseTarget.reference,
      note: `Bút toán đảo toàn phần đối ứng của ${reverseTarget.code}`,
      status: 'POSTED',
      reversalOfId: reverseTarget.id,
      reversedById: null,
      reason,
      createdBy: currentUser?.displayName ?? 'FIN',
      createdAt: nowIso,
    };

    setDb((prev) => ({
      ...prev,
      payments: [
        reversalRecord,
        ...prev.payments.map((p) =>
          p.id === reverseTarget.id
            ? { ...p, status: 'REVERSED' as const, reversedById: revEntryId, reason }
            : p
        ),
      ],
    }));

    appendAudit({
      entityType: 'PAYMENT',
      entityId: reverseTarget.code,
      action: 'PAYMENT_REVERSED',
      beforeSnapshot: { code: reverseTarget.code, status: 'POSTED', amount: reverseTarget.amount },
      afterSnapshot: {
        code: reverseTarget.code,
        status: 'REVERSED',
        reversalCode: revCode,
      },
      reason,
    });

    pushToast({
      type: 'warning',
      title: `Đã đảo toàn phần khoản thu ${reverseTarget.code}`,
      message: 'Bản ghi gốc được giữ nguyên và sinh bút toán đối ứng theo chuẩn kiểm toán.',
    });
    setReverseTarget(null);
  };

  const handleConfirmDueDateUpdate = (reason: string) => {
    if (!selectedSummary || !newDueDate) return;
    const oldDue = selectedSummary.order.dueDate;
    setDb((prev) => ({
      ...prev,
      serviceOrders: prev.serviceOrders.map((o) =>
        o.id === selectedSummary.order.id
          ? {
              ...o,
              dueDate: newDueDate,
              dueDateUpdatedReason: reason,
              updatedAt: new Date().toISOString(),
              version: o.version + 1,
            }
          : o
      ),
    }));

    appendAudit({
      entityType: 'SERVICE_ORDER',
      entityId: selectedSummary.order.code,
      action: 'DUE_DATE_UPDATED',
      beforeSnapshot: { dueDate: oldDue },
      afterSnapshot: { dueDate: newDueDate },
      reason,
    });

    setPendingDueDateReason(false);
    setDueDateModalOpen(false);
    pushToast({
      type: 'success',
      title: `Đã cập nhật hạn thanh toán đơn ${selectedSummary.order.code}`,
      message: `${formatDateVN(oldDue)} → ${formatDateVN(newDueDate)}`,
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-900">
          Theo dõi Thanh toán & Quản lý Công nợ (PAY-01..04)
        </h1>
        <p className="text-xs text-slate-600">
          Đối soát Báo giá chốt + Phụ phí `APPROVED`, ghi nhận thu tiền, đảo khoản thu toàn phần 1 lần (`REVERSED`) và theo dõi hạn thanh toán.
        </p>
      </div>

      {/* THANH TỔNG HỢP SỐ LIỆU TRÊN TẬP LỌC HIỆN TẠI (SUMMARY RIBBON) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] font-semibold uppercase text-slate-500">
            Tổng Phải thu (Tập đang lọc)
          </p>
          <p className="mt-1 font-mono-num text-lg font-bold text-slate-900">
            {formatVnd(ribbonTotals.receivable)}
          </p>
          <p className="text-[11px] text-slate-400">{filteredSummaries.length} đơn hiển thị</p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-emerald-800">
            Tổng Đã thu ròng (Trừ REVERSED)
          </p>
          <p className="mt-1 font-mono-num text-lg font-bold text-emerald-700">
            {formatVnd(ribbonTotals.paid)}
          </p>
          <p className="text-[11px] text-emerald-700/80">Chính xác đến đồng nguyên</p>
        </div>

        <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-blue-800">
            Tổng Còn phải thu hiện tại
          </p>
          <p className="mt-1 font-mono-num text-lg font-bold text-blue-700">
            {formatVnd(ribbonTotals.remaining)}
          </p>
          <p className="text-[11px] text-blue-700/80">Chưa bao gồm phụ phí PENDING</p>
        </div>

        <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-rose-800">
            Đơn Quá hạn Thanh toán
          </p>
          <p className="mt-1 font-mono-num text-lg font-bold text-rose-600">
            {ribbonTotals.overdueCount} đơn
          </p>
          <p className="text-[11px] text-rose-700/80">Hôm nay &gt; Hạn TT & Còn nợ &gt; 0</p>
        </div>
      </div>

      {/* Bộ lọc đa chiều */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
        <div className="relative min-w-[170px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={codeQuery}
            onChange={(e) => setCodeQuery(e.target.value)}
            placeholder="Tìm theo mã đơn ORD..."
            className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 font-mono-num"
          />
        </div>

        <select
          value={customerFilter}
          onChange={(e) => setCustomerFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 max-w-[200px]"
        >
          <option value="ALL">Mọi khách hàng</option>
          {db.customers.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.code} — {c.name}
            </option>
          ))}
        </select>

        <select
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value as 'ALL' | ServiceType)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
        >
          <option value="ALL">Mọi dịch vụ</option>
          <option value="TRANSPORT">Vận tải</option>
          <option value="RENTAL">Thuê xe</option>
          <option value="WAREHOUSE">Kho bãi</option>
        </select>

        <select
          value={payStatusFilter}
          onChange={(e) => setPayStatusFilter(e.target.value as 'ALL' | ReceivableStatus)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium"
        >
          <option value="ALL">Mọi trạng thái TT</option>
          <option value="UNPAID">UNPAID — Chưa thu</option>
          <option value="PARTIALLY_PAID">PARTIALLY_PAID — Thu một phần</option>
          <option value="PAID">PAID — Đã thu đủ</option>
          <option value="NOT_APPLICABLE">NOT_APPLICABLE — Đơn hủy</option>
        </select>

        <div className="flex items-center gap-1">
          <span className="text-slate-500">Hạn đến:</span>
          <input
            type="date"
            value={dueToFilter}
            onChange={(e) => setDueToFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1.5 font-mono-num"
          />
        </div>

        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-700">
          <input
            type="checkbox"
            checked={onlyOverdue}
            onChange={(e) => setOnlyOverdue(e.target.checked)}
            className="rounded border-rose-400 text-rose-600"
          />
          <span>Chỉ đơn Quá hạn</span>
        </label>
      </div>

      {/* Bảng công nợ */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Mã Đơn / Dịch vụ</th>
                <th className="px-3.5 py-2.5 font-semibold">Khách hàng</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Tổng Phải thu</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Đã thu ròng</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Còn phải thu</th>
                <th className="px-3.5 py-2.5 font-semibold">Hạn thanh toán</th>
                <th className="px-3.5 py-2.5 font-semibold">Trạng thái & Cảnh báo</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {financePagination.pagedItems.map((s) => (
                <tr key={s.order.id} className="h-[56px] hover:bg-slate-50/80">
                  <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                    <p className="font-mono-num font-bold text-slate-900 leading-tight">{s.order.code}</p>
                    <div className="mt-0.5">
                      <ServiceTypeBadge serviceType={s.order.serviceType} />
                    </div>
                  </td>
                  <td className="px-3.5 py-2 max-w-[230px] align-middle">
                    <p className="font-semibold text-slate-900 truncate leading-tight">{s.customer.name}</p>
                    <p className="text-[11px] text-slate-500 font-mono-num leading-tight mt-0.5">{s.customer.code}</p>
                  </td>
                  <td className="px-3.5 py-2 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap align-middle">
                    {formatVnd(s.totalReceivable)}
                  </td>
                  <td className="px-3.5 py-2 text-right font-mono-num text-emerald-700 font-semibold whitespace-nowrap align-middle">
                    {formatVnd(s.netPaid)}
                  </td>
                  <td className="px-3.5 py-2 text-right font-mono-num font-bold whitespace-nowrap align-middle">
                    <span className={s.remainingAmount > 0 ? 'text-rose-600' : 'text-slate-500'}>
                      {formatVnd(s.remainingAmount)}
                    </span>
                  </td>
                  <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`font-mono-num font-medium ${
                          s.isOverdue ? 'text-rose-600 font-semibold' : 'text-slate-800'
                        }`}
                      >
                        {formatDateVN(s.order.dueDate)}
                      </span>
                      {s.order.dueDateUpdatedReason && (
                        <AlertChip
                          icon={History}
                          tone="neutral"
                          tooltip={`Đã cập nhật hạn TT — Lý do: ${s.order.dueDateUpdatedReason}`}
                        />
                      )}
                    </div>
                  </td>
                  <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={s.paymentStatus} />
                      {s.isOverdue && (
                        <AlertChip
                          icon={Clock}
                          label="Trễ"
                          tone="danger"
                          tooltip={`Quá hạn thanh toán ${s.daysOverdue} ngày so với hạn ${formatDateVN(s.order.dueDate)}`}
                        />
                      )}
                      {s.pendingSurchargesTotal > 0 && (
                        <AlertChip
                          icon={AlertTriangle}
                          label="PP"
                          tone="warning"
                          tooltip={`Đang có ${formatVnd(s.pendingSurchargesTotal)} phụ phí chờ MGR phê duyệt (chưa cộng vào phải thu)`}
                        />
                      )}
                    </div>
                  </td>
                  <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                    <button
                      type="button"
                      onClick={() => openOrderFinance(s)}
                      className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Sổ thu & Công nợ
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationBar
          currentPage={financePagination.currentPage}
          totalPages={financePagination.totalPages}
          totalItems={financePagination.totalItems}
          startIndex={financePagination.startIndex}
          endIndex={financePagination.endIndex}
          onPageChange={financePagination.setPage}
          unitLabel="hồ sơ công nợ"
        />
      </div>

      {/* Modal Chi tiết Công nợ của Đơn & Lịch sử Thu / Đảo bút toán */}
      <Modal
        open={Boolean(selectedSummary)}
        onClose={() => setSelectedOrderId(null)}
        title={`Chi tiết Công nợ & Lịch sử Thu tiền — ${selectedSummary?.order.code}`}
        subtitle={selectedSummary ? `${selectedSummary.customer.name}` : ''}
        size="2xl"
      >
        {selectedSummary &&
          (() => {
            const orderPayments = db.payments.filter(
              (p) => p.orderId === selectedSummary.order.id
            );
            const orderSurcharges = db.surcharges.filter(
              (s) => s.orderId === selectedSummary.order.id
            );

            return (
              <div className="space-y-5 text-xs">
                {/* Bóc tách cấu thành phải thu */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div>
                    <p className="text-slate-500">1. Báo giá chốt ({selectedSummary.order.quoteCode})</p>
                    <p className="mt-1 font-mono-num text-sm font-bold text-slate-900">
                      {formatVnd(selectedSummary.quotedAmount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">2. Phụ phí APPROVED (+)</p>
                    <p className="mt-1 font-mono-num text-sm font-bold text-blue-700">
                      +{formatVnd(selectedSummary.approvedSurchargesTotal)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">3. Đã thu ròng (-)</p>
                    <p className="mt-1 font-mono-num text-sm font-bold text-emerald-700">
                      {formatVnd(selectedSummary.netPaid)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">4. Còn phải thu hiện tại</p>
                    <p className="mt-1 font-mono-num text-base font-bold text-rose-600">
                      {formatVnd(selectedSummary.remainingAmount)}
                    </p>
                  </div>
                </div>

                {/* Giải thích rõ Phụ phí PENDING / REJECTED không tính vào phải thu */}
                {(selectedSummary.pendingSurchargesTotal > 0 ||
                  selectedSummary.rejectedSurchargesTotal > 0 ||
                  orderSurcharges.length > 0) && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-1.5 text-amber-950">
                    <p className="font-bold flex items-center gap-1.5">
                      <Info className="h-4 w-4 shrink-0 text-amber-700" />
                      Nguyên tắc hạch toán Phụ phí vào Công nợ phải thu (BR-13):
                    </p>
                    <p>
                      Chỉ các khoản phụ phí <strong>APPROVED</strong> ({formatVnd(selectedSummary.approvedSurchargesTotal)}) mới được cộng vào số phải thu. Các khoản phụ phí đang chờ duyệt <strong>PENDING</strong> ({formatVnd(selectedSummary.pendingSurchargesTotal)}) hoặc bị từ chối <strong>REJECTED</strong> ({formatVnd(selectedSummary.rejectedSurchargesTotal)}) <strong>tuyệt đối không cộng vào công nợ</strong>.
                    </p>
                  </div>
                )}

                {/* Hạn thanh toán & Nút đổi ngày đến hạn (SAL hoặc FIN) */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-4 py-3">
                  <div>
                    <span className="text-slate-600">Ngày đến hạn thanh toán hiện hành: </span>
                    <strong className="font-mono-num text-slate-900">
                      {formatDateVN(selectedSummary.order.dueDate)}
                    </strong>
                    {selectedSummary.isOverdue && (
                      <span className="ml-2 rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        Quá hạn {selectedSummary.daysOverdue} ngày
                      </span>
                    )}
                    {selectedSummary.order.dueDateUpdatedReason && (
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Lý do điều chỉnh hạn gần nhất: {selectedSummary.order.dueDateUpdatedReason}
                      </p>
                    )}
                  </div>

                  {canUpdateDueDate && selectedSummary.order.status !== 'CANCELLED' && (
                    <button
                      type="button"
                      onClick={() => setDueDateModalOpen(true)}
                      className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      <CalendarClock className="h-3.5 w-3.5 text-blue-600" />
                      Đổi ngày đến hạn thanh toán
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Lịch sử các lần thu & bản ghi đảo REVERSED */}
                  <div className="lg:col-span-7 space-y-2.5">
                    <h4 className="font-bold text-slate-900">
                      Sổ Lịch sử Giao dịch Thu tiền & Bút toán Đảo ({orderPayments.length})
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Bản ghi thu gốc là bất biến (không sửa/xóa). Mỗi phiếu thu `POSTED` chỉ được `FIN` thực hiện <strong>Đảo toàn phần 1 lần duy nhất</strong> kèm lý do.
                    </p>

                    <div className="space-y-2">
                      {orderPayments.map((p) => (
                        <div
                          key={p.id}
                          className={`rounded-xl border p-3.5 space-y-1.5 ${
                            p.isReversalEntry
                              ? 'border-rose-200 bg-rose-50/40'
                              : p.status === 'REVERSED'
                              ? 'border-slate-200 bg-slate-100/70 opacity-85'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono-num font-bold text-slate-900">
                                {p.code}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                                {p.method === 'BANK_TRANSFER' ? 'CHUYỂN KHOẢN' : 'TIỀN MẶT'}
                              </span>
                              <StatusBadge
                                status={p.isReversalEntry ? 'REVERSED' : p.status}
                                customLabel={
                                  p.isReversalEntry ? 'Bút toán đảo đối ứng' : undefined
                                }
                              />
                            </div>
                            <span
                              className={`font-mono-num text-sm font-bold ${
                                p.amount < 0
                                  ? 'text-rose-600'
                                  : p.status === 'REVERSED'
                                  ? 'line-through text-slate-400'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {p.amount > 0 ? `+${formatVnd(p.amount)}` : formatVnd(p.amount)}
                            </span>
                          </div>

                          {p.reference && (
                            <p className="font-mono-num text-[11px] text-blue-700">
                              Mã tham chiếu NH: <strong>{p.reference}</strong>
                            </p>
                          )}
                          {p.note && <p className="text-slate-700">{p.note}</p>}
                          {p.reason && (
                            <p className="text-rose-700 font-medium">Lý do đảo: {p.reason}</p>
                          )}

                          <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[11px] text-slate-500">
                            <span>
                              {formatDateTimeVN(p.occurredAt)} • Bởi {p.createdBy}
                            </span>

                            {canReversePayment &&
                              !p.isReversalEntry &&
                              p.status === 'POSTED' &&
                              !p.reversedById && (
                                <button
                                  type="button"
                                  onClick={() => setReverseTarget(p)}
                                  className="cursor-pointer inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 font-semibold text-rose-700 hover:bg-rose-100"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  FIN Đảo khoản thu (1 lần)
                                </button>
                              )}
                          </div>
                        </div>
                      ))}

                      {orderPayments.length === 0 && (
                        <div className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-slate-400">
                          Chưa có giao dịch thu tiền nào cho đơn này.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Form Ghi nhận khoản thu mới (Chỉ FIN) */}
                  <div className="lg:col-span-5">
                    {canRecordPayment &&
                    selectedSummary.order.status !== 'CANCELLED' &&
                    selectedSummary.remainingAmount > 0 ? (
                      <form
                        onSubmit={handleRecordPayment}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                      >
                        <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                          <CreditCard className="h-4 w-4 text-emerald-600" />
                          Ghi nhận Phiếu thu mới (Chỉ FIN)
                        </h4>

                        {payError && (
                          <p className="rounded bg-rose-50 border border-rose-200 p-2 text-rose-700 font-medium">
                            {payError}
                          </p>
                        )}

                        <div>
                          <label className="block font-semibold text-slate-800">
                            Số tiền thực thu (Tối đa {formatVnd(selectedSummary.remainingAmount)}) *
                          </label>
                          <input
                            type="number"
                            step="1000"
                            value={payAmount}
                            onChange={(e) => setPayAmount(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-num"
                          />
                        </div>

                        <div>
                          <label className="block font-semibold text-slate-800">
                            Phương thức thanh toán *
                          </label>
                          <select
                            value={payMethod}
                            onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold"
                          >
                            <option value="BANK_TRANSFER">BANK_TRANSFER — Chuyển khoản NH</option>
                            <option value="CASH">CASH — Tiền mặt tại quỹ</option>
                          </select>
                        </div>

                        {payMethod === 'BANK_TRANSFER' && (
                          <div>
                            <label className="block font-semibold text-slate-800">
                              Mã tham chiếu giao dịch Ngân hàng (Bắt buộc) *
                            </label>
                            <input
                              type="text"
                              value={payRef}
                              onChange={(e) => setPayRef(e.target.value)}
                              placeholder="VD: VCB-FT2633901122"
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-num uppercase"
                            />
                          </div>
                        )}

                        <div>
                          <label className="block font-semibold text-slate-800">Ghi chú chứng từ</label>
                          <input
                            type="text"
                            value={payNote}
                            onChange={(e) => setPayNote(e.target.value)}
                            placeholder="Nội dung ủy nhiệm chi / người nộp..."
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                          />
                        </div>

                        <button
                          type="submit"
                          className="w-full cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700"
                        >
                          Hạch toán Ghi thu (POSTED)
                        </button>
                      </form>
                    ) : (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-slate-600">
                        {selectedSummary.remainingAmount === 0
                          ? 'Đơn hàng đã thu đủ công nợ hoặc đã hủy (Không còn số dư cần thu).'
                          : 'Chỉ vai trò Theo dõi thanh toán (FIN) mới được phép ghi nhận phiếu thu hoặc đảo khoản thu.'}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
      </Modal>

      {/* Modal Xác nhận Đảo khoản thu 1 lần (REVERSED) */}
      <ReasonConfirmModal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        onConfirm={handleConfirmReverse}
        title="Đảo Toàn phần Khoản thu (REVERSED — Chỉ thực hiện 1 lần)"
        entityLabel={
          reverseTarget ? `${reverseTarget.code} (${formatVnd(reverseTarget.amount)})` : ''
        }
        consequenceWarning="Bản ghi gốc sẽ được đánh dấu REVERSED (tuyệt đối không xóa/sửa số tiền gốc), đồng thời sinh bút toán đảo đối ứng làm tăng lại dư nợ phải thu của đơn hàng. Thao tác này không thể hoàn tác!"
        confirmLabel="Xác nhận Đảo bút toán"
        tone="danger"
      />

      {/* Modal chọn ngày đến hạn mới trước khi nhập lý do */}
      <Modal
        open={dueDateModalOpen}
        onClose={() => setDueDateModalOpen(false)}
        title={`Cập nhật Ngày đến hạn Thanh toán — ${selectedSummary?.order.code}`}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDueDateModalOpen(false)}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={() => setPendingDueDateReason(true)}
              className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Tiếp tục nhập lý do xác nhận
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <label className="block font-semibold text-slate-800">Chọn ngày đến hạn mới *</label>
          <input
            type="date"
            value={newDueDate}
            onChange={(e) => setNewDueDate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num"
          />
        </div>
      </Modal>

      <ReasonConfirmModal
        open={pendingDueDateReason}
        onClose={() => setPendingDueDateReason(false)}
        onConfirm={handleConfirmDueDateUpdate}
        title="Xác nhận Đổi Ngày Đến hạn Thanh toán"
        entityLabel={
          selectedSummary
            ? `${selectedSummary.order.code}: ${formatDateVN(
                selectedSummary.order.dueDate
              )} → ${formatDateVN(newDueDate)}`
            : ''
        }
        consequenceWarning="Việc lùi/đổi hạn thanh toán ảnh hưởng trực tiếp tới cờ cảnh báo nợ quá hạn trên toàn hệ thống và sẽ được lưu vết vào Audit Log."
        confirmLabel="Xác nhận đổi hạn thanh toán"
        tone="warning"
      />
    </div>
  );
};
