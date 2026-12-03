// ============================================================================
// SAL-02: HỘP YÊU CẦU DỊCH VỤ (SERVICE REQUEST INBOX)
// - Lọc, tìm kiếm, chỉ lọc chưa phân công, phân trang
// - Chuyển trạng thái NEW -> CLARIFYING -> QUOTING -> CONFIRMED (qua báo giá)
//   hoặc CLOSED_LOST (bắt buộc nhập lý do)
// - Phân công SAL phụ trách, gắn hồ sơ Customer, cấp lại Token & Nhật ký trao đổi
// ============================================================================

import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Clock,
  Eye,
  FilePlus2,
  Info,
  KeyRound,
  MessageSquarePlus,
  Search,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type {
  RentalRequestPayload,
  RequestEventLog,
  RequestStatus,
  ServiceRequest,
  ServiceType,
  TransportRequestPayload,
  WarehouseRequestPayload,
} from '../../types/domain';
import { ServiceTypeBadge, StatusBadge } from '../../components/ui/StatusBadge';
import { AlertChip } from '../../components/ui/AlertChip';
import { Modal } from '../../components/ui/Modal';
import { PaginationBar } from '../../components/ui/PaginationBar';
import { ReasonConfirmModal } from '../../components/ui/ReasonConfirmModal';
import { formatDateTimeVN, formatDateVN } from '../../utils/format';
import { hasPermission } from '../../utils/rbac';

const PAGE_SIZE = 6;

export const RequestsPage: React.FC = () => {
  const { db, setDb, activeRoles, currentUser, pushToast, appendAudit } = useAppStore();
  const navigate = useNavigate();
  const canWrite = hasPermission(activeRoles, 'request.write');

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RequestStatus>('ALL');
  const [serviceFilter, setServiceFilter] = useState<'ALL' | ServiceType>('ALL');
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [page, setPage] = useState(1);

  const [detailReqId, setDetailReqId] = useState<number | null>(null);
  const [closeLostTarget, setCloseLostTarget] = useState<ServiceRequest | null>(null);
  const [reissueTarget, setReissueTarget] = useState<ServiceRequest | null>(null);
  const [reissuedTokenModal, setReissuedTokenModal] = useState<{
    code: string;
    token: string;
  } | null>(null);

  // Nhật ký trao đổi mới
  const [eventKind, setEventKind] = useState<RequestEventLog['kind']>('PHONE');
  const [eventNote, setEventNote] = useState('');
  const [followUp, setFollowUp] = useState('');

  const salUsers = useMemo(
    () => db.users.filter((u) => u.status === 'ACTIVE' && u.roles.includes('SAL')),
    [db.users]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return db.serviceRequests.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (serviceFilter !== 'ALL' && r.serviceType !== serviceFilter) return false;
      if (onlyUnassigned && r.assignedToId !== null) return false;
      if (!q) return true;
      return (
        r.code.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.contactName.toLowerCase().includes(q) ||
        r.phone.includes(q)
      );
    });
  }, [db.serviceRequests, query, statusFilter, serviceFilter, onlyUnassigned]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const selectedReq = useMemo(
    () => db.serviceRequests.find((r) => r.id === detailReqId) ?? null,
    [db.serviceRequests, detailReqId]
  );

  const assignSal = (req: ServiceRequest, userId: number | null) => {
    if (!canWrite) return;
    const assignee = db.users.find((u) => u.id === userId);
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      serviceRequests: prev.serviceRequests.map((r) =>
        r.id === req.id
          ? {
              ...r,
              assignedToId: userId,
              updatedAt: nowIso,
              events: [
                {
                  id: Date.now(),
                  requestId: r.id,
                  kind: 'SYSTEM',
                  note: userId
                    ? `Phân công chuyên viên phụ trách: ${assignee?.displayName}`
                    : 'Gỡ phân công chuyên viên phụ trách',
                  occurredAt: nowIso,
                  actorName: currentUser?.displayName ?? 'SAL',
                  createdAt: nowIso,
                },
                ...r.events,
              ],
            }
          : r
      ),
    }));
    pushToast({
      type: 'success',
      title: `Đã cập nhật phụ trách cho ${req.code}`,
      message: assignee ? assignee.displayName : 'Chưa gán',
    });
  };

  const linkCustomer = (req: ServiceRequest, customerId: number) => {
    if (!canWrite) return;
    const cust = db.customers.find((c) => c.id === customerId);
    if (!cust || cust.status === 'INACTIVE') {
      pushToast({
        type: 'error',
        title: 'Không thể gắn hồ sơ INACTIVE',
        message: 'Chỉ được liên kết khách hàng đang hoạt động (ACTIVE).',
      });
      return;
    }
    setDb((prev) => ({
      ...prev,
      serviceRequests: prev.serviceRequests.map((r) =>
        r.id === req.id ? { ...r, customerId, updatedAt: new Date().toISOString() } : r
      ),
    }));
    pushToast({
      type: 'success',
      title: `Đã liên kết khách hàng ${cust.code}`,
      message: cust.name,
    });
  };

  const advanceStatus = (req: ServiceRequest, nextStatus: 'CLARIFYING' | 'QUOTING') => {
    if (!canWrite) return;
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      serviceRequests: prev.serviceRequests.map((r) =>
        r.id === req.id
          ? {
              ...r,
              status: nextStatus,
              updatedAt: nowIso,
              events: [
                {
                  id: Date.now(),
                  requestId: r.id,
                  kind: 'STATUS_CHANGE',
                  note: `Chuyển trạng thái yêu cầu: ${r.status} → ${nextStatus}`,
                  occurredAt: nowIso,
                  actorName: currentUser?.displayName ?? 'SAL',
                  createdAt: nowIso,
                },
                ...r.events,
              ],
            }
          : r
      ),
    }));
    pushToast({
      type: 'info',
      title: `${req.code} → ${nextStatus}`,
    });
  };

  const handleCloseLost = (reason: string) => {
    if (!closeLostTarget) return;
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      serviceRequests: prev.serviceRequests.map((r) =>
        r.id === closeLostTarget.id
          ? {
              ...r,
              status: 'CLOSED_LOST',
              closedReason: reason,
              updatedAt: nowIso,
              events: [
                {
                  id: Date.now(),
                  requestId: r.id,
                  kind: 'STATUS_CHANGE',
                  note: `Đóng yêu cầu CLOSED_LOST. Lý do: ${reason}`,
                  occurredAt: nowIso,
                  actorName: currentUser?.displayName ?? 'SAL',
                  createdAt: nowIso,
                },
                ...r.events,
              ],
            }
          : r
      ),
    }));
    appendAudit({
      entityType: 'SERVICE_REQUEST',
      entityId: closeLostTarget.code,
      action: 'REQUEST_CLOSED_LOST',
      beforeSnapshot: { status: closeLostTarget.status },
      afterSnapshot: { status: 'CLOSED_LOST' },
      reason,
    });
    pushToast({
      type: 'warning',
      title: `Đã đóng yêu cầu ${closeLostTarget.code} (CLOSED_LOST)`,
    });
    setCloseLostTarget(null);
  };

  const handleReissueToken = (reason: string) => {
    if (!reissueTarget) return;
    const newToken = `VLX-${Math.floor(1000 + Math.random() * 9000)}-NEW`;
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      serviceRequests: prev.serviceRequests.map((r) =>
        r.id === reissueTarget.id
          ? {
              ...r,
              lookupTokenHash: newToken,
              demoPlainTokenHint: newToken,
              tokenIssuedAt: nowIso,
              tokenRevokedAt: null,
              tokenExpiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
              events: [
                {
                  id: Date.now(),
                  requestId: r.id,
                  kind: 'TOKEN_REISSUE',
                  note: `Đã thu hồi token cũ và cấp lại Token tra cứu mới. Căn cứ xác minh: ${reason}`,
                  occurredAt: nowIso,
                  actorName: currentUser?.displayName ?? 'SAL',
                  createdAt: nowIso,
                },
                ...r.events,
              ],
            }
          : r
      ),
    }));
    appendAudit({
      entityType: 'SERVICE_REQUEST',
      entityId: reissueTarget.code,
      action: 'TOKEN_REISSUED',
      beforeSnapshot: { tokenIssuedAt: reissueTarget.tokenIssuedAt },
      afterSnapshot: { tokenIssuedAt: nowIso },
      reason,
    });
    setReissuedTokenModal({ code: reissueTarget.code, token: newToken });
    setReissueTarget(null);
  };

  const handleAddEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReq || !canWrite || eventNote.trim().length < 3) return;
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      serviceRequests: prev.serviceRequests.map((r) =>
        r.id === selectedReq.id
          ? {
              ...r,
              events: [
                {
                  id: Date.now(),
                  requestId: r.id,
                  kind: eventKind,
                  note: eventNote.trim(),
                  followUpAction: followUp.trim() || undefined,
                  occurredAt: nowIso,
                  actorName: currentUser?.displayName ?? 'SAL',
                  createdAt: nowIso,
                },
                ...r.events,
              ],
            }
          : r
      ),
    }));
    setEventNote('');
    setFollowUp('');
    pushToast({ type: 'success', title: 'Đã ghi nhật ký trao đổi khách hàng' });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Hộp Yêu cầu Dịch vụ (SAL-02 • Service Requests)
          </h1>
          <p className="text-xs text-slate-600">
            Luồng chuẩn: <span className="font-mono-num">NEW → CLARIFYING → QUOTING → CONFIRMED</span> (sinh tự động khi chốt Báo giá) hoặc <span className="font-mono-num">CLOSED_LOST</span>.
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
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm theo mã REQ, tên khách hàng, người liên hệ, SĐT..."
            className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
          />
        </div>
        <select
          value={serviceFilter}
          onChange={(e) => {
            setServiceFilter(e.target.value as 'ALL' | ServiceType);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
        >
          <option value="ALL">Mọi dịch vụ</option>
          <option value="TRANSPORT">Vận tải hàng hóa</option>
          <option value="RENTAL">Thuê xe tự lái</option>
          <option value="WAREHOUSE">Kho trung chuyển</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'ALL' | RequestStatus);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
        >
          <option value="ALL">Mọi trạng thái</option>
          <option value="NEW">NEW — Mới tiếp nhận</option>
          <option value="CLARIFYING">CLARIFYING — Đang làm rõ</option>
          <option value="QUOTING">QUOTING — Đang báo giá</option>
          <option value="CONFIRMED">CONFIRMED — Đã sinh đơn</option>
          <option value="CLOSED_LOST">CLOSED_LOST — Đóng/Thất bại</option>
        </select>
        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={onlyUnassigned}
            onChange={(e) => {
              setOnlyUnassigned(e.target.checked);
              setPage(1);
            }}
            className="rounded border-slate-300 text-blue-600"
          />
          <span>Chưa phân công SAL</span>
        </label>
      </div>

      {/* Bảng danh sách */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Mã yêu cầu</th>
                <th className="px-3.5 py-2.5 font-semibold">Dịch vụ / Nguồn</th>
                <th className="px-3.5 py-2.5 font-semibold">Khách hàng & Liên hệ</th>
                <th className="px-3.5 py-2.5 font-semibold">SAL phụ trách</th>
                <th className="px-3.5 py-2.5 font-semibold">Trạng thái & Cảnh báo</th>
                <th className="px-3.5 py-2.5 font-semibold">Thời gian nhận</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedItems.map((r) => {
                const owner = db.users.find((u) => u.id === r.assignedToId);
                const tokenExpired = Boolean(
                  r.tokenExpiresAt && new Date(r.tokenExpiresAt).getTime() < Date.now()
                );
                const unassignedActive =
                  !owner && !['CONFIRMED', 'CLOSED_LOST'].includes(r.status);

                return (
                  <tr key={r.id} className="h-[56px] hover:bg-slate-50/80">
                    <td className="px-3.5 py-2 font-mono-num font-bold text-slate-900 whitespace-nowrap align-middle">
                      {r.code}
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      <ServiceTypeBadge serviceType={r.serviceType} />
                      <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        {r.source}
                      </span>
                    </td>
                    <td className="px-3.5 py-2 max-w-[240px] align-middle">
                      <p className="font-semibold text-slate-900 truncate leading-tight">{r.customerName}</p>
                      <p className="text-[11px] text-slate-500 leading-tight mt-0.5 truncate">
                        {r.contactName} • <span className="font-mono-num">{r.phone}</span>
                      </p>
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      {owner ? (
                        <span className="font-medium text-slate-800">{owner.displayName}</span>
                      ) : (
                        <span className="text-slate-400 italic">Chưa phân công</span>
                      )}
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={r.status} />
                        {unassignedActive && (
                          <AlertChip
                            icon={AlertTriangle}
                            label="Chưa SAL"
                            tone="warning"
                            tooltip="Yêu cầu đang mở nhưng chưa gán chuyên viên Kinh doanh (SAL) phụ trách"
                          />
                        )}
                        {tokenExpired && (
                          <AlertChip
                            icon={Clock}
                            tone="neutral"
                            tooltip={`Token tra cứu công khai đã hết hạn ngày ${formatDateVN(r.tokenExpiresAt)}`}
                          />
                        )}
                        {r.status === 'CLOSED_LOST' && r.closedReason && (
                          <AlertChip
                            icon={Info}
                            tone="neutral"
                            tooltip={`Lý do đóng yêu cầu: ${r.closedReason}`}
                          />
                        )}
                      </div>
                    </td>
                    <td className="px-3.5 py-2 font-mono-num text-slate-600 whitespace-nowrap align-middle">
                      {formatDateTimeVN(r.createdAt)}
                    </td>
                    <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                      <button
                        type="button"
                        onClick={() => setDetailReqId(r.id)}
                        className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Xử lý & Nhật ký
                      </button>
                    </td>
                  </tr>
                );
              })}
              {pagedItems.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    Không có yêu cầu nào khớp bộ lọc hiện tại.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Phân trang chuẩn 6 đối tượng/trang */}
        <PaginationBar
          currentPage={safePage}
          totalPages={totalPages}
          totalItems={filtered.length}
          startIndex={filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}
          endIndex={Math.min(safePage * PAGE_SIZE, filtered.length)}
          onPageChange={setPage}
          unitLabel="yêu cầu dịch vụ"
        />
      </div>

      {/* Modal Chi tiết & Điều hành Yêu cầu */}
      <Modal
        open={Boolean(selectedReq)}
        onClose={() => setDetailReqId(null)}
        title={`Chi tiết Yêu cầu Dịch vụ — ${selectedReq?.code}`}
        subtitle={
          selectedReq
            ? `${selectedReq.customerName} • Nguồn: ${selectedReq.source} • Tiếp nhận: ${formatDateTimeVN(
                selectedReq.createdAt
              )}`
            : ''
        }
        size="2xl"
      >
        {selectedReq && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
            {/* Cột trái: Thông tin yêu cầu + Hành động chuyển trạng thái */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="flex items-center gap-2">
                  <ServiceTypeBadge serviceType={selectedReq.serviceType} />
                  <StatusBadge status={selectedReq.status} showCode />
                </div>

                {canWrite &&
                  selectedReq.status !== 'CONFIRMED' &&
                  selectedReq.status !== 'CLOSED_LOST' && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedReq.status === 'NEW' && (
                        <button
                          type="button"
                          onClick={() => advanceStatus(selectedReq, 'CLARIFYING')}
                          className="cursor-pointer rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                        >
                          Chuyển CLARIFYING
                        </button>
                      )}
                      {(selectedReq.status === 'NEW' || selectedReq.status === 'CLARIFYING') && (
                        <button
                          type="button"
                          onClick={() => advanceStatus(selectedReq, 'QUOTING')}
                          className="cursor-pointer rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                        >
                          Chuyển QUOTING
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setDetailReqId(null);
                          navigate(`/app/quotes?requestId=${selectedReq.id}`);
                        }}
                        className="cursor-pointer inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                      >
                        <FilePlus2 className="h-3 w-3" />
                        Lập / Xem Báo giá
                      </button>
                      <button
                        type="button"
                        onClick={() => setCloseLostTarget(selectedReq)}
                        className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <XCircle className="h-3 w-3" />
                        Đóng CLOSED_LOST
                      </button>
                    </div>
                  )}
              </div>

              {selectedReq.closedReason && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-900">
                  <strong>Lý do đóng (CLOSED_LOST):</strong> {selectedReq.closedReason}
                </div>
              )}

              {/* Phân công SAL & Liên kết Hồ sơ Khách hàng */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 p-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    <UserPlus className="inline h-3.5 w-3.5 mr-1 text-blue-600" />
                    Chuyên viên SAL phụ trách
                  </label>
                  <select
                    disabled={!canWrite}
                    value={selectedReq.assignedToId ?? ''}
                    onChange={(e) =>
                      assignSal(selectedReq, e.target.value ? Number(e.target.value) : null)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">-- Chưa phân công --</option>
                    {salUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.displayName} ({u.username})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Hồ sơ Khách hàng liên kết (Bắt buộc trước khi chốt đơn)
                  </label>
                  <select
                    disabled={!canWrite || selectedReq.status === 'CONFIRMED'}
                    value={selectedReq.customerId ?? ''}
                    onChange={(e) => {
                      if (e.target.value) linkCustomer(selectedReq, Number(e.target.value));
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">-- Chọn hồ sơ Customer ACTIVE --</option>
                    {db.customers
                      .filter((c) => c.status === 'ACTIVE')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* Thông số nghiệp vụ bóc tách theo loại dịch vụ */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                <h4 className="font-bold text-slate-900">Thông số chi tiết khách yêu cầu</h4>
                {selectedReq.serviceType === 'TRANSPORT' && (
                  <div className="space-y-1.5 text-slate-700">
                    <p>
                      <strong>Điểm lấy hàng:</strong>{' '}
                      {(selectedReq.payload as TransportRequestPayload).pickupAddress}
                    </p>
                    <p>
                      <strong>Điểm giao hàng:</strong>{' '}
                      {(selectedReq.payload as TransportRequestPayload).deliveryAddress}
                    </p>
                    <p>
                      <strong>Hàng hóa & Khối lượng:</strong>{' '}
                      {(selectedReq.payload as TransportRequestPayload).cargoDesc} —{' '}
                      <span className="font-mono-num font-bold">
                        {(selectedReq.payload as TransportRequestPayload).weightKg.toLocaleString(
                          'vi-VN'
                        )}{' '}
                        kg
                      </span>
                    </p>
                    <p>
                      <strong>Thời gian lấy dự kiến:</strong>{' '}
                      {formatDateTimeVN((selectedReq.payload as TransportRequestPayload).pickupAt)}
                    </p>
                  </div>
                )}

                {selectedReq.serviceType === 'RENTAL' && (
                  <div className="space-y-1.5 text-slate-700">
                    <p>
                      <strong>Loại xe yêu cầu:</strong>{' '}
                      {(selectedReq.payload as RentalRequestPayload).vehicleType} (
                      {(selectedReq.payload as RentalRequestPayload).capacityKg.toLocaleString(
                        'vi-VN'
                      )}{' '}
                      kg)
                    </p>
                    <p>
                      <strong>Khung giờ thuê:</strong>{' '}
                      {formatDateTimeVN((selectedReq.payload as RentalRequestPayload).startAt)} →{' '}
                      {formatDateTimeVN((selectedReq.payload as RentalRequestPayload).endAt)}
                    </p>
                    <p>
                      <strong>Mục đích sử dụng:</strong>{' '}
                      {(selectedReq.payload as RentalRequestPayload).purpose}
                    </p>
                  </div>
                )}

                {selectedReq.serviceType === 'WAREHOUSE' && (
                  <div className="space-y-2 text-slate-700">
                    <p>
                      <strong>Mô tả lô hàng:</strong>{' '}
                      {(selectedReq.payload as WarehouseRequestPayload).cargoDesc}
                    </p>
                    <p>
                      <strong>Dự kiến nhập / xuất:</strong>{' '}
                      {formatDateVN((selectedReq.payload as WarehouseRequestPayload).expectedInAt)}{' '}
                      →{' '}
                      {formatDateVN(
                        (selectedReq.payload as WarehouseRequestPayload).expectedOutAt ?? null
                      )}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(selectedReq.payload as WarehouseRequestPayload).items.map((it, idx) => (
                        <span
                          key={idx}
                          className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium"
                        >
                          {it.itemName}:{' '}
                          <strong className="font-mono-num text-blue-700">
                            {it.qty} {it.unitName}
                          </strong>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {selectedReq.note && (
                  <p className="pt-2 border-t border-slate-100 text-slate-600">
                    <strong>Ghi chú của khách:</strong> {selectedReq.note}
                  </p>
                )}
              </div>

              {/* Cấp lại Token tra cứu */}
              {selectedReq.source === 'WEBSITE' && canWrite && (
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                  <div>
                    <p className="font-semibold text-slate-800">Token tra cứu công khai (PUB-04)</p>
                    <p className="text-[11px] text-slate-500">
                      Hạn hiện tại: {formatDateTimeVN(selectedReq.tokenExpiresAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReissueTarget(selectedReq)}
                    className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-amber-600" />
                    Cấp lại Token mới
                  </button>
                </div>
              )}
            </div>

            {/* Cột phải: Nhật ký trao đổi theo thời gian */}
            <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-4">
              <div className="space-y-3">
                <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                  <MessageSquarePlus className="h-4 w-4 text-blue-600" />
                  Nhật ký trao đổi theo thời gian ({selectedReq.events.length})
                </h4>

                <div className="max-h-64 overflow-y-auto space-y-2.5 pr-1">
                  {selectedReq.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-slate-200 bg-white p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="rounded bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-700">
                          {ev.kind}
                        </span>
                        <span className="font-mono-num text-slate-400">
                          {formatDateTimeVN(ev.occurredAt)}
                        </span>
                      </div>
                      <p className="text-slate-800 leading-relaxed">{ev.note}</p>
                      {ev.followUpAction && (
                        <p className="text-[11px] font-medium text-amber-700">
                          → Tiếp theo: {ev.followUpAction}
                        </p>
                      )}
                      <p className="text-[10px] text-slate-400">Ghi bởi: {ev.actorName}</p>
                    </div>
                  ))}
                  {selectedReq.events.length === 0 && (
                    <p className="text-slate-400 py-4 text-center">Chưa có nhật ký trao đổi.</p>
                  )}
                </div>
              </div>

              {canWrite && (
                <form onSubmit={handleAddEvent} className="border-t border-slate-200 pt-3 space-y-2">
                  <p className="font-semibold text-slate-800">Ghi nhận cuộc trao đổi mới</p>
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      value={eventKind}
                      onChange={(e) => setEventKind(e.target.value as RequestEventLog['kind'])}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value="PHONE">Điện thoại</option>
                      <option value="ZALO">Zalo / Chat</option>
                      <option value="EMAIL">Email</option>
                      <option value="MEETING">Gặp trực tiếp</option>
                    </select>
                    <input
                      type="text"
                      value={followUp}
                      onChange={(e) => setFollowUp(e.target.value)}
                      placeholder="Hành động tiếp theo..."
                      className="col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={eventNote}
                    onChange={(e) => setEventNote(e.target.value)}
                    placeholder="Nội dung làm rõ với khách hàng..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="w-full cursor-pointer rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Lưu vào nhật ký trao đổi
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Xác nhận Đóng yêu cầu CLOSED_LOST bắt buộc lý do */}
      <ReasonConfirmModal
        open={Boolean(closeLostTarget)}
        onClose={() => setCloseLostTarget(null)}
        onConfirm={handleCloseLost}
        title="Đóng Yêu cầu Dịch vụ (CLOSED_LOST)"
        entityLabel={closeLostTarget ? `${closeLostTarget.code} — ${closeLostTarget.customerName}` : ''}
        consequenceWarning="Sau khi chuyển sang trạng thái CLOSED_LOST, yêu cầu sẽ ngừng xử lý báo giá và không thể sinh đơn dịch vụ mới."
        confirmLabel="Xác nhận đóng CLOSED_LOST"
        tone="danger"
      />

      {/* Modal Cấp lại Token tra cứu */}
      <ReasonConfirmModal
        open={Boolean(reissueTarget)}
        onClose={() => setReissueTarget(null)}
        onConfirm={handleReissueToken}
        title="Thu hồi Token cũ & Cấp lại Token Tra cứu mới"
        entityLabel={reissueTarget?.code}
        consequenceWarning="Token cũ của khách hàng sẽ bị vô hiệu hóa ngay lập tức. Hãy xác minh đúng SĐT/Email người liên hệ trên hồ sơ trước khi cấp mới."
        reasonLabel="Ghi chú xác minh danh tính khách & lý do cấp lại"
        confirmLabel="Thu hồi cũ & Cấp Token mới"
        tone="warning"
      />

      {/* Hiển thị Token vừa cấp lại 1 lần */}
      <Modal
        open={Boolean(reissuedTokenModal)}
        onClose={() => setReissuedTokenModal(null)}
        title="Đã cấp Token tra cứu mới thành công"
        size="md"
      >
        {reissuedTokenModal && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">
              Hãy gửi thông tin dưới đây cho khách hàng qua kênh xác thực. Token chỉ hiển thị một lần tại cửa sổ này:
            </p>
            <div className="rounded-xl bg-slate-900 p-4 text-white font-mono-num space-y-1">
              <p className="text-slate-400">Mã yêu cầu: {reissuedTokenModal.code}</p>
              <p className="text-base font-bold text-amber-300">
                Token mới: {reissuedTokenModal.token}
              </p>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
