// ============================================================================
// XUẤT CSV KÈM UTF-8 BOM & METADATA BỘ LỌC / QUYỀN HIỆN HÀNH (ADM-06)
// ============================================================================

import { formatSnapshotTimeVN } from './format';

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  // Chống CSV Injection nếu bắt đầu bằng =, +, -, @
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function downloadCsvReport(params: {
  filename: string;
  reportTitle: string;
  exportedBy: string;
  activeRoles: string[];
  filterSummary: string;
  headers: string[];
  rows: Array<Array<string | number | null | undefined>>;
}): void {
  const metaLines = [
    ['# HỆ THỐNG QUẢN LÝ VẬN TẢI - CHO THUÊ XE - KHO TRUNG CHUYỂN (VIỆTLOGIX TMS)'],
    ['# Báo cáo', params.reportTitle],
    ['# Thời điểm xuất (Asia/Ho_Chi_Minh)', formatSnapshotTimeVN(new Date())],
    ['# Người xuất', params.exportedBy],
    ['# Vai trò hiệu lực', params.activeRoles.join(', ')],
    ['# Bộ lọc áp dụng', params.filterSummary || 'Mặc định (Tất cả trong phạm vi quyền)'],
    [],
  ];

  const allRows = [
    ...metaLines.map((line) => line.map(escapeCsvCell).join(',')),
    params.headers.map(escapeCsvCell).join(','),
    ...params.rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];

  // UTF-8 BOM (\uFEFF) để Microsoft Excel đọc tiếng Việt có dấu chuẩn 100%
  const csvContent = '\uFEFF' + allRows.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = params.filename.endsWith('.csv') ? params.filename : `${params.filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
