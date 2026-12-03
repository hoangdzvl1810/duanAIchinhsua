// ============================================================================
// SAL-04 & SAL-05: TRÌNH LẬP & QUẢN LÝ PHIÊN BẢN BÁO GIÁ (QUOTES)
// - Các dòng phí: số lượng, đơn giá, thành tiền làm tròn đồng nguyên, tổng tiền VND
// - Trạng thái: DRAFT / SENT / ACCEPTED / REJECTED / SUPERSEDED / EXPIRED
// - Xem / In A4 / Tải bản báo giá HTML chuyên nghiệp
// - Xác nhận báo giá (ACCEPTED) -> tự động sinh Đơn dịch vụ CONFIRMED kèm due_date
// ============================================================================

import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FilePlus2,
  GitBranch,
  Plus,
  Printer,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type {
  Quote,
  QuoteLine,
  QuoteStatus,
  RentalRequestPayload,
  TransportRequestPayload,
  WarehouseRequestPayload,
} from '../../types/domain';
import { ServiceTypeBadge, StatusBadge } from '../../components/ui/StatusBadge';
import { AlertChip, HoverTooltip } from '../../components/ui/AlertChip';
import { Modal } from '../../components/ui/Modal';
import { PaginationBar, usePagination } from '../../components/ui/PaginationBar';
import { ReasonConfirmModal } from '../../components/ui/ReasonConfirmModal';
import {
  calcLineAmountVnd,
  formatDateVN,
  formatVnd,
  getTodayDateVN,
} from '../../utils/format';
import { hasPermission } from '../../utils/rbac';
import { relDate, relIso } from '../../mocks/seedData';

export const QuotesPage: React.FC = () => {
  const { db, setDb, activeRoles, currentUser, pushToast, appendAudit } = useAppStore();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const canWrite = hasPermission(activeRoles, 'quote.write');

  const initialReqFilter = searchParams.get('requestId');
  const [statusFilter, setStatusFilter] = useState<'ALL' | QuoteStatus>('ALL');
  const [requestFilter, setRequestFilter] = useState<string>(initialReqFilter ?? 'ALL');

  const [editorOpen, setEditorOpen] = useState(false);
  const [parentQuote, setParentQuote] = useState<Quote | null>(null);
  const [selectedRequestId, setSelectedRequestId] = useState<number>(
    initialReqFilter ? Number(initialReqFilter) : 11
  );
  const [validUntil, setValidUntil] = useState(() => relDate(7));
  const [terms, setTerms] = useState(
    'Thanh toán chuyển khoản hoặc tiền mặt trong vòng 15 ngày kể từ ngày hoàn tất dịch vụ.'
  );
  const [draftLines, setDraftLines] = useState<
    Array<{ description: string; qty: string; unit: string; unitPrice: string }>
  >([
    { description: 'Cước dịch vụ chính theo lộ trình / hợp đồng', qty: '1', unit: 'Chuyến', unitPrice: '2200000' },
  ]);
  const [editorError, setEditorError] = useState('');

  // Xem / In bản báo giá
  const [printQuote, setPrintQuote] = useState<Quote | null>(null);

  // Chấp thuận báo giá -> sinh đơn CONFIRMED
  const [acceptTarget, setAcceptTarget] = useState<Quote | null>(null);
  const [acceptChannel, setAcceptChannel] = useState('Email / PO xác nhận');
  const [acceptEvidence, setAcceptEvidence] = useState('');
  const [orderDueDate, setOrderDueDate] = useState(() => relDate(15));
  const [orderContactNote, setOrderContactNote] = useState('');
  const [acceptError, setAcceptError] = useState('');

  // Từ chối báo giá
  const [rejectTarget, setRejectTarget] = useState<Quote | null>(null);

  // Chuẩn hóa trạng thái EXPIRED tự động nếu quá hạn mà vẫn SENT
  const today = getTodayDateVN();
  const enrichedQuotes = useMemo(
    () =>
      db.quotes.map((q) => {
        if (q.status === 'SENT' && q.validUntil < today) {
          return { ...q, status: 'EXPIRED' as QuoteStatus };
        }
        return q;
      }),
    [db.quotes, today]
  );

  const filteredQuotes = useMemo(() => {
    return enrichedQuotes.filter((q) => {
      if (statusFilter !== 'ALL' && q.status !== statusFilter) return false;
      if (requestFilter !== 'ALL' && String(q.requestId) !== requestFilter) return false;
      return true;
    });
  }, [enrichedQuotes, statusFilter, requestFilter]);

  const quotePagination = usePagination(filteredQuotes, 6);

  const openNewQuoteModal = (baseQuote?: Quote) => {
    setEditorError('');
    if (baseQuote) {
      setParentQuote(baseQuote);
      setSelectedRequestId(baseQuote.requestId);
      setValidUntil(relDate(10));
      setTerms(baseQuote.terms);
      setDraftLines(
        baseQuote.lines.map((l) => ({
          description: l.description,
          qty: String(l.qty),
          unit: l.unit,
          unitPrice: String(l.unitPrice),
        }))
      );
    } else {
      setParentQuote(null);
      const quotableReqs = db.serviceRequests.filter(
        (r) => r.status !== 'CONFIRMED' && r.status !== 'CLOSED_LOST'
      );
      setSelectedRequestId(quotableReqs[0]?.id ?? 11);
      setValidUntil(relDate(7));
      setDraftLines([
        { description: 'Cước dịch vụ chính', qty: '1', unit: 'Gói / Chuyến', unitPrice: '2200000' },
      ]);
    }
    setEditorOpen(true);
  };

  const computedDraftTotal = useMemo(() => {
    return draftLines.reduce((sum, l) => {
      return sum + calcLineAmountVnd(Number(l.qty) || 0, Number(l.unitPrice) || 0);
    }, 0);
  }, [draftLines]);

  const handleSaveQuote = (sendImmediately: boolean) => {
    if (!canWrite) return;
    if (!validUntil || validUntil < today) {
      setEditorError('Hạn hiệu lực báo giá phải từ ngày hôm nay trở đi.');
      return;
    }
    const builtLines: QuoteLine[] = [];
    for (let i = 0; i < draftLines.length; i++) {
      const dl = draftLines[i];
      const q = Number(dl.qty);
      const p = Number(dl.unitPrice);
      if (dl.description.trim().length < 3 || !Number.isFinite(q) || q <= 0 || !Number.isFinite(p) || p < 0) {
        setEditorError(`Dòng phí #${i + 1}: Vui lòng nhập mô tả, số lượng > 0 và đơn giá >= 0.`);
        return;
      }
      builtLines.push({
        id: Date.now() + i,
        lineNo: i + 1,
        description: dl.description.trim(),
        qty: q,
        unit: dl.unit.trim() || 'Đơn vị',
        unitPrice: Math.round(p),
        amount: calcLineAmountVnd(q, Math.round(p)),
      });
    }

    const existingForReq = db.quotes.filter((q) => q.requestId === selectedRequestId);
    const nextVer = existingForReq.reduce((m, q) => Math.max(m, q.versionNo), 0) + 1;
    const reqObj = db.serviceRequests.find((r) => r.id === selectedRequestId);
    const nextId = db.quotes.length + 1;
    const code = `QUO-2026-${String(selectedRequestId).padStart(3, '0')}-V${nextVer}`;
    const totalAmount = builtLines.reduce((s, l) => s + l.amount, 0);
    const nowIso = new Date().toISOString();

    const newQuote: Quote = {
      id: nextId,
      code,
      requestId: selectedRequestId,
      versionNo: nextVer,
      validUntil,
      terms: terms.trim(),
      lines: builtLines,
      totalAmount,
      status: sendImmediately ? 'SENT' : 'DRAFT',
      parentQuoteId: parentQuote?.id ?? null,
      createdBy: currentUser?.displayName ?? 'SAL',
      createdAt: nowIso,
      sentAt: sendImmediately ? nowIso : null,
      recordVersion: 1,
    };

    setDb((prev) => ({
      ...prev,
      quotes: [
        newQuote,
        ...prev.quotes.map((q) =>
          // Khi phát hành phiên bản mới, bản SENT/DRAFT trước đó chuyển sang SUPERSEDED
          q.requestId === selectedRequestId && (q.status === 'SENT' || q.status === 'REJECTED')
            ? { ...q, status: 'SUPERSEDED' as QuoteStatus }
            : q
        ),
      ],
      serviceRequests: prev.serviceRequests.map((r) =>
        r.id === selectedRequestId && (r.status === 'NEW' || r.status === 'CLARIFYING')
          ? { ...r, status: 'QUOTING', updatedAt: nowIso }
          : r
      ),
    }));

    appendAudit({
      entityType: 'QUOTE',
      entityId: code,
      action: sendImmediately ? 'QUOTE_CREATED_AND_SENT' : 'QUOTE_DRAFT_CREATED',
      beforeSnapshot: parentQuote ? { parentQuote: parentQuote.code } : null,
      afterSnapshot: { code, versionNo: nextVer, totalAmount, status: newQuote.status },
      reason: reqObj ? `Lập báo giá cho ${reqObj.code}` : null,
    });

    pushToast({
      type: 'success',
      title: sendImmediately ? `Đã phát hành báo giá ${code}` : `Đã lưu nháp báo giá ${code}`,
      message: `Tổng thành tiền làm tròn: ${formatVnd(totalAmount)}`,
    });
    setEditorOpen(false);
  };

  const handleSendDraft = (quote: Quote) => {
    if (!canWrite) return;
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      quotes: prev.quotes.map((q) => {
        if (q.id === quote.id) {
          return { ...q, status: 'SENT', sentAt: nowIso, recordVersion: q.recordVersion + 1 };
        }
        if (q.requestId === quote.requestId && q.status === 'SENT') {
          return { ...q, status: 'SUPERSEDED' };
        }
        return q;
      }),
    }));
    pushToast({ type: 'success', title: `Đã gửi báo giá ${quote.code} cho khách hàng` });
  };

  const handleRejectQuote = (reason: string) => {
    if (!rejectTarget) return;
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      quotes: prev.quotes.map((q) =>
        q.id === rejectTarget.id
          ? {
              ...q,
              status: 'REJECTED',
              rejectedAt: nowIso,
              rejectedReason: reason,
              recordVersion: q.recordVersion + 1,
            }
          : q
      ),
    }));
    appendAudit({
      entityType: 'QUOTE',
      entityId: rejectTarget.code,
      action: 'QUOTE_REJECTED',
      beforeSnapshot: { status: rejectTarget.status },
      afterSnapshot: { status: 'REJECTED' },
      reason,
    });
    pushToast({ type: 'warning', title: `Đã ghi nhận khách từ chối ${rejectTarget.code}` });
    setRejectTarget(null);
  };

  const handleAcceptAndCreateOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptTarget || !canWrite) return;
    if (acceptTarget.validUntil < today) {
      setAcceptError('Báo giá đã hết hiệu lực, không thể xác nhận sinh đơn.');
      return;
    }
    if (acceptEvidence.trim().length < 5) {
      setAcceptError('Vui lòng ghi rõ căn cứ xác nhận của khách (Email, PO, Biên bản...).');
      return;
    }
    if (!orderDueDate) {
      setAcceptError('Vui lòng chọn ngày đến hạn thanh toán cho đơn dịch vụ.');
      return;
    }

    const req = db.serviceRequests.find((r) => r.id === acceptTarget.requestId);
    if (!req) return;

    // Nếu yêu cầu chưa gắn customerId, tự động gắn khách hàng ACTIVE khớp SĐT hoặc tạo mới
    let custId = req.customerId;
    const nowIso = new Date().toISOString();
    let autoCustomerCreated = false;
    if (!custId) {
      const matchedCust = db.customers.find(
        (c) => c.status === 'ACTIVE' && c.phone === req.phone
      );
      if (matchedCust) {
        custId = matchedCust.id;
      } else {
        custId = db.customers.length + 1;
        autoCustomerCreated = true;
      }
    }

    const nextOrderId = db.serviceOrders.length + 1;
    const orderCode = `ORD-2026-${String(nextOrderId).padStart(3, '0')}`;

    setDb((prev) => {
      const nextCustomers = autoCustomerCreated
        ? [
            {
              id: custId!,
              code: `CUS-2026-${String(custId).padStart(3, '0')}`,
              type: 'BUSINESS' as const,
              name: req.customerName,
              contactName: req.contactName,
              phone: req.phone,
              email: req.email,
              address: null,
              status: 'ACTIVE' as const,
              createdAt: nowIso,
              updatedAt: nowIso,
              version: 1,
            },
            ...prev.customers,
          ]
        : prev.customers;

      const newOrder = {
        id: nextOrderId,
        code: orderCode,
        customerId: custId!,
        requestId: req.id,
        serviceType: req.serviceType,
        quoteId: acceptTarget.id,
        quoteCode: acceptTarget.code,
        quoteVersion: acceptTarget.versionNo,
        quotedAmount: acceptTarget.totalAmount,
        committedStart: relIso(1, 8, 0),
        committedEnd: relIso(3, 17, 0),
        contactNote: orderContactNote.trim() || null,
        status: 'CONFIRMED' as const,
        dueDate: orderDueDate,
        completedAt: null,
        cancelledReason: null,
        cancelledBy: null,
        cancelledAt: null,
        cancelRequest: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        version: 1,
      };

      // Tự động tạo bản ghi vận hành ban đầu tương ứng
      const nextTrips =
        req.serviceType === 'TRANSPORT'
          ? [
              {
                id: prev.trips.length + 1,
                code: `TRP-2026-${String(prev.trips.length + 1).padStart(3, '0')}`,
                orderId: nextOrderId,
                orderCode,
                customerId: custId!,
                pickupAddress: (req.payload as TransportRequestPayload).pickupAddress,
                deliveryAddress: (req.payload as TransportRequestPayload).deliveryAddress,
                senderName: null,
                receiverName: null,
                cargoDesc: (req.payload as TransportRequestPayload).cargoDesc,
                weightKg: (req.payload as TransportRequestPayload).weightKg,
                actualWeightKg: null,
                plannedStart: (req.payload as TransportRequestPayload).pickupAt,
                plannedEnd: relIso(2, 16, 0),
                vehicleId: null,
                driverId: null,
                status: 'UNASSIGNED' as const,
                pickedUpAt: null,
                inTransitAt: null,
                deliveredAt: null,
                completedAt: null,
                releasedAt: null,
                cargoCondition: null,
                discrepancyNote: null,
                incidents: [],
                evidences: [],
                createdAt: nowIso,
                version: 1,
              },
              ...prev.trips,
            ]
          : prev.trips;

      const nextRentals =
        req.serviceType === 'RENTAL'
          ? [
              {
                id: prev.rentals.length + 1,
                code: `RNT-2026-${String(prev.rentals.length + 1).padStart(3, '0')}`,
                orderId: nextOrderId,
                orderCode,
                customerId: custId!,
                requestedVehicleType: (req.payload as RentalRequestPayload).vehicleType,
                requestedCapacityKg: (req.payload as RentalRequestPayload).capacityKg,
                purpose: (req.payload as RentalRequestPayload).purpose,
                vehicleId: null,
                periodStart: (req.payload as RentalRequestPayload).startAt,
                periodEnd: (req.payload as RentalRequestPayload).endAt,
                status: 'UNASSIGNED' as const,
                handoverAt: null,
                handoverBy: null,
                handoverPerson: null,
                handoverKm: null,
                handoverFuel: null,
                handoverAccessories: null,
                handoverCondition: null,
                returnAt: null,
                returnBy: null,
                returnPerson: null,
                returnKm: null,
                returnFuel: null,
                returnAccessories: null,
                returnCondition: null,
                completedAt: null,
                evidences: [],
                createdAt: nowIso,
                version: 1,
              },
              ...prev.rentals,
            ]
          : prev.rentals;

      const nextLots =
        req.serviceType === 'WAREHOUSE'
          ? [
              {
                id: prev.warehouseLots.length + 1,
                code: `LOT-2026-${String(prev.warehouseLots.length + 1).padStart(3, '0')}`,
                orderId: nextOrderId,
                orderCode,
                customerId: custId!,
                cargoDesc: (req.payload as WarehouseRequestPayload).cargoDesc,
                expectedInAt: (req.payload as WarehouseRequestPayload).expectedInAt,
                expectedOutAt: (req.payload as WarehouseRequestPayload).expectedOutAt ?? null,
                status: 'WAITING_RECEIPT' as const,
                firstInAt: null,
                completedAt: null,
                completedBy: null,
                lines: (req.payload as WarehouseRequestPayload).items.map((it, idx) => ({
                  id: Date.now() + idx,
                  lotId: prev.warehouseLots.length + 1,
                  lineNo: idx + 1,
                  itemCode: `SKU-${idx + 1}`,
                  itemName: it.itemName,
                  unitCode: it.unitCode,
                  unitName: it.unitName,
                  expectedQty: it.qty,
                  inboundPostedQty: 0,
                  outboundPostedQty: 0,
                  adjustedNetQty: 0,
                  unitLocked: false,
                })),
                createdAt: nowIso,
                version: 1,
              },
              ...prev.warehouseLots,
            ]
          : prev.warehouseLots;

      return {
        ...prev,
        customers: nextCustomers,
        quotes: prev.quotes.map((q) => {
          if (q.id === acceptTarget.id) {
            return {
              ...q,
              status: 'ACCEPTED' as QuoteStatus,
              acceptedAt: nowIso,
              acceptedBy: currentUser?.displayName ?? 'SAL',
              acceptedEvidence: acceptEvidence.trim(),
              responseChannel: acceptChannel,
              recordVersion: q.recordVersion + 1,
            };
          }
          if (q.requestId === req.id && q.status !== 'ACCEPTED') {
            return { ...q, status: 'SUPERSEDED' as QuoteStatus };
          }
          return q;
        }),
        serviceRequests: prev.serviceRequests.map((r) =>
          r.id === req.id ? { ...r, customerId: custId!, status: 'CONFIRMED', updatedAt: nowIso } : r
        ),
        serviceOrders: [newOrder, ...prev.serviceOrders],
        trips: nextTrips,
        rentals: nextRentals,
        warehouseLots: nextLots,
      };
    });

    appendAudit({
      entityType: 'SERVICE_ORDER',
      entityId: orderCode,
      action: 'QUOTE_ACCEPTED_ORDER_CONFIRMED',
      beforeSnapshot: { quoteCode: acceptTarget.code, quoteStatus: 'SENT' },
      afterSnapshot: {
        orderCode,
        orderStatus: 'CONFIRMED',
        quotedAmount: acceptTarget.totalAmount,
        dueDate: orderDueDate,
      },
      reason: acceptEvidence.trim(),
    });

    pushToast({
      type: 'success',
      title: `Đã sinh Đơn dịch vụ ${orderCode} (CONFIRMED)`,
      message: `Chốt từ báo giá ${acceptTarget.code} • Hạn thanh toán ${formatDateVN(orderDueDate)}`,
    });
    setAcceptTarget(null);
    navigate('/app/orders');
  };

  const downloadPrintableHtml = (q: Quote) => {
    const req = db.serviceRequests.find((r) => r.id === q.requestId);
    const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Báo giá ${q.code}</title>
    <style>body{font-family:Arial,sans-serif;padding:32px;color:#0f172a}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #cbd5e1;padding:8px 12px;font-size:13px}th{background:#f1f5f9;text-align:left}.right{text-align:right}</style>
    </head><body>
    <h2>${db.siteSettings.companyName}</h2>
    <p>Hotline: ${db.siteSettings.hotline} | Email: ${db.siteSettings.email}</p>
    <hr/>
    <h3>BẢNG BÁO GIÁ DỊCH VỤ — ${q.code} (Phiên bản v${q.versionNo})</h3>
    <p><strong>Khách hàng:</strong> ${req?.customerName ?? ''} (${req?.contactName ?? ''} - ${req?.phone ?? ''})</p>
    <p><strong>Hiệu lực đến hết ngày:</strong> ${formatDateVN(q.validUntil)} | <strong>Trạng thái:</strong> ${q.status}</p>
    <table><thead><tr><th>#</th><th>Nội dung hạng mục phí</th><th>ĐVT</th><th class="right">Số lượng</th><th class="right">Đơn giá (VND)</th><th class="right">Thành tiền (VND)</th></tr></thead>
    <tbody>${q.lines
      .map(
        (l) =>
          `<tr><td>${l.lineNo}</td><td>${l.description}</td><td>${l.unit}</td><td class="right">${l.qty}</td><td class="right">${formatVnd(
            l.unitPrice
          )}</td><td class="right"><strong>${formatVnd(l.amount)}</strong></td></tr>`
      )
      .join('')}</tbody>
    <tfoot><tr><th colspan="5" class="right">TỔNG CỘNG THANH TOÁN (LÀM TRÒN ĐỒNG)</th><th class="right">${formatVnd(
      q.totalAmount
    )}</th></tr></tfoot></table>
    <p style="margin-top:16px"><strong>Điều khoản áp dụng:</strong> ${q.terms}</p>
    </body></html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${q.code}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Trình lập & Quản lý Phiên bản Báo giá (SAL-04 / SAL-05)
          </h1>
          <p className="text-xs text-slate-600">
            Tự động làm tròn thành tiền đến hàng đồng nguyên (`VND`), theo dõi lịch sử phiên bản `v1, v2...` và sinh đơn `CONFIRMED`.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={() => openNewQuoteModal()}
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <FilePlus2 className="h-4 w-4" />
            <span>Tạo Báo giá mới</span>
          </button>
        )}
      </div>

      {/* Bộ lọc */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | QuoteStatus)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
        >
          <option value="ALL">Mọi trạng thái báo giá ({enrichedQuotes.length})</option>
          <option value="DRAFT">DRAFT — Bản nháp</option>
          <option value="SENT">SENT — Đã gửi khách</option>
          <option value="ACCEPTED">ACCEPTED — Khách đã chốt</option>
          <option value="REJECTED">REJECTED — Khách từ chối</option>
          <option value="SUPERSEDED">SUPERSEDED — Đã bị thay thế</option>
          <option value="EXPIRED">EXPIRED — Hết hiệu lực</option>
        </select>

        <select
          value={requestFilter}
          onChange={(e) => setRequestFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
        >
          <option value="ALL">Tất cả Yêu cầu dịch vụ</option>
          {db.serviceRequests.map((r) => (
            <option key={r.id} value={String(r.id)}>
              {r.code} — {r.customerName}
            </option>
          ))}
        </select>

        {requestFilter !== 'ALL' && (
          <button
            type="button"
            onClick={() => setRequestFilter('ALL')}
            className="cursor-pointer text-xs font-semibold text-blue-600 hover:underline"
          >
            Xóa lọc theo yêu cầu
          </button>
        )}
      </div>

      {/* Danh sách báo giá */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Mã Báo giá / Phiên bản</th>
                <th className="px-3.5 py-2.5 font-semibold">Yêu cầu & Khách hàng</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Tổng tiền (VND)</th>
                <th className="px-3.5 py-2.5 font-semibold">Hiệu lực đến</th>
                <th className="px-3.5 py-2.5 font-semibold">Trạng thái & Cảnh báo</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Thao tác nghiệp vụ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {quotePagination.pagedItems.map((q) => {
                const req = db.serviceRequests.find((r) => r.id === q.requestId);
                const isPastValid =
                  q.validUntil < today &&
                  !['ACCEPTED', 'SUPERSEDED'].includes(q.status);

                return (
                  <tr key={q.id} className="h-[56px] hover:bg-slate-50/80">
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      <span className="font-mono-num font-bold text-slate-900">{q.code}</span>
                      <HoverTooltip content={`Phiên bản báo giá lần ${q.versionNo}`}>
                        <span className="ml-1.5 rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-slate-700 cursor-help">
                          v{q.versionNo}
                        </span>
                      </HoverTooltip>
                    </td>
                    <td className="px-3.5 py-2 max-w-[240px] align-middle">
                      {req && (
                        <div className="flex items-center gap-1.5 leading-tight">
                          <span className="font-mono-num text-[11px] font-semibold text-blue-700">
                            {req.code}
                          </span>
                          <ServiceTypeBadge serviceType={req.serviceType} />
                        </div>
                      )}
                      <p className="mt-0.5 font-medium text-slate-900 truncate leading-tight">
                        {req?.customerName ?? '—'}
                      </p>
                    </td>
                    <td className="px-3.5 py-2 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap align-middle">
                      {formatVnd(q.totalAmount)}
                    </td>
                    <td className="px-3.5 py-2 font-mono-num whitespace-nowrap align-middle">
                      <span className={isPastValid ? 'text-rose-600 font-semibold' : 'text-slate-700'}>
                        {formatDateVN(q.validUntil)}
                      </span>
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={q.status} />
                        {isPastValid && (
                          <AlertChip
                            icon={Clock}
                            label="Hết hạn"
                            tone="danger"
                            tooltip={`Báo giá đã quá ngày hiệu lực ${formatDateVN(q.validUntil)}`}
                          />
                        )}
                        {q.status === 'REJECTED' && q.rejectedReason && (
                          <AlertChip
                            icon={AlertTriangle}
                            tone="warning"
                            tooltip={`Khách từ chối: ${q.rejectedReason}`}
                          />
                        )}
                      </div>
                    </td>
                    <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPrintQuote(q)}
                          className="cursor-pointer inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Printer className="h-3 w-3" />
                          Xem / In
                        </button>

                        {canWrite && q.status === 'DRAFT' && (
                          <button
                            type="button"
                            onClick={() => handleSendDraft(q)}
                            className="cursor-pointer inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                          >
                            <Send className="h-3 w-3" />
                            Gửi khách
                          </button>
                        )}

                        {canWrite && q.status === 'SENT' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setAcceptTarget(q);
                                setAcceptEvidence('');
                                setAcceptError('');
                              }}
                              className="cursor-pointer inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Chốt sinh đơn
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectTarget(q)}
                              className="cursor-pointer inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              <XCircle className="h-3 w-3" />
                              Từ chối
                            </button>
                          </>
                        )}

                        {canWrite &&
                          ['SENT', 'REJECTED', 'EXPIRED'].includes(q.status) &&
                          req?.status !== 'CONFIRMED' && (
                            <button
                              type="button"
                              onClick={() => openNewQuoteModal(q)}
                              className="cursor-pointer inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                              title="Tạo phiên bản báo giá mới thay thế"
                            >
                              <GitBranch className="h-3 w-3" />
                              Tạo bản v{q.versionNo + 1}
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <PaginationBar
          currentPage={quotePagination.currentPage}
          totalPages={quotePagination.totalPages}
          totalItems={quotePagination.totalItems}
          startIndex={quotePagination.startIndex}
          endIndex={quotePagination.endIndex}
          onPageChange={quotePagination.setPage}
          unitLabel="báo giá"
        />
      </div>

      {/* Modal Soạn / Tạo Phiên bản Báo giá */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={
          parentQuote
            ? `Tạo Phiên bản Báo giá mới từ ${parentQuote.code}`
            : 'Lập Bản Báo giá Dịch vụ mới'
        }
        subtitle="Thành tiền từng dòng tự động tính Số lượng × Đơn giá và làm tròn đến đồng nguyên (VND)"
        size="xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={() => handleSaveQuote(false)}
              className="cursor-pointer rounded-lg border border-slate-300 bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200"
            >
              Lưu nháp (DRAFT)
            </button>
            <button
              type="button"
              onClick={() => handleSaveQuote(true)}
              className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Phát hành & Gửi khách (SENT)
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          {editorError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-800 font-medium">
              {editorError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-800">Áp dụng cho Yêu cầu dịch vụ *</label>
              <select
                disabled={Boolean(parentQuote)}
                value={selectedRequestId}
                onChange={(e) => setSelectedRequestId(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {db.serviceRequests
                  .filter((r) => r.status !== 'CONFIRMED' && r.status !== 'CLOSED_LOST')
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code} — {r.customerName} ({r.serviceType})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-800">Hạn hiệu lực báo giá *</label>
              <input
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num"
              />
            </div>
          </div>

          {/* Bảng dòng phí */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">Chi tiết các dòng phí dịch vụ</span>
              <button
                type="button"
                onClick={() =>
                  setDraftLines((prev) => [
                    ...prev,
                    { description: '', qty: '1', unit: 'Lượt', unitPrice: '300000' },
                  ])
                }
                className="cursor-pointer inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm dòng phí
              </button>
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-2.5 py-2">Diễn giải hạng mục phí</th>
                    <th className="px-2.5 py-2 w-24">ĐVT</th>
                    <th className="px-2.5 py-2 w-24 text-right">Số lượng</th>
                    <th className="px-2.5 py-2 w-36 text-right">Đơn giá (₫)</th>
                    <th className="px-2.5 py-2 w-36 text-right">Thành tiền</th>
                    <th className="px-2 py-2 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {draftLines.map((line, idx) => {
                    const lineAmt = calcLineAmountVnd(
                      Number(line.qty) || 0,
                      Number(line.unitPrice) || 0
                    );
                    return (
                      <tr key={idx}>
                        <td className="p-2">
                          <input
                            type="text"
                            value={line.description}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, description: e.target.value } : it
                                )
                              )
                            }
                            placeholder="Mô tả hạng mục phí..."
                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={line.unit}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, unit: e.target.value } : it
                                )
                              )
                            }
                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="0.5"
                            min="0.1"
                            value={line.qty}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, qty: e.target.value } : it
                                )
                              )
                            }
                            className="w-full rounded border border-slate-300 px-2 py-1 text-right font-mono-num text-xs"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="1000"
                            min="0"
                            value={line.unitPrice}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, unitPrice: e.target.value } : it
                                )
                              )
                            }
                            className="w-full rounded border border-slate-300 px-2 py-1 text-right font-mono-num text-xs"
                          />
                        </td>
                        <td className="p-2 text-right font-mono-num font-bold text-slate-900">
                          {formatVnd(lineAmt)}
                        </td>
                        <td className="p-2 text-center">
                          <button
                            type="button"
                            disabled={draftLines.length <= 1}
                            onClick={() =>
                              setDraftLines((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="cursor-pointer text-slate-400 hover:text-rose-600 disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-50 border-t border-slate-200">
                  <tr>
                    <td colSpan={4} className="px-3 py-2.5 text-right font-bold text-slate-700">
                      TỔNG THÀNH TIỀN BÁO GIÁ (LÀM TRÒN ĐỒNG):
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-sm font-bold text-blue-700">
                      {formatVnd(computedDraftTotal)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-800">Điều khoản thương mại & thanh toán</label>
            <textarea
              rows={2}
              value={terms}
              onChange={(e) => setTerms(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
        </div>
      </Modal>

      {/* Modal Xem / In / Tải Bản Báo Giá A4 */}
      <Modal
        open={Boolean(printQuote)}
        onClose={() => setPrintQuote(null)}
        title={`Bản Báo giá Thương mại — ${printQuote?.code}`}
        subtitle="Hỗ trợ In trực tiếp A4 hoặc Tải tệp báo giá gửi khách hàng"
        size="xl"
        footer={
          printQuote && (
            <>
              <button
                type="button"
                onClick={() => downloadPrintableHtml(printQuote)}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Tải file Báo giá (.HTML)
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Printer className="h-3.5 w-3.5" />
                In Báo giá (Print / Save PDF)
              </button>
            </>
          )
        }
      >
        {printQuote && (
          <div
            id="printable-quote-area"
            className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 text-xs"
          >
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <p className="text-sm font-bold text-slate-900">{db.siteSettings.companyName}</p>
                <p className="text-slate-500 mt-0.5">{db.siteSettings.headquarters}</p>
                <p className="text-slate-500">
                  Hotline: {db.siteSettings.hotline} • Email: {db.siteSettings.email}
                </p>
              </div>
              <div className="text-right">
                <p className="text-base font-bold text-blue-700 font-mono-num">{printQuote.code}</p>
                <p className="text-slate-500">Phiên bản: v{printQuote.versionNo}</p>
                <div className="mt-1">
                  <StatusBadge status={printQuote.status} />
                </div>
              </div>
            </div>

            {(() => {
              const req = db.serviceRequests.find((r) => r.id === printQuote.requestId);
              return (
                <div className="grid grid-cols-2 gap-4 rounded-lg bg-slate-50 p-3.5">
                  <div>
                    <p className="text-slate-500">Kính gửi Khách hàng:</p>
                    <p className="font-bold text-slate-900 mt-0.5">{req?.customerName}</p>
                    <p className="text-slate-700">
                      Người liên hệ: {req?.contactName} ({req?.phone})
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-slate-500">Tham chiếu yêu cầu: {req?.code}</p>
                    <p className="font-semibold text-slate-900 mt-0.5">
                      Có hiệu lực đến hết: {formatDateVN(printQuote.validUntil)}
                    </p>
                    <p className="text-slate-600">Người lập: {printQuote.createdBy}</p>
                  </div>
                </div>
              );
            })()}

            <table className="w-full text-left border border-slate-200">
              <thead className="bg-slate-100 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2 w-10">#</th>
                  <th className="px-3 py-2">Nội dung hạng mục phí</th>
                  <th className="px-3 py-2">ĐVT</th>
                  <th className="px-3 py-2 text-right">Số lượng</th>
                  <th className="px-3 py-2 text-right">Đơn giá</th>
                  <th className="px-3 py-2 text-right">Thành tiền</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {printQuote.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2 font-mono-num">{l.lineNo}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{l.description}</td>
                    <td className="px-3 py-2">{l.unit}</td>
                    <td className="px-3 py-2 text-right font-mono-num">{l.qty}</td>
                    <td className="px-3 py-2 text-right font-mono-num">{formatVnd(l.unitPrice)}</td>
                    <td className="px-3 py-2 text-right font-mono-num font-semibold">
                      {formatVnd(l.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-blue-50/70 border-t border-slate-200">
                <tr>
                  <td colSpan={5} className="px-3 py-2.5 text-right font-bold text-slate-900">
                    TỔNG CỘNG BÁO GIÁ CAM KẾT:
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-num text-sm font-bold text-blue-700">
                    {formatVnd(printQuote.totalAmount)}
                  </td>
                </tr>
              </tfoot>
            </table>

            <div className="space-y-1 text-slate-700">
              <p>
                <strong>Điều khoản áp dụng:</strong> {printQuote.terms}
              </p>
              {printQuote.rejectedReason && (
                <p className="text-rose-700">
                  <strong>Lý do khách từ chối:</strong> {printQuote.rejectedReason}
                </p>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Xác nhận Báo giá -> Sinh Đơn CONFIRMED */}
      <Modal
        open={Boolean(acceptTarget)}
        onClose={() => setAcceptTarget(null)}
        title={`Xác nhận Báo giá & Sinh Đơn dịch vụ — ${acceptTarget?.code}`}
        subtitle="Đơn dịch vụ mới sẽ được khởi tạo ở trạng thái CONFIRMED kèm hồ sơ vận hành tương ứng"
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAcceptTarget(null)}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700"
            >
              Hủy
            </button>
            <button
              type="submit"
              form="accept-quote-form"
              className="cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Chốt báo giá & Sinh Đơn CONFIRMED
            </button>
          </>
        }
      >
        {acceptTarget && (
          <form id="accept-quote-form" onSubmit={handleAcceptAndCreateOrder} className="space-y-3.5 text-xs">
            {acceptError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-800 font-medium">
                {acceptError}
              </div>
            )}
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 flex items-center justify-between">
              <span className="font-semibold text-emerald-950">Giá trị báo giá chốt cứng:</span>
              <span className="font-mono-num text-base font-bold text-emerald-700">
                {formatVnd(acceptTarget.totalAmount)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-800">Kênh phản hồi của khách *</label>
                <select
                  value={acceptChannel}
                  onChange={(e) => setAcceptChannel(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  <option>Email / PO xác nhận</option>
                  <option>Hợp đồng / Biên bản trực tiếp</option>
                  <option>Zalo OA Doanh nghiệp</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-800">
                  Ngày đến hạn thanh toán *
                </label>
                <input
                  type="date"
                  value={orderDueDate}
                  onChange={(e) => setOrderDueDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono-num"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-800">
                Bằng chứng khách chấp thuận báo giá *
              </label>
              <input
                type="text"
                value={acceptEvidence}
                onChange={(e) => setAcceptEvidence(e.target.value)}
                placeholder="VD: Email xác nhận từ Giám đốc mua hàng lúc 10:15..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-800">
                Ghi chú bàn giao cho bộ phận Điều phối / Kho
              </label>
              <input
                type="text"
                value={orderContactNote}
                onChange={(e) => setOrderContactNote(e.target.value)}
                placeholder="VD: Liên hệ thủ kho trước 30 phút khi xe tới..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </form>
        )}
      </Modal>

      {/* Modal Từ chối Báo giá */}
      <ReasonConfirmModal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        onConfirm={handleRejectQuote}
        title="Ghi nhận Khách hàng Từ chối Báo giá"
        entityLabel={rejectTarget?.code}
        consequenceWarning="Báo giá sẽ chuyển sang trạng thái REJECTED. Bạn vẫn có thể lập phiên bản mới (v+1) để thương lượng lại giá."
        confirmLabel="Xác nhận REJECTED"
        tone="warning"
      />
    </div>
  );
};
