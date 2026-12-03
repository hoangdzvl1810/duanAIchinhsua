// ============================================================================
// ADM-04: TRA CỨU NHẬT KÝ KIỂM TOÁN (AUDIT LOG — CHỈ ĐỌC 100%)
// - Lọc theo loại đối tượng, mã đối tượng, người thực hiện, hành động, khoảng thời gian
// - Xem đối chiếu Giá trị Trước (beforeSnapshot) và Giá trị Sau (afterSnapshot)
// - Tuyệt đối không có bất kỳ thao tác sửa hoặc xóa nào (Append-only Read-only)
// ============================================================================

import React, { useMemo, useState } from 'react';
import { Eye, Lock, Search, ShieldAlert } from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type { AuditLogEntry } from '../../types/domain';
import { Modal } from '../../components/ui/Modal';
import { HoverTooltip } from '../../components/ui/AlertChip';
import { PaginationBar, usePagination } from '../../components/ui/PaginationBar';
import { formatDateTimeVN } from '../../utils/format';
import { hasPermission } from '../../utils/rbac';

export const AuditLogPage: React.FC = () => {
  const { db, activeRoles } = useAppStore();
  const canRead = hasPermission(activeRoles, 'audit.read');

  const [entityType, setEntityType] = useState('ALL');
  const [codeQuery, setCodeQuery] = useState('');
  const [actorQuery, setActorQuery] = useState('');
  const [actionQuery, setActionQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<AuditLogEntry | null>(null);

  const filtered = useMemo(() => {
    const startMs = fromDate ? new Date(`${fromDate}T00:00:00+07:00`).getTime() : 0;
    const endMs = toDate ? new Date(`${toDate}T23:59:59+07:00`).getTime() : Number.MAX_SAFE_INTEGER;
    return db.auditLogs.filter((log) => {
      if (entityType !== 'ALL' && log.entityType !== entityType) return false;
      if (codeQuery.trim() && !log.entityId.toLowerCase().includes(codeQuery.trim().toLowerCase())) {
        return false;
      }
      if (actorQuery.trim() && !log.actorName.toLowerCase().includes(actorQuery.trim().toLowerCase())) {
        return false;
      }
      if (actionQuery.trim() && !log.action.toLowerCase().includes(actionQuery.trim().toLowerCase())) {
        return false;
      }
      const cMs = new Date(log.createdAt).getTime();
      return cMs >= startMs && cMs <= endMs;
    });
  }, [db.auditLogs, entityType, codeQuery, actorQuery, actionQuery, fromDate, toDate]);

  const auditPagination = usePagination(filtered, 6);

  if (!canRead) {
    return (
      <div className="rounded-xl border border-rose-200 bg-white p-6 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-rose-600" />
        <p className="mt-2 text-sm font-bold text-slate-900">
          Nhật ký Audit Log chỉ cho phép vai trò Quản lý (MGR) hoặc Quản trị hệ thống (ADM) truy cập.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Nhật ký Kiểm toán Hệ thống (ADM-04 • Immutable Audit Log)
          </h1>
          <p className="text-xs text-slate-600">
            Lưu vết toàn bộ hành động nhạy cảm, đối chiếu dữ liệu Trước/Sau và lý do thực hiện.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
          <Lock className="h-3.5 w-3.5" />
          Chế độ Append-Only Chỉ đọc (Không sửa / Không xóa)
        </span>
      </div>

      {/* Bộ lọc đa chiều */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
        <select
          value={entityType}
          onChange={(e) => setEntityType(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium"
        >
          <option value="ALL">Mọi loại đối tượng</option>
          <option value="SERVICE_ORDER">SERVICE_ORDER</option>
          <option value="PAYMENT">PAYMENT</option>
          <option value="SURCHARGE">SURCHARGE</option>
          <option value="WAREHOUSE_DOC">WAREHOUSE_DOC</option>
          <option value="WAREHOUSE_LOT">WAREHOUSE_LOT</option>
          <option value="TRANSPORT_TRIP">TRANSPORT_TRIP</option>
          <option value="RENTAL_RECORD">RENTAL_RECORD</option>
          <option value="USER">USER</option>
          <option value="CMS_CONTENT">CMS_CONTENT</option>
        </select>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={codeQuery}
            onChange={(e) => setCodeQuery(e.target.value)}
            placeholder="Mã đối tượng (ORD, PAY...)"
            className="w-full rounded-lg border border-slate-300 pl-8 pr-2.5 py-1.5 font-mono-num"
          />
        </div>

        <input
          type="text"
          value={actorQuery}
          onChange={(e) => setActorQuery(e.target.value)}
          placeholder="Người thực hiện..."
          className="rounded-lg border border-slate-300 px-2.5 py-1.5"
        />

        <input
          type="text"
          value={actionQuery}
          onChange={(e) => setActionQuery(e.target.value)}
          placeholder="Hành động (REVERSED...)"
          className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-num uppercase"
        />

        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-num"
          title="Từ ngày"
        />

        <input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-num"
          title="Đến ngày"
        />
      </div>

      {/* Bảng Audit chỉ đọc */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Thời điểm (Asia/Ho_Chi_Minh)</th>
                <th className="px-3.5 py-2.5 font-semibold">Đối tượng</th>
                <th className="px-3.5 py-2.5 font-semibold">Hành động</th>
                <th className="px-3.5 py-2.5 font-semibold">Người thực hiện</th>
                <th className="px-3.5 py-2.5 font-semibold">Lý do ghi nhận</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Đối chiếu Trước/Sau</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditPagination.pagedItems.map((log) => (
                <tr key={log.id} className="h-[52px] hover:bg-slate-50/80">
                  <td className="px-3.5 py-2 font-mono-num text-slate-600 whitespace-nowrap align-middle">
                    {formatDateTimeVN(log.createdAt)}
                  </td>
                  <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-slate-700">
                      {log.entityType}
                    </span>
                    <span className="ml-2 font-mono-num font-bold text-slate-900">
                      {log.entityId}
                    </span>
                  </td>
                  <td className="px-3.5 py-2 font-mono-num font-semibold text-blue-700 whitespace-nowrap align-middle">
                    {log.action}
                  </td>
                  <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                    <span className="font-medium text-slate-900">{log.actorName}</span>
                    <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 font-mono-num">
                      {log.actorRoles.join('+')}
                    </span>
                  </td>
                  <td className="px-3.5 py-2 max-w-[260px] text-slate-600 align-middle">
                    {log.reason ? (
                      <HoverTooltip content={log.reason} className="block">
                        <span className="block truncate cursor-help">{log.reason}</span>
                      </HoverTooltip>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                    <button
                      type="button"
                      onClick={() => setSelectedEntry(log)}
                      className="cursor-pointer inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Eye className="h-3 w-3" />
                      Xem Trước / Sau
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationBar
          currentPage={auditPagination.currentPage}
          totalPages={auditPagination.totalPages}
          totalItems={auditPagination.totalItems}
          startIndex={auditPagination.startIndex}
          endIndex={auditPagination.endIndex}
          onPageChange={auditPagination.setPage}
          unitLabel="bản ghi kiểm toán"
        />
      </div>

      <Modal
        open={Boolean(selectedEntry)}
        onClose={() => setSelectedEntry(null)}
        title={`Chi tiết Bản ghi Kiểm toán #${selectedEntry?.id} (Chỉ đọc)`}
        subtitle={
          selectedEntry
            ? `${selectedEntry.entityType} • ${selectedEntry.entityId} • ${formatDateTimeVN(
                selectedEntry.createdAt
              )}`
            : ''
        }
        size="xl"
      >
        {selectedEntry && (
          <div className="space-y-4 text-xs">
            {selectedEntry.reason && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
                <strong>Lý do bắt buộc đã lưu vết:</strong> {selectedEntry.reason}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <p className="font-bold text-slate-700 mb-2">Giá trị TRƯỚC (Before Snapshot)</p>
                <pre className="overflow-x-auto rounded bg-slate-900 p-3 font-mono-num text-[11px] text-slate-200">
                  {JSON.stringify(selectedEntry.beforeSnapshot, null, 2)}
                </pre>
              </div>
              <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5">
                <p className="font-bold text-blue-900 mb-2">Giá trị SAU (After Snapshot)</p>
                <pre className="overflow-x-auto rounded bg-slate-900 p-3 font-mono-num text-[11px] text-emerald-300">
                  {JSON.stringify(selectedEntry.afterSnapshot, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
