// ============================================================================
// PUBLIC WEBSITE LAYOUT — Phong cách thương mại giàu hình ảnh, ấm áp & mềm mại
// Bao gồm: Header chuẩn thương hiệu, dải Đối tác & Ý kiến khách hàng có ảnh chân dung
// thực tế (Pre-Footer Proof Band) và Footer 4 cột màu Navy sang trọng.
// ============================================================================

import React, { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  Box,
  Briefcase,
  Globe,
  Layers,
  LogIn,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  PhoneCall,
  Send,
  Share2,
  ShieldCheck,
  Star,
  Truck,
  Video,
  X,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';

export const PublicLayout: React.FC = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { db, currentUser } = useAppStore();
  const location = useLocation();

  // Ẩn khối đối tác/đánh giá ở trang xác nhận mã bí mật để khách tập trung lưu token
  const hideProofBand = location.pathname.startsWith('/yeu-cau/xac-nhan');

  const navItems = [
    { to: '/', label: 'Trang chủ', end: true },
    { to: '/gioi-thieu', label: 'Giới thiệu' },
    { to: '/dich-vu', label: 'Dịch vụ' },
    { to: '/tra-cuu', label: 'Tra cứu' },
    { to: '/lien-he', label: 'Liên hệ' },
  ];

  const partners = [
    { name: 'VinaSteel Corp', icon: Layers },
    { name: 'Mekong Agro', icon: ShieldCheck },
    { name: 'VietRetail Group', icon: Briefcase },
    { name: 'Pacific Port', icon: Globe },
    { name: 'TechBuild VN', icon: Box },
    { name: 'Lotus Foods', icon: Award },
  ];

  const testimonials = [
    {
      quote:
        '“Lịch xe luôn chuẩn xác, không còn tình trạng trễ chuyến giờ cao điểm. Hệ thống cập nhật biên bản giao nhận rất minh bạch.”',
      name: 'Trần Minh Quân',
      role: 'Giám đốc Chuỗi cung ứng · VinaSteel',
      avatar: '/assets/img/staff-1.jpg',
    },
    {
      quote:
        '“Dịch vụ kho trung chuyển kết hợp xuất hàng từng phần nối chuyến vận tải giúp chúng tôi tối ưu đáng kể chi phí phân phối.”',
      name: 'Lê Thanh Thảo',
      role: 'Trưởng phòng Kho vận · VietRetail',
      avatar: '/assets/img/staff-4.jpg',
    },
    {
      quote:
        '“Thuê xe tải tự lái bàn giao rõ ràng từ số km đến hiện trạng xe, báo giá trọn gói không phát sinh chi phí ngoài dự kiến.”',
      name: 'Nguyễn Hoàng Nam',
      role: 'Điều hành Vận tải · Mekong Agro',
      avatar: '/assets/img/staff-3.jpg',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-800 overflow-x-hidden">
      {/* Thanh tiện ích mỏng phía trên */}
      <div className="bg-[#091e3a] text-slate-200 border-b border-white/10">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-2 text-xs">
          <div className="flex items-center gap-4 truncate">
            <span className="inline-flex items-center gap-1.5 font-medium text-amber-300">
              <PhoneCall className="h-3.5 w-3.5 shrink-0" />
              {db.siteSettings.hotline}
            </span>
            <span className="hidden md:inline text-white/25">•</span>
            <span className="hidden md:inline text-slate-300 truncate">
              {db.siteSettings.workingHours}
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-2 text-slate-300 ml-auto">
            <Mail className="h-3.5 w-3.5 text-amber-300" />
            <span>{db.siteSettings.email}</span>
          </div>
        </div>
      </div>

      {/* Header điều hướng chính mềm mại, thanh thoát */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md shadow-2xs">
        <div className="mx-auto flex h-[68px] max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-3 min-w-0 group">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#003366] to-[#0f447a] text-white shadow-sm transition-transform group-hover:scale-105">
              <Truck className="h-5 w-5 text-amber-300" />
            </div>
            <div className="truncate">
              <span className="block text-base sm:text-lg font-bold tracking-tight text-[#091e3a] leading-none">
                Logistics Ops
              </span>
              <span className="block text-[11px] text-slate-500 mt-1 truncate">
                Vận tải · Thuê xe · Kho trung chuyển
              </span>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-1.5" aria-label="Điều hướng chính">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `rounded-full px-4 py-2 text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-[#003366]/8 text-[#003366] font-semibold'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-[#091e3a]'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              to="/yeu-cau"
              className="hidden sm:inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#ff8800] to-[#ff6a00] px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-md shadow-orange-500/25 transition-all hover:-translate-y-0.5 hover:shadow-lg hover:shadow-orange-500/35"
            >
              <span>Gửi yêu cầu</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              to={currentUser ? '/app' : '/login'}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-[#091e3a] transition-all hover:border-[#003366] hover:bg-[#003366]/5 hover:text-[#003366]"
            >
              <LogIn className="h-4 w-4 text-[#003366]" />
              <span>{currentUser ? 'Vào hệ thống' : 'Đăng nhập'}</span>
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden cursor-pointer rounded-xl border border-slate-200 p-2 text-slate-700 hover:bg-slate-100"
              aria-label="Mở menu điều hướng"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer cho màn hình 390px */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-1.5 shadow-xl">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium ${
                    isActive
                      ? 'bg-blue-50 text-[#003366] font-semibold'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`
                }
              >
                <span>{item.label}</span>
                <ArrowRight className="h-4 w-4 opacity-50" />
              </NavLink>
            ))}
            <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-2.5">
              <Link
                to="/yeu-cau"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#ff8800] to-[#ff6a00] px-3 py-2.5 text-xs font-semibold text-white shadow-sm"
              >
                <Send className="h-3.5 w-3.5" />
                Gửi yêu cầu
              </Link>
              <Link
                to="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800"
              >
                Đăng nhập
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* Nội dung trang */}
      <main className="flex-1">
        <Outlet />
      </main>

      {/* DẢI KHÁCH HÀNG ĐỐI TÁC & ĐÁNH GIÁ CÓ ẢNH THỰC TẾ (PRE-FOOTER PROOF BAND) */}
      {!hideProofBand && (
        <section className="bg-[#f4f7fb] border-t border-slate-200/80 py-14 sm:py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-12">
            {/* Đối tác đồng hành */}
            <div className="border-b border-slate-200/80 pb-11 text-center">
              <p className="text-xs font-semibold uppercase tracking-widest text-slate-500 mb-5">
                Khách hàng &amp; Đối tác đồng hành
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {partners.map((p) => {
                  const Icon = p.icon;
                  return (
                    <div
                      key={p.name}
                      className="flex items-center justify-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3.5 py-3 text-xs sm:text-sm font-semibold text-slate-700 shadow-2xs transition-all hover:-translate-y-0.5 hover:border-blue-200 hover:text-[#003366]"
                    >
                      <Icon className="h-4 w-4 text-[#003366] shrink-0" />
                      <span className="truncate">{p.name}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Ý kiến khách hàng kèm ảnh chân dung */}
            <div className="space-y-7">
              <div className="text-center max-w-2xl mx-auto">
                <span className="inline-block rounded-full bg-orange-100/80 px-3.5 py-1 text-xs font-semibold text-orange-700">
                  Đánh giá thực tế
                </span>
                <h2 className="mt-2 text-2xl sm:text-3xl font-bold text-[#091e3a]">
                  Ý kiến khách hàng doanh nghiệp
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {testimonials.map((t) => (
                  <article
                    key={t.name}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm transition-all hover:-translate-y-1 hover:shadow-md"
                  >
                    <div className="space-y-3.5">
                      <div className="flex items-center gap-1 text-amber-400" aria-label="5 sao">
                        {[...Array(5)].map((_, idx) => (
                          <Star key={idx} className="h-4 w-4 fill-amber-400 text-amber-400" />
                        ))}
                      </div>
                      <p className="text-sm text-slate-600 leading-relaxed italic">{t.quote}</p>
                    </div>

                    <div className="mt-6 flex items-center gap-3.5 pt-4 border-t border-slate-100">
                      <img
                        src={t.avatar}
                        alt={t.name}
                        loading="lazy"
                        className="h-12 w-12 rounded-full object-cover ring-2 ring-orange-200"
                      />
                      <div>
                        <strong className="block text-sm font-bold text-[#091e3a]">{t.name}</strong>
                        <span className="block text-xs text-slate-500 mt-0.5">{t.role}</span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* FOOTER 4 CỘT PHONG CÁCH NAVY SANG TRỌNG */}
      <footer className="bg-[#091e3a] text-slate-300">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-12 sm:py-14">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-sm">
            {/* Cột 1: Về chúng tôi */}
            <div className="space-y-3.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                Về chúng tôi
              </h4>
              <Link to="/" className="inline-flex items-center gap-2.5 text-white font-bold text-base">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-amber-300">
                  <Truck className="h-4 w-4" />
                </span>
                <span>Logistics Ops</span>
              </Link>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                Giải pháp vận tải hàng hóa, cho thuê xe thương mại và kho trung chuyển chuyên nghiệp — chuẩn hóa quy trình, an toàn trên mọi hành trình.
              </p>
            </div>

            {/* Cột 2: Điều hướng */}
            <div className="space-y-3.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                Điều hướng
              </h4>
              <ul className="space-y-2 text-xs sm:text-sm text-slate-300">
                <li>
                  <Link to="/" className="hover:text-amber-300 transition-colors">
                    Trang chủ
                  </Link>
                </li>
                <li>
                  <Link to="/gioi-thieu" className="hover:text-amber-300 transition-colors">
                    Giới thiệu công ty
                  </Link>
                </li>
                <li>
                  <Link to="/dich-vu" className="hover:text-amber-300 transition-colors">
                    Dịch vụ &amp; Bảng giá tham khảo
                  </Link>
                </li>
                <li>
                  <Link to="/tra-cuu" className="hover:text-amber-300 transition-colors">
                    Tra cứu vận đơn (PUB-04)
                  </Link>
                </li>
                <li>
                  <Link to="/yeu-cau" className="hover:text-amber-300 transition-colors">
                    Gửi yêu cầu báo giá (PUB-02)
                  </Link>
                </li>
                <li>
                  <Link to="/lien-he" className="hover:text-amber-300 transition-colors">
                    Liên hệ hỗ trợ
                  </Link>
                </li>
              </ul>
            </div>

            {/* Cột 3: Thông tin liên hệ */}
            <div className="space-y-3.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                Thông tin liên hệ
              </h4>
              <ul className="space-y-2.5 text-xs sm:text-sm text-slate-300">
                <li className="flex items-start gap-2.5">
                  <MapPin className="h-4 w-4 text-amber-400 shrink-0 mt-1" />
                  <span>{db.siteSettings.warehouseAddress}</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <PhoneCall className="h-4 w-4 text-amber-400 shrink-0" />
                  <span>Hotline: {db.siteSettings.hotline}</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Mail className="h-4 w-4 text-amber-400 shrink-0" />
                  <span>Email: {db.siteSettings.email}</span>
                </li>
              </ul>
            </div>

            {/* Cột 4: Kết nối */}
            <div className="space-y-3.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                Kết nối trực tuyến
              </h4>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                Kết nối với đội ngũ tư vấn Logistics Ops để cập nhật lịch tuyến vận tải và chính sách kho bãi mới nhất.
              </p>
              <div className="flex items-center gap-2.5 pt-1">
                {[Globe, Share2, Video, MessageCircle].map((Icon, i) => (
                  <Link
                    key={i}
                    to="/lien-he"
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-300 transition-all hover:-translate-y-0.5 hover:border-amber-400 hover:bg-amber-500 hover:text-slate-950"
                  >
                    <Icon className="h-4 w-4" />
                  </Link>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-10 border-t border-white/10 pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
            <span>
              © 2026 <strong className="text-slate-200">Logistics Ops</strong> · Vận tải hàng hóa · Cho thuê xe · Kho trung chuyển
            </span>
            <div className="flex items-center gap-3">
              <Link to="/gioi-thieu" className="hover:text-white">
                Giới thiệu
              </Link>
              <span>·</span>
              <Link to="/dich-vu" className="hover:text-white">
                Dịch vụ
              </Link>
              <span>·</span>
              <Link to="/lien-he" className="hover:text-white">
                Liên hệ
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
