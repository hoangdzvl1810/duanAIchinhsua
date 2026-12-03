// ============================================================================
// MODAL XÁC NHẬN HÀNH ĐỘNG NHẠY CẢM / BẤT BIẾN (BẮT BUỘC NHẬP LÝ DO)
// Dùng cho: Đảo khoản thu, Hủy đơn, Điều chỉnh tồn kho, Khóa tài khoản/Đổi quyền,
// Đổi ngày đến hạn thanh toán, Đổi trạng thái nguồn lực có lịch tương lai...
// ============================================================================

import React, { useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { Modal } from './Modal';

interface ReasonConfirmModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
  title: string;
  entityLabel?: string;
  consequenceWarning: string;
  extraDetails?: React.ReactNode;
  confirmLabel?: string;
  tone?: 'danger' | 'warning';
  reasonLabel?: string;
  reasonPlaceholder?: string;
  minReasonLength?: number;
}

export const ReasonConfirmModal: React.FC<ReasonConfirmModalProps> = ({
  open,
  onClose,
  onConfirm,
  title,
  entityLabel,
  consequenceWarning,
  extraDetails,
  confirmLabel = 'Xác nhận thực hiện',
  tone = 'danger',
  reasonLabel = 'Lý do thực hiện (Bắt buộc ghi vào Audit Log)',
  reasonPlaceholder = 'Nhập lý do cụ thể, căn cứ chứng từ hoặc yêu cầu phê duyệt...',
  minReasonLength = 10,
}) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setError('');
      setSubmitting(false);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (trimmed.length < minReasonLength) {
      setError(`Vui lòng nhập lý do rõ ràng (tối thiểu ${minReasonLength} ký tự).`);
      return;
    }
    setSubmitting(true);
    try {
      await onConfirm(trimmed);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={entityLabel ? `Đối tượng áp dụng: ${entityLabel}` : 'Thao tác nhạy cảm / bất biến có ghi vết kiểm toán'}
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Hủy bỏ
          </button>
          <button
            type="submit"
            form="reason-confirm-form"
            disabled={submitting}
            className={`cursor-pointer rounded-lg px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-60 ${
              tone === 'danger'
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-amber-600 hover:bg-amber-700'
            }`}
          >
            {submitting ? 'Đang xử lý...' : confirmLabel}
          </button>
        </>
      }
    >
      <form id="reason-confirm-form" onSubmit={handleSubmit} className="space-y-4">
        <div
          className={`flex items-start gap-3 rounded-lg border p-3.5 text-xs leading-relaxed ${
            tone === 'danger'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}
        >
          {tone === 'danger' ? (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          )}
          <div>
            <p className="font-semibold">Cảnh báo hệ quả nghiệp vụ & kiểm toán:</p>
            <p className="mt-1">{consequenceWarning}</p>
          </div>
        </div>

        {extraDetails && <div className="text-xs text-slate-700">{extraDetails}</div>}

        <div>
          <label
            htmlFor="sensitive-action-reason"
            className="block text-xs font-semibold text-slate-800"
          >
            {reasonLabel} <span className="text-rose-600">*</span>
          </label>
          <textarea
            id="sensitive-action-reason"
            rows={3}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (error) setError('');
            }}
            placeholder={reasonPlaceholder}
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
          <div className="mt-1 flex items-center justify-between text-[11px]">
            <span className="text-rose-600 font-medium">{error}</span>
            <span className="text-slate-500 font-mono-num">
              {reason.trim().length}/{minReasonLength}+ ký tự
            </span>
          </div>
        </div>
      </form>
    </Modal>
  );
};
