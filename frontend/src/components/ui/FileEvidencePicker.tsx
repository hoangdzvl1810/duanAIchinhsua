import React, { useState } from 'react';
import { FileCheck2, Paperclip, Trash2 } from 'lucide-react';
import type { EvidenceFile } from '../../types/domain';
import { validateEvidenceFile } from '../../mocks/mockApi';
import { formatBytes } from '../../utils/format';

interface FileEvidencePickerProps {
  label?: string;
  required?: boolean;
  uploadedBy: string;
  entityType: EvidenceFile['entityType'];
  entityId: number;
  phase: string;
  value: EvidenceFile | null;
  onChange: (file: EvidenceFile | null) => void;
}

export const FileEvidencePicker: React.FC<FileEvidencePickerProps> = ({
  label = 'Tệp bằng chứng đính kèm (PDF / JPG / PNG, tối đa 5 MB)',
  required = false,
  uploadedBy,
  entityType,
  entityId,
  phase,
  value,
  onChange,
}) => {
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const check = validateEvidenceFile(file, uploadedBy, entityType, entityId, phase);
    if (!check.valid) {
      setError(check.error);
      onChange(null);
      e.target.value = '';
      return;
    }
    setError(null);
    onChange(check.evidence);
  };

  const handleMockSample = () => {
    setError(null);
    onChange({
      id: Date.now(),
      entityType,
      entityId,
      phase,
      originalName: `chung-tu-${phase.toLowerCase()}-${entityId}.pdf`,
      mime: 'application/pdf',
      sizeBytes: 428000,
      uploadedBy,
      uploadedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label className="block text-xs font-semibold text-slate-800">
          {label} {required && <span className="text-rose-600">*</span>}
        </label>
        {!value && (
          <button
            type="button"
            onClick={handleMockSample}
            className="cursor-pointer text-[11px] font-medium text-blue-600 hover:text-blue-800 underline"
          >
            + Chèn nhanh chứng từ mẫu (.PDF 418 KB)
          </button>
        )}
      </div>

      {!value ? (
        <label className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600 transition-colors hover:border-blue-500 hover:bg-blue-50/40">
          <span className="flex items-center gap-2">
            <Paperclip className="h-4 w-4 text-slate-500" />
            <span>Chọn tệp từ máy tính (.pdf, .jpg, .png &le; 5MB)</span>
          </span>
          <span className="rounded bg-white px-2 py-1 text-[11px] font-medium text-slate-700 border border-slate-200">
            Duyệt tệp
          </span>
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>
      ) : (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <FileCheck2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <div className="truncate">
              <span className="font-medium text-slate-900">{value.originalName}</span>
              <span className="ml-2 font-mono-num text-slate-500">
                ({formatBytes(value.sizeBytes)} • {value.mime})
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="cursor-pointer rounded p-1 text-slate-500 hover:bg-rose-100 hover:text-rose-700"
            title="Gỡ tệp"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
    </div>
  );
};
