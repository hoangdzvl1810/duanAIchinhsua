// ============================================================================
// RNT-01..05: THUÊ XE KHÔNG TÀI XẾ (SELF-DRIVE VEHICLE RENTAL)
// - Tra cứu & giữ xe (RESERVED), đổi xe / bỏ giữ trước bàn giao (kèm lý do)
// - Lập biên bản bàn giao (HANDED_OVER: km giao, nhiên liệu, phụ kiện, tình trạng, bằng chứng)
// - Ghi nhận trả xe (RETURNED: kiểm tra nghiêm ngặt km trả >= km giao, cờ trả muộn)
// - Hoàn tất hồ sơ thuê xe (COMPLETED)
// ============================================================================

import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Eye, Gauge, KeyRound, Paperclip } from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type { EvidenceFile, RentalRecord, RentalStatus } from '../../types/domain';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { AlertChip } from '../../components/ui/AlertChip';
import { Modal } from '../../components/ui/Modal';
import { PaginationBar, usePagination } from '../../components/ui/PaginationBar';
import { ReasonConfirmModal } from '../../components/ui/ReasonConfirmModal';
import { FileEvidencePicker } from '../../components/ui/FileEvidencePicker';
import { findScheduleConflicts } from '../../mocks/mockApi';
import { formatDateTimeVN } from '../../utils/format';
import { hasPermission } from '../../utils/rbac';

export const RentalsPage: React.FC = () => {
  const { db, setDb, activeRoles, currentUser, pushToast, appendAudit } = useAppStore();
  const canManage = hasPermission(activeRoles, 'rental.manage');

  const [statusFilter, setStatusFilter] = useState<'ALL' | RentalStatus>('ALL');
  const [selectedRentalId, setSelectedRentalId] = useState<number | null>(null);
  const [releaseTarget, setReleaseTarget] = useState<RentalRecord | null>(null);

  // Giữ xe
  const [reserveVehicleId, setReserveVehicleId] = useState('');
  const [reserveError, setReserveError] = useState('');

  // Biên bản bàn giao / trả xe
  const [protocolPerson, setProtocolPerson] = useState('');
  const [protocolKm, setProtocolKm] = useState('');
  const [protocolFuel, setProtocolFuel] = useState('100% (Đầy bình)');
  const [protocolAccessories, setProtocolAccessories] = useState(
    '01 lốp dự phòng, bộ kích nâng, bình chữa cháy, giấy tờ xe bản sao sao y'
  );
  const [protocolCondition, setProtocolCondition] = useState(
    'Ngoại thất & cabin nguyên vẹn, hệ thống phanh và đèn tín hiệu tốt'
  );
  const [protocolEvidence, setProtocolEvidence] = useState<EvidenceFile | null>(null);
  const [protocolError, setProtocolError] = useState('');

  const nowMs = Date.now();

  const filtered = useMemo(
    () =>
      db.rentals.filter((r) => statusFilter === 'ALL' || r.status === statusFilter),
    [db.rentals, statusFilter]
  );
  const rentalPagination = usePagination(filtered, 6);

  const selectedRental = useMemo(
    () => db.rentals.find((r) => r.id === selectedRentalId) ?? null,
    [db.rentals, selectedRentalId]
  );

  const openRentalModal = (r: RentalRecord) => {
    setSelectedRentalId(r.id);
    setReserveVehicleId(r.vehicleId ? String(r.vehicleId) : '');
    setReserveError('');
    setProtocolError('');
    setProtocolEvidence(null);
    const v = db.vehicles.find((it) => it.id === r.vehicleId);
    if (r.status === 'RESERVED') {
      setProtocolPerson('');
      setProtocolKm(String(v?.currentKm ?? 50000));
    } else if (r.status === 'HANDED_OVER') {
      setProtocolPerson(r.handoverPerson ?? '');
      setProtocolKm(String((r.handoverKm ?? 50000) + 180));
    }
  };

  const handleReserveVehicle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRental || !canManage) return;
    const vId = Number(reserveVehicleId);
    const vehicle = db.vehicles.find((v) => v.id === vId);
    if (!vehicle || vehicle.status !== 'ACTIVE') {
      setReserveError('Vui lòng chọn phương tiện đang ở trạng thái ACTIVE.');
      return;
    }
    if (vehicle.capacityKg < selectedRental.requestedCapacityKg) {
      setReserveError(
        `Xe ${vehicle.plate} (${vehicle.capacityKg} kg) nhỏ hơn tải trọng khách đặt (${selectedRental.requestedCapacityKg} kg).`
      );
      return;
    }

    const conflicts = findScheduleConflicts(db.bookings, {
      vehicleId: vId,
      startAt: selectedRental.periodStart,
      endAt: selectedRental.periodEnd,
      ignoreSource: { sourceType: 'RENTAL', sourceId: selectedRental.id },
    });
    if (conflicts.length > 0) {
      setReserveError(
        `Xe ${vehicle.plate} bị trùng lịch với ${conflicts[0].sourceCode} (${conflicts[0].sourceType}).`
      );
      return;
    }

    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      bookings: [
        ...prev.bookings.map((b) =>
          b.sourceType === 'RENTAL' && b.sourceId === selectedRental.id && b.status !== 'RELEASED'
            ? { ...b, status: 'RELEASED' as const, releasedAt: nowIso }
            : b
        ),
        {
          id: prev.bookings.length + 1,
          vehicleId: vId,
          driverId: null,
          startAt: selectedRental.periodStart,
          endAt: selectedRental.periodEnd,
          sourceType: 'RENTAL',
          sourceId: selectedRental.id,
          sourceCode: selectedRental.code,
          status: 'HELD',
          createdAt: nowIso,
        },
      ],
      rentals: prev.rentals.map((r) =>
        r.id === selectedRental.id
          ? { ...r, vehicleId: vId, status: 'RESERVED', version: r.version + 1 }
          : r
      ),
    }));
    setReserveError('');
    setProtocolKm(String(vehicle.currentKm));
    pushToast({
      type: 'success',
      title: `Đã giữ lịch xe ${vehicle.plate} (RESERVED)`,
    });
  };

  const handleReleaseHold = (reason: string) => {
    if (!releaseTarget) return;
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      rentals: prev.rentals.map((r) =>
        r.id === releaseTarget.id
          ? { ...r, vehicleId: null, status: 'UNASSIGNED', version: r.version + 1 }
          : r
      ),
      bookings: prev.bookings.map((b) =>
        b.sourceType === 'RENTAL' && b.sourceId === releaseTarget.id && b.status !== 'RELEASED'
          ? { ...b, status: 'RELEASED', releasedAt: nowIso, releaseReason: reason }
          : b
      ),
    }));
    appendAudit({
      entityType: 'RENTAL_RECORD',
      entityId: releaseTarget.code,
      action: 'RENTAL_HOLD_RELEASED',
      beforeSnapshot: { vehicleId: releaseTarget.vehicleId, status: 'RESERVED' },
      afterSnapshot: { vehicleId: null, status: 'UNASSIGNED' },
      reason,
    });
    pushToast({ type: 'warning', title: `Đã bỏ giữ xe cho ${releaseTarget.code}` });
    setReleaseTarget(null);
  };

  const handleHandover = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRental || !canManage) return;
    const km = Math.round(Number(protocolKm));
    if (protocolPerson.trim().length < 2 || !Number.isFinite(km) || km < 0) {
      setProtocolError('Vui lòng nhập tên người nhận xe và số Odo (km) hợp lệ.');
      return;
    }
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      rentals: prev.rentals.map((r) =>
        r.id === selectedRental.id
          ? {
              ...r,
              status: 'HANDED_OVER',
              handoverAt: nowIso,
              handoverBy: currentUser?.displayName ?? 'DSP',
              handoverPerson: protocolPerson.trim(),
              handoverKm: km,
              handoverFuel: protocolFuel,
              handoverAccessories: protocolAccessories,
              handoverCondition: protocolCondition,
              evidences: protocolEvidence ? [...r.evidences, protocolEvidence] : r.evidences,
              version: r.version + 1,
            }
          : r
      ),
      serviceOrders: prev.serviceOrders.map((o) =>
        o.id === selectedRental.orderId ? { ...o, status: 'IN_PROGRESS', updatedAt: nowIso } : o
      ),
      bookings: prev.bookings.map((b) =>
        b.sourceType === 'RENTAL' && b.sourceId === selectedRental.id && b.status === 'HELD'
          ? { ...b, status: 'IN_USE' }
          : b
      ),
    }));
    setProtocolEvidence(null);
    setProtocolError('');
    pushToast({
      type: 'success',
      title: `Đã lập biên bản bàn giao xe (HANDED_OVER)`,
      message: `Số km lúc giao: ${km.toLocaleString('vi-VN')} km`,
    });
  };

  const handleReturnVehicle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRental || !canManage) return;
    const kmReturn = Math.round(Number(protocolKm));
    const kmStart = selectedRental.handoverKm ?? 0;
    if (!Number.isFinite(kmReturn) || kmReturn < kmStart) {
      setProtocolError(
        `Số Odo lúc trả (${kmReturn.toLocaleString(
          'vi-VN'
        )} km) BẮT BUỘC phải lớn hơn hoặc bằng số Odo lúc giao (${kmStart.toLocaleString('vi-VN')} km)!`
      );
      return;
    }
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      rentals: prev.rentals.map((r) =>
        r.id === selectedRental.id
          ? {
              ...r,
              status: 'RETURNED',
              returnAt: nowIso,
              returnBy: currentUser?.displayName ?? 'DSP',
              returnPerson: protocolPerson.trim() || r.handoverPerson,
              returnKm: kmReturn,
              returnFuel: protocolFuel,
              returnAccessories: protocolAccessories,
              returnCondition: protocolCondition,
              evidences: protocolEvidence ? [...r.evidences, protocolEvidence] : r.evidences,
              version: r.version + 1,
            }
          : r
      ),
      vehicles: prev.vehicles.map((v) =>
        v.id === selectedRental.vehicleId ? { ...v, currentKm: kmReturn } : v
      ),
      bookings: prev.bookings.map((b) =>
        b.sourceType === 'RENTAL' && b.sourceId === selectedRental.id && b.status !== 'RELEASED'
          ? { ...b, status: 'RELEASED', releasedAt: nowIso }
          : b
      ),
    }));
    setProtocolEvidence(null);
    setProtocolError('');
    pushToast({
      type: 'success',
      title: `Đã nhận lại phương tiện (RETURNED)`,
      message: `Quãng đường khai thác: ${(kmReturn - kmStart).toLocaleString('vi-VN')} km`,
    });
  };

  const handleCompleteRental = () => {
    if (!selectedRental || !canManage) return;
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      rentals: prev.rentals.map((r) =>
        r.id === selectedRental.id
          ? { ...r, status: 'COMPLETED', completedAt: nowIso, version: r.version + 1 }
          : r
      ),
      serviceOrders: prev.serviceOrders.map((o) =>
        o.id === selectedRental.orderId
          ? { ...o, status: 'COMPLETED', completedAt: nowIso, updatedAt: nowIso }
          : o
      ),
    }));
    pushToast({ type: 'success', title: `Đã hoàn tất hồ sơ thuê xe ${selectedRental.code}` });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Thuê Xe Không Tài Xế (RNT-01..05 • Self-Drive Rentals)
          </h1>
          <p className="text-xs text-slate-600">
            Giữ lịch xe, lập biên bản bàn giao Odo - nhiên liệu - phụ kiện, đối soát `km trả &ge; km giao` và phát hiện cờ trả muộn.
          </p>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | RentalStatus)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
        >
          <option value="ALL">Mọi trạng thái hồ sơ thuê ({db.rentals.length})</option>
          <option value="UNASSIGNED">UNASSIGNED — Chưa giữ xe</option>
          <option value="RESERVED">RESERVED — Đã giữ xe</option>
          <option value="HANDED_OVER">HANDED_OVER — Đang giao khách</option>
          <option value="RETURNED">RETURNED — Đã trả xe</option>
          <option value="COMPLETED">COMPLETED — Hoàn tất</option>
        </select>
      </div>

      {/* Bảng hồ sơ thuê xe */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Mã Thuê / Đơn</th>
                <th className="px-3.5 py-2.5 font-semibold">Khách hàng & Nhu cầu</th>
                <th className="px-3.5 py-2.5 font-semibold">Xe gán & Số Odo</th>
                <th className="px-3.5 py-2.5 font-semibold">Khung thời gian thuê</th>
                <th className="px-3.5 py-2.5 font-semibold">Trạng thái & Cảnh báo</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Biên bản</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rentalPagination.pagedItems.map((r) => {
                const cust = db.customers.find((c) => c.id === r.customerId);
                const vehicle = db.vehicles.find((v) => v.id === r.vehicleId);
                const isLateNow =
                  r.status === 'HANDED_OVER' && new Date(r.periodEnd).getTime() < nowMs;
                const returnedLate =
                  r.returnAt &&
                  new Date(r.returnAt).getTime() > new Date(r.periodEnd).getTime();

                return (
                  <tr key={r.id} className="h-[56px] hover:bg-slate-50/80">
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      <p className="font-mono-num font-bold text-slate-900 leading-tight">{r.code}</p>
                      <p className="font-mono-num text-[11px] text-blue-700 leading-tight mt-0.5">{r.orderCode}</p>
                    </td>
                    <td className="px-3.5 py-2 max-w-[240px] align-middle">
                      <p className="font-semibold text-slate-900 truncate leading-tight">{cust?.name ?? '—'}</p>
                      <p className="text-[11px] text-slate-500 truncate leading-tight mt-0.5">
                        {r.requestedVehicleType} ({r.requestedCapacityKg.toLocaleString('vi-VN')} kg)
                      </p>
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      {vehicle ? (
                        <>
                          <p className="font-mono-num font-bold text-slate-900 leading-tight">{vehicle.plate}</p>
                          {r.handoverKm !== null && (
                            <p className="font-mono-num text-[11px] text-slate-500 leading-tight mt-0.5">
                              Odo: {r.handoverKm.toLocaleString('vi-VN')}
                              {r.returnKm !== null ? ` → ${r.returnKm.toLocaleString('vi-VN')} km` : ' km'}
                            </p>
                          )}
                        </>
                      ) : (
                        <AlertChip
                          icon={AlertTriangle}
                          label="Chưa giữ xe"
                          tone="warning"
                          tooltip="Hồ sơ thuê xe chưa được gán giữ chỗ phương tiện"
                        />
                      )}
                    </td>
                    <td className="px-3.5 py-2 font-mono-num text-[11px] text-slate-600 whitespace-nowrap align-middle">
                      <p className="leading-tight">Nhận: {formatDateTimeVN(r.periodStart)}</p>
                      <p className="leading-tight mt-0.5">Trả: {formatDateTimeVN(r.periodEnd)}</p>
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={r.status} />
                        {isLateNow && (
                          <AlertChip
                            icon={Clock}
                            label="Trễ"
                            tone="danger"
                            tooltip={`Quá hạn trả xe so với hợp đồng ${formatDateTimeVN(r.periodEnd)}`}
                          />
                        )}
                        {!isLateNow && returnedLate && (
                          <AlertChip
                            icon={Clock}
                            label="Trả muộn"
                            tone="warning"
                            tooltip={`Khách hoàn trả xe muộn lúc ${formatDateTimeVN(r.returnAt!)} (Hạn HĐ: ${formatDateTimeVN(r.periodEnd)})`}
                          />
                        )}
                        {r.evidences.length > 0 && (
                          <AlertChip
                            icon={Paperclip}
                            label={r.evidences.length}
                            tone="info"
                            tooltip={`Đã lưu ${r.evidences.length} tệp biên bản bàn giao / trả xe`}
                          />
                        )}
                      </div>
                    </td>
                    <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                      <button
                        type="button"
                        onClick={() => openRentalModal(r)}
                        className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Mở Biên bản
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <PaginationBar
          currentPage={rentalPagination.currentPage}
          totalPages={rentalPagination.totalPages}
          totalItems={rentalPagination.totalItems}
          startIndex={rentalPagination.startIndex}
          endIndex={rentalPagination.endIndex}
          onPageChange={rentalPagination.setPage}
          unitLabel="hồ sơ thuê xe"
        />
      </div>

      {/* Modal Chi tiết Hồ sơ Thuê xe & Biên bản Giao - Trả */}
      <Modal
        open={Boolean(selectedRental)}
        onClose={() => setSelectedRentalId(null)}
        title={`Biên bản Thuê xe Tự lái — ${selectedRental?.code}`}
        subtitle={
          selectedRental
            ? `Đơn ${selectedRental.orderCode} • Khung thuê: ${formatDateTimeVN(
                selectedRental.periodStart
              )} → ${formatDateTimeVN(selectedRental.periodEnd)}`
            : ''
        }
        size="xl"
      >
        {selectedRental && (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-indigo-600" />
                <span className="font-semibold text-slate-800">
                  Yêu cầu: {selectedRental.requestedVehicleType} ({selectedRental.requestedCapacityKg} kg)
                </span>
                <StatusBadge status={selectedRental.status} showCode />
              </div>

              {canManage && selectedRental.status === 'RESERVED' && (
                <button
                  type="button"
                  onClick={() => setReleaseTarget(selectedRental)}
                  className="cursor-pointer rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                >
                  Bỏ giữ xe (Release Hold)
                </button>
              )}
            </div>

            {/* 1. Tra cứu & Giữ xe / Đổi xe trước bàn giao */}
            {canManage && ['UNASSIGNED', 'RESERVED'].includes(selectedRental.status) && (
              <form
                onSubmit={handleReserveVehicle}
                className="rounded-xl border border-slate-200 p-4 space-y-3"
              >
                <h4 className="font-bold text-slate-900">
                  1. Chọn xe trống & Giữ lịch độc quyền (RESERVED)
                </h4>
                {reserveError && (
                  <p className="rounded bg-rose-50 border border-rose-200 p-2 text-rose-700 font-medium">
                    {reserveError}
                  </p>
                )}
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <select
                    value={reserveVehicleId}
                    onChange={(e) => setReserveVehicleId(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2"
                  >
                    <option value="">-- Chọn phương tiện ACTIVE phù hợp --</option>
                    {db.vehicles
                      .filter((v) => v.status === 'ACTIVE')
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.plate} — {v.type} ({v.capacityKg.toLocaleString('vi-VN')} kg • Odo{' '}
                          {v.currentKm.toLocaleString('vi-VN')} km)
                        </option>
                      ))}
                  </select>
                  <button
                    type="submit"
                    className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700"
                  >
                    {selectedRental.status === 'RESERVED' ? 'Đổi xe giữ chỗ' : 'Giữ xe (RESERVED)'}
                  </button>
                </div>
              </form>
            )}

            {/* 2. Lập biên bản Bàn giao xe (HANDED_OVER) */}
            {canManage && selectedRental.status === 'RESERVED' && (
              <form
                onSubmit={handleHandover}
                className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3"
              >
                <h4 className="font-bold text-slate-900">
                  2. Lập Biên bản Bàn giao Xe cho Khách (HANDED_OVER)
                </h4>
                {protocolError && (
                  <p className="rounded bg-rose-50 border border-rose-200 p-2 text-rose-700 font-medium">
                    {protocolError}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700">Người nhận xe *</label>
                    <input
                      type="text"
                      value={protocolPerson}
                      onChange={(e) => setProtocolPerson(e.target.value)}
                      placeholder="Họ tên & CCCD người nhận..."
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700">Số Odo lúc giao (km) *</label>
                    <input
                      type="number"
                      value={protocolKm}
                      onChange={(e) => setProtocolKm(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700">Mức nhiên liệu giao</label>
                    <input
                      type="text"
                      value={protocolFuel}
                      onChange={(e) => setProtocolFuel(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700">Phụ kiện bàn giao kèm theo</label>
                  <input
                    type="text"
                    value={protocolAccessories}
                    onChange={(e) => setProtocolAccessories(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700">Tình trạng kỹ thuật & thân vỏ</label>
                  <input
                    type="text"
                    value={protocolCondition}
                    onChange={(e) => setProtocolCondition(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <FileEvidencePicker
                  label="Đính kèm Biên bản bàn giao / Ảnh đồng hồ Odo"
                  uploadedBy={currentUser?.displayName ?? 'DSP'}
                  entityType="RENTAL"
                  entityId={selectedRental.id}
                  phase="HANDOVER"
                  value={protocolEvidence}
                  onChange={setProtocolEvidence}
                />
                <button
                  type="submit"
                  className="w-full cursor-pointer rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700"
                >
                  Xác nhận Bàn giao Xe (HANDED_OVER)
                </button>
              </form>
            )}

            {/* Hiển thị thông tin đã bàn giao */}
            {selectedRental.handoverAt && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 p-4">
                <div className="space-y-1">
                  <p className="font-bold text-slate-900">Thông số Lúc Bàn giao (HANDOVER)</p>
                  <p className="text-slate-600">
                    Thời điểm: <span className="font-mono-num">{formatDateTimeVN(selectedRental.handoverAt)}</span>
                  </p>
                  <p className="text-slate-600">Người nhận: {selectedRental.handoverPerson}</p>
                  <p className="text-slate-800 font-semibold">
                    <Gauge className="inline h-3.5 w-3.5 mr-1 text-blue-600" />
                    Odo giao:{' '}
                    <span className="font-mono-num">
                      {selectedRental.handoverKm?.toLocaleString('vi-VN')} km
                    </span>{' '}
                    • Nhiên liệu: {selectedRental.handoverFuel}
                  </p>
                  <p className="text-slate-600">Phụ kiện: {selectedRental.handoverAccessories}</p>
                </div>

                {selectedRental.returnAt && (
                  <div className="space-y-1 border-t sm:border-t-0 sm:border-l border-slate-200 pt-3 sm:pt-0 sm:pl-4">
                    <p className="font-bold text-slate-900">Thông số Lúc Nhận lại (RETURN)</p>
                    <p className="text-slate-600">
                      Thời điểm: <span className="font-mono-num">{formatDateTimeVN(selectedRental.returnAt)}</span>
                    </p>
                    <p className="text-slate-800 font-semibold">
                      Odo trả:{' '}
                      <span className="font-mono-num">
                        {selectedRental.returnKm?.toLocaleString('vi-VN')} km
                      </span>{' '}
                      (Đã chạy:{' '}
                      <strong className="font-mono-num text-blue-700">
                        {((selectedRental.returnKm ?? 0) - (selectedRental.handoverKm ?? 0)).toLocaleString(
                          'vi-VN'
                        )}{' '}
                        km
                      </strong>
                      )
                    </p>
                    <p className="text-slate-600">Tình trạng trả: {selectedRental.returnCondition}</p>
                  </div>
                )}
              </div>
            )}

            {/* 3. Ghi nhận Trả xe (RETURNED) — kiểm tra km trả >= km giao */}
            {canManage && selectedRental.status === 'HANDED_OVER' && (
              <form
                onSubmit={handleReturnVehicle}
                className="rounded-xl border border-purple-200 bg-purple-50/40 p-4 space-y-3"
              >
                <h4 className="font-bold text-slate-900">
                  3. Ghi nhận Khách Trả xe (RETURNED — Kiểm tra km trả &ge;{' '}
                  {selectedRental.handoverKm?.toLocaleString('vi-VN')} km)
                </h4>
                {protocolError && (
                  <p className="rounded bg-rose-50 border border-rose-200 p-2 text-rose-700 font-medium">
                    {protocolError}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700">Người bàn giao trả</label>
                    <input
                      type="text"
                      value={protocolPerson}
                      onChange={(e) => setProtocolPerson(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700">
                      Số Odo lúc trả (&ge; {selectedRental.handoverKm}) *
                    </label>
                    <input
                      type="number"
                      value={protocolKm}
                      onChange={(e) => setProtocolKm(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700">Nhiên liệu lúc trả</label>
                    <input
                      type="text"
                      value={protocolFuel}
                      onChange={(e) => setProtocolFuel(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700">
                    Đánh giá tình trạng xe & phụ kiện khi nhận lại
                  </label>
                  <input
                    type="text"
                    value={protocolCondition}
                    onChange={(e) => setProtocolCondition(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <FileEvidencePicker
                  label="Đính kèm Biên bản nhận lại xe"
                  uploadedBy={currentUser?.displayName ?? 'DSP'}
                  entityType="RENTAL"
                  entityId={selectedRental.id}
                  phase="RETURN"
                  value={protocolEvidence}
                  onChange={setProtocolEvidence}
                />
                <button
                  type="submit"
                  className="w-full cursor-pointer rounded-lg bg-purple-600 px-4 py-2 font-semibold text-white hover:bg-purple-700"
                >
                  Xác nhận Nhận lại xe (RETURNED)
                </button>
              </form>
            )}

            {/* 4. Hoàn tất hồ sơ */}
            {canManage && selectedRental.status === 'RETURNED' && (
              <button
                type="button"
                onClick={handleCompleteRental}
                className="w-full cursor-pointer inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 font-semibold text-white hover:bg-emerald-700"
              >
                <CheckCircle2 className="h-4 w-4" />
                Hoàn tất Hồ sơ Thuê xe (COMPLETED)
              </button>
            )}
          </div>
        )}
      </Modal>

      <ReasonConfirmModal
        open={Boolean(releaseTarget)}
        onClose={() => setReleaseTarget(null)}
        onConfirm={handleReleaseHold}
        title="Bỏ Giữ lịch Phương tiện trước Bàn giao"
        entityLabel={releaseTarget?.code}
        consequenceWarning="Lịch giữ chỗ (HELD) của phương tiện sẽ được giải phóng để dùng cho đơn khác; hồ sơ thuê xe quay lại trạng thái UNASSIGNED."
        confirmLabel="Xác nhận bỏ giữ xe"
        tone="warning"
      />
    </div>
  );
};
