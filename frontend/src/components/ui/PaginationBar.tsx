// ============================================================================
// COMPONENT & HOOK PHÂN TRANG CHUẨN TOÀN HỆ THỐNG (MẶC ĐỊNH 6 ĐỐI TƯỢNG / TRANG)
// Thiết kế bo tròn mềm mại, hiển thị rõ khoảng bản ghi X–Y / Tổng Z và nút số trang
// ============================================================================

import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export const DEFAULT_PAGE_SIZE = 6;

export function usePagination<T>(items: T[], pageSize: number = DEFAULT_PAGE_SIZE) {
  const [page, setPage] = useState(1);

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);

  const pagedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, currentPage, pageSize]);

  const startIndex = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endIndex = Math.min(currentPage * pageSize, totalItems);

  return {
    currentPage,
    totalPages,
    totalItems,
    pageSize,
    pagedItems,
    startIndex,
    endIndex,
    setPage,
  };
}

interface PaginationBarProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
  onPageChange: (page: number) => void;
  unitLabel?: string;
}

export const PaginationBar: React.FC<PaginationBarProps> = ({
  currentPage,
  totalPages,
  totalItems,
  startIndex,
  endIndex,
  onPageChange,
  unitLabel = 'đối tượng',
}) => {
  const pages = useMemo(() => {
    const list: number[] = [];
    for (let i = 1; i <= totalPages; i++) {
      list.push(i);
    }
    return list;
  }, [totalPages]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-600">
      <div>
        {totalItems > 0 ? (
          <span>
            Hiển thị{' '}
            <strong className="font-mono-num text-slate-900">
              {startIndex}–{endIndex}
            </strong>{' '}
            trong tổng số{' '}
            <strong className="font-mono-num text-slate-900">{totalItems}</strong> {unitLabel}{' '}
            <span className="text-slate-400">(Tối đa 6/trang)</span>
          </span>
        ) : (
          <span className="text-slate-400">Không có {unitLabel} nào phù hợp</span>
        )}
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
          className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          <span>Trước</span>
        </button>

        {pages.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onPageChange(p)}
            className={`cursor-pointer min-w-[30px] rounded-lg border px-2.5 py-1.5 font-mono-num font-semibold transition-colors ${
              p === currentPage
                ? 'border-blue-600 bg-blue-600 text-white shadow-2xs'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {p}
          </button>
        ))}

        <button
          type="button"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
          className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>Sau</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
