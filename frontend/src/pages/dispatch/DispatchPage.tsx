// ============================================================================
// TRN-02..05: LỊCH NGUỒN LỰC & ĐIỀU PHỐI CHUYẾN VẬN TẢI (TRANSPORT TRIPS)
// - Lọc lịch theo ngày/khoảng ngày, đối chiếu chung cả Vận tải & Thuê xe
// - Kiểm tra tải trọng (capacity >= weightKg) & kiểm tra trùng lịch [start, end)
// - Phân công / Đổi xe & tài xế trước mốc PICKED_UP
// - Cập nhật tuần tự PICKED_UP -> IN_TRANSIT -> DELIVERED -> COMPLETED kèm bằng chứng
// - Ghi nhận & xử lý Sự cố (OPEN / RESOLVED) & Cờ quá hạn vận hành
// ============================================================================

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Eye,
  Paperclip,
  Truck,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type { EvidenceFile, TransportTrip, TripStatus } from '../../types/domain';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { AlertChip, HoverTooltip } from '../../components/ui/AlertChip';
import { Modal } from '../../components/ui/Modal';
import { PaginationBar, usePagination } from '../../components/ui/PaginationBar';
import { FileEvidencePicker } from '../../components/ui/FileEvidencePicker';
import { findScheduleConflicts } from '../../mocks/mockApi';
import {
  formatDateTimeVN,
  fromDatetimeLocalVN,
  intervalsOverlap,
  toDatetimeLocalVN,
} from '../../utils/format';
import { hasPermission } from '../../utils/rbac';
import { relDate } from '../../mocks/seedData';

export const DispatchPage: React.FC = () => {
  const { db, setDb, activeRoles, currentUser, pushToast, appendAudit } = useAppStore();
  const canManage = hasPermission(activeRoles, 'trip.manage');

  const [viewMode, setViewMode] = useState<'TRIPS' | 'SCHEDULE'>('TRIPS');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TripStatus>('ALL');
  const [fromDate, setFromDate] = useState(() => relDate(-7));
  const [toDate, setToDate] = useState(() => relDate(7));

  const [selectedTripId, setSelectedTripId] = useState<number | null>(null);

  // State phân công xe/tài xế
  const [assignVehicleId, setAssignVehicleId] = useState<string>('');
  const [assignDriverId, setAssignDriverId] = useState<string>('');
  const [assignStartLocal, setAssignStartLocal] = useState('');
  const [assignEndLocal, setAssignEndLocal] = useState('');
  const [assignReason, setAssignReason] = useState('');
  const [assignError, setAssignError] = useState('');

  // State cập nhật mốc tiến độ
  const [milestoneSender, setMilestoneSender] = useState('');
  const [milestoneReceiver, setMilestoneReceiver] = useState('');
  const [milestoneCondition, setMilestoneCondition] = useState('Nguyên đai nguyên kiện, đủ số lượng');
  const [milestoneActualKg, setMilestoneActualKg] = useState('');
  const [milestoneEvidence, setMilestoneEvidence] = useState<EvidenceFile | null>(null);

  // State sự cố
  const [incType, setIncType] = useState('Ùn tắc giao thông / Sự cố đường bộ');
  const [incDesc, setIncDesc] = useState('');
  const [incEta, setIncEta] = useState('Xử lý trong 2 giờ');

  const nowMs = Date.now();

  const filteredTrips = useMemo(() => {
    const startMs = fromDate ? new Date(`${fromDate}T00:00:00+07:00`).getTime() : 0;
    const endMs = toDate ? new Date(`${toDate}T23:59:59+07:00`).getTime() : Number.MAX_SAFE_INTEGER;
    return db.trips.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      const pMs = new Date(t.plannedStart).getTime();
      return pMs >= startMs && pMs <= endMs;
    });
  }, [db.trips, statusFilter, fromDate, toDate]);

  const scheduleBookings = useMemo(() => {
    const rangeStart = fromDate ? `${fromDate}T00:00:00+07:00` : '2020-01-01T00:00:00Z';
    const rangeEnd = toDate ? `${toDate}T23:59:59+07:00` : '2030-12-31T23:59:59Z';
    return db.bookings.filter((b) =>
      intervalsOverlap(b.startAt, b.endAt, rangeStart, rangeEnd)
    );
  }, [db.bookings, fromDate, toDate]);

  const tripPagination = usePagination(filteredTrips, 6);
  const scheduleVehiclePagination = usePagination(db.vehicles, 6);

  const selectedTrip = useMemo(
    () => db.trips.find((t) => t.id === selectedTripId) ?? null,
    [db.trips, selectedTripId]
  );

  const openTripModal = (t: TransportTrip) => {
    setSelectedTripId(t.id);
    setAssignVehicleId(t.vehicleId ? String(t.vehicleId) : '');
    setAssignDriverId(t.driverId ? String(t.driverId) : '');
    setAssignStartLocal(toDatetimeLocalVN(t.plannedStart));
    setAssignEndLocal(toDatetimeLocalVN(t.plannedEnd));
    setAssignReason('');
    setAssignError('');
    setMilestoneSender(t.senderName ?? '');
    setMilestoneReceiver(t.receiverName ?? '');
    setMilestoneActualKg(String(t.actualWeightKg ?? t.weightKg));
    setMilestoneEvidence(null);
  };

  const handleAssignOrReassign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTrip || !canManage) return;
    if (!['UNASSIGNED', 'ASSIGNED'].includes(selectedTrip.status)) {
      setAssignError('Chỉ được gán hoặc đổi xe/tài xế trước khi chuyến chuyển sang PICKED_UP.');
      return;
    }

    const vId = Number(assignVehicleId);
    const dId = Number(assignDriverId);
    const vehicle = db.vehicles.find((v) => v.id === vId);
    const driver = db.drivers.find((d) => d.id === dId);

    if (!vehicle || vehicle.status !== 'ACTIVE') {
      setAssignError('Vui lòng chọn phương tiện đang ở trạng thái ACTIVE.');
      return;
    }
    if (!driver || driver.status !== 'ACTIVE') {
      setAssignError('Vui lòng chọn tài xế đang ở trạng thái ACTIVE.');
      return;
    }
    if (vehicle.capacityKg < selectedTrip.weightKg) {
      setAssignError(
        `Vi phạm tải trọng: Xe ${vehicle.plate} (${vehicle.capacityKg.toLocaleString(
          'vi-VN'
        )} kg) nhỏ hơn khối lượng hàng (${selectedTrip.weightKg.toLocaleString('vi-VN')} kg).`
      );
      return;
    }

    const startIso = fromDatetimeLocalVN(assignStartLocal);
    const endIso = fromDatetimeLocalVN(assignEndLocal);
    if (!startIso || !endIso || new Date(endIso).getTime() <= new Date(startIso).getTime()) {
      setAssignError('Khung thời gian dự kiến kết thúc phải lớn hơn thời gian bắt đầu.');
      return;
    }

    if (selectedTrip.status === 'ASSIGNED' && assignReason.trim().length < 5) {
      setAssignError('Đổi xe/tài xế hoặc dời lịch bắt buộc nhập lý do điều chỉnh.');
      return;
    }

    // Kiểm tra trùng lịch với cả Vận tải lẫn Thuê xe
    const conflicts = findScheduleConflicts(db.bookings, {
      vehicleId: vId,
      driverId: dId,
      startAt: startIso,
      endAt: endIso,
      ignoreSource: { sourceType: 'TRANSPORT', sourceId: selectedTrip.id },
    });

    if (conflicts.length > 0) {
      const detail = conflicts
        .map(
          (c) =>
            `${c.sourceCode} (${c.sourceType}: ${formatDateTimeVN(c.startAt)} → ${formatDateTimeVN(
              c.endAt
            )})`
        )
        .join('; ');
      setAssignError(`Xung đột trùng lịch nguồn lực với: ${detail}`);
      return;
    }

    const nowIso = new Date().toISOString();
    setDb((prev) => {
      const otherBookings = prev.bookings.map((b) =>
        b.sourceType === 'TRANSPORT' && b.sourceId === selectedTrip.id && b.status !== 'RELEASED'
          ? { ...b, status: 'RELEASED' as const, releasedAt: nowIso, releaseReason: assignReason || 'Cập nhật phân công' }
          : b
      );

      return {
        ...prev,
        bookings: [
          ...otherBookings,
          {
            id: prev.bookings.length + 1,
            vehicleId: vId,
            driverId: dId,
            startAt: startIso,
            endAt: endIso,
            sourceType: 'TRANSPORT',
            sourceId: selectedTrip.id,
            sourceCode: selectedTrip.code,
            status: 'HELD',
            createdAt: nowIso,
          },
        ],
        trips: prev.trips.map((t) =>
          t.id === selectedTrip.id
            ? {
                ...t,
                vehicleId: vId,
                driverId: dId,
                plannedStart: startIso,
                plannedEnd: endIso,
                status: 'ASSIGNED',
                version: t.version + 1,
              }
            : t
        ),
      };
    });

    appendAudit({
      entityType: 'TRANSPORT_TRIP',
      entityId: selectedTrip.code,
      action: selectedTrip.status === 'ASSIGNED' ? 'TRIP_REASSIGNED' : 'TRIP_ASSIGNED',
      beforeSnapshot: { vehicleId: selectedTrip.vehicleId, driverId: selectedTrip.driverId },
      afterSnapshot: { vehicle: vehicle.plate, driver: driver.name },
      reason: assignReason.trim() || 'Phân công nguồn lực vận tải',
    });

    setAssignError('');
    pushToast({
      type: 'success',
      title: `Đã gán xe ${vehicle.plate} & tài xế ${driver.name}`,
      message: `Chuyến ${selectedTrip.code} chuyển sang ASSIGNED.`,
    });
  };

  const advanceTripMilestone = (nextStatus: 'PICKED_UP' | 'IN_TRANSIT' | 'DELIVERED' | 'COMPLETED') => {
    if (!selectedTrip || !canManage) return;
    if (nextStatus === 'DELIVERED' && selectedTrip.evidences.length === 0 && !milestoneEvidence) {
      pushToast({
        type: 'error',
        title: 'Cần đính kèm biên bản giao hàng (POD)',
        message: 'Vui lòng tải lên tệp chứng từ PDF/JPG/PNG (<= 5MB) trước khi xác nhận DELIVERED.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      trips: prev.trips.map((t) => {
        if (t.id !== selectedTrip.id) return t;
        const nextEvidences = milestoneEvidence
          ? [...t.evidences, milestoneEvidence]
          : t.evidences;
        return {
          ...t,
          status: nextStatus,
          senderName: nextStatus === 'PICKED_UP' ? milestoneSender || 'Đại diện kho gửi' : t.senderName,
          receiverName:
            nextStatus === 'DELIVERED' ? milestoneReceiver || 'Đại diện kho nhận' : t.receiverName,
          cargoCondition: milestoneCondition,
          actualWeightKg: Number(milestoneActualKg) || t.weightKg,
          pickedUpAt: nextStatus === 'PICKED_UP' ? nowIso : t.pickedUpAt,
          inTransitAt: nextStatus === 'IN_TRANSIT' ? nowIso : t.inTransitAt,
          deliveredAt: nextStatus === 'DELIVERED' ? nowIso : t.deliveredAt,
          completedAt: nextStatus === 'COMPLETED' ? nowIso : t.completedAt,
          releasedAt: nextStatus === 'COMPLETED' ? nowIso : t.releasedAt,
          evidences: nextEvidences,
          version: t.version + 1,
        };
      }),
      serviceOrders: prev.serviceOrders.map((o) => {
        if (o.id !== selectedTrip.orderId) return o;
        if (nextStatus === 'PICKED_UP') return { ...o, status: 'IN_PROGRESS', updatedAt: nowIso };
        if (nextStatus === 'COMPLETED') {
          return { ...o, status: 'COMPLETED', completedAt: nowIso, updatedAt: nowIso };
        }
        return o;
      }),
      bookings: prev.bookings.map((b) => {
        if (b.sourceType !== 'TRANSPORT' || b.sourceId !== selectedTrip.id || b.status === 'RELEASED') {
          return b;
        }
        if (nextStatus === 'PICKED_UP') return { ...b, status: 'IN_USE' };
        if (nextStatus === 'COMPLETED') return { ...b, status: 'RELEASED', releasedAt: nowIso };
        return b;
      }),
    }));

    setMilestoneEvidence(null);
    pushToast({
      type: 'success',
      title: `Cập nhật mốc ${selectedTrip.code} → ${nextStatus}`,
    });
  };

  const handleLogIncident = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTrip || !canManage || incDesc.trim().length < 5) return;
    const nowIso = new Date().toISOString();
    setDb((prev) => ({
      ...prev,
      trips: prev.trips.map((t) =>
        t.id === selectedTrip.id
          ? {
              ...t,
              incidents: [
                {
                  id: Date.now(),
                  tripId: t.id,
                  type: incType,
                  occurredAt: nowIso,
                  description: incDesc.trim(),
                  handler: currentUser?.displayName ?? 'DSP',
                  etaFix: incEta,
                  status: 'OPEN',
                  resolution: null,
                  createdBy: currentUser?.displayName ?? 'DSP',
                  createdAt: nowIso,
                },
                ...t.incidents,
              ],
            }
          : t
      ),
    }));
    setIncDesc('');
    pushToast({ type: 'warning', title: 'Đã ghi nhận sự cố hành trình (OPEN)' });
  };

  const resolveIncident = (incId: number) => {
    if (!selectedTrip || !canManage) return;
    setDb((prev) => ({
      ...prev,
      trips: prev.trips.map((t) =>
        t.id === selectedTrip.id
          ? {
              ...t,
              incidents: t.incidents.map((inc) =>
                inc.id === incId
                  ? {
                      ...inc,
                      status: 'RESOLVED',
                      resolution: 'Đã thông tuyến và tiếp tục hành trình an toàn.',
                    }
                  : inc
              ),
            }
          : t
      ),
    }));
    pushToast({ type: 'success', title: 'Đã đánh dấu khắc phục xong sự cố (RESOLVED)' });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Lịch Nguồn lực & Điều phối Chuyến Vận tải (TRN-02..05)
          </h1>
          <p className="text-xs text-slate-600">
            Kiểm soát tải trọng xe, chống trùng lịch xuyên suốt Vận tải & Thuê xe, cập nhật mốc POD và xử lý sự cố đường bộ.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setViewMode('TRIPS')}
            className={`cursor-pointer inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
              viewMode === 'TRIPS' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Truck className="h-3.5 w-3.5" />
            Danh sách Điều phối Chuyến
          </button>
          <button
            type="button"
            onClick={() => setViewMode('SCHEDULE')}
            className={`cursor-pointer inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
              viewMode === 'SCHEDULE' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <CalendarClock className="h-3.5 w-3.5" />
            Lịch Nguồn lực Tổng hợp
          </button>
        </div>
      </div>

      {/* Bộ lọc khoảng ngày & trạng thái */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-slate-600">Từ ngày:</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-num"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-slate-600">Đến ngày:</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-num"
          />
        </div>
        {viewMode === 'TRIPS' && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | TripStatus)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium"
          >
            <option value="ALL">Mọi trạng thái chuyến</option>
            <option value="UNASSIGNED">UNASSIGNED — Chưa phân xe</option>
            <option value="ASSIGNED">ASSIGNED — Đã phân công</option>
            <option value="PICKED_UP">PICKED_UP — Đã nhận hàng</option>
            <option value="IN_TRANSIT">IN_TRANSIT — Đang vận chuyển</option>
            <option value="DELIVERED">DELIVERED — Đã giao hàng</option>
            <option value="COMPLETED">COMPLETED — Hoàn tất</option>
          </select>
        )}
      </div>

      {viewMode === 'TRIPS' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5 font-semibold">Mã Chuyến / Đơn</th>
                  <th className="px-3.5 py-2.5 font-semibold">Lộ trình & Hàng hóa</th>
                  <th className="px-3.5 py-2.5 font-semibold">Xe & Tài xế</th>
                  <th className="px-3.5 py-2.5 font-semibold">Kế hoạch (ICT)</th>
                  <th className="px-3.5 py-2.5 font-semibold">Trạng thái & Cảnh báo</th>
                  <th className="px-3.5 py-2.5 font-semibold text-right">Điều hành</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tripPagination.pagedItems.map((t) => {
                  const vehicle = db.vehicles.find((v) => v.id === t.vehicleId);
                  const driver = db.drivers.find((d) => d.id === t.driverId);
                  const isOverdue =
                    !['DELIVERED', 'COMPLETED', 'CANCELLED'].includes(t.status) &&
                    new Date(t.plannedEnd).getTime() < nowMs;
                  const openInc = t.incidents.filter((i) => i.status === 'OPEN').length;

                  return (
                    <tr key={t.id} className="h-[56px] hover:bg-slate-50/80">
                      <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                        <p className="font-mono-num font-bold text-slate-900 leading-tight">{t.code}</p>
                        <p className="font-mono-num text-[11px] text-blue-700 leading-tight mt-0.5">{t.orderCode}</p>
                      </td>
                      <td className="px-3.5 py-2 max-w-[260px] align-middle">
                        <HoverTooltip
                          content={`${t.pickupAddress} → ${t.deliveryAddress} (${t.cargoDesc} • ${t.weightKg.toLocaleString('vi-VN')} kg)`}
                          className="block"
                        >
                          <p className="font-semibold text-slate-900 truncate leading-tight">
                            {t.pickupAddress} → {t.deliveryAddress}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate leading-tight mt-0.5">
                            {t.cargoDesc} •{' '}
                            <strong className="font-mono-num text-slate-700">
                              {t.weightKg.toLocaleString('vi-VN')} kg
                            </strong>
                          </p>
                        </HoverTooltip>
                      </td>
                      <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                        {vehicle ? (
                          <>
                            <p className="font-mono-num font-bold text-slate-900 leading-tight">{vehicle.plate}</p>
                            <p className="text-[11px] text-slate-600 leading-tight mt-0.5">{driver?.name ?? '—'}</p>
                          </>
                        ) : (
                          <AlertChip
                            icon={AlertTriangle}
                            label="Chưa gán"
                            tone="warning"
                            tooltip="Chuyến chưa được phân công phương tiện và tài xế"
                          />
                        )}
                      </td>
                      <td className="px-3.5 py-2 font-mono-num text-[11px] text-slate-600 whitespace-nowrap align-middle">
                        <p className="leading-tight">Đi: {formatDateTimeVN(t.plannedStart)}</p>
                        <p className="leading-tight mt-0.5">Đến: {formatDateTimeVN(t.plannedEnd)}</p>
                      </td>
                      <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={t.status} />
                          {isOverdue && (
                            <AlertChip
                              icon={Clock}
                              label="Trễ"
                              tone="danger"
                              tooltip={`Quá hạn vận hành so với kế hoạch ${formatDateTimeVN(t.plannedEnd)}`}
                            />
                          )}
                          {openInc > 0 && (
                            <AlertChip
                              icon={AlertTriangle}
                              label={openInc}
                              tone="warning"
                              tooltip={`${openInc} sự cố OPEN đang chờ xử lý`}
                            />
                          )}
                          {t.evidences.length > 0 && (
                            <AlertChip
                              icon={Paperclip}
                              label={t.evidences.length}
                              tone="info"
                              tooltip={`Đã đính kèm ${t.evidences.length} biên bản / chứng từ POD`}
                            />
                          )}
                        </div>
                      </td>
                      <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                        <button
                          type="button"
                          onClick={() => openTripModal(t)}
                          className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Điều phối / Tiến độ
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            currentPage={tripPagination.currentPage}
            totalPages={tripPagination.totalPages}
            totalItems={tripPagination.totalItems}
            startIndex={tripPagination.startIndex}
            endIndex={tripPagination.endIndex}
            onPageChange={tripPagination.setPage}
            unitLabel="chuyến vận tải"
          />
        </div>
      ) : (
        /* Chế độ xem Ma trận Lịch Nguồn lực chung cho cả Vận tải & Thuê xe */
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5 font-semibold">Phương tiện</th>
                  <th className="px-3.5 py-2.5 font-semibold">Chủng loại & Tải trọng</th>
                  <th className="px-3.5 py-2.5 font-semibold">Trạng thái & Cảnh báo</th>
                  <th className="px-3.5 py-2.5 font-semibold">Lịch đặt trong kỳ lọc (Rê chuột xem khung giờ)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {scheduleVehiclePagination.pagedItems.map((v) => {
                  const vBookings = scheduleBookings.filter((b) => b.vehicleId === v.id);
                  const heldWhileInactive =
                    v.status !== 'ACTIVE'
                      ? vBookings.filter((b) => b.status === 'HELD').length
                      : 0;
                  const visibleBookings = vBookings.slice(0, 2);
                  const hiddenBookings = vBookings.slice(2);

                  return (
                    <tr key={v.id} className="h-[56px] hover:bg-slate-50/80">
                      <td className="px-3.5 py-2 font-mono-num font-bold text-slate-900 whitespace-nowrap align-middle">
                        {v.plate}
                      </td>
                      <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                        <p className="font-semibold text-slate-900 leading-tight">{v.type}</p>
                        <p className="text-[11px] text-slate-500 font-mono-num leading-tight mt-0.5">
                          Tải trọng: {v.capacityKg.toLocaleString('vi-VN')} kg
                        </p>
                      </td>
                      <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={v.status} />
                          {heldWhileInactive > 0 && (
                            <AlertChip
                              icon={AlertTriangle}
                              label={heldWhileInactive}
                              tone="warning"
                              tooltip={`Xe đang ${v.status} nhưng có ${heldWhileInactive} lịch giữ chỗ (HELD) cần điều phối lại`}
                            />
                          )}
                        </div>
                      </td>
                      <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                        {vBookings.length > 0 ? (
                          <div className="flex items-center gap-1.5">
                            {visibleBookings.map((b) => (
                              <HoverTooltip
                                key={b.id}
                                content={`${b.sourceCode} (${b.sourceType} • ${b.status}): ${formatDateTimeVN(
                                  b.startAt
                                )} → ${formatDateTimeVN(b.endAt)}`}
                              >
                                <span
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono-num text-[11px] font-semibold cursor-help ${
                                    b.status === 'IN_USE'
                                      ? 'border-blue-200 bg-blue-50 text-blue-800'
                                      : b.status === 'HELD'
                                      ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                                      : 'border-slate-200 bg-slate-50 text-slate-500'
                                  }`}
                                >
                                  <span>{b.sourceCode}</span>
                                  <span className="text-[10px] opacity-75">• {b.status}</span>
                                </span>
                              </HoverTooltip>
                            ))}
                            {hiddenBookings.length > 0 && (
                              <AlertChip
                                icon={CalendarClock}
                                label={`+${hiddenBookings.length}`}
                                tone="info"
                                tooltip={hiddenBookings
                                  .map(
                                    (b) =>
                                      `${b.sourceCode} (${b.status}): ${formatDateTimeVN(
                                        b.startAt
                                      )} → ${formatDateTimeVN(b.endAt)}`
                                  )
                                  .join(' | ')}
                              />
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">
                            Trống lịch trong khoảng ngày lọc
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            currentPage={scheduleVehiclePagination.currentPage}
            totalPages={scheduleVehiclePagination.totalPages}
            totalItems={scheduleVehiclePagination.totalItems}
            startIndex={scheduleVehiclePagination.startIndex}
            endIndex={scheduleVehiclePagination.endIndex}
            onPageChange={scheduleVehiclePagination.setPage}
            unitLabel="xe trên lịch"
          />
        </div>
      )}

      {/* Modal Điều phối & Cập nhật Mốc Chuyến Vận tải */}
      <Modal
        open={Boolean(selectedTrip)}
        onClose={() => setSelectedTripId(null)}
        title={`Điều hành Chuyến Vận tải — ${selectedTrip?.code}`}
        subtitle={
          selectedTrip
            ? `Đơn: ${selectedTrip.orderCode} • Hàng: ${selectedTrip.cargoDesc} (${selectedTrip.weightKg.toLocaleString(
                'vi-VN'
              )} kg)`
            : ''
        }
        size="2xl"
      >
        {selectedTrip && (
          <div className="space-y-5 text-xs">
            {/* Thanh tiến trình 4 mốc trực quan */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {(
                  [
                    { code: 'ASSIGNED', label: '1. Đã phân xe' },
                    { code: 'PICKED_UP', label: '2. Đã nhận hàng' },
                    { code: 'IN_TRANSIT', label: '3. Đang vận chuyển' },
                    { code: 'DELIVERED', label: '4. Đã giao hàng' },
                    { code: 'COMPLETED', label: '5. Hoàn tất chuyến' },
                  ] as const
                ).map((step, i) => {
                  const orderIdx = [
                    'UNASSIGNED',
                    'ASSIGNED',
                    'PICKED_UP',
                    'IN_TRANSIT',
                    'DELIVERED',
                    'COMPLETED',
                  ].indexOf(selectedTrip.status);
                  const done = orderIdx >= i + 1;
                  return (
                    <div key={step.code} className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                          done
                            ? 'bg-emerald-600 text-white'
                            : 'bg-white border border-slate-200 text-slate-500'
                        }`}
                      >
                        {done && <CheckCircle2 className="h-3.5 w-3.5" />}
                        {step.label}
                      </span>
                      {i < 4 && <ArrowRight className="h-3.5 w-3.5 text-slate-300 hidden sm:block" />}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Khối 1: Phân công / Đổi xe & tài xế (chỉ mở trước PICKED_UP) */}
              <div className="lg:col-span-6 space-y-4">
                <form
                  onSubmit={handleAssignOrReassign}
                  className="rounded-xl border border-slate-200 p-4 space-y-3"
                >
                  <h4 className="font-bold text-slate-900">
                    Phân công / Đổi Xe & Tài xế (Trước mốc PICKED_UP)
                  </h4>

                  {assignError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-rose-800 font-medium">
                      {assignError}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700">
                        Chọn Xe (&ge; {selectedTrip.weightKg.toLocaleString('vi-VN')} kg)
                      </label>
                      <select
                        disabled={!canManage || !['UNASSIGNED', 'ASSIGNED'].includes(selectedTrip.status)}
                        value={assignVehicleId}
                        onChange={(e) => setAssignVehicleId(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value="">-- Chọn xe ACTIVE --</option>
                        {db.vehicles
                          .filter((v) => v.status === 'ACTIVE')
                          .map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.plate} ({v.capacityKg.toLocaleString('vi-VN')} kg)
                              {v.capacityKg < selectedTrip.weightKg ? ' [Thiếu tải!]' : ''}
                            </option>
                          ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700">Chọn Tài xế</label>
                      <select
                        disabled={!canManage || !['UNASSIGNED', 'ASSIGNED'].includes(selectedTrip.status)}
                        value={assignDriverId}
                        onChange={(e) => setAssignDriverId(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value="">-- Chọn tài xế ACTIVE --</option>
                        {db.drivers
                          .filter((d) => d.status === 'ACTIVE')
                          .map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name} ({d.code})
                            </option>
                          ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700">Giờ xuất phát</label>
                      <input
                        type="datetime-local"
                        disabled={!canManage || !['UNASSIGNED', 'ASSIGNED'].includes(selectedTrip.status)}
                        value={assignStartLocal}
                        onChange={(e) => setAssignStartLocal(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 font-mono-num"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700">Dự kiến hoàn thành</label>
                      <input
                        type="datetime-local"
                        disabled={!canManage || !['UNASSIGNED', 'ASSIGNED'].includes(selectedTrip.status)}
                        value={assignEndLocal}
                        onChange={(e) => setAssignEndLocal(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 font-mono-num"
                      />
                    </div>
                  </div>

                  {selectedTrip.status === 'ASSIGNED' && (
                    <div>
                      <label className="block font-semibold text-slate-700">
                        Lý do đổi xe / tài xế / lịch *
                      </label>
                      <input
                        type="text"
                        value={assignReason}
                        onChange={(e) => setAssignReason(e.target.value)}
                        placeholder="Nhập lý do điều chỉnh phân công..."
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                  )}

                  {canManage && ['UNASSIGNED', 'ASSIGNED'].includes(selectedTrip.status) && (
                    <button
                      type="submit"
                      className="w-full cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700"
                    >
                      {selectedTrip.status === 'UNASSIGNED'
                        ? 'Kiểm tra lịch & Phân công chuyến'
                        : 'Cập nhật Đổi phân công'}
                    </button>
                  )}
                </form>

                {/* Cập nhật mốc tiến độ & đính kèm bằng chứng */}
                {canManage &&
                  ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED'].includes(
                    selectedTrip.status
                  ) && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
                      <h4 className="font-bold text-slate-900">
                        Cập nhật Mốc Tiến độ Thực tế & Bằng chứng POD
                      </h4>

                      {selectedTrip.status === 'ASSIGNED' && (
                        <>
                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="block font-semibold text-slate-700">
                                Người bàn giao hàng
                              </label>
                              <input
                                type="text"
                                value={milestoneSender}
                                onChange={(e) => setMilestoneSender(e.target.value)}
                                placeholder="Tên thủ kho gửi..."
                                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                              />
                            </div>
                            <div>
                              <label className="block font-semibold text-slate-700">
                                Khối lượng thực nhận (kg)
                              </label>
                              <input
                                type="number"
                                value={milestoneActualKg}
                                onChange={(e) => setMilestoneActualKg(e.target.value)}
                                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono-num"
                              />
                            </div>
                          </div>
                          <FileEvidencePicker
                            label="Ảnh / Biên bản nhận hàng (Tùy chọn)"
                            uploadedBy={currentUser?.displayName ?? 'DSP'}
                            entityType="TRIP"
                            entityId={selectedTrip.id}
                            phase="PICKED_UP"
                            value={milestoneEvidence}
                            onChange={setMilestoneEvidence}
                          />
                          <button
                            type="button"
                            onClick={() => advanceTripMilestone('PICKED_UP')}
                            className="w-full cursor-pointer rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700"
                          >
                            Xác nhận Đã nhận hàng (PICKED_UP)
                          </button>
                        </>
                      )}

                      {selectedTrip.status === 'PICKED_UP' && (
                        <button
                          type="button"
                          onClick={() => advanceTripMilestone('IN_TRANSIT')}
                          className="w-full cursor-pointer rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700"
                        >
                          Xác nhận Xe đang trên đường giao (IN_TRANSIT)
                        </button>
                      )}

                      {selectedTrip.status === 'IN_TRANSIT' && (
                        <>
                          <div>
                            <label className="block font-semibold text-slate-700">
                              Họ tên người ký nhận hàng tại điểm giao *
                            </label>
                            <input
                              type="text"
                              value={milestoneReceiver}
                              onChange={(e) => setMilestoneReceiver(e.target.value)}
                              placeholder="VD: Anh Hùng — Thủ kho nhận"
                              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                            />
                          </div>
                          <FileEvidencePicker
                            label="Biên bản giao hàng POD (PDF/JPG/PNG <= 5MB) *"
                            required
                            uploadedBy={currentUser?.displayName ?? 'DSP'}
                            entityType="TRIP"
                            entityId={selectedTrip.id}
                            phase="DELIVERED"
                            value={milestoneEvidence}
                            onChange={setMilestoneEvidence}
                          />
                          <button
                            type="button"
                            onClick={() => advanceTripMilestone('DELIVERED')}
                            className="w-full cursor-pointer rounded-lg bg-purple-600 px-4 py-2 font-semibold text-white hover:bg-purple-700"
                          >
                            Xác nhận Đã giao hàng thành công (DELIVERED)
                          </button>
                        </>
                      )}

                      {selectedTrip.status === 'DELIVERED' && (
                        <button
                          type="button"
                          onClick={() => advanceTripMilestone('COMPLETED')}
                          className="w-full cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700"
                        >
                          Giải phóng xe/tài xế & Hoàn tất chuyến (COMPLETED)
                        </button>
                      )}
                    </div>
                  )}
              </div>

              {/* Khối 2: Bằng chứng đã lưu + Quản lý Sự cố hành trình */}
              <div className="lg:col-span-6 space-y-4">
                <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                  <h4 className="font-bold text-slate-900">
                    Chứng từ bằng chứng của chuyến ({selectedTrip.evidences.length})
                  </h4>
                  {selectedTrip.evidences.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200 px-3 py-2"
                    >
                      <span className="flex items-center gap-1.5 font-medium text-slate-800">
                        <Paperclip className="h-3.5 w-3.5 text-blue-600" />
                        {ev.originalName} ({ev.phase})
                      </span>
                      <span className="font-mono-num text-[11px] text-slate-500">
                        {formatDateTimeVN(ev.uploadedAt)}
                      </span>
                    </div>
                  ))}
                  {selectedTrip.evidences.length === 0 && (
                    <p className="text-slate-400">Chưa có tệp bằng chứng nào được tải lên.</p>
                  )}
                </div>

                {/* Sự cố hành trình */}
                <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                  <h4 className="font-bold text-slate-900">
                    Sự cố hành trình ({selectedTrip.incidents.length})
                  </h4>

                  {selectedTrip.incidents.map((inc) => (
                    <div
                      key={inc.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">{inc.type}</span>
                        <StatusBadge status={inc.status} />
                      </div>
                      <p className="text-slate-700">{inc.description}</p>
                      {inc.resolution && (
                        <p className="text-emerald-700 font-medium">
                          Xử lý: {inc.resolution}
                        </p>
                      )}
                      {canManage && inc.status === 'OPEN' && (
                        <button
                          type="button"
                          onClick={() => resolveIncident(inc.id)}
                          className="cursor-pointer rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          Đánh dấu Đã khắc phục (RESOLVED)
                        </button>
                      )}
                    </div>
                  ))}

                  {canManage && selectedTrip.status !== 'COMPLETED' && (
                    <form onSubmit={handleLogIncident} className="border-t border-slate-200 pt-3 space-y-2">
                      <p className="font-semibold text-slate-800">Báo cáo sự cố phát sinh mới</p>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={incType}
                          onChange={(e) => setIncType(e.target.value)}
                          className="rounded border border-slate-300 px-2.5 py-1.5"
                        />
                        <input
                          type="text"
                          value={incEta}
                          onChange={(e) => setIncEta(e.target.value)}
                          placeholder="Dự kiến khắc phục..."
                          className="rounded border border-slate-300 px-2.5 py-1.5"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={incDesc}
                        onChange={(e) => setIncDesc(e.target.value)}
                        placeholder="Mô tả chi tiết tình trạng sự cố trên đường..."
                        className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                      />
                      <button
                        type="submit"
                        className="w-full cursor-pointer rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        Ghi nhận Sự cố (OPEN)
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
