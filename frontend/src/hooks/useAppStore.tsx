// ============================================================================
// UI STATE & ROLE SIMULATION STORE (React Context cho toàn bộ giao diện)
// ============================================================================

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { AuditLogEntry, RoleCode, UserAccount } from '../types/domain';
import { createInitialMockDb, type MockDatabaseState } from '../mocks/seedData';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
}

export interface SubmissionReceipt {
  requestCode: string;
  lookupToken: string;
  serviceType: string;
  customerName: string;
  submittedAt: string;
}

interface AppStoreContextValue {
  db: MockDatabaseState;
  setDb: React.Dispatch<React.SetStateAction<MockDatabaseState>>;
  currentUser: UserAccount | null; // null khi ở vai trò GST công khai chưa đăng nhập
  activeRoles: RoleCode[];
  snapshotAt: Date;
  sessionRemainingMinutes: number;
  sessionExpiredBanner: boolean;
  lastSubmissionReceipt: SubmissionReceipt | null;
  setLastSubmissionReceipt: (receipt: SubmissionReceipt | null) => void;
  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
  refreshSnapshot: () => void;
  switchPresetAccount: (username: string | 'GST') => void;
  toggleSimulatedRole: (role: RoleCode) => void;
  loginWithCredentials: (
    username: string,
    password: string
  ) => { ok: boolean; error?: string; lockedUntil?: string | null };
  logoutToPublic: () => void;
  simulateSessionWarning: () => void;
  simulateSessionExpired: () => void;
  renewSession: () => void;
  resetDemoData: () => void;
  appendAudit: (entry: Omit<AuditLogEntry, 'id' | 'createdAt' | 'actorName' | 'actorRoles'>) => void;
}

const AppStoreContext = createContext<AppStoreContextValue | null>(null);

export const AppStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [db, setDb] = useState<MockDatabaseState>(() => createInitialMockDb());
  // Mặc định khi mở cổng công khai là Khách chưa đăng nhập (GST)
  const [currentUserId, setCurrentUserId] = useState<number | null>(null);
  const [customRolesOverride, setCustomRolesOverride] = useState<RoleCode[] | null>(null);
  const [snapshotAt, setSnapshotAt] = useState<Date>(() => new Date());
  const [sessionRemainingMinutes, setSessionRemainingMinutes] = useState<number>(30);
  const [sessionExpiredBanner, setSessionExpiredBanner] = useState<boolean>(false);
  const [lastSubmissionReceipt, setLastSubmissionReceipt] = useState<SubmissionReceipt | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const currentUser = useMemo(
    () => (currentUserId ? db.users.find((u) => u.id === currentUserId) ?? null : null),
    [db.users, currentUserId]
  );

  const activeRoles: RoleCode[] = useMemo(() => {
    if (customRolesOverride && customRolesOverride.length > 0) return customRolesOverride;
    if (!currentUser) return ['GST'];
    return currentUser.roles.length > 0 ? currentUser.roles : ['GST'];
  }, [currentUser, customRolesOverride]);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshSnapshot = useCallback(() => {
    setSnapshotAt(new Date());
    pushToast({
      type: 'info',
      title: 'Đã làm mới dữ liệu Snapshot',
      message: 'Số liệu tức thời đã cập nhật theo múi giờ Asia/Ho_Chi_Minh.',
    });
  }, [pushToast]);

  const switchPresetAccount = useCallback(
    (username: string | 'GST') => {
      setCustomRolesOverride(null);
      setSessionExpiredBanner(false);
      setSessionRemainingMinutes(30);
      if (username === 'GST') {
        setCurrentUserId(null);
        pushToast({
          type: 'info',
          title: 'Chuyển sang chế độ Khách công khai (GST)',
          message: 'Hiển thị cổng thông tin dịch vụ, gửi yêu cầu và tra cứu bằng token.',
        });
        return;
      }
      const found = db.users.find((u) => u.username === username);
      if (found) {
        if (found.status === 'LOCKED') {
          pushToast({
            type: 'error',
            title: 'Tài khoản đang bị khóa (LOCKED)',
            message: `Tài khoản "${found.username}" không thể kích hoạt phiên làm việc.`,
          });
          return;
        }
        setCurrentUserId(found.id);
        setSnapshotAt(new Date());
        pushToast({
          type: 'success',
          title: `Đang mô phỏng: ${found.displayName}`,
          message: `Vai trò hiệu lực: ${found.roles.join(' + ')}`,
        });
      }
    },
    [db.users, pushToast]
  );

  const toggleSimulatedRole = useCallback(
    (role: RoleCode) => {
      if (role === 'GST') {
        setCurrentUserId(null);
        setCustomRolesOverride(['GST']);
        return;
      }
      const base = activeRoles.filter((r) => r !== 'GST');
      const exists = base.includes(role);
      const next = exists ? base.filter((r) => r !== role) : [...base, role];
      if (next.length === 0) {
        pushToast({
          type: 'warning',
          title: 'Cần giữ ít nhất 1 vai trò nội bộ',
          message: 'Hoặc chọn GST để quay về chế độ Khách công khai.',
        });
        return;
      }
      if (!currentUserId) {
        setCurrentUserId(1);
      }
      setCustomRolesOverride(next);
      setSnapshotAt(new Date());
      pushToast({
        type: 'info',
        title: 'Đã cập nhật tổ hợp Đa vai trò',
        message: `Quyền hiệu lực mới: ${next.join(' + ')}`,
      });
    },
    [activeRoles, currentUserId, pushToast]
  );

  const loginWithCredentials = useCallback(
    (username: string, password: string) => {
      const cleanUser = username.trim().toLowerCase();
      const target = db.users.find((u) => u.username.toLowerCase() === cleanUser);
      if (!target) {
        return { ok: false, error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' };
      }
      if (target.status === 'LOCKED') {
        return {
          ok: false,
          error: 'Tài khoản này đã bị Quản trị viên khóa (LOCKED). Vui lòng liên hệ ADM.',
        };
      }
      if (target.lockedUntil && new Date(target.lockedUntil).getTime() > Date.now()) {
        return {
          ok: false,
          error: 'Tài khoản đang bị khóa tạm thời 15 phút do nhập sai mật khẩu quá 5 lần.',
          lockedUntil: target.lockedUntil,
        };
      }

      if (target.password !== password) {
        const nextFails = target.failedLogins + 1;
        const shouldTempLock = nextFails >= 5;
        const lockedUntilIso = shouldTempLock
          ? new Date(Date.now() + 15 * 60 * 1000).toISOString()
          : null;

        setDb((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.id === target.id
              ? {
                  ...u,
                  failedLogins: nextFails,
                  failedWindowStart: u.failedWindowStart ?? new Date().toISOString(),
                  lockedUntil: lockedUntilIso,
                }
              : u
          ),
        }));

        if (shouldTempLock) {
          return {
            ok: false,
            error: 'Đã nhập sai 5 lần liên tiếp! Tài khoản bị khóa tạm thời trong 15 phút.',
            lockedUntil: lockedUntilIso,
          };
        }
        return {
          ok: false,
          error: `Mật khẩu không đúng (Lần sai ${nextFails}/5 trong 15 phút).`,
        };
      }

      // Đăng nhập thành công
      setDb((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === target.id
            ? {
                ...u,
                failedLogins: 0,
                failedWindowStart: null,
                lockedUntil: null,
                lastLoginAt: new Date().toISOString(),
              }
            : u
        ),
      }));
      setCurrentUserId(target.id);
      setCustomRolesOverride(null);
      setSessionRemainingMinutes(30);
      setSessionExpiredBanner(false);
      setSnapshotAt(new Date());
      pushToast({
        type: 'success',
        title: `Xin chào, ${target.displayName}`,
        message: `Đăng nhập thành công với vai trò ${target.roles.join(', ')}.`,
      });
      return { ok: true };
    },
    [db.users, pushToast]
  );

  const logoutToPublic = useCallback(() => {
    setCurrentUserId(null);
    setCustomRolesOverride(null);
    setSessionExpiredBanner(false);
    pushToast({
      type: 'info',
      title: 'Đã đăng xuất phiên làm việc',
      message: 'Bạn đang ở chế độ Khách truy cập công khai (GST).',
    });
  }, [pushToast]);

  const simulateSessionWarning = useCallback(() => {
    setSessionRemainingMinutes(3);
    setSessionExpiredBanner(false);
    pushToast({
      type: 'warning',
      title: 'Cảnh báo sắp hết phiên (còn 3 phút)',
      message: 'Phiên không tương tác sẽ tự động đóng sau 30 phút theo chính sách bảo mật.',
    });
  }, [pushToast]);

  const simulateSessionExpired = useCallback(() => {
    setSessionRemainingMinutes(0);
    setSessionExpiredBanner(true);
  }, []);

  const renewSession = useCallback(() => {
    setSessionRemainingMinutes(30);
    setSessionExpiredBanner(false);
    pushToast({
      type: 'success',
      title: 'Đã gia hạn phiên làm việc (30 phút)',
    });
  }, [pushToast]);

  const appendAudit = useCallback(
    (entry: Omit<AuditLogEntry, 'id' | 'createdAt' | 'actorName' | 'actorRoles'>) => {
      const actorName = currentUser?.displayName ?? 'Người dùng mô phỏng';
      setDb((prev) => ({
        ...prev,
        auditLogs: [
          {
            ...entry,
            id: prev.auditLogs.length + 1,
            actorName,
            actorRoles: activeRoles,
            createdAt: new Date().toISOString(),
          },
          ...prev.auditLogs,
        ],
      }));
      setSnapshotAt(new Date());
    },
    [activeRoles, currentUser]
  );

  const resetDemoData = useCallback(() => {
    setDb(createInitialMockDb());
    setSnapshotAt(new Date());
    setSessionRemainingMinutes(30);
    setSessionExpiredBanner(false);
    pushToast({
      type: 'success',
      title: 'Đã khôi phục dữ liệu mẫu ban đầu',
      message: 'Toàn bộ trạng thái đơn, chuyến, kho và công nợ đã quay về mốc chuẩn.',
    });
  }, [pushToast]);

  const value: AppStoreContextValue = {
    db,
    setDb,
    currentUser,
    activeRoles,
    snapshotAt,
    sessionRemainingMinutes,
    sessionExpiredBanner,
    lastSubmissionReceipt,
    setLastSubmissionReceipt,
    toasts,
    pushToast,
    dismissToast,
    refreshSnapshot,
    switchPresetAccount,
    toggleSimulatedRole,
    loginWithCredentials,
    logoutToPublic,
    simulateSessionWarning,
    simulateSessionExpired,
    renewSession,
    resetDemoData,
    appendAudit,
  };

  return <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>;
};

export function useAppStore(): AppStoreContextValue {
  const ctx = useContext(AppStoreContext);
  if (!ctx) throw new Error('useAppStore must be used inside AppStoreProvider');
  return ctx;
}
