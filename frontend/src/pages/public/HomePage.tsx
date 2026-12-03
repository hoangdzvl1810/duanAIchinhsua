// ============================================================================
// TRANG CHỦ CÔNG KHAI — PHONG CÁCH GIÀU HÌNH ẢNH, MỀM MẠI & SỐNG ĐỘNG
// Kết hợp ảnh cảng hoàng hôn (hero-port-sunset.jpg), 3 thẻ ảnh dịch vụ phóng mượt
// khi di chuột, quy trình 4 bước trực quan, bảng giá tham khảo có lưu ý bắt buộc,
// FAQ đóng/mở mềm mại và Banner CTA nền ảnh (cta-sign.jpg).
// ============================================================================

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  Clock,
  Globe,
  Headphones,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type { ServiceType } from '../../types/domain';
import { formatVnd } from '../../utils/format';

const SERVICE_CARD_MEDIA: Record<
  ServiceType,
  { img: string; tag: string; badge: string; highlights: string[] }
> = {
  TRANSPORT: {
    img: '/assets/img/svc-transport.jpg',
    tag: 'Đường bộ & Liên tỉnh',
    badge: 'Đa tải trọng 1–10 tấn',
    highlights: [
      'Nhận & giao tận nơi kèm ảnh chứng từ POD',
      'Kiểm soát tải trọng và lộ trình xuyên suốt',
    ],
  },
  RENTAL: {
    img: '/assets/img/svc-rental.jpg',
    tag: 'Xe thương mại tự lái',
    badge: 'Giao xe nhanh',
    highlights: [
      'Giữ lịch xe độc quyền, cam kết không trùng lịch',
      'Biên bản Odo, nhiên liệu & phụ kiện minh bạch',
    ],
  },
  WAREHOUSE: {
    img: '/assets/img/svc-warehouse.jpg',
    tag: 'Lưu kho & Phân phối',
    badge: 'Kiểm tồn chặt',
    highlights: [
      'Nhập/xuất từng phần theo từng đơn vị đếm riêng',
      'Hỗ trợ nối chuyến vận tải trực tiếp từ kho',
    ],
  },
};

export const HomePage: React.FC = () => {
  const { db } = useAppStore();
  const [openFaqId, setOpenFaqId] = useState<number | null>(6);

  const homeCms = db.contentPages.find((p) => p.slug === 'home' && p.status === 'PUBLISHED');
  const publishedFaqs = db.contentPages.filter(
    (p) => p.pageType === 'FAQ' && p.status === 'PUBLISHED'
  );

  const heroMetrics = [
    { icon: Globe, value: '63', label: 'Tỉnh thành kết nối' },
    { icon: Clock, value: '98.6%', label: 'Tỷ lệ giao đúng hạn' },
    { icon: Headphones, value: '24/7', label: 'Điều phối & hỗ trợ' },
    { icon: ShieldCheck, value: '100%', label: 'Bằng chứng giao nhận' },
  ];

  const steps = [
    {
      no: '01',
      title: 'Tiếp nhận yêu cầu',
      desc: 'Gửi thông tin lô hàng, tuyến đường hoặc nhu cầu thuê xe và nhận mã tra cứu bảo mật ngay lập tức.',
    },
    {
      no: '02',
      title: 'Báo giá chi tiết',
      desc: 'Tư vấn phương án tối ưu với bản báo giá minh bạch từng hạng mục phí, không phát sinh chi phí ẩn.',
    },
    {
      no: '03',
      title: 'Điều phối & Vận hành',
      desc: 'Phân bổ xe đúng tải trọng, khóa lịch chống trùng lặp và theo dõi sát các mốc thực hiện thực tế.',
    },
    {
      no: '04',
      title: 'Nghiệm thu & Quyết toán',
      desc: 'Bàn giao kèm hình ảnh bằng chứng thực tế, biên bản đầy đủ và đối soát công nợ rõ ràng đến từng đồng.',
    },
  ];

  return (
    <div>
      {/* 1. FULL-BLEED PHOTO HERO SECTION */}
      <section className="relative overflow-hidden bg-[#091e3a] text-white">
        <div
          className="absolute inset-0 bg-cover bg-center scale-105 transition-transform duration-700"
          style={{ backgroundImage: "url('/assets/img/hero-port-sunset.jpg')" }}
          aria-hidden="true"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(106deg, rgba(9, 30, 58, 0.92) 0%, rgba(0, 51, 102, 0.78) 54%, rgba(9, 30, 58, 0.45) 100%)',
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 pt-14 pb-12 sm:pt-20 sm:pb-16">
          <div className="max-w-2xl space-y-5">
            <div className="inline-flex items-center gap-2.5 rounded-full border border-white/25 bg-white/12 px-4 py-1.5 text-xs sm:text-sm font-medium text-slate-100 backdrop-blur-md">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-soft-pulse" />
              <span>Logistics Ops · Vận hành chuẩn xác 24/7</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold leading-[1.16] text-white drop-shadow-sm">
              Vận tải hàng hóa, Cho thuê xe tải &amp; Kho trung chuyển
            </h1>

            <p className="text-base sm:text-lg font-medium text-blue-100/95 leading-relaxed">
              Giải pháp logistics tích hợp linh hoạt, minh bạch chứng từ cho doanh nghiệp của bạn
            </p>

            {homeCms?.body && (
              <p className="text-sm text-slate-200/90 leading-relaxed max-w-xl">{homeCms.body}</p>
            )}

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3.5 pt-2">
              <Link
                to="/yeu-cau"
                className="group inline-flex items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-[#ff8800] to-[#ff6a00] px-6 py-3.5 text-sm sm:text-base font-semibold text-white shadow-lg shadow-orange-500/35 transition-all hover:-translate-y-0.5 hover:brightness-105"
              >
                <span>Gửi yêu cầu báo giá</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>

              <Link
                to="/tra-cuu"
                className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[#ff8800] bg-[#091e3a]/80 px-6 py-3.5 text-sm sm:text-base font-semibold text-white backdrop-blur-md transition-all hover:-translate-y-0.5 hover:bg-[#003366]"
              >
                <Search className="h-4 w-4 text-amber-300" />
                <span>Tra cứu vận đơn</span>
              </Link>
            </div>
          </div>

          {/* 4 Translucent Glassmorphic Key Metrics Bar */}
          <div className="mt-10 sm:mt-14 grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {heroMetrics.map((m) => {
              const Icon = m.icon;
              return (
                <div
                  key={m.label}
                  className="flex items-center gap-3.5 rounded-2xl border border-white/18 bg-[#091e3a]/65 p-4 backdrop-blur-md shadow-lg transition-all hover:-translate-y-0.5 hover:border-amber-400/50"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-orange-400/35 bg-orange-500/20 text-amber-300">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="font-mono-num text-xl sm:text-2xl font-bold text-white leading-tight">
                      {m.value}
                    </div>
                    <div className="text-xs text-slate-300 mt-0.5">{m.label}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. HỆ SINH THÁI 3 DỊCH VỤ CỐT LÕI (THẺ ẢNH SẮC NÉT + HIỆU ỨNG NỔI MỀM MẠI) */}
      <section className="py-14 sm:py-20 bg-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-10">
          <div className="max-w-2xl space-y-2">
            <span className="inline-block rounded-full bg-orange-50 border border-orange-200/70 px-3.5 py-1 text-xs font-semibold text-orange-700">
              Giải pháp cốt lõi
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#091e3a]">
              Hệ sinh thái dịch vụ Logistics chuyên nghiệp
            </h2>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              Đáp ứng trọn vẹn nhu cầu vận chuyển hàng hóa, thuê xe tải tự lái và lưu kho trung chuyển trên cùng một đầu mối điều hành.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {db.serviceCatalog.map((svc) => {
              const meta = SERVICE_CARD_MEDIA[svc.code];
              return (
                <article
                  key={svc.code}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm transition-all duration-300 hover:-translate-y-1.5 hover:shadow-xl hover:border-slate-300"
                >
                  <Link
                    to={`/dich-vu?tab=${svc.code}`}
                    className="relative block aspect-[16/10] overflow-hidden bg-[#091e3a]"
                  >
                    <img
                      src={meta.img}
                      alt={svc.name}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-108"
                    />
                    <div
                      className="absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(to top, rgba(9, 30, 58, 0.9) 0%, rgba(9, 30, 58, 0.25) 55%, transparent 100%)',
                      }}
                    />
                    <span className="absolute top-3.5 right-3.5 rounded-full border border-white/25 bg-[#091e3a]/80 px-3 py-1 text-xs font-medium text-white backdrop-blur-md">
                      {meta.badge}
                    </span>
                    <div className="absolute inset-x-4 bottom-4 text-white transition-transform duration-300 group-hover:-translate-y-1">
                      <span className="block text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                        {meta.tag}
                      </span>
                      <h3 className="mt-0.5 text-lg sm:text-xl font-bold text-white">
                        {svc.name}
                      </h3>
                    </div>
                  </Link>

                  <div className="flex flex-1 flex-col justify-between p-5 sm:p-6 space-y-5">
                    <div className="space-y-3.5">
                      <p className="text-sm text-slate-600 leading-relaxed">{svc.description}</p>
                      <ul className="space-y-1.5 border-t border-slate-100 pt-3 text-xs sm:text-sm text-slate-700">
                        {meta.highlights.map((h, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="font-bold text-orange-500">✓</span>
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
                      <Link
                        to={`/dich-vu?tab=${svc.code}`}
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#003366] transition-all hover:gap-2.5 hover:text-orange-600"
                      >
                        <span>Khám phá dịch vụ</span>
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                      <Link
                        to={`/yeu-cau?dich_vu=${svc.code}`}
                        className="rounded-lg border border-orange-200 bg-orange-50 px-3.5 py-1.5 text-xs font-semibold text-orange-700 transition-colors hover:bg-[#ff8800] hover:border-[#ff8800] hover:text-white"
                      >
                        Báo giá
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. QUY TRÌNH 4 BƯỚC NGANG MỀM MẠI */}
      <section className="py-14 sm:py-20 bg-slate-50 border-y border-slate-200/70">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-10">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className="inline-block rounded-full bg-blue-100/80 px-3.5 py-1 text-xs font-semibold text-[#003366]">
              Quy trình 4 bước
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#091e3a]">
              Triển khai nhanh chóng, kiểm soát minh bạch
            </h2>
            <p className="text-sm sm:text-base text-slate-600">
              Mọi đơn hàng đều được theo dõi xuyên suốt từ khâu tiếp nhận đến khi hoàn tất bàn giao chứng từ.
            </p>
          </div>

          <div className="relative grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <div
              className="hidden lg:block absolute top-11 left-20 right-20 h-0.5 opacity-25"
              style={{ background: 'linear-gradient(90deg, #003366, #ff8800)' }}
              aria-hidden="true"
            />
            {steps.map((s) => (
              <div
                key={s.no}
                className="relative z-10 rounded-2xl border border-slate-200/90 bg-white p-6 text-center shadow-2xs transition-all hover:-translate-y-1 hover:shadow-md"
              >
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border-[3px] border-[#ff8800] bg-[#091e3a] font-mono-num text-lg font-bold text-white ring-4 ring-orange-500/15">
                  {s.no}
                </div>
                <h3 className="text-base font-bold text-[#091e3a]">{s.title}</h3>
                <p className="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. NĂNG LỰC THỰC TẾ (ẢNH ĐỘI XE) & BẢNG GIÁ THAM KHẢO RÕ RÀNG */}
      <section className="py-14 sm:py-20 bg-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 overflow-hidden rounded-2xl shadow-md border border-slate-200">
              <img
                src="/assets/img/hero-logistics.jpg"
                alt="Đội xe và năng lực kho bãi Logistics Ops"
                loading="lazy"
                className="h-64 sm:h-80 w-full object-cover"
              />
            </div>

            <div className="lg:col-span-7 space-y-4">
              <span className="inline-block rounded-full bg-orange-50 border border-orange-200 px-3.5 py-1 text-xs font-semibold text-orange-700">
                Biểu phí minh bạch
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#091e3a]">
                Bảng giá tham khảo tiêu chuẩn (VND)
              </h2>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Giúp doanh nghiệp dễ dàng ước lượng ngân sách vận chuyển, thuê xe thương mại và lưu kho ngắn hạn trước khi nhận báo giá chi tiết theo từng chuyến.
              </p>
              <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-xs sm:text-sm text-amber-950">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <span>
                  <strong>Lưu ý: Giá tham khảo, không phải báo giá cam kết.</strong> Đơn giá chính thức chỉ có hiệu lực trên Bản báo giá (Quote) được phát hành và còn thời hạn hiệu lực.
                </span>
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/90 text-slate-600">
                  <tr>
                    <th className="px-5 py-3.5 font-semibold">Dịch vụ</th>
                    <th className="px-5 py-3.5 font-semibold">Hạng mục tiêu chuẩn</th>
                    <th className="px-5 py-3.5 font-semibold">Đơn vị tính</th>
                    <th className="px-5 py-3.5 font-semibold text-right">Giá tham khảo</th>
                    <th className="px-5 py-3.5 font-semibold">Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {db.serviceCatalog.flatMap((svc) =>
                    svc.referenceRates.map((rate, idx) => (
                      <tr key={`${svc.code}-${idx}`} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-5 py-3 font-semibold text-[#091e3a] whitespace-nowrap">
                          {svc.name}
                        </td>
                        <td className="px-5 py-3 text-slate-700">{rate.item}</td>
                        <td className="px-5 py-3 text-slate-500 whitespace-nowrap">{rate.unit}</td>
                        <td className="px-5 py-3 text-right font-mono-num font-bold text-[#003366] whitespace-nowrap">
                          {formatVnd(rate.priceVnd)}
                        </td>
                        <td className="px-5 py-3 text-slate-500">{rate.note ?? '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* 5. CÂU HỎI THƯỜNG GẶP & BANNER CTA CÓ ẢNH NỀN (cta-sign.jpg) */}
      <section className="pb-16 sm:pb-20 bg-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-12">
          {/* FAQ Accordion mềm mại */}
          <div className="max-w-4xl mx-auto space-y-6">
            <div className="text-center space-y-1.5">
              <span className="inline-block rounded-full bg-blue-50 px-3.5 py-1 text-xs font-semibold text-[#003366]">
                Hỗ trợ thông tin
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#091e3a]">Câu hỏi thường gặp</h2>
            </div>

            <div className="space-y-3">
              {publishedFaqs.map((f) => {
                const isOpen = openFaqId === f.id;
                return (
                  <div
                    key={f.id}
                    className={`rounded-2xl border bg-white transition-all ${
                      isOpen
                        ? 'border-[#003366]/40 shadow-sm'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaqId(isOpen ? null : f.id)}
                      className="cursor-pointer flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
                    >
                      <span className="text-sm sm:text-base font-semibold text-[#091e3a]">
                        {f.title}
                      </span>
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors ${
                          isOpen ? 'bg-orange-100 text-orange-600' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        <ChevronDown
                          className={`h-4 w-4 transition-transform duration-200 ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </span>
                    </button>
                    {isOpen && (
                      <div className="border-t border-slate-100 px-5 py-3.5 text-sm text-slate-600 leading-relaxed">
                        {f.body}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* CTA Banner với ảnh nền cta-sign.jpg */}
          <div className="relative overflow-hidden rounded-3xl bg-[#091e3a] px-6 py-10 sm:px-12 sm:py-12 text-white shadow-xl">
            <div
              className="absolute inset-0 bg-cover bg-center opacity-35"
              style={{ backgroundImage: "url('/assets/img/cta-sign.jpg')" }}
              aria-hidden="true"
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(112deg, rgba(9, 30, 58, 0.94) 0%, rgba(0, 51, 102, 0.84) 65%, rgba(0, 51, 102, 0.68) 100%)',
              }}
              aria-hidden="true"
            />

            <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="max-w-xl space-y-2">
                <span className="inline-block rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-amber-300">
                  Tư vấn giải pháp miễn phí
                </span>
                <h2 className="text-2xl sm:text-3xl font-bold text-white">
                  Sẵn sàng tối ưu vận tải cho doanh nghiệp của bạn?
                </h2>
                <p className="text-sm text-blue-100/90 leading-relaxed">
                  Gửi yêu cầu trực tuyến để nhận tư vấn và báo giá nhanh chóng. Mọi mức giá hiển thị trên website chỉ là giá tham khảo, không phải báo giá cam kết.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <Link
                  to="/yeu-cau"
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#ff8800] to-[#ff6a00] px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-orange-500/30 transition-all hover:-translate-y-0.5"
                >
                  <span>Gửi yêu cầu báo giá</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/tra-cuu"
                  className="inline-flex items-center gap-2 rounded-xl border-2 border-[#ff8800] bg-[#091e3a]/75 px-5 py-3.5 text-sm font-semibold text-white transition-all hover:bg-[#003366]"
                >
                  <span>Tra cứu vận đơn</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
