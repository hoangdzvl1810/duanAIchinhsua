// ============================================================================
// MÀN HÌNH ĐĂNG NHẬP NỘI BỘ (ADM-01) — SPLIT-SCREEN LOGISTICS SHOWCASE
// - Cột trái: Không gian hình ảnh biểu trưng ngành Vận tải – Đội xe – Kho bãi
//   sống động (kết hợp ảnh cảng container, đội xe tải & kho trung chuyển hiện đại).
// - Cột phải: Biểu mẫu đăng nhập tinh tế, mềm mại, có ẩn/hiện mật khẩu,
//   kiểm soát khóa tạm 5 lần sai / 15 phút, cảnh báo hết phiên 30 phút và dải
//   chọn nhanh vai trò gọn đẹp.
// ============================================================================

import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Truck,
  User,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import { formatDateTimeVN } from '../../utils/format';

export const LoginPage: React.FC = () => {
  const { db, sessionExpiredBanner, loginWithCredentials } = useAppStore();
  const navigate = useNavigate();

  const [username, setUsername] = useState('sal');
  const [password, setPassword] = useState('Sal@12345');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockedUntilIso, setLockedUntilIso] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = loginWithCredentials(username, password);
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Đăng nhập thất bại.');
      setLockedUntilIso(res.lockedUntil ?? null);
      return;
    }
    setErrorMsg(null);
    setLockedUntilIso(null);
    navigate('/app');
  };

  const quickFillAndLogin = (u: string, p: string) => {
    setUsername(u);
    setPassword(p);
    const res = loginWithCredentials(u, p);
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Đăng nhập thất bại.');
      setLockedUntilIso(res.lockedUntil ?? null);
      return;
    }
    setErrorMsg(null);
    setLockedUntilIso(null);
    navigate('/app');
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-white">
      {/* CỘT TRÁI (7/12): KHÔNG GIAN HÌNH ẢNH BIỂU TRƯNG NGÀNH LOGISTICS HIỆN ĐẠI */}
      <div className="relative hidden lg:flex lg:col-span-7 flex-col justify-between overflow-hidden bg-[#071930] p-10 xl:p-14 text-white">
        {/* Ảnh nền chính sắc nét: Cảng & Chuỗi cung ứng lúc hoàng hôn */}
        <img
          src="/assets/img/hero-port-sunset.jpg"
          alt="Cảng biển và trung tâm điều phối vận tải Logistics Ops"
          className="absolute inset-0 h-full w-full object-cover object-center scale-105"
        />
        {/* Lớp phủ chuyển sắc sâu tạo độ nổi cho chữ và các thẻ ảnh nổi */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(135deg, rgba(7, 25, 48, 0.93) 0%, rgba(0, 51, 102, 0.80) 52%, rgba(9, 30, 58, 0.62) 100%)',
          }}
          aria-hidden="true"
        />

        {/* Họa tiết đường tuyến vận tải trang trí tinh tế */}
        <svg
          className="pointer-events-none absolute right-0 top-0 h-full w-full opacity-15"
          viewBox="0 0 800 800"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M-50 620 C 180 460, 380 690, 620 420 C 720 310, 780 180, 860 90"
            stroke="#ff9d2e"
            strokeWidth="2.5"
            strokeDasharray="8 8"
          />
          <circle cx="230" cy="535" r="6" fill="#ff9d2e" />
          <circle cx="620" cy="420" r="8" fill="#38bdf8" />
        </svg>

        {/* Thanh thương hiệu phía trên */}
        <div className="relative z-10 flex items-center justify-between">
          <Link to="/" className="inline-flex items-center gap-3 group">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#ff8800] to-[#ff6a00] text-white shadow-lg shadow-orange-500/30 transition-transform group-hover:scale-105">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <span className="block text-lg font-bold tracking-tight text-white leading-none">
                Logistics Ops
              </span>
              <span className="block text-xs text-blue-200/90 mt-1">
                Vận tải · Thuê xe · Kho trung chuyển
              </span>
            </div>
          </Link>

          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-white/20"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Về Cổng Website Công khai</span>
          </Link>
        </div>

        {/* Cụm thông điệp & Bộ sưu tập thẻ ảnh Logistics biểu trưng ở giữa */}
        <div className="relative z-10 my-auto py-8 space-y-7">
          <div className="max-w-xl space-y-3.5">
            <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/35 bg-amber-500/15 px-3.5 py-1 text-xs font-semibold text-amber-300 backdrop-blur-md">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-soft-pulse" />
              Trung tâm Điều hành Chuỗi cung ứng Tích hợp
            </span>
            <h2 className="text-3xl xl:text-4xl font-extrabold leading-[1.2] text-white">
              Kết nối liền mạch Đội xe vận tải &amp; Hệ thống kho bãi hiện đại
            </h2>
            <p className="text-sm xl:text-base text-blue-100/90 leading-relaxed">
              Kiểm soát xuyên suốt từ báo giá thương mại, điều phối phương tiện chống trùng lịch, quản lý lô hàng theo đơn vị đếm độc lập đến đối soát công nợ minh bạch.
            </p>
          </div>

          {/* 3 Thẻ Hình ảnh Biểu trưng Ngành Logistics xếp lớp nghệ thuật */}
          <div className="grid grid-cols-3 gap-4 max-w-2xl">
            <div className="group overflow-hidden rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md shadow-xl transition-transform duration-300 hover:-translate-y-1">
              <div className="relative h-28 overflow-hidden">
                <img
                  src="/assets/img/svc-transport.jpg"
                  alt="Đội xe vận tải đường bộ"
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#071930]/85 via-transparent to-transparent" />
                <span className="absolute bottom-2 left-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                  <Truck className="h-3.5 w-3.5" />
                  Đội xe 1–15 tấn
                </span>
              </div>
              <div className="p-3">
                <p className="text-xs font-semibold text-white">Điều phối &amp; POD</p>
                <p className="text-[11px] text-blue-100/80 mt-0.5 leading-snug">
                  Theo dõi 4 mốc giao nhận thực tế
                </p>
              </div>
            </div>

            <div className="group overflow-hidden rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md shadow-xl transition-transform duration-300 hover:-translate-y-1">
              <div className="relative h-28 overflow-hidden">
                <img
                  src="/assets/img/svc-warehouse.jpg"
                  alt="Kho bãi trung chuyển tiêu chuẩn"
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#071930]/85 via-transparent to-transparent" />
                <span className="absolute bottom-2 left-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                  <Boxes className="h-3.5 w-3.5" />
                  Kho trung chuyển
                </span>
              </div>
              <div className="p-3">
                <p className="text-xs font-semibold text-white">Quản lý Lô &amp; Kệ</p>
                <p className="text-[11px] text-blue-100/80 mt-0.5 leading-snug">
                  Kiểm tồn độc lập từng đơn vị
                </p>
              </div>
            </div>

            <div className="group overflow-hidden rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md shadow-xl transition-transform duration-300 hover:-translate-y-1">
              <div className="relative h-28 overflow-hidden">
                <img
                  src="/assets/img/svc-rental.jpg"
                  alt="Cho thuê xe thương mại tự lái"
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#071930]/85 via-transparent to-transparent" />
                <span className="absolute bottom-2 left-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Thuê xe thương mại
                </span>
              </div>
              <div className="p-3">
                <p className="text-xs font-semibold text-white">Bàn giao chuẩn xác</p>
                <p className="text-[11px] text-blue-100/80 mt-0.5 leading-snug">
                  Đối soát Odo, nhiên liệu &amp; lịch xe
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Chân cột trái: Cam kết vận hành */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 border-t border-white/15 pt-5 text-xs text-blue-100/85">
          <div className="flex items-center gap-5">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              Phân quyền RBAC đa vai trò
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              Nhật ký Audit Log bất biến
            </span>
          </div>
          <span className="text-white/60">Múi giờ chuẩn: Asia/Ho_Chi_Minh</span>
        </div>
      </div>

      {/* CỘT PHẢI (5/12): BIỂU MẪU ĐĂNG NHẬP SANG TRỌNG, MỀM MẠI */}
      <div className="lg:col-span-5 flex flex-col justify-between bg-slate-50/60 px-5 py-8 sm:px-10 lg:px-11 xl:px-14">
        {/* Banner ảnh thu gọn trên Mobile (< 1024px) */}
        <div className="lg:hidden relative mb-6 overflow-hidden rounded-2xl bg-[#091e3a] p-5 text-white">
          <img
            src="/assets/img/hero-logistics.jpg"
            alt="Logistics Ops"
            className="absolute inset-0 h-full w-full object-cover opacity-35"
          />
          <div className="relative z-10 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ff8800] text-white">
                <Truck className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-bold">Logistics Ops TMS</p>
                <p className="text-[11px] text-blue-200">Hệ thống điều hành nội bộ</p>
              </div>
            </div>
            <Link
              to="/"
              className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium text-white"
            >
              ← Trang chủ
            </Link>
          </div>
        </div>

        <div className="my-auto mx-auto w-full max-w-md space-y-6">
          {/* Tiêu đề chào mừng */}
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-200/80 px-3 py-1 text-xs font-semibold text-[#003366]">
              <Lock className="h-3 w-3" />
              Cổng đăng nhập nhân sự nội bộ
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#091e3a]">
              Chào mừng quay trở lại
            </h1>
            <p className="text-sm text-slate-500 leading-relaxed">
              Đăng nhập bằng tài khoản được cấp để truy cập bàn làm việc theo vai trò của bạn.
            </p>
          </div>

          {sessionExpiredBanner && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <Clock className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <span>
                <strong>Phiên làm việc đã hết hạn:</strong> Hệ thống tự động đăng xuất sau{' '}
                <strong>30 phút</strong> không tương tác. Vui lòng đăng nhập lại.
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900 shadow-2xs">
              {lockedUntilIso ? (
                <Lock className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              ) : (
                <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              )}
              <div>
                <p className="font-semibold">{errorMsg}</p>
                {lockedUntilIso && (
                  <p className="mt-1 font-mono-num text-[11px] text-rose-700">
                    Mở khóa tự động lúc: {formatDateTimeVN(lockedUntilIso)} (15 phút)
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Form chính */}
          <form
            onSubmit={handleSubmit}
            className="rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-7 shadow-sm space-y-4"
          >
            <div>
              <label htmlFor="lg-user" className="block text-xs sm:text-sm font-semibold text-slate-700">
                Tên đăng nhập
              </label>
              <div className="relative mt-1.5">
                <User className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  id="lg-user"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Nhập mã tài khoản..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50/50 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:border-[#003366] focus:bg-white focus:outline-none"
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="lg-pass" className="block text-xs sm:text-sm font-semibold text-slate-700">
                Mật khẩu
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  id="lg-pass"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50/50 pl-10 pr-10 py-2.5 text-sm text-slate-900 transition-colors focus:border-[#003366] focus:bg-white focus:outline-none"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="cursor-pointer absolute right-3 top-2.5 rounded-lg p-1 text-slate-400 hover:text-slate-700"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-600 pt-0.5">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#003366]"
                />
                <span>Ghi nhớ tài khoản</span>
              </label>
              <span className="text-slate-400">Tự khóa tạm nếu sai 5 lần</span>
            </div>

            <button
              type="submit"
              className="group w-full cursor-pointer inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#003366] to-[#0f447a] px-5 py-3 text-sm font-semibold text-white shadow-md shadow-blue-900/20 transition-all hover:from-[#ff8800] hover:to-[#ff6a00] hover:shadow-orange-500/30"
            >
              <span>Đăng nhập hệ thống</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </button>
          </form>

          {/* Khối chọn nhanh tài khoản mẫu gọn đẹp, tinh tế */}
          <div className="rounded-2xl border border-slate-200/90 bg-white/90 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Sparkles className="h-3.5 w-3.5 text-orange-500" />
                Chọn nhanh tài khoản theo vai trò
              </span>
              <span className="text-[11px] text-slate-400">1-click đăng nhập</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {db.users.map((u) => {
                const isLocked = u.status === 'LOCKED';
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => quickFillAndLogin(u.username, u.password)}
                    className={`cursor-pointer flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition-all ${
                      isLocked
                        ? 'border-rose-200 bg-rose-50/50 hover:bg-rose-50'
                        : username === u.username
                        ? 'border-[#003366] bg-blue-50/60'
                        : 'border-slate-200 bg-slate-50/50 hover:border-slate-300 hover:bg-white'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="font-mono-num text-xs font-bold text-slate-900">
                        {u.username}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          isLocked
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-[#003366]/10 text-[#003366]'
                        }`}
                      >
                        {isLocked ? 'LOCKED' : u.roles.join('+')}
                      </span>
                    </div>
                    <span className="mt-0.5 w-full truncate text-[11px] text-slate-500">
                      {u.displayName}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-slate-400">
          © 2026 Logistics Ops Enterprise TMS · Bảo mật phiên làm việc tiêu chuẩn doanh nghiệp
        </p>
      </div>
    </div>
  );
};
