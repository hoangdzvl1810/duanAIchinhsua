import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  ChevronDown,
  Clock,
  KeyRound,
  Layers,
  LogOut,
  RotateCcw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import { ROLE_META } from '../../utils/rbac';
import type { RoleCode } from '../../types/domain';

const INTERNAL_ROLES: RoleCode[] = ['SAL', 'DSP', 'WHS', 'FIN', 'MGR', 'ADM'];

const PRESET_ACCOUNTS: Array<{ username: string | 'GST'; label: string; rolesText: string }> = [
  { username: 'GST', label: 'Khách công khai (Chưa đăng nhập)', rolesText: 'GST' },
  { username: 'sal', label: 'Nguyễn Thị Minh Anh', rolesText: 'SAL' },
  { username: 'dsp', label: 'Trần Quốc Điều Phối', rolesText: 'DSP' },
  { username: 'whs', label: 'Lê Hoàng Thủ Kho', rolesText: 'WHS' },
  { username: 'fin', label: 'Phạm Thanh Tài Chính', rolesText: 'FIN' },
  { username: 'mgr', label: 'Hoàng Minh Quản Lý', rolesText: 'MGR' },
  { username: 'adm', label: 'Đặng Phương Quản Trị', rolesText: 'ADM' },
  { username: 'dual', label: 'Vũ Tuấn Kiêm Nhiệm (Đa vai trò)', rolesText: 'SAL + WHS' },
  { username: 'ops_lead', label: 'Ngô Bảo Giám Sát (Đa vai trò)', rolesText: 'SAL + DSP + MGR' },
];

export const RoleSwitcherPopover: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const {
    currentUser,
    activeRoles,
    switchPresetAccount,
    toggleSimulatedRole,
    simulateSessionWarning,
    simulateSessionExpired,
    resetDemoData,
    logoutToPublic,
  } = useAppStore();

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 shadow-2xs transition-colors hover:border-blue-400 hover:bg-slate-50"
      >
        <Layers className="h-3.5 w-3.5 text-blue-600 shrink-0" />
        {!compact && (
          <span className="hidden sm:inline text-slate-600">Mô phỏng vai trò:</span>
        )}
        <div className="flex items-center gap-1">
          {activeRoles.map((r) => (
            <span
              key={r}
              className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${ROLE_META[r].badgeClass}`}
            >
              {r}
            </span>
          ))}
        </div>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-50 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div>
                <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  Bộ chuyển đổi Tài khoản & Đa vai trò (RBAC)
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Menu & thao tác tự động lọc theo hợp quyền đang bật
                </p>
              </div>
            </div>

            {/* Bật/tắt tổ hợp Đa vai trò trực tiếp */}
            <div className="mt-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                1. Bật / tắt tổ hợp Đa vai trò trên phiên hiện tại
              </p>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                {INTERNAL_ROLES.map((r) => {
                  const checked = activeRoles.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        toggleSimulatedRole(r);
                      }}
                      className={`flex cursor-pointer items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                        checked
                          ? 'border-blue-500 bg-blue-50/70 text-blue-900 font-semibold'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>
                        <span className="font-mono-num font-bold">{r}</span> — {ROLE_META[r].name}
                      </span>
                      {checked && <Check className="h-3.5 w-3.5 text-blue-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Chọn nhanh tài khoản mẫu */}
            <div className="mt-3 border-t border-slate-100 pt-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                2. Chuyển nhanh tài khoản UAT mẫu
              </p>
              <div className="mt-1.5 max-h-44 overflow-y-auto space-y-1 pr-1">
                {PRESET_ACCOUNTS.map((acc) => {
                  const isCurrent =
                    (acc.username === 'GST' && !currentUser) ||
                    (currentUser && currentUser.username === acc.username);
                  return (
                    <button
                      key={acc.username}
                      type="button"
                      onClick={() => {
                        switchPresetAccount(acc.username);
                        setOpen(false);
                        if (acc.username === 'GST') {
                          navigate('/');
                        } else if (window.location.pathname === '/login') {
                          navigate('/app');
                        }
                      }}
                      className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                        isCurrent
                          ? 'bg-slate-900 text-white font-medium'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <UserCheck className="h-3.5 w-3.5 shrink-0 opacity-75" />
                        <span className="truncate">{acc.label}</span>
                      </span>
                      <span
                        className={`ml-2 shrink-0 rounded px-1.5 py-0.5 font-mono-num text-[10px] ${
                          isCurrent ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {acc.rolesText}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Công cụ kiểm thử phiên & dữ liệu */}
            <div className="mt-3 border-t border-slate-100 pt-2.5 flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    simulateSessionWarning();
                    setOpen(false);
                  }}
                  className="cursor-pointer inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
                >
                  <Clock className="h-3 w-3" />
                  Test sắp hết phiên
                </button>
                <button
                  type="button"
                  onClick={() => {
                    simulateSessionExpired();
                    setOpen(false);
                  }}
                  className="cursor-pointer inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                >
                  Hết phiên 30p
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    resetDemoData();
                    setOpen(false);
                  }}
                  className="cursor-pointer inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                  title="Khôi phục dữ liệu mẫu"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset mẫu
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    navigate('/login');
                  }}
                  className="cursor-pointer inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100"
                >
                  <KeyRound className="h-3 w-3" />
                  Màn Login
                </button>
                {currentUser && (
                  <button
                    type="button"
                    onClick={() => {
                      logoutToPublic();
                      setOpen(false);
                      navigate('/');
                    }}
                    className="cursor-pointer inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                  >
                    <LogOut className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
