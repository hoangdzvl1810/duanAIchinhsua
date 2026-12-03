// ============================================================================
// TRANG DỊCH VỤ (/dich-vu) & TRANG LIÊN HỆ (/lien-he) — GIÀU HÌNH ẢNH & BẢN ĐỒ
// ============================================================================

import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Mail,
  MapPin,
  PhoneCall,
  Send,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type { ServiceType } from '../../types/domain';
import { formatVnd } from '../../utils/format';
import { simulateLatency } from '../../mocks/mockApi';

const SERVICE_VISUALS: Record<
  ServiceType,
  { img: string; tag: string; badge: string; features: string[] }
> = {
  TRANSPORT: {
    img: '/assets/img/svc-transport.jpg',
    tag: 'Vận tải chuyên tuyến',
    badge: '1 – 10 tấn',
    features: [
      'Nhận & giao hàng tận nơi kèm ảnh biên bản POD điện tử',
      'Đội xe tải thùng kín, mui bạt đa tải trọng kiểm soát chặt',
      'Theo dõi 4 mốc lộ trình thực tế và xử lý sự cố tức thời',
    ],
  },
  RENTAL: {
    img: '/assets/img/svc-rental.jpg',
    tag: 'Thuê xe không tài xế',
    badge: 'Linh hoạt theo ngày',
    features: [
      'Đặt lịch giữ xe trước, cam kết không trùng lịch khai thác',
      'Biên bản bàn giao số km, nhiên liệu & phụ kiện rõ ràng',
      'Thủ tục nhanh gọn cho cả doanh nghiệp & khách hàng cá nhân',
    ],
  },
  WAREHOUSE: {
    img: '/assets/img/svc-warehouse.jpg',
    tag: 'Lưu kho & Trung chuyển',
    badge: 'Quản lý theo lô',
    features: [
      'Nhập kho nhiều đợt, xuất kho từng phần linh hoạt',
      'Kiểm soát tồn kho thực tế độc lập theo từng đơn vị đếm',
      'Hỗ trợ liên kết nối chuyến vận tải trực tiếp ngay tại kho',
    ],
  },
};

export const ServicesCatalogPage: React.FC = () => {
  const { db } = useAppStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = (searchParams.get('tab') as ServiceType) || 'TRANSPORT';

  const currentService =
    db.serviceCatalog.find((s) => s.code === activeTab) ?? db.serviceCatalog[0];
  const currentVisual = SERVICE_VISUALS[currentService.code];
  const cmsServicePage = db.contentPages.find(
    (p) => p.pageType === 'SERVICE' && p.service === currentService.code && p.status === 'PUBLISHED'
  );

  const activeVehicles = db.vehicleTypes.filter((v) => v.status === 'ACTIVE');
  const activeUnits = db.cargoUnits.filter((u) => u.status === 'ACTIVE');

  return (
    <div>
      {/* Sub-Hero có ảnh nền thay đổi mượt theo Dịch vụ đang xem */}
      <section className="relative overflow-hidden bg-[#091e3a] py-14 sm:py-20 text-white">
        <div
          className="absolute inset-0 bg-cover bg-center transition-all duration-500"
          style={{ backgroundImage: `url('${currentVisual.img}')` }}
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
          <span className="inline-block rounded-full border border-white/20 bg-white/12 px-3.5 py-1 text-xs font-semibold text-amber-300">
            Danh mục dịch vụ · {currentVisual.tag}
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-white">
            Giải pháp Logistics tích hợp linh hoạt
          </h1>
          <p className="text-sm sm:text-base text-blue-100/95 max-w-2xl leading-relaxed">
            Lựa chọn dịch vụ phù hợp với quy mô hàng hóa và kế hoạch vận hành của doanh nghiệp bạn.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 sm:px-6 py-12 sm:py-16 space-y-12">
        {/* 3 Thẻ Dịch vụ có ảnh thực tế */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {db.serviceCatalog.map((svc) => {
            const vis = SERVICE_VISUALS[svc.code];
            const isSelected = svc.code === currentService.code;
            return (
              <article
                key={svc.code}
                onClick={() => setSearchParams({ tab: svc.code })}
                className={`group cursor-pointer flex flex-col overflow-hidden rounded-2xl border bg-white transition-all duration-300 hover:-translate-y-1 ${
                  isSelected
                    ? 'border-[#ff8800] ring-2 ring-orange-500/20 shadow-lg'
                    : 'border-slate-200 shadow-sm hover:shadow-md'
                }`}
              >
                <div className="relative aspect-[16/10] overflow-hidden bg-[#091e3a]">
                  <img
                    src={vis.img}
                    alt={svc.name}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div
                    className="absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(to top, rgba(9, 30, 58, 0.88) 0%, rgba(9, 30, 58, 0.2) 60%, transparent 100%)',
                    }}
                  />
                  <span className="absolute top-3 right-3 rounded-full border border-white/25 bg-[#091e3a]/80 px-3 py-1 text-xs font-medium text-white backdrop-blur-md">
                    {vis.badge}
                  </span>
                  <div className="absolute inset-x-4 bottom-3.5 text-white">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                      {vis.tag}
                    </span>
                    <h2 className="text-lg font-bold text-white">{svc.name}</h2>
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between p-5 space-y-4">
                  <ul className="space-y-1.5 text-xs sm:text-sm text-slate-600">
                    {vis.features.map((feat, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="font-bold text-orange-500">✓</span>
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-3.5">
                    <span className="text-xs font-semibold text-[#003366]">
                      {isSelected ? 'Đang xem chi tiết bên dưới' : 'Bấm để xem biểu phí'}
                    </span>
                    <Link
                      to={`/yeu-cau?dich_vu=${svc.code}`}
                      onClick={(e) => e.stopPropagation()}
                      className="rounded-lg bg-gradient-to-r from-[#ff8800] to-[#ff6a00] px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs hover:brightness-105"
                    >
                      Gửi yêu cầu
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Chi tiết chuyên sâu & Bảng giá tham khảo của dịch vụ đang chọn */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 sm:p-7 shadow-2xs space-y-6">
            <div className="space-y-2">
              <span className="inline-block rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-[#003366]">
                Thông tin chi tiết dịch vụ
              </span>
              <h3 className="text-xl sm:text-2xl font-bold text-[#091e3a]">
                {cmsServicePage?.title ?? currentService.name}
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                {cmsServicePage?.body ?? currentService.description}
              </p>
            </div>

            {currentService.code !== 'WAREHOUSE' ? (
              <div className="space-y-3 border-t border-slate-100 pt-5">
                <h4 className="text-sm font-bold text-[#091e3a]">
                  Đội xe thương mại tham khảo
                </h4>
                <p className="text-xs text-slate-500">
                  Thông tin tải trọng chỉ để tham khảo, không xác nhận khả năng phục vụ tức thời tại thời điểm xem.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {activeVehicles.map((vt) => (
                    <div
                      key={vt.id}
                      className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-3.5 text-xs sm:text-sm"
                    >
                      <p className="font-semibold text-[#091e3a]">
                        {vt.name}{' '}
                        <span className="font-mono-num text-[#003366]">
                          ({vt.defaultCapacityKg.toLocaleString('vi-VN')} kg)
                        </span>
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">{vt.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-3 border-t border-slate-100 pt-5">
                <h4 className="text-sm font-bold text-[#091e3a]">
                  Đơn vị đếm lưu kho độc lập được hỗ trợ
                </h4>
                <div className="flex flex-wrap gap-2">
                  {activeUnits.map((u) => (
                    <span
                      key={u.id}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs sm:text-sm text-slate-700"
                    >
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <strong>{u.name}</strong> ({u.description})
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Cột phải: Bảng giá tham khảo + Đặt dịch vụ nhanh */}
          <aside className="lg:col-span-5 rounded-2xl border border-slate-200 bg-slate-50/80 p-6 space-y-5">
            <div>
              <h3 className="text-lg font-bold text-[#091e3a]">
                Bảng giá tham khảo — {currentService.name}
              </h3>
              <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  <strong>Giá tham khảo, không phải báo giá cam kết.</strong> Giá chính thức chỉ có hiệu lực trên Bản báo giá còn thời hạn.
                </span>
              </div>
            </div>

            <div className="divide-y divide-slate-200/70 rounded-xl border border-slate-200 bg-white px-4">
              {currentService.referenceRates.map((r, idx) => (
                <div key={idx} className="py-3.5 flex items-start justify-between gap-3 text-xs sm:text-sm">
                  <div>
                    <p className="font-semibold text-slate-800">{r.item}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      ĐVT: {r.unit} {r.note ? `· ${r.note}` : ''}
                    </p>
                  </div>
                  <span className="font-mono-num font-bold text-[#003366] whitespace-nowrap">
                    {formatVnd(r.priceVnd)}
                  </span>
                </div>
              ))}
            </div>

            <Link
              to={`/yeu-cau?dich_vu=${currentService.code}`}
              className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#ff8800] to-[#ff6a00] px-5 py-3.5 text-sm font-semibold text-white shadow-md shadow-orange-500/25 hover:-translate-y-0.5 transition-all"
            >
              <span>Gửi yêu cầu báo giá dịch vụ này</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </aside>
        </div>
      </div>
    </div>
  );
};

export const ContactAndFaqPage: React.FC = () => {
  const { db, setDb, pushToast } = useAppStore();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState('TRANSPORT');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [openFaqId, setOpenFaqId] = useState<number | null>(6);

  const faqs = db.contentPages.filter((p) => p.pageType === 'FAQ' && p.status === 'PUBLISHED');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const errs: Record<string, string> = {};
    if (name.trim().length < 2) errs.name = 'Vui lòng nhập họ tên người liên hệ.';
    if (!/^0\d{9,10}$/.test(phone.replace(/\s+/g, ''))) {
      errs.phone = 'Số điện thoại cần gồm 10–11 chữ số bắt đầu bằng số 0.';
    }
    if (message.trim().length < 10) {
      errs.message = 'Nội dung câu hỏi cần tối thiểu 10 ký tự.';
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    setSubmitting(true);
    await simulateLatency();
    setDb((prev) => ({
      ...prev,
      contactInquiries: [
        {
          id: prev.contactInquiries.length + 1,
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          message: `[${topic}] ${message.trim()}`,
          createdAt: new Date().toISOString(),
        },
        ...prev.contactInquiries,
      ],
    }));
    setSubmitting(false);
    setName('');
    setPhone('');
    setEmail('');
    setMessage('');
    setErrors({});
    pushToast({
      type: 'success',
      title: 'Đã gửi tin nhắn trực tuyến thành công',
      message: 'Đội ngũ tư vấn Logistics Ops sẽ phản hồi Quý khách sớm nhất.',
    });
  };

  return (
    <div>
      {/* Sub-Hero Liên hệ có ảnh nền */}
      <section className="relative overflow-hidden bg-[#091e3a] py-14 sm:py-18 text-white">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: "url('/assets/img/cta-sign.jpg')" }}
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
        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 space-y-2.5">
          <span className="inline-block rounded-full border border-white/20 bg-white/12 px-3.5 py-1 text-xs font-semibold text-amber-300">
            Kết nối 24/7
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-white">
            Liên hệ &amp; Câu hỏi thường gặp
          </h1>
          <p className="text-sm sm:text-base text-blue-100/95 max-w-2xl">
            Đội ngũ tư vấn vận tải và kho vận luôn sẵn sàng giải đáp thắc mắc và hỗ trợ doanh nghiệp của bạn.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 sm:px-6 py-12 sm:py-16 space-y-14">
        {/* Khối Thông tin + Bản đồ OpenStreetMap + Form gửi liên hệ */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-6 space-y-4">
            <div className="space-y-3">
              <div className="flex items-start gap-3.5 rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#003366] text-amber-300">
                  <PhoneCall className="h-5 w-5" />
                </div>
                <div>
                  <strong className="block text-sm font-bold text-[#091e3a]">
                    Tổng đài tư vấn &amp; Điều vận
                  </strong>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Hotline: {db.siteSettings.hotline} ({db.siteSettings.workingHours})
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#003366] text-amber-300">
                  <Mail className="h-5 w-5" />
                </div>
                <div>
                  <strong className="block text-sm font-bold text-[#091e3a]">
                    Hộp thư điện tử
                  </strong>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Email: {db.siteSettings.email}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#003366] text-amber-300">
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <strong className="block text-sm font-bold text-[#091e3a]">
                    Văn phòng &amp; Kho trung chuyển chính
                  </strong>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    {db.siteSettings.warehouseAddress}
                  </p>
                </div>
              </div>
            </div>

            {/* Bản đồ tích hợp */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                <span className="font-semibold text-[#091e3a]">
                  Bản đồ vị trí · Cụm Kho vận &amp; Bãi xe phía Nam
                </span>
                <span className="font-semibold text-orange-600">TP.HCM – Bình Dương</span>
              </div>
              <div className="h-60 bg-slate-100">
                <iframe
                  title="Bản đồ vị trí Logistics Ops"
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  className="h-full w-full border-0"
                  src="https://www.openstreetmap.org/export/embed.html?bbox=106.7650%2C10.7520%2C106.8050%2C10.7760&layer=mapnik&marker=10.7640%2C106.7850"
                />
              </div>
            </div>
          </div>

          {/* Form Gửi tin nhắn trực tuyến */}
          <form
            onSubmit={handleSubmit}
            noValidate
            className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-7 shadow-md space-y-4"
          >
            <div>
              <h2 className="text-xl font-bold text-[#091e3a]">Gửi tin nhắn trực tuyến</h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">
                Để lại lời nhắn tư vấn chung dưới đây, hoặc{' '}
                <Link to="/yeu-cau" className="font-semibold text-[#003366] underline">
                  gửi yêu cầu báo giá chi tiết
                </Link>{' '}
                nếu bạn đã có thông tin lô hàng.
              </p>
            </div>

            <div>
              <label htmlFor="ct-name" className="block text-xs sm:text-sm font-medium text-slate-700">
                Họ và tên <span className="text-rose-600">*</span>
              </label>
              <input
                id="ct-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nguyễn Văn A"
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#003366] focus:outline-none"
              />
              {errors.name && <p className="mt-1 text-xs text-rose-600">{errors.name}</p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="ct-phone" className="block text-xs sm:text-sm font-medium text-slate-700">
                  Số điện thoại <span className="text-rose-600">*</span>
                </label>
                <input
                  id="ct-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0901 234 567"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono-num focus:border-[#003366] focus:outline-none"
                />
                {errors.phone && <p className="mt-1 text-xs text-rose-600">{errors.phone}</p>}
              </div>
              <div>
                <label htmlFor="ct-email" className="block text-xs sm:text-sm font-medium text-slate-700">
                  Email
                </label>
                <input
                  id="ct-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ban@congty.vn"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#003366] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ct-topic" className="block text-xs sm:text-sm font-medium text-slate-700">
                Chủ đề quan tâm
              </label>
              <select
                id="ct-topic"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-[#003366] focus:outline-none"
              >
                <option value="TRANSPORT">Tư vấn Vận tải hàng hóa</option>
                <option value="RENTAL">Tư vấn Cho thuê xe tự lái</option>
                <option value="WAREHOUSE">Tư vấn Kho trung chuyển</option>
                <option value="PARTNER">Hợp tác đối tác doanh nghiệp</option>
              </select>
            </div>

            <div>
              <label htmlFor="ct-msg" className="block text-xs sm:text-sm font-medium text-slate-700">
                Nội dung cần hỗ trợ <span className="text-rose-600">*</span>
              </label>
              <textarea
                id="ct-msg"
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Mô tả ngắn gọn nhu cầu hoặc câu hỏi của bạn..."
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#003366] focus:outline-none"
              />
              {errors.message && <p className="mt-1 text-xs text-rose-600">{errors.message}</p>}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full cursor-pointer inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#ff8800] to-[#ff6a00] px-5 py-3 text-sm font-semibold text-white shadow-md shadow-orange-500/25 hover:brightness-105 disabled:opacity-60"
            >
              <span>{submitting ? 'Đang gửi tin nhắn...' : 'Gửi liên hệ ngay'}</span>
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>

        {/* Danh sách FAQ đầy đủ */}
        <div className="space-y-5 pt-4 border-t border-slate-200/80">
          <div className="text-center max-w-2xl mx-auto">
            <span className="inline-block rounded-full bg-blue-50 px-3.5 py-1 text-xs font-semibold text-[#003366]">
              Giải đáp nhanh
            </span>
            <h2 className="mt-1.5 text-2xl font-bold text-[#091e3a]">
              Câu hỏi thường gặp (FAQ)
            </h2>
          </div>

          <div className="max-w-4xl mx-auto space-y-3">
            {faqs.map((f) => {
              const isOpen = openFaqId === f.id;
              return (
                <div
                  key={f.id}
                  className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqId(isOpen ? null : f.id)}
                    className="cursor-pointer flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
                  >
                    <span className="text-sm sm:text-base font-semibold text-[#091e3a]">
                      {f.title}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${
                        isOpen ? 'rotate-180 text-orange-600' : ''
                      }`}
                    />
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
      </div>
    </div>
  );
};
