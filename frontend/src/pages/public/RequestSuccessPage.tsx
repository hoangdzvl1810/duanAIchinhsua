// ============================================================================
// PUB-03: TRANG XÁC NHẬN SAU KHI GỬI YÊU CẦU
// - Hiển thị Mã yêu cầu + Token tra cứu (chỉ hiển thị 1 lần, có nút Copy,
//   cảnh báo giữ bí mật, TUYỆT ĐỐI KHÔNG đưa token lên URL)
// - Phân biệt cực kỳ rõ ràng giữa "Đã tiếp nhận yêu cầu" và "Đã xác nhận dịch vụ"
// ============================================================================

import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Info,
  Lock,
  SearchCheck,
  Send,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import { formatDateTimeVN } from '../../utils/format';

export const RequestSuccessPage: React.FC = () => {
  const { lastSubmissionReceipt, pushToast } = useAppStore();
  const navigate = useNavigate();
  const [copiedField, setCopiedField] = useState<'code' | 'token' | 'both' | null>(null);

  const copyText = async (text: string, which: 'code' | 'token' | 'both') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(which);
      pushToast({
        type: 'success',
        title: 'Đã sao chép vào bộ nhớ tạm',
        message: 'Hãy lưu trữ cẩn thận để tra cứu tiến độ.',
      });
      setTimeout(() => setCopiedField(null), 2500);
    } catch {
      pushToast({
        type: 'warning',
        title: 'Không thể tự động sao chép',
        message: 'Vui lòng bôi đen và sao chép thủ công.',
      });
    }
  };

  if (!lastSubmissionReceipt) {
    return (
      <div className="mx-auto max-w-lg px-4 py-14 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-600">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">
          Phiên hiển thị Token một lần đã kết thúc
        </h1>
        <p className="text-xs text-slate-600 leading-relaxed">
          Vì lý do bảo mật (PUB-03), Token tra cứu không bao giờ được lưu trên thanh địa chỉ URL và chỉ hiển thị ngay sau khi gửi yêu cầu.
        </p>
        <div className="flex justify-center gap-3 pt-2">
          <Link
            to="/yeu-cau"
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Tạo yêu cầu mới
          </Link>
          <Link
            to="/tra-cuu"
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Đến trang Tra cứu
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-8 sm:py-12 space-y-6">
      {/* Header tiếp nhận */}
      <div className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-xs space-y-5">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div>
            <span className="inline-block rounded bg-blue-50 border border-blue-200 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
              PUB-03 • ĐÃ TIẾP NHẬN YÊU CẦU (TRẠNG THÁI: MỚI TIẾP NHẬN)
            </span>
            <h1 className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900">
              Yêu cầu của Quý khách đã được hệ thống ghi nhận!
            </h1>
            <p className="mt-1 text-xs text-slate-600">
              Khách hàng: <strong>{lastSubmissionReceipt.customerName}</strong> • Thời điểm tiếp nhận:{' '}
              <span className="font-mono-num">
                {formatDateTimeVN(lastSubmissionReceipt.submittedAt)}
              </span>
            </p>
          </div>
        </div>

        {/* HỘP PHÂN BIỆT RÕ "ĐÃ TIẾP NHẬN" VS "ĐÃ XÁC NHẬN DỊCH VỤ" */}
        <div className="rounded-xl border border-blue-200 bg-blue-50/80 p-4 text-xs text-blue-950 space-y-1.5">
          <p className="font-bold flex items-center gap-1.5 text-blue-900">
            <Info className="h-4 w-4 shrink-0 text-blue-700" />
            Phân biệt trạng thái: "Đã tiếp nhận yêu cầu" KHÔNG PHẢI là "Đã xác nhận dịch vụ"
          </p>
          <p className="leading-relaxed text-blue-900/90">
            Hiện tại yêu cầu mới ở bước <strong>Đã tiếp nhận (NEW)</strong> để chuyên viên Kinh doanh kiểm tra tải trọng/kho bãi và lập báo giá. Dịch vụ chỉ chính thức <strong>Đã xác nhận (CONFIRMED)</strong> sau khi Quý khách đồng ý Bản báo giá còn hiệu lực và nhận Mã đơn dịch vụ (`ORD-...`).
          </p>
        </div>

        {/* KHỐI MÃ YÊU CẦU + TOKEN TRA CỨU BÍ MẬT */}
        <div className="rounded-xl border border-slate-200 bg-slate-900 p-5 text-white space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-amber-400" />
              Thông tin tra cứu tiến độ (URL sạch — Không chứa Token)
            </span>
            <button
              type="button"
              onClick={() =>
                copyText(
                  `Mã yêu cầu: ${lastSubmissionReceipt.requestCode} | Token tra cứu: ${lastSubmissionReceipt.lookupToken}`,
                  'both'
                )
              }
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
            >
              {copiedField === 'both' ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>Sao chép trọn bộ</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border border-slate-700 bg-slate-800/90 p-3.5 flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] text-slate-400">Mã yêu cầu (Công khai)</p>
                <p className="mt-0.5 font-mono-num text-base sm:text-lg font-bold text-white">
                  {lastSubmissionReceipt.requestCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(lastSubmissionReceipt.requestCode, 'code')}
                className="cursor-pointer rounded-md border border-slate-600 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
              >
                {copiedField === 'code' ? 'Đã chép' : 'Copy'}
              </button>
            </div>

            <div className="rounded-lg border border-amber-500/40 bg-slate-800/90 p-3.5 flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] text-amber-300 font-medium">
                  Token tra cứu bí mật (Lưu ngay!)
                </p>
                <p className="mt-0.5 font-mono-num text-base sm:text-lg font-bold text-amber-300">
                  {lastSubmissionReceipt.lookupToken}
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(lastSubmissionReceipt.lookupToken, 'token')}
                className="cursor-pointer rounded-md bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
              >
                {copiedField === 'token' ? 'Đã chép' : 'Copy'}
              </button>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 border border-amber-400/30 p-3 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
            <span>
              <strong>Cảnh báo bảo mật:</strong> Vui lòng lưu lại Token bí mật ngay bây giờ và không chia sẻ cho người không liên quan. Hệ thống chỉ lưu bản băm một chiều, không gắn Token lên đường dẫn URL và sẽ không hiển thị lại sau khi Quý khách đóng trang này.
            </span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate('/tra-cuu')}
            className="cursor-pointer inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <SearchCheck className="h-4 w-4" />
            <span>Tra cứu tiến độ ngay với mã vừa cấp</span>
          </button>
          <Link
            to="/yeu-cau"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Gửi thêm yêu cầu khác</span>
          </Link>
        </div>
      </div>
    </div>
  );
};
