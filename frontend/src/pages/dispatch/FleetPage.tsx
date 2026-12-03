// ============================================================================
// TRN-01: QUẢN LÝ ĐỘI XE & TÀI XẾ
// - Trạng thái xe (ACTIVE / MAINTENANCE / INACTIVE) & tài xế (ACTIVE / INACTIVE)
// - Chặn đổi trạng thái khi đang IN_USE; cảnh báo chi tiết và bắt buộc nhập lý do
//   khi xe/tài xế còn lịch giữ chỗ (HELD) trong tương lai.
// ============================================================================

import React, { useState } from 'react';
import { AlertTriangle, CalendarClock, Plus, Truck, UserCheck } from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type {
  Driver,
  DriverStatus,
  ResourceBooking,
  Vehicle,
  VehicleStatus,
} from '../../types/domain';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { AlertChip, HoverTooltip } from '../../components/ui/AlertChip';
import { Modal } from '../../components/ui/Modal';
import { PaginationBar, usePagination } from '../../components/ui/PaginationBar';
import { ReasonConfirmModal } from '../../components/ui/ReasonConfirmModal';
import { formatDateTimeVN, normalizePlate } from '../../utils/format';
import { hasPermission } from '../../utils/rbac';

export const FleetPage: React.FC = () => {
  const { db, setDb, activeRoles, pushToast, appendAudit } = useAppStore();
  const canWrite = hasPermission(activeRoles, 'vehicle.write');

  const [tab, setTab] = useState<'VEHICLES' | 'DRIVERS'>('VEHICLES');
  const vehiclePagination = usePagination(db.vehicles, 6);
  const driverPagination = usePagination(db.drivers, 6);
  const [addVehicleOpen, setAddVehicleOpen] = useState(false);
  const [addDriverOpen, setAddDriverOpen] = useState(false);

  // Form thêm xe
  const [plate, setPlate] = useState('');
  const [vType, setVType] = useState(
    db.vehicleTypes.find((t) => t.status === 'ACTIVE')?.name ?? 'Xe tải trung 2 tấn'
  );
  const [capKg, setCapKg] = useState('2000');
  const [vDesc, setVDesc] = useState('');

  // Form thêm tài xế
  const [dCode, setDCode] = useState('');
  const [dName, setDName] = useState('');
  const [dPhone, setDPhone] = useState('');
  const [dLicense, setDLicense] = useState('C');

  // Cảnh báo đổi trạng thái
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    kind: 'VEHICLE' | 'DRIVER';
    target: Vehicle | Driver;
    nextStatus: VehicleStatus | DriverStatus;
    futureBookings: ResourceBooking[];
  } | null>(null);

  const requestVehicleStatus = (v: Vehicle, nextStatus: VehicleStatus) => {
    if (!canWrite || v.status === nextStatus) return;
    if (nextStatus !== 'ACTIVE') {
      const inUse = db.bookings.filter(
        (b) => b.vehicleId === v.id && b.status === 'IN_USE'
      );
      if (inUse.length > 0) {
        pushToast({
          type: 'error',
          title: `Xe ${v.plate} đang khai thác thực tế (${inUse[0].sourceCode})`,
          message: 'Không thể chuyển sang Bảo dưỡng / Ngừng dùng khi xe đang trên đường hoặc đang bàn giao.',
        });
        return;
      }
      const held = db.bookings.filter(
        (b) => b.vehicleId === v.id && b.status === 'HELD'
      );
      setPendingStatusChange({
        kind: 'VEHICLE',
        target: v,
        nextStatus,
        futureBookings: held,
      });
      return;
    }

    setDb((prev) => ({
      ...prev,
      vehicles: prev.vehicles.map((it) =>
        it.id === v.id ? { ...it, status: 'ACTIVE', version: it.version + 1 } : it
      ),
    }));
    pushToast({ type: 'success', title: `Đã kích hoạt lại xe ${v.plate} (ACTIVE)` });
  };

  const requestDriverStatus = (d: Driver, nextStatus: DriverStatus) => {
    if (!canWrite || d.status === nextStatus) return;
    if (nextStatus === 'INACTIVE') {
      const inUse = db.bookings.filter(
        (b) => b.driverId === d.id && b.status === 'IN_USE'
      );
      if (inUse.length > 0) {
        pushToast({
          type: 'error',
          title: `Tài xế ${d.name} đang thực hiện chuyến ${inUse[0].sourceCode}`,
          message: 'Không thể ngừng hoạt động tài xế đang đi đường.',
        });
        return;
      }
      const held = db.bookings.filter(
        (b) => b.driverId === d.id && b.status === 'HELD'
      );
      setPendingStatusChange({
        kind: 'DRIVER',
        target: d,
        nextStatus: 'INACTIVE',
        futureBookings: held,
      });
      return;
    }

    setDb((prev) => ({
      ...prev,
      drivers: prev.drivers.map((it) =>
        it.id === d.id ? { ...it, status: 'ACTIVE', version: it.version + 1 } : it
      ),
    }));
    pushToast({ type: 'success', title: `Đã kích hoạt lại tài xế ${d.name}` });
  };

  const confirmStatusChange = (reason: string) => {
    if (!pendingStatusChange) return;
    const { kind, target, nextStatus, futureBookings } = pendingStatusChange;

    if (kind === 'VEHICLE') {
      const v = target as Vehicle;
      setDb((prev) => ({
        ...prev,
        vehicles: prev.vehicles.map((it) =>
          it.id === v.id
            ? { ...it, status: nextStatus as VehicleStatus, version: it.version + 1 }
            : it
        ),
      }));
      appendAudit({
        entityType: 'VEHICLE',
        entityId: v.plate,
        action: `VEHICLE_STATUS_${nextStatus}`,
        beforeSnapshot: { status: v.status },
        afterSnapshot: { status: nextStatus, impactedHeldBookings: futureBookings.length },
        reason,
      });
      pushToast({
        type: 'warning',
        title: `Đã chuyển xe ${v.plate} sang ${nextStatus}`,
        message:
          futureBookings.length > 0
            ? `Lưu ý điều phối lại ${futureBookings.length} lịch giữ chỗ sắp tới.`
            : undefined,
      });
    } else {
      const d = target as Driver;
      setDb((prev) => ({
        ...prev,
        drivers: prev.drivers.map((it) =>
          it.id === d.id
            ? { ...it, status: nextStatus as DriverStatus, version: it.version + 1 }
            : it
        ),
      }));
      appendAudit({
        entityType: 'DRIVER',
        entityId: d.code,
        action: `DRIVER_STATUS_${nextStatus}`,
        beforeSnapshot: { status: d.status },
        afterSnapshot: { status: nextStatus, impactedHeldBookings: futureBookings.length },
        reason,
      });
      pushToast({
        type: 'warning',
        title: `Đã chuyển tài xế ${d.name} sang ${nextStatus}`,
      });
    }
    setPendingStatusChange(null);
  };

  const handleAddVehicle = (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizePlate(plate);
    if (norm.length < 6 || db.vehicles.some((v) => v.plateNorm === norm)) {
      pushToast({
        type: 'error',
        title: 'Biển số xe không hợp lệ hoặc đã tồn tại',
      });
      return;
    }
    const newV: Vehicle = {
      id: db.vehicles.length + 1,
      plate: plate.trim().toUpperCase(),
      plateNorm: norm,
      type: vType,
      capacityKg: Math.max(100, Math.round(Number(capKg))),
      description: vDesc.trim() || 'Thùng tiêu chuẩn GPS',
      currentKm: 0,
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
      version: 1,
    };
    setDb((prev) => ({ ...prev, vehicles: [newV, ...prev.vehicles] }));
    setAddVehicleOpen(false);
    setPlate('');
    setVDesc('');
    pushToast({ type: 'success', title: `Đã thêm xe mới ${newV.plate}` });
  };

  const handleAddDriver = (e: React.FormEvent) => {
    e.preventDefault();
    if (dName.trim().length < 3 || !/^0\d{9,10}$/.test(dPhone.trim())) {
      pushToast({ type: 'error', title: 'Vui lòng nhập họ tên và SĐT hợp lệ' });
      return;
    }
    const code = dCode.trim().toUpperCase() || `TX-00${db.drivers.length + 1}`;
    const newD: Driver = {
      id: db.drivers.length + 1,
      code,
      name: dName.trim(),
      phone: dPhone.trim(),
      licenseClass: dLicense,
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
      version: 1,
    };
    setDb((prev) => ({ ...prev, drivers: [newD, ...prev.drivers] }));
    setAddDriverOpen(false);
    setDCode('');
    setDName('');
    setDPhone('');
    pushToast({ type: 'success', title: `Đã thêm tài xế ${newD.name} (${code})` });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Quản lý Đội xe & Tài xế (TRN-01 • Fleet Resources)
          </h1>
          <p className="text-xs text-slate-600">
            Kiểm tra tự động lịch đang chạy (`IN_USE`) và cảnh báo lịch đặt tương lai (`HELD`) trước khi bảo dưỡng hoặc ngừng dùng.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canWrite && tab === 'VEHICLES' && (
            <button
              type="button"
              onClick={() => setAddVehicleOpen(true)}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              Thêm phương tiện
            </button>
          )}
          {canWrite && tab === 'DRIVERS' && (
            <button
              type="button"
              onClick={() => setAddDriverOpen(true)}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              Thêm tài xế
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setTab('VEHICLES')}
          className={`cursor-pointer inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-semibold transition-colors ${
            tab === 'VEHICLES'
              ? 'border-blue-600 text-blue-700'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <Truck className="h-4 w-4" />
          Đội xe tải ({db.vehicles.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('DRIVERS')}
          className={`cursor-pointer inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-semibold transition-colors ${
            tab === 'DRIVERS'
              ? 'border-blue-600 text-blue-700'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <UserCheck className="h-4 w-4" />
          Đội ngũ Tài xế ({db.drivers.length})
        </button>
      </div>

      {tab === 'VEHICLES' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5 font-semibold">Biển kiểm soát</th>
                  <th className="px-3.5 py-2.5 font-semibold">Chủng loại & Quy cách</th>
                  <th className="px-3.5 py-2.5 font-semibold text-right">Tải trọng (kg)</th>
                  <th className="px-3.5 py-2.5 font-semibold text-right">Số Odo hiện tại</th>
                  <th className="px-3.5 py-2.5 font-semibold">Lịch hiện tại / sắp tới</th>
                  <th className="px-3.5 py-2.5 font-semibold">Trạng thái</th>
                  {canWrite && <th className="px-3.5 py-2.5 font-semibold text-right">Đổi trạng thái</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {vehiclePagination.pagedItems.map((v) => {
                  const activeBks = db.bookings.filter(
                    (b) => b.vehicleId === v.id && b.status !== 'RELEASED'
                  );
                  const primaryBk = activeBks[0];
                  const extraBks = activeBks.slice(1);
                  const heldImpactCount =
                    v.status !== 'ACTIVE'
                      ? activeBks.filter((b) => b.status === 'HELD').length
                      : 0;

                  return (
                    <tr key={v.id} className="h-[56px] hover:bg-slate-50/80">
                      <td className="px-3.5 py-2 font-mono-num font-bold text-slate-900 whitespace-nowrap align-middle">
                        {v.plate}
                      </td>
                      <td className="px-3.5 py-2 max-w-[230px] align-middle">
                        <p className="font-semibold text-slate-900 truncate leading-tight">{v.type}</p>
                        <p className="text-[11px] text-slate-500 truncate leading-tight mt-0.5">{v.description}</p>
                      </td>
                      <td className="px-3.5 py-2 text-right font-mono-num font-semibold text-slate-800 whitespace-nowrap align-middle">
                        {v.capacityKg.toLocaleString('vi-VN')} kg
                      </td>
                      <td className="px-3.5 py-2 text-right font-mono-num text-slate-600 whitespace-nowrap align-middle">
                        {v.currentKm.toLocaleString('vi-VN')} km
                      </td>
                      <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                        {primaryBk ? (
                          <div className="flex items-center gap-1.5">
                            <HoverTooltip
                              content={`${primaryBk.sourceCode} (${primaryBk.sourceType} • ${primaryBk.status}): ${formatDateTimeVN(
                                primaryBk.startAt
                              )} → ${formatDateTimeVN(primaryBk.endAt)}`}
                            >
                              <span
                                className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono-num text-[11px] font-semibold cursor-help ${
                                  primaryBk.status === 'IN_USE'
                                    ? 'border-blue-200 bg-blue-50 text-blue-700'
                                    : 'border-indigo-200 bg-indigo-50 text-indigo-700'
                                }`}
                              >
                                {primaryBk.sourceCode}
                              </span>
                            </HoverTooltip>
                            {extraBks.length > 0 && (
                              <AlertChip
                                icon={CalendarClock}
                                label={`+${extraBks.length}`}
                                tone="info"
                                tooltip={extraBks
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
                          <span className="text-slate-400">Trống lịch</span>
                        )}
                      </td>
                      <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={v.status} />
                          {heldImpactCount > 0 && (
                            <AlertChip
                              icon={AlertTriangle}
                              label={heldImpactCount}
                              tone="warning"
                              tooltip={`Xe đang ${v.status} nhưng còn ${heldImpactCount} lịch giữ chỗ (HELD) tương lai cần đổi xe`}
                            />
                          )}
                        </div>
                      </td>
                      {canWrite && (
                        <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                          <select
                            value={v.status}
                            onChange={(e) =>
                              requestVehicleStatus(v, e.target.value as VehicleStatus)
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium"
                          >
                            <option value="ACTIVE">ACTIVE (Hoạt động)</option>
                            <option value="MAINTENANCE">MAINTENANCE (Bảo dưỡng)</option>
                            <option value="INACTIVE">INACTIVE (Ngừng dùng)</option>
                          </select>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            currentPage={vehiclePagination.currentPage}
            totalPages={vehiclePagination.totalPages}
            totalItems={vehiclePagination.totalItems}
            startIndex={vehiclePagination.startIndex}
            endIndex={vehiclePagination.endIndex}
            onPageChange={vehiclePagination.setPage}
            unitLabel="phương tiện"
          />
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5 font-semibold">Mã Tài xế</th>
                  <th className="px-3.5 py-2.5 font-semibold">Họ và tên</th>
                  <th className="px-3.5 py-2.5 font-semibold">Số điện thoại</th>
                  <th className="px-3.5 py-2.5 font-semibold">Hạng GPLX</th>
                  <th className="px-3.5 py-2.5 font-semibold">Lịch phân công</th>
                  <th className="px-3.5 py-2.5 font-semibold">Trạng thái</th>
                  {canWrite && <th className="px-3.5 py-2.5 font-semibold text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {driverPagination.pagedItems.map((d) => {
                  const activeBks = db.bookings.filter(
                    (b) => b.driverId === d.id && b.status !== 'RELEASED'
                  );
                  const primaryBk = activeBks[0];
                  const extraBks = activeBks.slice(1);
                  const heldImpactCount =
                    d.status !== 'ACTIVE'
                      ? activeBks.filter((b) => b.status === 'HELD').length
                      : 0;

                  return (
                    <tr key={d.id} className="h-[56px] hover:bg-slate-50/80">
                      <td className="px-3.5 py-2 font-mono-num font-bold text-slate-900 whitespace-nowrap align-middle">
                        {d.code}
                      </td>
                      <td className="px-3.5 py-2 font-semibold text-slate-900 whitespace-nowrap align-middle">
                        {d.name}
                      </td>
                      <td className="px-3.5 py-2 font-mono-num text-slate-700 whitespace-nowrap align-middle">
                        {d.phone}
                      </td>
                      <td className="px-3.5 py-2 font-mono-num font-semibold text-blue-700 whitespace-nowrap align-middle">
                        Hạng {d.licenseClass}
                      </td>
                      <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                        {primaryBk ? (
                          <div className="flex items-center gap-1.5">
                            <HoverTooltip
                              content={`${primaryBk.sourceCode} (${primaryBk.status}): ${formatDateTimeVN(
                                primaryBk.startAt
                              )} → ${formatDateTimeVN(primaryBk.endAt)}`}
                            >
                              <span className="inline-flex items-center rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 font-mono-num text-[11px] font-semibold text-indigo-700 cursor-help">
                                {primaryBk.sourceCode}
                              </span>
                            </HoverTooltip>
                            {extraBks.length > 0 && (
                              <AlertChip
                                icon={CalendarClock}
                                label={`+${extraBks.length}`}
                                tone="info"
                                tooltip={extraBks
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
                          <span className="text-slate-400">Rảnh</span>
                        )}
                      </td>
                      <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={d.status} />
                          {heldImpactCount > 0 && (
                            <AlertChip
                              icon={AlertTriangle}
                              label={heldImpactCount}
                              tone="warning"
                              tooltip={`Tài xế đang INACTIVE nhưng còn ${heldImpactCount} chuyến giữ lịch (HELD) cần đổi người lái`}
                            />
                          )}
                        </div>
                      </td>
                      {canWrite && (
                        <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                          <button
                            type="button"
                            onClick={() =>
                              requestDriverStatus(
                                d,
                                d.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
                              )
                            }
                            className="cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            {d.status === 'ACTIVE' ? 'Chuyển INACTIVE' : 'Kích hoạt ACTIVE'}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            currentPage={driverPagination.currentPage}
            totalPages={driverPagination.totalPages}
            totalItems={driverPagination.totalItems}
            startIndex={driverPagination.startIndex}
            endIndex={driverPagination.endIndex}
            onPageChange={driverPagination.setPage}
            unitLabel="tài xế"
          />
        </div>
      )}

      {/* Modal Cảnh báo lịch tương lai khi đổi trạng thái xe / tài xế */}
      <ReasonConfirmModal
        open={Boolean(pendingStatusChange)}
        onClose={() => setPendingStatusChange(null)}
        onConfirm={confirmStatusChange}
        title="Xác nhận Đổi Trạng thái Nguồn lực Vận hành"
        entityLabel={
          pendingStatusChange
            ? pendingStatusChange.kind === 'VEHICLE'
              ? `Xe ${(pendingStatusChange.target as Vehicle).plate} → ${pendingStatusChange.nextStatus}`
              : `Tài xế ${(pendingStatusChange.target as Driver).name} → ${pendingStatusChange.nextStatus}`
            : ''
        }
        consequenceWarning={
          pendingStatusChange && pendingStatusChange.futureBookings.length > 0
            ? `CẢNH BÁO QUAN TRỌNG: Nguồn lực này đang có ${pendingStatusChange.futureBookings.length} lịch giữ chỗ (HELD) trong tương lai! Sau khi đổi trạng thái, Điều phối viên bắt buộc phải đổi xe/tài xế khác cho các lịch dưới đây trước giờ khởi hành.`
            : 'Nguồn lực sẽ không xuất hiện trong danh sách gán chuyến hoặc đặt thuê xe mới cho tới khi mở lại ACTIVE.'
        }
        extraDetails={
          pendingStatusChange && pendingStatusChange.futureBookings.length > 0 ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-3 space-y-1.5">
              <p className="font-bold text-amber-950 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                Danh sách lịch tương lai bị ảnh hưởng:
              </p>
              {pendingStatusChange.futureBookings.map((b) => (
                <div key={b.id} className="font-mono-num text-[11px] text-amber-900">
                  • {b.sourceCode} ({b.sourceType}): {formatDateTimeVN(b.startAt)} →{' '}
                  {formatDateTimeVN(b.endAt)}
                </div>
              ))}
            </div>
          ) : undefined
        }
        confirmLabel="Xác nhận đổi trạng thái"
        tone="warning"
      />

      {/* Modal Thêm Xe */}
      <Modal
        open={addVehicleOpen}
        onClose={() => setAddVehicleOpen(false)}
        title="Đăng ký Phương tiện mới vào Đội xe"
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddVehicleOpen(false)}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs"
            >
              Hủy
            </button>
            <button
              type="submit"
              form="add-vehicle-form"
              className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Lưu phương tiện
            </button>
          </>
        }
      >
        <form id="add-vehicle-form" onSubmit={handleAddVehicle} className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-800">Biển kiểm soát *</label>
            <input
              type="text"
              value={plate}
              onChange={(e) => setPlate(e.target.value)}
              placeholder="VD: 51C-999.88"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num uppercase"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-800">Loại xe</label>
              <select
                value={vType}
                onChange={(e) => setVType(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
              >
                {db.vehicleTypes
                  .filter((t) => t.status === 'ACTIVE')
                  .map((t) => (
                    <option key={t.id} value={t.name}>
                      {t.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-800">Tải trọng cho phép (kg) *</label>
              <input
                type="number"
                value={capKg}
                onChange={(e) => setCapKg(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-800">Quy cách thùng / Ghi chú</label>
            <input
              type="text"
              value={vDesc}
              onChange={(e) => setVDesc(e.target.value)}
              placeholder="VD: Thùng kín Inox có bửng nâng"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>
        </form>
      </Modal>

      {/* Modal Thêm Tài xế */}
      <Modal
        open={addDriverOpen}
        onClose={() => setAddDriverOpen(false)}
        title="Thêm Hồ sơ Tài xế mới"
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddDriverOpen(false)}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs"
            >
              Hủy
            </button>
            <button
              type="submit"
              form="add-driver-form"
              className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Lưu tài xế
            </button>
          </>
        }
      >
        <form id="add-driver-form" onSubmit={handleAddDriver} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-800">Mã tài xế</label>
              <input
                type="text"
                value={dCode}
                onChange={(e) => setDCode(e.target.value)}
                placeholder="TX-005"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num uppercase"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-800">Hạng GPLX</label>
              <select
                value={dLicense}
                onChange={(e) => setDLicense(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="B2">B2</option>
                <option value="C">C</option>
                <option value="FC">FC</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-800">Họ và tên tài xế *</label>
            <input
              type="text"
              value={dName}
              onChange={(e) => setDName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-800">Số điện thoại *</label>
            <input
              type="tel"
              value={dPhone}
              onChange={(e) => setDPhone(e.target.value)}
              placeholder="090xxxxxxx"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
};
