'use strict';
/**
 * Helper dung trong view (EJS).
 * NFR-12: EJS <%= %> tu escape; helper html() chi dung khi da lam sach.
 */

const money = require('./money');
const time = require('./time');

const STATUS_LABELS = {
  // Yêu cầu
  NEW: 'Mới', CLARIFYING: 'Đang làm rõ', QUOTING: 'Đang báo giá',
  CONFIRMED: 'Đã xác nhận', CLOSED_LOST: 'Đóng - không tiếp cận',
  // Báo giá
  DRAFT: 'Bản nháp', SENT: 'Đã gửi', ACCEPTED: 'Đã chấp thuận',
  REJECTED: 'Bị từ chối', SUPERSEDED: 'Bị thay thế', EXPIRED: 'Hết hiệu lực',
  // Đơn
  IN_PROGRESS: 'Đang thực hiện', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã hủy',
  // Van tai
  UNASSIGNED: 'Chưa phân công', ASSIGNED: 'Đã phân công', PICKED_UP: 'Đã nhận hàng',
  IN_TRANSIT: 'Đang vận chuyển', DELIVERED: 'Đã giao',
  // Thue
  RESERVED: 'Đã giữ xe', HANDED_OVER: 'Đã bàn giao', RETURNED: 'Đã trả xe',
  // Kho
  WAITING_RECEIPT: 'Chờ nhận hàng', IN_STORAGE: 'Đang lưu kho',
  POSTED: 'Đã xác nhận',
  // Thanh toán
  UNPAID: 'Chưa thu', PARTIALLY_PAID: 'Thu một phần', PAID: 'Đã thu đủ',
  NOT_APPLICABLE: 'Không áp dụng', REVERSED: 'Đã đảo',
  // Nguồn lực
  ACTIVE: 'Hoạt động', MAINTENANCE: 'Bảo dưỡng', INACTIVE: 'Ngừng hoạt động',
  LOCKED: 'Bị khóa',
  // Phụ phí
  PENDING: 'Chờ duyệt', APPROVED: 'Đã chấp nhận',
  // Sự cố
  OPEN: 'Đang mở', RESOLVED: 'Đã xử lý',
  // Nội dung
  PUBLISHED: 'Đã xuất bản', HIDDEN: 'Đã ẩn',
  // Booking
  HELD: 'Đang giữ', IN_USE: 'Đang sử dụng', RELEASED: 'Đã giải phóng',
};

const SERVICE_LABELS = {
  TRANSPORT: 'Vận tải hàng hóa',
  RENTAL: 'Cho thuê xe',
  WAREHOUSE: 'Kho trung chuyển',
};

const ROLE_LABELS = {
  GST: 'Khách truy cập', SAL: 'Kinh doanh', DSP: 'Điều phối',
  WHS: 'Nhân viên kho', FIN: 'Theo dõi thanh toán', MGR: 'Quản lý', ADM: 'Quản trị',
};

const METHOD_LABELS = { CASH: 'Tiền mặt', BANK_TRANSFER: 'Chuyển khoản' };

const DOC_TYPE_LABELS = { IN: 'Phiếu nhập', OUT: 'Phiếu xuất', ADJUST: 'Phiếu điều chỉnh' };

/** Lop CSS theo nhom trang thai. */
const STATUS_TONE = {
  NEW: 'info', CLARIFYING: 'info', QUOTING: 'info',
  CONFIRMED: 'ok', ACCEPTED: 'ok', PAID: 'ok', COMPLETED: 'ok',
  DELIVERED: 'ok', RETURNED: 'ok', APPROVED: 'ok', RESOLVED: 'ok',
  PUBLISHED: 'ok', ACTIVE: 'ok', POSTED: 'ok',
  DRAFT: 'muted', SUPERSEDED: 'muted', RELEASED: 'muted', HIDDEN: 'muted',
  IN_PROGRESS: 'warn', ASSIGNED: 'warn', RESERVED: 'warn', HELD: 'warn',
  PICKED_UP: 'warn', IN_TRANSIT: 'warn', HANDED_OVER: 'warn',
  IN_STORAGE: 'warn', PARTIALLY_PAID: 'warn', PENDING: 'warn',
  MAINTENANCE: 'warn', CLARIFYING2: 'warn', OPEN: 'warn',
  REJECTED: 'bad', CANCELLED: 'bad', EXPIRED: 'bad', UNPAID: 'bad',
  INACTIVE: 'bad', LOCKED: 'bad', REVERSED: 'bad',
  UNASSIGNED: 'muted', NOT_APPLICABLE: 'muted',
};

function statusLabel(code) {
  return STATUS_LABELS[code] || code || '';
}

function statusTone(code) {
  return STATUS_TONE[code] || 'muted';
}

function serviceLabel(code) {
  return SERVICE_LABELS[code] || code || '';
}

function roleLabel(code) {
  return ROLE_LABELS[code] || code || '';
}

function methodLabel(code) {
  return METHOD_LABELS[code] || code || '';
}

function docTypeLabel(code) {
  return DOC_TYPE_LABELS[code] || code || '';
}

/** Số lượng luu dang milli (x1000) -> hien thi gon. */
function qty(milli) {
  if (milli === null || milli === undefined) return '';
  const n = milli / 1000;
  return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

/** Doc payload JSON cua yêu cầu, an toan. */
function payload(json) {
  try { return JSON.parse(json); } catch { return {}; }
}

/** Tom tat nhu cau cua yêu cầu theo dich vu. */
function requestSummary(req) {
  const p = payload(req.payload_json);
  if (req.service_type === 'TRANSPORT') {
    return `${p.pickup_address || '?'} → ${p.delivery_address || '?'} · ${p.weight_kg || '?'} kg`;
  }
  if (req.service_type === 'RENTAL') {
    return `${p.vehicle_type || '?'} · ${time.fmtDateTime(p.start_at)} → ${time.fmtDateTime(p.end_at)}`;
  }
  const items = (p.items || []).map((i) => `${i.qty} ${i.unit} ${i.item_name}`).join(', ');
  return items || p.cargo_desc || '';
}

/** Chen ky tu phan biet hang nghin. */
function num(n) {
  if (n === null || n === undefined) return '';
  return Number(n).toLocaleString('vi-VN');
}

module.exports = {
  formatVnd: money.formatVnd,
  parseVndInput: money.parseVndInput,
  fmtDateTime: time.fmtDateTime,
  fmtDate: time.fmtDate,
  toLocalInput: time.toLocalInput,
  todayHcm: time.todayHcm,
  statusLabel, statusTone, serviceLabel, roleLabel, methodLabel, docTypeLabel,
  qty, payload, requestSummary, num,
};
