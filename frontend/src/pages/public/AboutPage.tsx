// ============================================================================
// TRANG GIỚI THIỆU CÔNG TY (/gioi-thieu) — GIÀU HÌNH ẢNH & ĐỘI NGŨ THỰC TẾ
// ============================================================================

import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Clock,
  Compass,
  CreditCard,
  Globe,
  ShieldCheck,
  Target,
  Users,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';

export const AboutPage: React.FC = () => {
  const { db } = useAppStore();
  const aboutCms = db.contentPages.find((p) => p.slug === 'about' && p.status === 'PUBLISHED');

  const pillars = [
    {
      icon: Compass,
      title: 'Tầm nhìn',
      desc: 'Trở thành nền tảng dịch vụ vận tải, cho thuê xe thương mại và kho trung chuyển chuẩn mực hàng đầu, kết nối liền mạch chuỗi cung ứng nội địa cho doanh nghiệp Việt Nam.',
    },
    {
      icon: Target,
      title: 'Sứ mệnh',
      desc: 'Chuẩn hóa toàn bộ quy trình báo giá, điều phối nguồn lực, lưu kho và nghiệm thu bằng dữ liệu minh bạch, giúp khách hàng tiết kiệm thời gian và kiểm soát rủi ro tuyệt đối.',
    },
    {
      icon: Users,
      title: 'Đội ngũ tận tâm',
      desc: 'Tập hợp đội ngũ chuyên viên điều vận, nhân sự quản lý kho bãi và tài xế giàu kinh nghiệm thực chiến, làm việc trách nhiệm trên từng kiện hàng và chuyến xe.',
    },
  ];

  const whyUs = [
    {
      icon: Globe,
      title: 'Mạng lưới liên tỉnh rộng khắp',
      bullets: [
        'Kết nối 63 tỉnh thành và các cụm KCN, cảng biển trọng điểm',
        'Linh hoạt ghép tuyến vận tải và lưu kho trung chuyển ngắn hạn',
      ],
    },
    {
      icon: ShieldCheck,
      title: 'An toàn & Bảo mật chứng từ',
      bullets: [
        'Lưu trữ hình ảnh bằng chứng giao nhận (POD) từng chặng',
        'Tra cứu tiến độ riêng tư bằng mã Token bảo mật một chiều',
      ],
    },
    {
      icon: Clock,
      title: 'Đúng hẹn & Không trùng lịch',
      bullets: [
        'Hệ thống giữ lịch xe tự động chống xung đột lịch trình',
        'Đội xe đa tải trọng bảo dưỡng định kỳ sẵn sàng 24/7',
      ],
    },
    {
      icon: CreditCard,
      title: 'Chi phí minh bạch rõ ràng',
      bullets: [
        'Báo giá chi tiết từng dòng hạng mục theo phiên bản',
        'Mọi phụ phí phát sinh đều cần bằng chứng và phê duyệt trước',
      ],
    },
  ];

  const teamMembers = [
    {
      name: 'Hoàng Minh Quân',
      role: 'Giám đốc Điều hành Vận tải',
      img: '/assets/img/staff-1.jpg',
    },
    {
      name: 'Nguyễn Phương Thảo',
      role: 'Trưởng bộ phận Tư vấn & Báo giá',
      img: '/assets/img/staff-2.jpg',
    },
    {
      name: 'Trần Quốc Bảo',
      role: 'Quản lý Đội xe & Điều phối 24/7',
      img: '/assets/img/staff-3.jpg',
    },
    {
      name: 'Lê Hoàng Mai',
      role: 'Giám sát Kho trung chuyển Sóng Thần',
      img: '/assets/img/staff-4.jpg',
    },
  ];

  return (
    <div>
      {/* Sub-Hero Banner có ảnh nền */}
      <section className="relative overflow-hidden bg-[#091e3a] py-14 sm:py-20 text-white">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: "url('/assets/img/hero-logistics.jpg')" }}
          aria-hidden="true"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(110deg, rgba(9, 30, 58, 0.92) 0%, rgba(0, 51, 102, 0.78) 100%)',
          }}
          aria-hidden="true"
        />
        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 space-y-3">
          <span className="inline-block rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold text-amber-300">
            Về Logistics Ops
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-white max-w-3xl">
            {aboutCms?.title ?? 'Đối tác vận tải & kho vận tin cậy của doanh nghiệp'}
          </h1>
          <p className="text-sm sm:text-base text-blue-100/95 max-w-2xl leading-relaxed">
            {aboutCms?.body}
          </p>
        </div>
      </section>

      {/* 3 Core Pillars */}
      <section className="py-14 sm:py-18 bg-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-14">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {pillars.map((p) => {
              const Icon = p.icon;
              return (
                <article
                  key={p.title}
                  className="rounded-2xl border border-slate-200/90 bg-white p-7 shadow-sm transition-all hover:-translate-y-1 hover:shadow-md"
                >
                  <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-[#003366] to-[#0f447a] text-amber-300">
                    <Icon className="h-6 w-6" />
                  </div>
                  <h2 className="text-xl font-bold text-[#091e3a]">{p.title}</h2>
                  <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">{p.desc}</p>
                </article>
              );
            })}
          </div>

          {/* Hình ảnh thực tế kho bãi & đội xe */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-6 grid grid-cols-2 gap-4">
              <img
                src="/assets/img/svc-transport.jpg"
                alt="Đội xe tải thương mại"
                loading="lazy"
                className="h-52 sm:h-64 w-full rounded-2xl object-cover shadow-sm"
              />
              <img
                src="/assets/img/svc-warehouse.jpg"
                alt="Kho bãi trung chuyển hiện đại"
                loading="lazy"
                className="h-52 sm:h-64 w-full rounded-2xl object-cover shadow-sm mt-6"
              />
            </div>
            <div className="lg:col-span-6 space-y-4">
              <span className="inline-block rounded-full bg-orange-50 border border-orange-200 px-3.5 py-1 text-xs font-semibold text-orange-700">
                Hạ tầng thực chất
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#091e3a]">
                Kết hợp sức mạnh Đội xe chủ động &amp; Kho trung chuyển cửa ngõ
              </h2>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Từ những chuyến hàng nguyên xe đi các khu công nghiệp Bình Dương, Đồng Nai, Long An cho tới nhu cầu thuê xe tự lái ngắn ngày hoặc gửi hàng xuất từng đợt, hệ thống của chúng tôi giúp doanh nghiệp theo dõi trọn vẹn trên một nền tảng duy nhất.
              </p>
              <div className="pt-2">
                <Link
                  to="/yeu-cau"
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#ff8800] to-[#ff6a00] px-5 py-3 text-sm font-semibold text-white shadow-md shadow-orange-500/25 hover:-translate-y-0.5 transition-all"
                >
                  <span>Nhận tư vấn &amp; báo giá ngay</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Đội ngũ vận hành (4 ảnh nhân sự) */}
      <section className="py-14 sm:py-18 bg-slate-50 border-y border-slate-200/80">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-9">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className="inline-block rounded-full bg-blue-100/80 px-3.5 py-1 text-xs font-semibold text-[#003366]">
              Con người là trọng tâm
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#091e3a]">
              Đội ngũ điều hành giàu kinh nghiệm
            </h2>
            <p className="text-sm text-slate-600">
              Luôn đồng hành sát sao cùng từng đơn hàng từ khâu tiếp nhận báo giá tới khi bàn giao chứng từ.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {teamMembers.map((m) => (
              <div
                key={m.name}
                className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs transition-all hover:-translate-y-1 hover:shadow-md"
              >
                <div className="aspect-[4/3] overflow-hidden bg-slate-100">
                  <img
                    src={m.img}
                    alt={m.name}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                </div>
                <div className="p-4 text-center">
                  <h3 className="text-base font-bold text-[#091e3a]">{m.name}</h3>
                  <p className="text-xs text-slate-500 mt-1">{m.role}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Tại sao chọn chúng tôi */}
      <section className="py-14 sm:py-18 bg-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-9">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className="inline-block rounded-full bg-orange-50 border border-orange-200 px-3.5 py-1 text-xs font-semibold text-orange-700">
              Giá trị khác biệt
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#091e3a]">
              Tại sao chọn chúng tôi?
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {whyUs.map((w) => {
              const Icon = w.icon;
              return (
                <article
                  key={w.title}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs transition-all hover:-translate-y-1 hover:border-orange-300"
                >
                  <div className="mb-3.5 flex h-11 w-11 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="text-base font-bold text-[#091e3a]">{w.title}</h3>
                  <ul className="mt-2.5 list-disc pl-4 space-y-1.5 text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {w.bullets.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
