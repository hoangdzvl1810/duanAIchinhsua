// ============================================================================
// TIỆN ÍCH ĐỊNH DẠNG CHUẨN VIỆT NAM (VND & Asia/Ho_Chi_Minh)
// ============================================================================

const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

/**
 * Định dạng số nguyên đồng Việt Nam chuẩn thương mại: `2.200.000 ₫`
 * Tuyệt đối làm tròn đồng nguyên, không để sai số dấu phẩy động.
 */
export function formatVnd(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return '0 ₫';
  }
  const rounded = Math.round(amount);
  const absFormatted = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${rounded < 0 ? '-' : ''}${absFormatted} ₫`;
}

/**
 * Làm tròn thành tiền dòng báo giá đến hàng đồng nguyên (BR-03).
 */
export function calcLineAmountVnd(qty: number, unitPrice: number): number {
  if (!Number.isFinite(qty) || !Number.isFinite(unitPrice)) return 0;
  return Math.round(qty * unitPrice);
}

/**
 * Định dạng ngày giờ theo múi giờ Asia/Ho_Chi_Minh (dd/MM/yyyy HH:mm)
 */
export function formatDateTimeVN(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: VN_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

/**
 * Định dạng có cả giây cho Snapshot timestamp (HH:mm:ss dd/MM/yyyy)
 */
export function formatSnapshotTimeVN(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: VN_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour12: false,
  }).format(d);
}

/**
 * Định dạng ngày (dd/MM/yyyy) theo Asia/Ho_Chi_Minh
 */
export function formatDateVN(dateOrIso: string | null | undefined): string {
  if (!dateOrIso) return '—';
  // Nếu là chuỗi YYYY-MM-DD thuần túy
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateOrIso)) {
    const [y, m, d] = dateOrIso.split('-');
    return `${d}/${m}/${y}`;
  }
  const d = new Date(dateOrIso);
  if (Number.isNaN(d.getTime())) return dateOrIso;
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: VN_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

/**
 * Trả về ngày hiện tại YYYY-MM-DD theo Asia/Ho_Chi_Minh
 */
export function getTodayDateVN(refDate: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: VN_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(refDate);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

/**
 * Chuyển ISO sang giá trị cho `<input type="datetime-local" />` theo giờ Việt Nam (UTC+7)
 */
export function toDatetimeLocalVN(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const vnMs = d.getTime() + 7 * 3600 * 1000;
  return new Date(vnMs).toISOString().slice(0, 16);
}

/**
 * Chuyển giá trị `<input type="datetime-local" />` (giờ VN) sang UTC ISO-8601
 */
export function fromDatetimeLocalVN(localValue: string): string {
  if (!localValue) return '';
  if (localValue.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(localValue)) {
    return new Date(localValue).toISOString();
  }
  return new Date(`${localValue}:00+07:00`).toISOString();
}

/**
 * Tính số ngày quá hạn so với ngày YYYY-MM-DD hiện tại ở VN
 */
export function calcDaysOverdue(dueDateYmd: string, todayYmd = getTodayDateVN()): number {
  if (!dueDateYmd || todayYmd <= dueDateYmd) return 0;
  const dueMs = new Date(`${dueDateYmd}T00:00:00+07:00`).getTime();
  const nowMs = new Date(`${todayYmd}T00:00:00+07:00`).getTime();
  return Math.max(1, Math.round((nowMs - dueMs) / 86400000));
}

/**
 * Kiểm tra khoảng nửa mở `[startA, endA)` và `[startB, endB)` có giao nhau không (BR-07)
 */
export function intervalsOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  const sA = new Date(startA).getTime();
  const eA = new Date(endA).getTime();
  const sB = new Date(startB).getTime();
  const eB = new Date(endB).getTime();
  return sA < eB && sB < eA;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

export function normalizePlate(plate: string): string {
  return plate.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}
