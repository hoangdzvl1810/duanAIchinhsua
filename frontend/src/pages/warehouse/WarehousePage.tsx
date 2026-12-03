// ============================================================================
// WHS-01..06: KHO BÃI TRUNG CHUYỂN (TRANSSHIPMENT WAREHOUSE)
// - Hiển thị tồn thực tế tách biệt từng đơn vị đếm (Kiện, Pallet, Thùng, Bao...),
//   TUYỆT ĐỐI KHÔNG cộng gộp các đơn vị khác nhau thành một tổng chung (BR-10).
// - Phiếu nhập / xuất từng phần (DRAFT / POSTED), hỗ trợ liên kết phiếu xuất với
//   đơn vận tải cùng khách có điểm lấy là kho.
// - Phiếu điều chỉnh chứng từ (WHS-05) & Hàng đợi phê duyệt của MGR.
// - Kết thúc dịch vụ kho (WHS-06) khi tồn thực tế tất cả dòng = 0.
// ============================================================================

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  FileClock,
  FileDiff,
  Link2,
  Lock,
  X,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type {
  WarehouseDocument,
  WarehouseLot,
  WarehouseLotStatus,
} from '../../types/domain';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { AlertChip, HoverTooltip } from '../../components/ui/AlertChip';
import { Modal } from '../../components/ui/Modal';
import { PaginationBar, usePagination } from '../../components/ui/PaginationBar';
import { ReasonConfirmModal } from '../../components/ui/ReasonConfirmModal';
import { getLotLineActualStock } from '../../mocks/mockApi';
import { formatDateTimeVN, formatDateVN } from '../../utils/format';
import { hasPermission } from '../../utils/rbac';

export const WarehousePage: React.FC = () => {
  const { db, setDb, activeRoles, currentUser, pushToast, appendAudit } = useAppStore();
  const canWrite = hasPermission(activeRoles, 'warehouse.write');
  const canApproveAdjust = hasPermission(activeRoles, 'warehouse.adjust_approve');

  const [tab, setTab] = useState<'LOTS' | 'ADJUST_QUEUE'>('LOTS');
  const [statusFilter, setStatusFilter] = useState<'ALL' | WarehouseLotStatus>('ALL');
  const [selectedLotId, setSelectedLotId] = useState<number | null>(null);

  // Tạo phiếu nhập / xuất
  const [slipModalMode, setSlipModalMode] = useState<'IN' | 'OUT' | null>(null);
  const [slipCounterparty, setSlipCounterparty] = useState('');
  const [slipLinkedOrderId, setSlipLinkedOrderId] = useState<string>('');
  const [slipNote, setSlipNote] = useState('');
  const [slipQtys, setSlipQtys] = useState<Record<number, string>>({});
  const [slipError, setSlipError] = useState('');

  // Yêu cầu điều chỉnh WHS-05
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjSourceDocId, setAdjSourceDocId] = useState<string>('');
  const [adjLotLineId, setAdjLotLineId] = useState<string>('');
  const [adjDelta, setAdjDelta] = useState('-2');
  const [adjPendingReasonConfirm, setAdjPendingReasonConfirm] = useState(false);

  // MGR phê duyệt điều chỉnh
  const [mgrDecisionTarget, setMgrDecisionTarget] = useState<{
    doc: WarehouseDocument;
    decision: 'APPROVED' | 'REJECTED';
  } | null>(null);

  // Xem thông tin chuyến vận tải liên kết (chỉ giao nhận, ẩn giá tiền!)
  const [linkedTripViewOrderId, setLinkedTripViewOrderId] = useState<number | null>(null);

  // Xác nhận hoàn tất lô WHS-06
  const [confirmNoMoreInbound, setConfirmNoMoreInbound] = useState(false);

  const filteredLots = useMemo(
    () =>
      db.warehouseLots.filter(
        (l) => statusFilter === 'ALL' || l.status === statusFilter
      ),
    [db.warehouseLots, statusFilter]
  );

  const pendingAdjustDocs = useMemo(
    () =>
      db.warehouseDocs.filter(
        (d) => d.docType === 'ADJUST' && d.adjustmentApprovalStatus === 'PENDING_APPROVAL'
      ),
    [db.warehouseDocs]
  );

  const lotPagination = usePagination(filteredLots, 6);
  const adjustPagination = usePagination(pendingAdjustDocs, 6);

  const selectedLot = useMemo(
    () => db.warehouseLots.find((l) => l.id === selectedLotId) ?? null,
    [db.warehouseLots, selectedLotId]
  );

  // Lọc các đơn vận tải của cùng khách hàng có điểm lấy tại Kho để liên kết phiếu xuất
  const eligibleTransportOrders = useMemo(() => {
    if (!selectedLot) return [];
    return db.serviceOrders.filter((o) => {
      if (
        o.customerId !== selectedLot.customerId ||
        o.serviceType !== 'TRANSPORT' ||
        o.status === 'CANCELLED'
      ) {
        return false;
      }
      const trip = db.trips.find((t) => t.orderId === o.id);
      return trip
        ? trip.pickupAddress.toLowerCase().includes('kho')
        : true;
    });
  }, [db.serviceOrders, db.trips, selectedLot]);

  const openSlipCreator = (mode: 'IN' | 'OUT', lot: WarehouseLot) => {
    setSlipModalMode(mode);
    setSlipCounterparty('');
    setSlipLinkedOrderId('');
    setSlipNote('');
    setSlipError('');
    const init: Record<number, string> = {};
    lot.lines.forEach((ln) => {
      init[ln.id] = '0';
    });
    setSlipQtys(init);
  };

  const handleSaveSlip = (postNow: boolean) => {
    if (!selectedLot || !slipModalMode || !canWrite) return;
    const chosenLines = selectedLot.lines
      .map((ln) => ({
        line: ln,
        qty: Math.round(Number(slipQtys[ln.id] ?? '0')),
      }))
      .filter((x) => x.qty > 0);

    if (chosenLines.length === 0) {
      setSlipError('Vui lòng nhập số lượng > 0 cho ít nhất một dòng hàng.');
      return;
    }

    if (slipModalMode === 'OUT') {
      for (const item of chosenLines) {
        const currentStock = getLotLineActualStock(item.line);
        if (item.qty > currentStock) {
          setSlipError(
            `Không thể xuất vượt tồn thực tế (BR-11): Mặt hàng "${item.line.itemName}" hiện chỉ còn tồn ${currentStock} ${item.line.unitName}.`
          );
          return;
        }
      }
    }

    const nowIso = new Date().toISOString();
    const docNum = db.warehouseDocs.length + 1;
    const code = `WH-${slipModalMode}-2026-${String(docNum).padStart(3, '0')}`;
    const linkedOrd = db.serviceOrders.find((o) => String(o.id) === slipLinkedOrderId);

    const newDoc: WarehouseDocument = {
      id: docNum,
      code,
      docType: slipModalMode,
      lotId: selectedLot.id,
      lotCode: selectedLot.code,
      status: postNow ? 'POSTED' : 'DRAFT',
      sourceDocId: null,
      sourceDocCode: null,
      reason: null,
      discrepancyNote: slipNote.trim() || null,
      counterparty: slipCounterparty.trim() || 'Đại diện giao nhận tại kho',
      occurredAt: nowIso,
      linkedTransportOrderId: linkedOrd?.id ?? null,
      linkedTransportOrderCode: linkedOrd?.code ?? null,
      approvedBy: null,
      approvedAt: null,
      approvalNote: null,
      createdBy: currentUser?.displayName ?? 'WHS',
      createdAt: nowIso,
      postedAt: postNow ? nowIso : null,
      lines: chosenLines.map((x, idx) => ({
        id: Date.now() + idx,
        lotLineId: x.line.id,
        itemCode: x.line.itemCode,
        itemName: x.line.itemName,
        unitName: x.line.unitName,
        qty: x.qty,
      })),
      version: 1,
    };

    setDb((prev) => ({
      ...prev,
      warehouseDocs: [newDoc, ...prev.warehouseDocs],
      warehouseLots: postNow
        ? prev.warehouseLots.map((l) => {
            if (l.id !== selectedLot.id) return l;
            return {
              ...l,
              status: 'IN_STORAGE',
              firstInAt: l.firstInAt ?? nowIso,
              lines: l.lines.map((ln) => {
                const matched = chosenLines.find((c) => c.line.id === ln.id);
                if (!matched) return ln;
                return {
                  ...ln,
                  unitLocked: true,
                  inboundPostedQty:
                    slipModalMode === 'IN' ? ln.inboundPostedQty + matched.qty : ln.inboundPostedQty,
                  outboundPostedQty:
                    slipModalMode === 'OUT'
                      ? ln.outboundPostedQty + matched.qty
                      : ln.outboundPostedQty,
                };
              }),
            };
          })
        : prev.warehouseLots,
      serviceOrders: postNow
        ? prev.serviceOrders.map((o) =>
            o.id === selectedLot.orderId && o.status === 'CONFIRMED'
              ? { ...o, status: 'IN_PROGRESS', updatedAt: nowIso }
              : o
          )
        : prev.serviceOrders,
    }));

    pushToast({
      type: 'success',
      title: postNow ? `Đã ghi sổ kho phiếu ${code} (POSTED)` : `Đã lưu nháp phiếu ${code} (DRAFT)`,
    });
    setSlipModalMode(null);
  };

  const postExistingDraft = (doc: WarehouseDocument) => {
    if (!canWrite || doc.status !== 'DRAFT' || doc.docType === 'ADJUST') return;
    const lot = db.warehouseLots.find((l) => l.id === doc.lotId);
    if (!lot) return;

    if (doc.docType === 'OUT') {
      for (const dl of doc.lines) {
        const ln = lot.lines.find((x) => x.id === dl.lotLineId);
        if (ln && dl.qty > getLotLineActualStock(ln)) {
          pushToast({
            type: 'error',
            title: 'Tồn thực tế không đủ để ghi sổ phiếu xuất',
            message: `${ln.itemName} không đủ tồn thực tế.`,
          });
          return;
        }
      }
    }

    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      warehouseDocs: prev.warehouseDocs.map((d) =>
        d.id === doc.id ? { ...d, status: 'POSTED', postedAt: nowIso, version: d.version + 1 } : d
      ),
      warehouseLots: prev.warehouseLots.map((l) => {
        if (l.id !== lot.id) return l;
        return {
          ...l,
          status: 'IN_STORAGE',
          firstInAt: l.firstInAt ?? nowIso,
          lines: l.lines.map((ln) => {
            const dl = doc.lines.find((x) => x.lotLineId === ln.id);
            if (!dl) return ln;
            return {
              ...ln,
              unitLocked: true,
              inboundPostedQty: doc.docType === 'IN' ? ln.inboundPostedQty + dl.qty : ln.inboundPostedQty,
              outboundPostedQty: doc.docType === 'OUT' ? ln.outboundPostedQty + dl.qty : ln.outboundPostedQty,
            };
          }),
        };
      }),
      serviceOrders: prev.serviceOrders.map((o) =>
        o.id === lot.orderId && o.status === 'CONFIRMED'
          ? { ...o, status: 'IN_PROGRESS', updatedAt: nowIso }
          : o
      ),
    }));

    pushToast({ type: 'success', title: `Đã ghi sổ chứng từ ${doc.code} (POSTED)` });
  };

  const submitAdjustmentWithReason = (reason: string) => {
    if (!selectedLot) return;
    const delta = Math.round(Number(adjDelta));
    const ln = selectedLot.lines.find((x) => String(x.id) === adjLotLineId);
    const srcDoc = db.warehouseDocs.find((d) => String(d.id) === adjSourceDocId);
    if (!ln || !srcDoc || delta === 0) return;

    if (getLotLineActualStock(ln) + delta < 0) {
      pushToast({
        type: 'error',
        title: 'Chặn điều chỉnh gây âm tồn kho (BR-12)',
        message: `Tồn hiện tại ${getLotLineActualStock(ln)} ${ln.unitName}, không thể giảm ${Math.abs(delta)}.`,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const docNum = db.warehouseDocs.length + 1;
    const code = `WH-ADJ-2026-${String(docNum).padStart(3, '0')}`;

    const adjDoc: WarehouseDocument = {
      id: docNum,
      code,
      docType: 'ADJUST',
      lotId: selectedLot.id,
      lotCode: selectedLot.code,
      status: 'DRAFT',
      adjustmentApprovalStatus: 'PENDING_APPROVAL',
      sourceDocId: srcDoc.id,
      sourceDocCode: srcDoc.code,
      reason,
      discrepancyNote: null,
      counterparty: null,
      occurredAt: nowIso,
      linkedTransportOrderId: null,
      linkedTransportOrderCode: null,
      approvedBy: null,
      approvedAt: null,
      approvalNote: null,
      createdBy: currentUser?.displayName ?? 'WHS',
      createdAt: nowIso,
      postedAt: null,
      lines: [
        {
          id: Date.now(),
          lotLineId: ln.id,
          itemCode: ln.itemCode,
          itemName: ln.itemName,
          unitName: ln.unitName,
          qty: Math.abs(delta),
          deltaQty: delta,
          note: delta > 0 ? `Tăng +${delta} ${ln.unitName}` : `Giảm ${delta} ${ln.unitName}`,
        },
      ],
      version: 1,
    };

    setDb((prev) => ({ ...prev, warehouseDocs: [adjDoc, ...prev.warehouseDocs] }));
    appendAudit({
      entityType: 'WAREHOUSE_DOC',
      entityId: code,
      action: 'WAREHOUSE_ADJUST_REQUESTED',
      beforeSnapshot: { sourceDoc: srcDoc.code },
      afterSnapshot: { code, deltaQty: delta, status: 'PENDING_APPROVAL' },
      reason,
    });
    setAdjustModalOpen(false);
    setAdjPendingReasonConfirm(false);
    pushToast({
      type: 'info',
      title: `Đã tạo phiếu điều chỉnh ${code} (WHS-05)`,
      message: 'Đang nằm trong hàng đợi phê duyệt của Quản lý (MGR).',
    });
  };

  const handleMgrDecideAdjustment = (note: string) => {
    if (!mgrDecisionTarget) return;
    const { doc, decision } = mgrDecisionTarget;
    const lot = db.warehouseLots.find((l) => l.id === doc.lotId);
    const dl = doc.lines[0];
    const delta = dl?.deltaQty ?? 0;

    if (decision === 'APPROVED' && lot && dl) {
      const ln = lot.lines.find((x) => x.id === dl.lotLineId);
      if (ln && getLotLineActualStock(ln) + delta < 0) {
        pushToast({
          type: 'error',
          title: 'Không thể duyệt do tồn kho hiện tại không đủ trừ!',
        });
        setMgrDecisionTarget(null);
        return;
      }
    }

    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      warehouseDocs: prev.warehouseDocs.map((d) =>
        d.id === doc.id
          ? {
              ...d,
              status: decision === 'APPROVED' ? 'POSTED' : 'CANCELLED',
              adjustmentApprovalStatus: decision,
              approvedBy: currentUser?.displayName ?? 'MGR',
              approvedAt: nowIso,
              approvalNote: note,
              postedAt: decision === 'APPROVED' ? nowIso : null,
            }
          : d
      ),
      warehouseLots:
        decision === 'APPROVED'
          ? prev.warehouseLots.map((l) =>
              l.id === doc.lotId
                ? {
                    ...l,
                    lines: l.lines.map((ln) =>
                      ln.id === dl?.lotLineId
                        ? { ...ln, adjustedNetQty: ln.adjustedNetQty + delta }
                        : ln
                    ),
                  }
                : l
            )
          : prev.warehouseLots,
    }));

    appendAudit({
      entityType: 'WAREHOUSE_DOC',
      entityId: doc.code,
      action: `WAREHOUSE_ADJUST_${decision}`,
      beforeSnapshot: { adjustmentApprovalStatus: 'PENDING_APPROVAL' },
      afterSnapshot: { adjustmentApprovalStatus: decision, deltaQty: delta },
      reason: note,
    });

    pushToast({
      type: decision === 'APPROVED' ? 'success' : 'warning',
      title:
        decision === 'APPROVED'
          ? `Đã phê duyệt điều chỉnh kho ${doc.code}`
          : `Đã từ chối phiếu điều chỉnh ${doc.code}`,
    });
    setMgrDecisionTarget(null);
  };

  const handleCompleteWarehouseLot = () => {
    if (!selectedLot || !canWrite) return;
    const anyRemaining = selectedLot.lines.some((ln) => getLotLineActualStock(ln) !== 0);
    const anyDraftDocs = db.warehouseDocs.some(
      (d) =>
        d.lotId === selectedLot.id &&
        (d.status === 'DRAFT' || d.adjustmentApprovalStatus === 'PENDING_APPROVAL')
    );

    if (anyRemaining || anyDraftDocs || !confirmNoMoreInbound) {
      pushToast({
        type: 'error',
        title: 'Chưa đủ điều kiện kết thúc dịch vụ kho (WHS-06)',
        message:
          'Tồn thực tế mọi dòng phải bằng 0, không còn phiếu DRAFT/chờ duyệt và cần tích xác nhận không nhập thêm.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      warehouseLots: prev.warehouseLots.map((l) =>
        l.id === selectedLot.id
          ? {
              ...l,
              status: 'COMPLETED',
              completedAt: nowIso,
              completedBy: currentUser?.displayName ?? 'WHS',
            }
          : l
      ),
      serviceOrders: prev.serviceOrders.map((o) =>
        o.id === selectedLot.orderId
          ? { ...o, status: 'COMPLETED', completedAt: nowIso, updatedAt: nowIso }
          : o
      ),
    }));

    appendAudit({
      entityType: 'WAREHOUSE_LOT',
      entityId: selectedLot.code,
      action: 'WAREHOUSE_LOT_COMPLETED',
      beforeSnapshot: { status: selectedLot.status },
      afterSnapshot: { status: 'COMPLETED' },
      reason: 'Tồn thực tế bằng 0, xác nhận hoàn tất dịch vụ kho WHS-06',
    });

    pushToast({
      type: 'success',
      title: `Đã kết thúc dịch vụ kho cho lô ${selectedLot.code} (WHS-06)`,
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Kho Bãi Trung Chuyển (WHS-01..06 • Transshipment Warehouse)
          </h1>
          <p className="text-xs text-slate-600">
            Quy tắc bất biến <strong>BR-10</strong>: Hiển thị riêng biệt từng đơn vị đếm (`Kiện`, `Pallet`, `Thùng`, `Bao`), <strong>không cộng gộp khác đơn vị thành một tổng số chung</strong>.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setTab('LOTS')}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold ${
              tab === 'LOTS' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Danh sách Lô hàng ({db.warehouseLots.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('ADJUST_QUEUE')}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold ${
              tab === 'ADJUST_QUEUE'
                ? 'bg-blue-600 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Hàng đợi Điều chỉnh WHS-05 ({pendingAdjustDocs.length})
          </button>
        </div>
      </div>

      {tab === 'LOTS' ? (
        <>
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3 text-xs">
            <span className="text-slate-600 flex items-center gap-1.5">
              <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
              Mỗi cột tồn kho hiển thị độc lập theo đúng đơn vị đếm của từng dòng mặt hàng.
            </span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | WarehouseLotStatus)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium"
            >
              <option value="ALL">Mọi trạng thái lô</option>
              <option value="WAITING_RECEIPT">WAITING_RECEIPT — Chờ nhập</option>
              <option value="IN_STORAGE">IN_STORAGE — Đang lưu kho</option>
              <option value="COMPLETED">COMPLETED — Đã đóng lô</option>
              <option value="CANCELLED">CANCELLED — Đã hủy</option>
            </select>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">Mã Lô / Mã Đơn</th>
                    <th className="px-3.5 py-2.5 font-semibold">Khách hàng & Lô hàng</th>
                    <th className="px-3.5 py-2.5 font-semibold">
                      Tồn thực tế theo từng Đơn vị đếm (Tách biệt)
                    </th>
                    <th className="px-3.5 py-2.5 font-semibold">Dự kiến Nhập / Xuất</th>
                    <th className="px-3.5 py-2.5 font-semibold">Trạng thái & Cảnh báo</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">Thao tác kho</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lotPagination.pagedItems.map((lot) => {
                    const cust = db.customers.find((c) => c.id === lot.customerId);
                    const lotDocs = db.warehouseDocs.filter((d) => d.lotId === lot.id);
                    const pendingAdjCount = lotDocs.filter(
                      (d) => d.adjustmentApprovalStatus === 'PENDING_APPROVAL'
                    ).length;
                    const draftSlipCount = lotDocs.filter(
                      (d) => d.status === 'DRAFT' && d.docType !== 'ADJUST'
                    ).length;
                    const isStorageOverdue = Boolean(
                      lot.status === 'IN_STORAGE' &&
                        lot.expectedOutAt &&
                        new Date(lot.expectedOutAt).getTime() < Date.now()
                    );

                    return (
                      <tr key={lot.id} className="h-[56px] hover:bg-slate-50/80">
                        <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                          <p className="font-mono-num font-bold text-slate-900 leading-tight">{lot.code}</p>
                          <p className="font-mono-num text-[11px] text-blue-700 leading-tight mt-0.5">{lot.orderCode}</p>
                        </td>
                        <td className="px-3.5 py-2 max-w-[230px] align-middle">
                          <p className="font-semibold text-slate-900 truncate leading-tight">{cust?.name}</p>
                          <p className="text-[11px] text-slate-500 truncate leading-tight mt-0.5">{lot.cargoDesc}</p>
                        </td>
                        <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                          <div className="flex items-center gap-1.5">
                            {lot.lines.map((ln) => {
                              const actual = getLotLineActualStock(ln);
                              return (
                                <HoverTooltip
                                  key={ln.id}
                                  content={`${ln.itemName} (${ln.itemCode}): Tồn thực tế ${actual} ${ln.unitName} / Kế hoạch ${ln.expectedQty} ${ln.unitName}`}
                                >
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono-num text-[11px] font-semibold cursor-help ${
                                      actual > 0
                                        ? 'border-blue-200 bg-blue-50 text-blue-800'
                                        : 'border-slate-200 bg-slate-50 text-slate-500'
                                    }`}
                                  >
                                    <span>{actual}</span>
                                    <span>{ln.unitName}</span>
                                  </span>
                                </HoverTooltip>
                              );
                            })}
                          </div>
                        </td>
                        <td className="px-3.5 py-2 font-mono-num text-[11px] text-slate-600 whitespace-nowrap align-middle">
                          <p className="leading-tight">Nhập: {formatDateVN(lot.expectedInAt)}</p>
                          <p className="leading-tight mt-0.5">Xuất: {formatDateVN(lot.expectedOutAt)}</p>
                        </td>
                        <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                          <div className="flex items-center gap-1.5">
                            <StatusBadge status={lot.status} />
                            {isStorageOverdue && (
                              <AlertChip
                                icon={Clock}
                                label="Trễ"
                                tone="danger"
                                tooltip={`Quá hạn dự kiến xuất kho ngày ${formatDateVN(lot.expectedOutAt)}`}
                              />
                            )}
                            {pendingAdjCount > 0 && (
                              <AlertChip
                                icon={AlertTriangle}
                                label={pendingAdjCount}
                                tone="warning"
                                tooltip={`${pendingAdjCount} phiếu điều chỉnh tồn kho (WHS-05) đang chờ MGR phê duyệt`}
                              />
                            )}
                            {draftSlipCount > 0 && (
                              <AlertChip
                                icon={FileClock}
                                label={draftSlipCount}
                                tone="info"
                                tooltip={`${draftSlipCount} phiếu nhập/xuất nháp (DRAFT) chưa ghi sổ kho`}
                              />
                            )}
                          </div>
                        </td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedLotId(lot.id);
                              setConfirmNoMoreInbound(false);
                            }}
                            className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Quản lý Nhập / Xuất
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <PaginationBar
              currentPage={lotPagination.currentPage}
              totalPages={lotPagination.totalPages}
              totalItems={lotPagination.totalItems}
              startIndex={lotPagination.startIndex}
              endIndex={lotPagination.endIndex}
              onPageChange={lotPagination.setPage}
              unitLabel="lô hàng kho"
            />
          </div>
        </>
      ) : (
        /* Hàng đợi phê duyệt phiếu điều chỉnh kho của MGR (WHS-05) */
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="p-4 space-y-3">
          <h2 className="text-sm font-bold text-slate-900">
            Hàng đợi Phê duyệt Phiếu Điều chỉnh Chứng từ Kho (WHS-05)
          </h2>
          {adjustPagination.pagedItems.map((doc) => (
            <div
              key={doc.id}
              className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono-num font-bold text-slate-900">{doc.code}</span>
                  <span className="text-slate-500">
                    (Điều chỉnh trên phiếu gốc{' '}
                    <strong className="font-mono-num">{doc.sourceDocCode}</strong> • Lô{' '}
                    <strong className="font-mono-num">{doc.lotCode}</strong>)
                  </span>
                  <StatusBadge status="PENDING_APPROVAL" />
                </div>
                <p className="text-slate-800">
                  <strong>Lý do kiểm kê:</strong> {doc.reason}
                </p>
                {doc.lines.map((l) => (
                  <p key={l.id} className="font-mono-num font-semibold text-blue-800">
                    Mặt hàng: {l.itemName} ({l.itemCode}) → Thay đổi:{' '}
                    {(l.deltaQty ?? 0) > 0 ? `+${l.deltaQty}` : l.deltaQty} {l.unitName}
                  </p>
                ))}
                <p className="text-[11px] text-slate-500">
                  Đề xuất bởi: {doc.createdBy} lúc {formatDateTimeVN(doc.createdAt)}
                </p>
              </div>

              {canApproveAdjust ? (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMgrDecisionTarget({ doc, decision: 'APPROVED' })}
                    className="cursor-pointer inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Check className="h-3.5 w-3.5" />
                    MGR Duyệt điều chỉnh
                  </button>
                  <button
                    type="button"
                    onClick={() => setMgrDecisionTarget({ doc, decision: 'REJECTED' })}
                    className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    Từ chối
                  </button>
                </div>
              ) : (
                <span className="text-[11px] font-medium text-amber-800">
                  Cần vai trò Quản lý (MGR) để phê duyệt
                </span>
              )}
            </div>
          ))}
          {pendingAdjustDocs.length === 0 && (
            <p className="py-6 text-center text-xs text-slate-400">
              Không có phiếu điều chỉnh nào đang chờ phê duyệt.
            </p>
          )}
          </div>
          <PaginationBar
            currentPage={adjustPagination.currentPage}
            totalPages={adjustPagination.totalPages}
            totalItems={adjustPagination.totalItems}
            startIndex={adjustPagination.startIndex}
            endIndex={adjustPagination.endIndex}
            onPageChange={adjustPagination.setPage}
            unitLabel="phiếu điều chỉnh"
          />
        </div>
      )}

      {/* Modal Chi tiết Lô hàng + Sổ Chứng từ Nhập/Xuất/Điều chỉnh + Đóng lô WHS-06 */}
      <Modal
        open={Boolean(selectedLot)}
        onClose={() => setSelectedLotId(null)}
        title={`Chi tiết Lô Kho Trung Chuyển — ${selectedLot?.code}`}
        subtitle={selectedLot ? `Đơn ${selectedLot.orderCode} • ${selectedLot.cargoDesc}` : ''}
        size="2xl"
      >
        {selectedLot &&
          (() => {
            const lotDocs = db.warehouseDocs.filter((d) => d.lotId === selectedLot.id);
            const allZero = selectedLot.lines.every((ln) => getLotLineActualStock(ln) === 0);
            const hasOpenDraft = lotDocs.some(
              (d) => d.status === 'DRAFT' || d.adjustmentApprovalStatus === 'PENDING_APPROVAL'
            );

            return (
              <div className="space-y-5 text-xs">
                {/* Thanh thao tác nghiệp vụ kho */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={selectedLot.status} showCode />
                    <span className="text-slate-500">
                      Tồn kho tính riêng từng đơn vị đếm (không cộng gộp)
                    </span>
                  </div>

                  {canWrite &&
                    selectedLot.status !== 'COMPLETED' &&
                    selectedLot.status !== 'CANCELLED' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openSlipCreator('IN', selectedLot)}
                          className="cursor-pointer inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
                        >
                          <ArrowDownToLine className="h-3.5 w-3.5" />
                          Lập Phiếu Nhập
                        </button>
                        <button
                          type="button"
                          onClick={() => openSlipCreator('OUT', selectedLot)}
                          className="cursor-pointer inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
                        >
                          <ArrowUpFromLine className="h-3.5 w-3.5" />
                          Lập Phiếu Xuất
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const postedDocs = lotDocs.filter(
                              (d) => d.status === 'POSTED' && d.docType !== 'ADJUST'
                            );
                            setAdjSourceDocId(String(postedDocs[0]?.id ?? ''));
                            setAdjLotLineId(String(selectedLot.lines[0]?.id ?? ''));
                            setAdjustModalOpen(true);
                          }}
                          className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          <FileDiff className="h-3.5 w-3.5" />
                          Yêu cầu Điều chỉnh (WHS-05)
                        </button>
                      </div>
                    )}
                </div>

                {/* Bảng dòng hàng & tồn thực tế theo từng đơn vị */}
                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Mã SKU</th>
                        <th className="px-3 py-2">Tên dòng mặt hàng</th>
                        <th className="px-3 py-2">Đơn vị đếm</th>
                        <th className="px-3 py-2 text-right">SL Dự kiến</th>
                        <th className="px-3 py-2 text-right">Đã Nhập (POSTED)</th>
                        <th className="px-3 py-2 text-right">Đã Xuất (POSTED)</th>
                        <th className="px-3 py-2 text-right">Điều chỉnh (APPROVED)</th>
                        <th className="px-3 py-2 text-right">Tồn thực tế</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedLot.lines.map((ln) => {
                        const actual = getLotLineActualStock(ln);
                        return (
                          <tr key={ln.id}>
                            <td className="px-3 py-2 font-mono-num font-semibold">{ln.itemCode}</td>
                            <td className="px-3 py-2 font-medium text-slate-900">{ln.itemName}</td>
                            <td className="px-3 py-2">
                              <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-800">
                                {ln.unitName}
                                {ln.unitLocked && (
                                  <span title="Đơn vị đã khóa sau khi ghi sổ">
                                    <Lock className="h-2.5 w-2.5 text-slate-400" />
                                  </span>
                                )}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num">
                              {ln.expectedQty} {ln.unitName}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num text-emerald-700 font-semibold">
                              +{ln.inboundPostedQty} {ln.unitName}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num text-indigo-700 font-semibold">
                              -{ln.outboundPostedQty} {ln.unitName}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num text-amber-700">
                              {ln.adjustedNetQty > 0 ? `+${ln.adjustedNetQty}` : ln.adjustedNetQty}{' '}
                              {ln.unitName}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num font-bold text-blue-700">
                              {actual} {ln.unitName}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Sổ chứng từ của lô */}
                <div className="space-y-2">
                  <h4 className="font-bold text-slate-900">
                    Danh sách Phiếu Nhập / Xuất / Điều chỉnh của Lô ({lotDocs.length})
                  </h4>
                  <div className="space-y-2">
                    {lotDocs.map((doc) => (
                      <div
                        key={doc.id}
                        className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-num font-bold text-slate-900">
                              {doc.code}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                              {doc.docType}
                            </span>
                            <StatusBadge
                              status={
                                doc.adjustmentApprovalStatus === 'PENDING_APPROVAL'
                                  ? 'PENDING_APPROVAL'
                                  : doc.status
                              }
                            />
                            {doc.linkedTransportOrderCode && (
                              <button
                                type="button"
                                onClick={() => setLinkedTripViewOrderId(doc.linkedTransportOrderId)}
                                className="cursor-pointer inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                              >
                                <Link2 className="h-3 w-3" />
                                Chuyến liên kết: {doc.linkedTransportOrderCode}
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-2 pt-0.5">
                            {doc.lines.map((dl) => (
                              <span
                                key={dl.id}
                                className="rounded bg-slate-50 border border-slate-200 px-2 py-0.5 font-mono-num text-[11px]"
                              >
                                {dl.itemName}:{' '}
                                <strong>
                                  {doc.docType === 'ADJUST'
                                    ? (dl.deltaQty ?? 0) > 0
                                      ? `+${dl.deltaQty}`
                                      : dl.deltaQty
                                    : dl.qty}{' '}
                                  {dl.unitName}
                                </strong>
                              </span>
                            ))}
                          </div>
                          {doc.reason && (
                            <p className="text-[11px] text-amber-800">Lý do: {doc.reason}</p>
                          )}
                        </div>

                        {canWrite && doc.status === 'DRAFT' && doc.docType !== 'ADJUST' && (
                          <button
                            type="button"
                            onClick={() => postExistingDraft(doc)}
                            className="cursor-pointer shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            Ghi sổ kho (POST)
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Khối Kết thúc dịch vụ kho WHS-06 */}
                {canWrite && selectedLot.status === 'IN_STORAGE' && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="font-bold text-emerald-950">
                        Kết thúc Dịch vụ Kho Trung Chuyển (WHS-06)
                      </p>
                      <p className="text-[11px] text-emerald-900">
                        Điều kiện: Tồn thực tế mọi dòng bằng 0 ({allZero ? 'Đạt' : 'Chưa đạt'}) & Không còn phiếu nháp/chờ duyệt ({!hasOpenDraft ? 'Đạt' : 'Chưa đạt'}).
                      </p>
                      <label className="inline-flex cursor-pointer items-center gap-2 pt-1 font-medium text-slate-800">
                        <input
                          type="checkbox"
                          checked={confirmNoMoreInbound}
                          onChange={(e) => setConfirmNoMoreInbound(e.target.checked)}
                          className="rounded border-slate-300 text-emerald-600"
                        />
                        <span>Xác nhận khách không còn đợt nhập kho bổ sung nào cho lô này</span>
                      </label>
                    </div>
                    <button
                      type="button"
                      disabled={!allZero || hasOpenDraft || !confirmNoMoreInbound}
                      onClick={handleCompleteWarehouseLot}
                      className="cursor-pointer shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Hoàn tất & Đóng Lô (COMPLETED)
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
      </Modal>

      {/* Modal Lập Phiếu Nhập / Phiếu Xuất Kho */}
      <Modal
        open={Boolean(slipModalMode)}
        onClose={() => setSlipModalMode(null)}
        title={
          slipModalMode === 'IN'
            ? `Lập Phiếu Nhập Kho Từng Phần — ${selectedLot?.code}`
            : `Lập Phiếu Xuất Kho Từng Phần — ${selectedLot?.code}`
        }
        subtitle="Có thể lưu nháp (DRAFT) hoặc ghi sổ kho trực tiếp (POSTED)"
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setSlipModalMode(null)}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={() => handleSaveSlip(false)}
              className="cursor-pointer rounded-lg border border-slate-300 bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-800"
            >
              Lưu Nháp (DRAFT)
            </button>
            <button
              type="button"
              onClick={() => handleSaveSlip(true)}
              className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Ghi sổ kho ngay (POSTED)
            </button>
          </>
        }
      >
        {selectedLot && (
          <div className="space-y-4 text-xs">
            {slipError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-800 font-medium">
                {slipError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-800">
                  Người giao / nhận tại cửa kho
                </label>
                <input
                  type="text"
                  value={slipCounterparty}
                  onChange={(e) => setSlipCounterparty(e.target.value)}
                  placeholder="Họ tên tài xế / đại diện khách..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              {slipModalMode === 'OUT' && (
                <div>
                  <label className="block font-semibold text-slate-800">
                    Liên kết Đơn vận tải cùng khách lấy tại kho (Tùy chọn)
                  </label>
                  <select
                    value={slipLinkedOrderId}
                    onChange={(e) => setSlipLinkedOrderId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                  >
                    <option value="">-- Xuất trực tiếp cho xe ngoài --</option>
                    {eligibleTransportOrders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.code} (Lấy tại Kho trung chuyển)
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <p className="font-bold text-slate-900">
                Nhập số lượng theo từng dòng hàng (Giữ nguyên đơn vị đếm gốc):
              </p>
              {selectedLot.lines.map((ln) => {
                const avail = getLotLineActualStock(ln);
                return (
                  <div
                    key={ln.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {ln.itemName} ({ln.itemCode})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Tồn thực tế hiện tại:{' '}
                        <strong className="font-mono-num text-blue-700">
                          {avail} {ln.unitName}
                        </strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        value={slipQtys[ln.id] ?? '0'}
                        onChange={(e) =>
                          setSlipQtys((prev) => ({ ...prev, [ln.id]: e.target.value }))
                        }
                        className="w-24 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono-num"
                      />
                      <span className="w-14 font-semibold text-slate-700">{ln.unitName}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <label className="block font-semibold text-slate-800">Ghi chú kiểm đếm / chênh lệch</label>
              <input
                type="text"
                value={slipNote}
                onChange={(e) => setSlipNote(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Modal WHS Tạo yêu cầu điều chỉnh chứng từ WHS-05 */}
      <Modal
        open={adjustModalOpen}
        onClose={() => setAdjustModalOpen(false)}
        title={`Tạo Phiếu Điều chỉnh Chứng từ Kho (WHS-05) — ${selectedLot?.code}`}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAdjustModalOpen(false)}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={() => setAdjPendingReasonConfirm(true)}
              className="cursor-pointer rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Tiếp tục xác nhận lý do điều chỉnh
            </button>
          </>
        }
      >
        {selectedLot && (
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-800">Phiếu gốc cần điều chỉnh *</label>
              <select
                value={adjSourceDocId}
                onChange={(e) => setAdjSourceDocId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                {db.warehouseDocs
                  .filter(
                    (d) =>
                      d.lotId === selectedLot.id &&
                      d.status === 'POSTED' &&
                      d.docType !== 'ADJUST'
                  )
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} ({d.docType})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-800">Dòng mặt hàng *</label>
              <select
                value={adjLotLineId}
                onChange={(e) => setAdjLotLineId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                {selectedLot.lines.map((ln) => (
                  <option key={ln.id} value={ln.id}>
                    {ln.itemName} (Tồn hiện tại: {getLotLineActualStock(ln)} {ln.unitName})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-800">
                Lượng điều chỉnh chênh lệch (+/-, khác 0) *
              </label>
              <input
                type="number"
                value={adjDelta}
                onChange={(e) => setAdjDelta(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Nhập số âm (VD: `-2`) nếu giảm tồn kiểm kê, số dương (VD: `+1`) nếu tăng tồn.
              </p>
            </div>
          </div>
        )}
      </Modal>

      <ReasonConfirmModal
        open={adjPendingReasonConfirm}
        onClose={() => setAdjPendingReasonConfirm(false)}
        onConfirm={submitAdjustmentWithReason}
        title="Xác nhận Gửi Yêu cầu Điều chỉnh Tồn kho (WHS-05)"
        entityLabel={selectedLot?.code}
        consequenceWarning="Chứng từ gốc đã POSTED không bị sửa trực tiếp. Hệ thống sẽ tạo chứng từ ADJUST riêng và chuyển vào hàng đợi phê duyệt của Quản lý (MGR)."
        confirmLabel="Gửi chờ MGR phê duyệt"
        tone="warning"
      />

      <ReasonConfirmModal
        open={Boolean(mgrDecisionTarget)}
        onClose={() => setMgrDecisionTarget(null)}
        onConfirm={handleMgrDecideAdjustment}
        title={
          mgrDecisionTarget?.decision === 'APPROVED'
            ? 'MGR Phê duyệt Điều chỉnh Tồn kho'
            : 'MGR Từ chối Phiếu Điều chỉnh'
        }
        entityLabel={mgrDecisionTarget?.doc.code}
        consequenceWarning={
          mgrDecisionTarget?.decision === 'APPROVED'
            ? 'Sau khi phê duyệt, chênh lệch số lượng sẽ được cập nhật ngay vào tồn thực tế của dòng hàng tương ứng.'
            : 'Phiếu điều chỉnh sẽ chuyển sang CANCELLED và giữ nguyên tồn kho hiện tại.'
        }
        confirmLabel="Xác nhận quyết định"
        tone={mgrDecisionTarget?.decision === 'APPROVED' ? 'warning' : 'danger'}
      />

      {/* Xem thông tin chuyến vận tải liên kết cho nhân viên Kho (ẩn giá tiền) */}
      <Modal
        open={Boolean(linkedTripViewOrderId)}
        onClose={() => setLinkedTripViewOrderId(null)}
        title="Thông tin Giao nhận Chuyến Vận tải Liên kết (Chế độ Kho — Ẩn Tài chính)"
        size="md"
      >
        {linkedTripViewOrderId &&
          (() => {
            const trip = db.trips.find((t) => t.orderId === linkedTripViewOrderId);
            const vehicle = db.vehicles.find((v) => v.id === trip?.vehicleId);
            return trip ? (
              <div className="space-y-2.5 text-xs">
                <p>
                  <strong>Mã chuyến:</strong>{' '}
                  <span className="font-mono-num">{trip.code}</span> ({trip.orderCode})
                </p>
                <p>
                  <strong>Trạng thái chuyến:</strong> <StatusBadge status={trip.status} />
                </p>
                <p>
                  <strong>Điểm lấy:</strong> {trip.pickupAddress}
                </p>
                <p>
                  <strong>Điểm giao:</strong> {trip.deliveryAddress}
                </p>
                <p>
                  <strong>Phương tiện nhận bàn giao:</strong>{' '}
                  {vehicle ? vehicle.plate : 'Đang chờ Điều phối (DSP) gán xe'}
                </p>
                <p className="rounded bg-slate-100 p-2 text-[11px] text-slate-500">
                  Theo phân quyền RBAC của WHS: Giá trị cước phí và công nợ của đơn vận tải được ẩn tự động.
                </p>
              </div>
            ) : null;
          })()}
      </Modal>
    </div>
  );
};
