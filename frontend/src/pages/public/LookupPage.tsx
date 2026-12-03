// ============================================================================
// PUB-04: TRANG TRA CỨU TIẾN ĐỘ CÔNG KHAI THEO MÃ + TOKEN (BR-18)
// - Chỉ hiển thị trạng thái công khai & các mốc vận hành thực tế công khai
// - TUYỆT ĐỐI KHÔNG LỘ: ghi chú nội bộ, số dư công nợ, giá tiền chi tiết,
//   SĐT cá nhân tài xế hoặc nhân sự xử lý nội bộ.
// ============================================================================

import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  EyeOff,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type { PublicLookupResult } from '../../types/domain';
import { ServiceTypeBadge } from '../../components/ui/StatusBadge';
import { formatDateTimeVN } from '../../utils/format';
import { simulateLatency } from '../../mocks/mockApi';

export const LookupPage: React.FC = () => {
  const { db, lastSubmissionReceipt } = useAppStore();
  const [code, setCode] = useState(lastSubmissionReceipt?.requestCode ?? '');
  const [token, setToken] = useState(lastSubmissionReceipt?.lookupToken ?? '');
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicLookupResult | null>(null);

  const performLookup = async (inputCode: string, inputToken: string) => {
    const normCode = inputCode.trim().toUpperCase();
    const normToken = inputToken.trim();
    if (!normCode || !normToken) {
      setLookupError('Vui lòng nhập đầy đủ cả Mã yêu cầu và Token tra cứu bí mật.');
      setResult(null);
      return;
    }

    setLoading(true);
    setLookupError(null);
    await simulateLatency(260);

    const req = db.serviceRequests.find((r) => r.code.toUpperCase() === normCode);
    const matchedToken =
      req &&
      (req.lookupTokenHash === normToken || req.demoPlainTokenHint === normToken) &&
      !req.tokenRevokedAt;

    if (!req || !matchedToken) {
      setLoading(false);
      setResult(null);
      setLookupError(
        'Không tìm thấy thông tin phù hợp hoặc Token đã bị thu hồi / không chính xác (Thông báo chung chống dò quét mã - BR-18).'
      );
      return;
    }

    if (req.tokenExpiresAt && new Date(req.tokenExpiresAt).getTime() < Date.now()) {
      setLoading(false);
      setResult(null);
      setLookupError(
        'Token tra cứu của yêu cầu này đã hết thời hạn hiệu lực. Vui lòng liên hệ bộ phận Kinh doanh để được xác minh và cấp lại Token mới.'
      );
      return;
    }

    // Tổng hợp dữ liệu công khai an toàn (BR-18)
    const order = db.serviceOrders.find((o) => o.requestId === req.id) ?? null;
    const milestones: PublicLookupResult['milestones'] = [
      {
        time: req.createdAt,
        label: 'Tiếp nhận yêu cầu trực tuyến',
        detail: 'Hệ thống đã ghi nhận thông tin yêu cầu dịch vụ.',
        completed: true,
      },
    ];

    let publicStageLabel = 'Đã tiếp nhận yêu cầu — Đang chờ xử lý';
    if (req.status === 'CLARIFYING') {
      publicStageLabel = 'Đang trao đổi làm rõ thông số dịch vụ';
      milestones.push({
        time: req.updatedAt,
        label: 'Đang làm rõ nhu cầu',
        detail: 'Bộ phận Kinh doanh đang phối hợp xác nhận thông số kỹ thuật.',
        completed: true,
      });
    } else if (req.status === 'QUOTING') {
      publicStageLabel = 'Đã lập báo giá — Chờ xác nhận';
      milestones.push({
        time: req.updatedAt,
        label: 'Phát hành báo giá',
        detail: 'Báo giá đã được chuẩn bị/gửi tới Quý khách.',
        completed: true,
      });
    } else if (req.status === 'CLOSED_LOST') {
      publicStageLabel = 'Yêu cầu đã đóng / Ngừng thực hiện';
    } else if (req.status === 'CONFIRMED' && order) {
      publicStageLabel =
        order.status === 'COMPLETED'
          ? 'Đã hoàn tất toàn bộ dịch vụ'
          : order.status === 'CANCELLED'
          ? 'Đơn dịch vụ đã hủy'
          : order.status === 'IN_PROGRESS'
          ? 'Đang triển khai thực tế'
          : 'Đã xác nhận đơn dịch vụ';

      milestones.push({
        time: order.createdAt,
        label: `Đã xác nhận dịch vụ (${order.code})`,
        detail: 'Báo giá đã được chấp thuận, đơn dịch vụ chính thức có hiệu lực.',
        completed: true,
      });

      if (order.serviceType === 'TRANSPORT') {
        const trip = db.trips.find((t) => t.orderId === order.id);
        if (trip?.pickedUpAt) {
          milestones.push({
            time: trip.pickedUpAt,
            label: 'Đã nhận hàng tại điểm lấy',
            detail: `Điểm lấy: ${trip.pickupAddress}`,
            completed: true,
          });
        }
        if (trip?.inTransitAt) {
          milestones.push({
            time: trip.inTransitAt,
            label: 'Đang trên đường vận chuyển',
            detail: `Hướng tới: ${trip.deliveryAddress}`,
            completed: true,
          });
        }
        if (trip?.deliveredAt) {
          milestones.push({
            time: trip.deliveredAt,
            label: 'Đã giao hàng thành công',
            detail: 'Đã hoàn tất bàn giao hàng hóa tại điểm nhận.',
            completed: true,
          });
        }
      } else if (order.serviceType === 'RENTAL') {
        const rent = db.rentals.find((r) => r.orderId === order.id);
        if (rent?.status === 'RESERVED' || rent?.handoverAt) {
          milestones.push({
            time: rent.createdAt,
            label: 'Đã giữ lịch phương tiện',
            detail: `Khung thuê từ ${formatDateTimeVN(rent.periodStart)} đến ${formatDateTimeVN(rent.periodEnd)}`,
            completed: true,
          });
        }
        if (rent?.handoverAt) {
          milestones.push({
            time: rent.handoverAt,
            label: 'Đã bàn giao xe cho khách',
            detail: 'Đã ký biên bản bàn giao phương tiện.',
            completed: true,
          });
        }
        if (rent?.returnAt) {
          milestones.push({
            time: rent.returnAt,
            label: 'Đã nhận lại phương tiện',
            detail: 'Đã đối soát biên bản hoàn trả phương tiện.',
            completed: true,
          });
        }
      } else if (order.serviceType === 'WAREHOUSE') {
        const lot = db.warehouseLots.find((l) => l.orderId === order.id);
        if (lot?.firstInAt) {
          milestones.push({
            time: lot.firstInAt,
            label: 'Đã nhập lô hàng vào kho trung chuyển',
            detail: `Mã lô lưu kho: ${lot.code}`,
            completed: true,
          });
        }
        if (lot?.completedAt) {
          milestones.push({
            time: lot.completedAt,
            label: 'Đã xuất tất toán & đóng lô lưu kho',
            detail: 'Toàn bộ hàng hóa trong lô đã hoàn tất xuất kho.',
            completed: true,
          });
        }
      }
    }

    setResult({
      requestCode: req.code,
      serviceType: req.serviceType,
      publicStageLabel,
      isServiceConfirmed: Boolean(order && order.status !== 'CANCELLED'),
      orderCode: order?.code ?? null,
      submittedAt: req.createdAt,
      milestones,
    });
    setLoading(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    performLookup(code, token);
  };

  const demoSamples = [
    {
      label: 'Đơn đang vận chuyển (CONFIRMED)',
      code: 'REQ-2026-002',
      token: 'VLX-2002-LIVE',
    },
    {
      label: 'Yêu cầu mới tiếp nhận (NEW)',
      code: 'REQ-2026-011',
      token: 'VLX-8829-K9P2',
    },
    {
      label: 'Đơn vận tải đã hoàn tất',
      code: 'REQ-2026-001',
      token: 'VLX-1001-DONE',
    },
    {
      label: 'Test Token đã hết hạn',
      code: 'REQ-2026-015',
      token: 'VLX-EXPIRED-001',
    },
  ];

  return (
    <div>
      {/* Sub-Hero Tra cứu có ảnh nền */}
      <section className="relative overflow-hidden bg-[#091e3a] py-12 sm:py-16 text-white">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: "url('/assets/img/hero-port-sunset.jpg')" }}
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
        <div className="relative z-10 mx-auto max-w-3xl px-4 sm:px-6 space-y-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/12 px-3.5 py-1 text-xs font-semibold text-amber-300">
            PUB-04 · Tra cứu tiến độ bảo mật
          </span>
          <h1 className="text-2xl sm:text-4xl font-extrabold text-white">
            Tra cứu Tiến độ Vận đơn &amp; Yêu cầu
          </h1>
          <p className="text-sm sm:text-base text-blue-100/95 leading-relaxed">
            Nhập cặp <strong>Mã yêu cầu</strong> và <strong>Token bí mật</strong> đã được cấp khi gửi yêu cầu để theo dõi các mốc thực hiện thực tế.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-3xl px-4 sm:px-6 py-8 sm:py-12 space-y-6">

      {/* Gợi ý mẫu kiểm thử nhanh trên UI */}
      <div className="rounded-xl border border-slate-200 bg-slate-100/80 p-3.5 space-y-2">
        <p className="text-[11px] font-semibold text-slate-700 flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-blue-600" />
          Chọn nhanh dữ liệu mẫu để kiểm thử giao diện PUB-04:
        </p>
        <div className="flex flex-wrap gap-1.5">
          {demoSamples.map((s) => (
            <button
              key={s.code}
              type="button"
              onClick={() => {
                setCode(s.code);
                setToken(s.token);
                performLookup(s.code, s.token);
              }}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 hover:border-blue-500 hover:text-blue-700"
            >
              {s.label} (<span className="font-mono-num">{s.code}</span>)
            </button>
          ))}
        </div>
      </div>

      {/* Form tra cứu */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="lk-code" className="block text-xs font-semibold text-slate-800">
              Mã yêu cầu <span className="text-rose-600">*</span>
            </label>
            <input
              id="lk-code"
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="VD: REQ-2026-002"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num uppercase focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="lk-token" className="block text-xs font-semibold text-slate-800">
              Token tra cứu bí mật <span className="text-rose-600">*</span>
            </label>
            <input
              id="lk-token"
              type="text"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="VD: VLX-2002-LIVE"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-[11px] text-slate-500 flex items-center gap-1">
            <EyeOff className="h-3.5 w-3.5 text-slate-400" />
            Ẩn hoàn toàn công nợ, ghi chú nội bộ & thông tin tài xế riêng tư
          </span>
          <button
            type="submit"
            disabled={loading}
            className="cursor-pointer inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            <Search className="h-4 w-4" />
            <span>{loading ? 'Đang tra cứu...' : 'Tra cứu tiến độ'}</span>
          </button>
        </div>
      </form>

      {lookupError && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
          <span>{lookupError}</span>
        </div>
      )}

      {/* Kết quả tra cứu công khai */}
      {result && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-mono-num text-base font-bold text-slate-900">
                  {result.requestCode}
                </span>
                <ServiceTypeBadge serviceType={result.serviceType} />
              </div>
              <p className="text-xs text-slate-500">
                Ngày gửi yêu cầu:{' '}
                <span className="font-mono-num">{formatDateTimeVN(result.submittedAt)}</span>
                {result.orderCode && (
                  <>
                    {' '}
                    • Mã đơn dịch vụ:{' '}
                    <strong className="font-mono-num text-slate-800">{result.orderCode}</strong>
                  </>
                )}
              </p>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                result.isServiceConfirmed
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              {result.isServiceConfirmed ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <Clock className="h-4 w-4 text-amber-600" />
              )}
              {result.publicStageLabel}
            </span>
          </div>

          <div className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Dòng thời gian các mốc thực tế công khai
            </h2>
            <ol className="relative border-l-2 border-blue-200 ml-2.5 space-y-4 pl-5">
              {result.milestones.map((m, idx) => (
                <li key={idx} className="relative">
                  <span className="absolute -left-[27px] top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-blue-600 ring-4 ring-blue-50" />
                  <p className="text-xs font-bold text-slate-900">{m.label}</p>
                  <p className="font-mono-num text-[11px] text-blue-700 mt-0.5">
                    {formatDateTimeVN(m.time)}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">{m.detail}</p>
                </li>
              ))}
            </ol>
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              Chế độ bảo vệ quyền riêng tư (BR-18): Trang công khai chỉ hiển thị tiến độ giao vận chung, không hiển thị số dư thanh toán, ghi chú nội bộ hay thông tin định danh tài xế.
            </span>
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
