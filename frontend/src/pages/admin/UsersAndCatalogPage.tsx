// ============================================================================
// ADM-02 & ADM-03: QUẢN LÝ TÀI KHOẢN ĐA VAI TRÒ & DANH MỤC DÙNG CHUNG
// - Tạo tài khoản, bật/tắt ACTIVE/LOCKED, đặt lại mật khẩu, gán đa vai trò
// - Bảo vệ tài khoản ADM hoạt động cuối cùng (chặn khóa hoặc gỡ quyền ADM cuối)
// - Danh mục 3 dịch vụ cố định, loại xe, đơn vị đếm khóa cứng khi đã dùng
// ============================================================================

import React, { useState } from 'react';
import { AlertTriangle, KeyRound, Lock, Plus, ShieldAlert, ShieldCheck, Unlock } from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type { RoleCode, UserAccount } from '../../types/domain';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { AlertChip, HoverTooltip } from '../../components/ui/AlertChip';
import { Modal } from '../../components/ui/Modal';
import { PaginationBar, usePagination } from '../../components/ui/PaginationBar';
import { ReasonConfirmModal } from '../../components/ui/ReasonConfirmModal';
import { ROLE_META, hasPermission } from '../../utils/rbac';
import { formatDateTimeVN } from '../../utils/format';

const ASSIGNABLE_ROLES: RoleCode[] = ['SAL', 'DSP', 'WHS', 'FIN', 'MGR', 'ADM'];

export const UsersPage: React.FC = () => {
  const { db, setDb, activeRoles, pushToast, appendAudit } = useAppStore();
  const canManage = hasPermission(activeRoles, 'user.manage');

  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('Staff@12345');
  const [newRoles, setNewRoles] = useState<RoleCode[]>(['SAL']);

  // Đổi quyền đa vai trò (bắt buộc nhập lý do)
  const [roleEditUser, setRoleEditUser] = useState<UserAccount | null>(null);
  const [editingRoles, setEditingRoles] = useState<RoleCode[]>([]);
  const [confirmRoleReasonOpen, setConfirmRoleReasonOpen] = useState(false);

  // Khóa / mở khóa tài khoản (bắt buộc nhập lý do)
  const [lockTarget, setLockTarget] = useState<UserAccount | null>(null);

  // Đặt lại mật khẩu
  const [resetPwTarget, setResetPwTarget] = useState<UserAccount | null>(null);
  const userPagination = usePagination(db.users, 6);

  if (!canManage) {
    return (
      <div className="rounded-xl border border-rose-200 bg-white p-6 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-rose-600" />
        <p className="mt-2 text-sm font-bold text-slate-900">
          Chức năng Quản lý Tài khoản & Phân quyền chỉ dành cho Quản trị hệ thống (ADM)
        </p>
      </div>
    );
  }

  const countActiveAdmins = () =>
    db.users.filter((u) => u.status === 'ACTIVE' && u.roles.includes('ADM')).length;

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    const uName = newUsername.trim().toLowerCase();
    if (uName.length < 3 || newDisplayName.trim().length < 3 || newRoles.length === 0) {
      pushToast({
        type: 'error',
        title: 'Vui lòng nhập username, họ tên và chọn ít nhất 1 vai trò.',
      });
      return;
    }
    if (db.users.some((u) => u.username === uName)) {
      pushToast({ type: 'error', title: 'Username này đã tồn tại trên hệ thống.' });
      return;
    }

    const created: UserAccount = {
      id: db.users.length + 1,
      username: uName,
      displayName: newDisplayName.trim(),
      password: newPassword,
      roles: newRoles,
      status: 'ACTIVE',
      mustChangePassword: true,
      sessionVersion: 1,
      failedLogins: 0,
      failedWindowStart: null,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: new Date().toISOString(),
    };

    setDb((prev) => ({ ...prev, users: [created, ...prev.users] }));
    appendAudit({
      entityType: 'USER',
      entityId: uName,
      action: 'USER_CREATED',
      beforeSnapshot: null,
      afterSnapshot: { username: uName, roles: newRoles, status: 'ACTIVE' },
      reason: 'Khởi tạo tài khoản nhân sự nội bộ mới',
    });
    setCreateOpen(false);
    setNewUsername('');
    setNewDisplayName('');
    pushToast({
      type: 'success',
      title: `Đã tạo tài khoản ${uName}`,
      message: `Vai trò: ${newRoles.join(' + ')}`,
    });
  };

  const initiateLockToggle = (u: UserAccount) => {
    if (u.status === 'ACTIVE' && u.roles.includes('ADM') && countActiveAdmins() <= 1) {
      pushToast({
        type: 'error',
        title: 'Bảo vệ Quản trị viên (ADM) hoạt động cuối cùng!',
        message: 'Không được phép khóa tài khoản ADM đang hoạt động duy nhất của hệ thống.',
      });
      return;
    }
    setLockTarget(u);
  };

  const confirmLockToggle = (reason: string) => {
    if (!lockTarget) return;
    const nextStatus = lockTarget.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE';
    setDb((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === lockTarget.id
          ? {
              ...u,
              status: nextStatus,
              sessionVersion: u.sessionVersion + 1,
              failedLogins: 0,
              lockedUntil: null,
            }
          : u
      ),
    }));
    appendAudit({
      entityType: 'USER',
      entityId: lockTarget.username,
      action: `USER_STATUS_${nextStatus}`,
      beforeSnapshot: { status: lockTarget.status, sessionVersion: lockTarget.sessionVersion },
      afterSnapshot: { status: nextStatus, sessionVersion: lockTarget.sessionVersion + 1 },
      reason,
    });
    pushToast({
      type: nextStatus === 'LOCKED' ? 'warning' : 'success',
      title: `Đã chuyển tài khoản ${lockTarget.username} sang ${nextStatus}`,
      message: 'Đã tăng sessionVersion để thu hồi phiên đăng nhập hiện có.',
    });
    setLockTarget(null);
  };

  const initiateSaveRoles = () => {
    if (!roleEditUser) return;
    if (editingRoles.length === 0) {
      pushToast({ type: 'error', title: 'Tài khoản phải có ít nhất 1 vai trò.' });
      return;
    }
    const removingAdm =
      roleEditUser.status === 'ACTIVE' &&
      roleEditUser.roles.includes('ADM') &&
      !editingRoles.includes('ADM');
    if (removingAdm && countActiveAdmins() <= 1) {
      pushToast({
        type: 'error',
        title: 'Bảo vệ tài khoản ADM hoạt động cuối cùng!',
        message: 'Không thể gỡ vai trò ADM khỏi quản trị viên ACTIVE duy nhất còn lại.',
      });
      return;
    }
    setConfirmRoleReasonOpen(true);
  };

  const confirmSaveRoles = (reason: string) => {
    if (!roleEditUser) return;
    const oldRoles = roleEditUser.roles;
    setDb((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === roleEditUser.id
          ? { ...u, roles: editingRoles, sessionVersion: u.sessionVersion + 1 }
          : u
      ),
    }));
    appendAudit({
      entityType: 'USER',
      entityId: roleEditUser.username,
      action: 'USER_ROLES_UPDATED',
      beforeSnapshot: { roles: oldRoles },
      afterSnapshot: { roles: editingRoles },
      reason,
    });
    setConfirmRoleReasonOpen(false);
    setRoleEditUser(null);
    pushToast({
      type: 'success',
      title: `Đã cập nhật phân quyền cho ${roleEditUser.username}`,
      message: `Quyền mới: ${editingRoles.join(' + ')}`,
    });
  };

  const confirmResetPassword = (reason: string) => {
    if (!resetPwTarget) return;
    setDb((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === resetPwTarget.id
          ? {
              ...u,
              mustChangePassword: true,
              sessionVersion: u.sessionVersion + 1,
              failedLogins: 0,
              lockedUntil: null,
            }
          : u
      ),
    }));
    appendAudit({
      entityType: 'USER',
      entityId: resetPwTarget.username,
      action: 'USER_PASSWORD_RESET',
      beforeSnapshot: { mustChangePassword: resetPwTarget.mustChangePassword },
      afterSnapshot: { mustChangePassword: true },
      reason,
    });
    pushToast({
      type: 'success',
      title: `Đã đặt lại mật khẩu cho ${resetPwTarget.username}`,
      message: 'Bắt buộc đổi mật khẩu ở lần đăng nhập tiếp theo.',
    });
    setResetPwTarget(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Quản lý Tài khoản & Phân quyền Đa vai trò (ADM-02)
          </h1>
          <p className="text-xs text-slate-600">
            Hỗ trợ gán đa vai trò trên cùng một tài khoản, khóa/mở khóa thu hồi phiên tức thì và bảo vệ `ADM` hoạt động cuối cùng.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          Tạo tài khoản mới
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Username</th>
                <th className="px-3.5 py-2.5 font-semibold">Họ và tên nhân sự</th>
                <th className="px-3.5 py-2.5 font-semibold">Tổ hợp Vai trò (RBAC)</th>
                <th className="px-3.5 py-2.5 font-semibold">Trạng thái & Cảnh báo</th>
                <th className="px-3.5 py-2.5 font-semibold">Đăng nhập cuối</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Thao tác bảo mật</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {userPagination.pagedItems.map((u) => (
                <tr key={u.id} className="h-[56px] hover:bg-slate-50/80">
                  <td className="px-3.5 py-2 font-mono-num font-bold text-slate-900 whitespace-nowrap align-middle">
                    {u.username}
                  </td>
                  <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                    <p className="font-semibold text-slate-900">{u.displayName}</p>
                  </td>
                  <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                    <div className="flex items-center gap-1.5">
                      {u.roles.map((r) => (
                        <HoverTooltip
                          key={r}
                          content={`${r} — ${ROLE_META[r].name}: ${ROLE_META[r].shortDesc}`}
                        >
                          <span
                            className={`rounded border px-2 py-0.5 font-mono-num text-[11px] font-semibold cursor-help ${ROLE_META[r].badgeClass}`}
                          >
                            {r}
                          </span>
                        </HoverTooltip>
                      ))}
                    </div>
                  </td>
                  <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={u.status} />
                      {u.mustChangePassword && (
                        <AlertChip
                          icon={KeyRound}
                          tone="warning"
                          tooltip="Yêu cầu bắt buộc đổi mật khẩu ở lần đăng nhập kế tiếp"
                        />
                      )}
                      {u.failedLogins > 0 && (
                        <AlertChip
                          icon={AlertTriangle}
                          label={u.failedLogins}
                          tone={u.failedLogins >= 5 ? 'danger' : 'warning'}
                          tooltip={`Đã nhập sai mật khẩu ${u.failedLogins}/5 lần liên tiếp`}
                        />
                      )}
                    </div>
                  </td>
                  <td className="px-3.5 py-2 font-mono-num text-slate-600 whitespace-nowrap align-middle">
                    {formatDateTimeVN(u.lastLoginAt)}
                  </td>
                  <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setRoleEditUser(u);
                          setEditingRoles(u.roles);
                        }}
                        className="cursor-pointer inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        <ShieldCheck className="h-3 w-3" />
                        Đổi quyền
                      </button>
                      <button
                        type="button"
                        onClick={() => setResetPwTarget(u)}
                        className="cursor-pointer inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <KeyRound className="h-3 w-3" />
                        Reset MK
                      </button>
                      <button
                        type="button"
                        onClick={() => initiateLockToggle(u)}
                        className={`cursor-pointer inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold ${
                          u.status === 'ACTIVE'
                            ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        }`}
                      >
                        {u.status === 'ACTIVE' ? (
                          <>
                            <Lock className="h-3 w-3" /> Khóa
                          </>
                        ) : (
                          <>
                            <Unlock className="h-3 w-3" /> Mở khóa
                          </>
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationBar
          currentPage={userPagination.currentPage}
          totalPages={userPagination.totalPages}
          totalItems={userPagination.totalItems}
          startIndex={userPagination.startIndex}
          endIndex={userPagination.endIndex}
          onPageChange={userPagination.setPage}
          unitLabel="tài khoản"
        />
      </div>

      {/* Modal Tạo Tài khoản */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tạo Tài khoản Nội bộ mới (Hỗ trợ Đa vai trò)"
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs"
            >
              Hủy
            </button>
            <button
              type="submit"
              form="create-user-form"
              className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Tạo tài khoản
            </button>
          </>
        }
      >
        <form id="create-user-form" onSubmit={handleCreateUser} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-800">Username đăng nhập *</label>
              <input
                type="text"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="VD: sal_miennam"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-800">Mật khẩu khởi tạo *</label>
              <input
                type="text"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-800">Họ và tên hiển thị *</label>
            <input
              type="text"
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              placeholder="Nguyễn Văn Nhân Sự"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-800 mb-1.5">
              Gán Vai trò (Có thể chọn nhiều vai trò cùng lúc) *
            </label>
            <div className="grid grid-cols-2 gap-2">
              {ASSIGNABLE_ROLES.map((r) => {
                const checked = newRoles.includes(r);
                return (
                  <label
                    key={r}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border p-2 ${
                      checked ? 'border-blue-500 bg-blue-50' : 'border-slate-200'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setNewRoles((prev) =>
                          checked ? prev.filter((x) => x !== r) : [...prev, r]
                        )
                      }
                    />
                    <span>
                      <strong>{r}</strong> — {ROLE_META[r].name}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </form>
      </Modal>

      {/* Modal Đổi quyền Đa vai trò */}
      <Modal
        open={Boolean(roleEditUser)}
        onClose={() => setRoleEditUser(null)}
        title={`Phân quyền Đa vai trò — ${roleEditUser?.displayName} (${roleEditUser?.username})`}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRoleEditUser(null)}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={initiateSaveRoles}
              className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Tiếp tục nhập lý do đổi quyền
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-2 text-xs">
          {ASSIGNABLE_ROLES.map((r) => {
            const checked = editingRoles.includes(r);
            return (
              <label
                key={r}
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 ${
                  checked ? 'border-blue-500 bg-blue-50/70' : 'border-slate-200'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    setEditingRoles((prev) =>
                      checked ? prev.filter((x) => x !== r) : [...prev, r]
                    )
                  }
                  className="mt-0.5"
                />
                <div>
                  <p className="font-bold text-slate-900">
                    {r} — {ROLE_META[r].name}
                  </p>
                  <p className="text-[11px] text-slate-600">{ROLE_META[r].shortDesc}</p>
                </div>
              </label>
            );
          })}
        </div>
      </Modal>

      <ReasonConfirmModal
        open={confirmRoleReasonOpen}
        onClose={() => setConfirmRoleReasonOpen(false)}
        onConfirm={confirmSaveRoles}
        title="Xác nhận Thay đổi Phân quyền Tài khoản"
        entityLabel={
          roleEditUser ? `${roleEditUser.username}: ${editingRoles.join(' + ')}` : ''
        }
        consequenceWarning="Thay đổi vai trò sẽ thu hồi ngay lập tức các phiên đăng nhập hiện hành của người dùng này và ghi vết vào Audit Log."
        confirmLabel="Xác nhận cập nhật quyền"
        tone="warning"
      />

      <ReasonConfirmModal
        open={Boolean(lockTarget)}
        onClose={() => setLockTarget(null)}
        onConfirm={confirmLockToggle}
        title={
          lockTarget?.status === 'ACTIVE'
            ? 'Khóa Tài khoản Người dùng (LOCKED)'
            : 'Mở khóa Tài khoản Người dùng (ACTIVE)'
        }
        entityLabel={lockTarget ? `${lockTarget.displayName} (${lockTarget.username})` : ''}
        consequenceWarning={
          lockTarget?.status === 'ACTIVE'
            ? 'Tài khoản bị khóa sẽ lập tức bị đăng xuất khỏi mọi thiết bị và không thể truy cập hệ thống.'
            : 'Tài khoản sẽ được phép đăng nhập trở lại theo các vai trò được gán.'
        }
        confirmLabel={lockTarget?.status === 'ACTIVE' ? 'Xác nhận Khóa' : 'Xác nhận Mở khóa'}
        tone={lockTarget?.status === 'ACTIVE' ? 'danger' : 'warning'}
      />

      <ReasonConfirmModal
        open={Boolean(resetPwTarget)}
        onClose={() => setResetPwTarget(null)}
        onConfirm={confirmResetPassword}
        title="Đặt lại Mật khẩu Tài khoản"
        entityLabel={resetPwTarget?.username}
        consequenceWarning="Phiên đăng nhập cũ sẽ bị hủy và người dùng bắt buộc phải đặt mật khẩu mới ngay khi đăng nhập lại."
        confirmLabel="Xác nhận Reset mật khẩu"
        tone="warning"
      />
    </div>
  );
};

export const CatalogPage: React.FC = () => {
  const { db, setDb, activeRoles, pushToast, appendAudit } = useAppStore();
  const canManage = hasPermission(activeRoles, 'catalog.manage');

  const [vtCode, setVtCode] = useState('');
  const [vtName, setVtName] = useState('');
  const [vtCap, setVtCap] = useState('3500');

  const [uCode, setUCode] = useState('');
  const [uName, setUName] = useState('');
  const [uDesc, setUDesc] = useState('');
  const vtPagination = usePagination(db.vehicleTypes, 6);
  const unitPagination = usePagination(db.cargoUnits, 6);

  if (!canManage) {
    return (
      <div className="rounded-xl border border-rose-200 bg-white p-6 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-rose-600" />
        <p className="mt-2 text-sm font-bold text-slate-900">
          Chức năng Quản lý Danh mục dùng chung (ADM-03) chỉ dành cho vai trò ADM
        </p>
      </div>
    );
  }

  const addVehicleType = (e: React.FormEvent) => {
    e.preventDefault();
    if (!vtCode.trim() || !vtName.trim()) return;
    const code = vtCode.trim().toUpperCase();
    if (db.vehicleTypes.some((v) => v.code === code)) {
      pushToast({ type: 'error', title: 'Mã loại xe đã tồn tại.' });
      return;
    }
    setDb((prev) => ({
      ...prev,
      vehicleTypes: [
        ...prev.vehicleTypes,
        {
          id: prev.vehicleTypes.length + 1,
          code,
          name: vtName.trim(),
          defaultCapacityKg: Math.max(100, Number(vtCap) || 1000),
          description: 'Danh mục chuẩn hệ thống',
          status: 'ACTIVE',
          updatedAt: new Date().toISOString(),
          version: 1,
        },
      ],
    }));
    appendAudit({
      entityType: 'CATALOG',
      entityId: code,
      action: 'VEHICLE_TYPE_CREATED',
      beforeSnapshot: null,
      afterSnapshot: { code, name: vtName.trim() },
      reason: null,
    });
    setVtCode('');
    setVtName('');
    pushToast({ type: 'success', title: `Đã thêm loại xe ${code}` });
  };

  const addCargoUnit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uCode.trim() || !uName.trim()) return;
    const code = uCode.trim().toUpperCase();
    if (db.cargoUnits.some((u) => u.code === code)) {
      pushToast({ type: 'error', title: 'Mã đơn vị đếm đã tồn tại.' });
      return;
    }
    setDb((prev) => ({
      ...prev,
      cargoUnits: [
        ...prev.cargoUnits,
        {
          id: prev.cargoUnits.length + 1,
          code,
          name: uName.trim(),
          description: uDesc.trim() || 'Đơn vị đếm hàng lưu kho',
          status: 'ACTIVE',
          unitLocked: false,
          updatedAt: new Date().toISOString(),
          version: 1,
        },
      ],
    }));
    appendAudit({
      entityType: 'CATALOG',
      entityId: code,
      action: 'CARGO_UNIT_CREATED',
      beforeSnapshot: null,
      afterSnapshot: { code, name: uName.trim() },
      reason: null,
    });
    setUCode('');
    setUName('');
    setUDesc('');
    pushToast({ type: 'success', title: `Đã thêm đơn vị đếm ${uName.trim()} (${code})` });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-bold text-slate-900">
          Quản lý Danh mục Dùng chung (ADM-03 • Master Catalog)
        </h1>
        <p className="text-xs text-slate-600">
          3 dịch vụ cốt lõi cố định (không được tắt), Danh mục Loại xe và Danh mục Đơn vị đếm hàng kho.
        </p>
      </div>

      {/* 1. 3 Dịch vụ cố định */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">
          1. Danh mục 3 Dịch vụ Cố định (Khóa cứng trạng thái ACTIVE)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          {db.serviceCatalog.map((svc) => (
            <div key={svc.code} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono-num font-bold text-blue-700">{svc.code}</span>
                <StatusBadge status="ACTIVE" customLabel="Cố định (ACTIVE)" />
              </div>
              <p className="font-bold text-slate-900">{svc.name}</p>
              <p className="text-slate-600 leading-relaxed">{svc.description}</p>
            </div>
          ))}
        </div>
      </div>

      {/* 2. Loại xe & 3. Đơn vị đếm hàng */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h2 className="text-sm font-bold text-slate-900">2. Danh mục Loại xe ({db.vehicleTypes.length})</h2>
          <form onSubmit={addVehicleType} className="grid grid-cols-4 gap-2">
            <input
              type="text"
              value={vtCode}
              onChange={(e) => setVtCode(e.target.value)}
              placeholder="Mã (VT-3T5)"
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-num uppercase"
            />
            <input
              type="text"
              value={vtName}
              onChange={(e) => setVtName(e.target.value)}
              placeholder="Tên loại xe..."
              className="col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
            <button
              type="submit"
              className="cursor-pointer rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white"
            >
              + Thêm
            </button>
          </form>

          <div className="divide-y divide-slate-100 border-t border-slate-100">
            {vtPagination.pagedItems.map((vt) => (
              <div key={vt.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <p className="font-semibold text-slate-900">
                    <span className="font-mono-num text-blue-700">{vt.code}</span> — {vt.name}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Tải trọng chuẩn: {vt.defaultCapacityKg.toLocaleString('vi-VN')} kg
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDb((prev) => ({
                      ...prev,
                      vehicleTypes: prev.vehicleTypes.map((x) =>
                        x.id === vt.id
                          ? { ...x, status: x.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }
                          : x
                      ),
                    }))
                  }
                  className="cursor-pointer"
                >
                  <StatusBadge status={vt.status} />
                </button>
              </div>
            ))}
          </div>
          <div className="-mx-4 -mb-4 pt-2">
            <PaginationBar
              currentPage={vtPagination.currentPage}
              totalPages={vtPagination.totalPages}
              totalItems={vtPagination.totalItems}
              startIndex={vtPagination.startIndex}
              endIndex={vtPagination.endIndex}
              onPageChange={vtPagination.setPage}
              unitLabel="loại xe"
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h2 className="text-sm font-bold text-slate-900">
            3. Danh mục Đơn vị Đếm hàng Kho ({db.cargoUnits.length})
          </h2>
          <form onSubmit={addCargoUnit} className="grid grid-cols-4 gap-2">
            <input
              type="text"
              value={uCode}
              onChange={(e) => setUCode(e.target.value)}
              placeholder="Mã (TUI)"
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-num uppercase"
            />
            <input
              type="text"
              value={uName}
              onChange={(e) => setUName(e.target.value)}
              placeholder="Tên đơn vị..."
              className="rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
            <input
              type="text"
              value={uDesc}
              onChange={(e) => setUDesc(e.target.value)}
              placeholder="Mô tả..."
              className="rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
            <button
              type="submit"
              className="cursor-pointer rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white"
            >
              + Thêm
            </button>
          </form>

          <div className="divide-y divide-slate-100 border-t border-slate-100">
            {unitPagination.pagedItems.map((u) => (
              <div key={u.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <span className="font-mono-num text-amber-700">{u.code}</span> — {u.name}
                    {u.unitLocked && (
                      <AlertChip
                        icon={Lock}
                        tone="neutral"
                        tooltip="Đã khóa mã đơn vị đếm vì đang có lô hàng lưu kho sử dụng"
                      />
                    )}
                  </p>
                  <p className="text-[11px] text-slate-500">{u.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDb((prev) => ({
                      ...prev,
                      cargoUnits: prev.cargoUnits.map((x) =>
                        x.id === u.id
                          ? { ...x, status: x.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }
                          : x
                      ),
                    }))
                  }
                  className="cursor-pointer"
                >
                  <StatusBadge status={u.status} />
                </button>
              </div>
            ))}
          </div>
          <div className="-mx-4 -mb-4 pt-2">
            <PaginationBar
              currentPage={unitPagination.currentPage}
              totalPages={unitPagination.totalPages}
              totalItems={unitPagination.totalItems}
              startIndex={unitPagination.startIndex}
              endIndex={unitPagination.endIndex}
              onPageChange={unitPagination.setPage}
              unitLabel="đơn vị đếm"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
