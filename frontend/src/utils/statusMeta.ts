// ============================================================================
// NHÃN TIẾNG VIỆT & BẢNG MÀU SEMANTIC NHẤT QUÁN TOÀN HỆ THỐNG
// ============================================================================

import type { ServiceType } from '../types/domain';

export type BadgeTone =
  | 'slate'
  | 'blue'
  | 'indigo'
  | 'amber'
  | 'emerald'
  | 'rose'
  | 'purple'
  | 'cyan';

export interface StatusDisplay {
  label: string;
  tone: BadgeTone;
}

export const SERVICE_LABELS: Record<ServiceType, StatusDisplay> = {
  TRANSPORT: { label: 'Vận tải hàng hóa', tone: 'blue' },
  RENTAL: { label: 'Thuê xe tự lái', tone: 'indigo' },
  WAREHOUSE: { label: 'Kho trung chuyển', tone: 'amber' },
};

export const STATUS_DICTIONARY: Record<string, StatusDisplay> = {
  // Chung & Tài khoản
  ACTIVE: { label: 'Đang hoạt động', tone: 'emerald' },
  INACTIVE: { label: 'Ngừng sử dụng', tone: 'slate' },
  LOCKED: { label: 'Đã khóa', tone: 'rose' },
  MAINTENANCE: { label: 'Đang bảo dưỡng', tone: 'amber' },

  // CMS
  DRAFT: { label: 'Bản nháp', tone: 'slate' },
  PUBLISHED: { label: 'Đang xuất bản', tone: 'emerald' },
  HIDDEN: { label: 'Đang ẩn', tone: 'amber' },

  // Yêu cầu dịch vụ (ServiceRequest)
  NEW: { label: 'Mới tiếp nhận', tone: 'blue' },
  CLARIFYING: { label: 'Đang làm rõ', tone: 'amber' },
  QUOTING: { label: 'Đang báo giá', tone: 'indigo' },
  CONFIRMED: { label: 'Đã xác nhận đơn', tone: 'emerald' },
  CLOSED_LOST: { label: 'Đóng / Thất bại', tone: 'rose' },

  // Báo giá (Quote)
  SENT: { label: 'Đã gửi khách', tone: 'blue' },
  ACCEPTED: { label: 'Khách chấp thuận', tone: 'emerald' },
  REJECTED: { label: 'Từ chối', tone: 'rose' },
  SUPERSEDED: { label: 'Đã thay thế', tone: 'slate' },
  EXPIRED: { label: 'Hết hiệu lực', tone: 'amber' },

  // Đơn dịch vụ (ServiceOrder)
  IN_PROGRESS: { label: 'Đang thực hiện', tone: 'blue' },
  COMPLETED: { label: 'Hoàn tất', tone: 'emerald' },
  CANCELLED: { label: 'Đã hủy', tone: 'rose' },

  // Phụ phí & Phê duyệt
  PENDING: { label: 'Chờ phê duyệt', tone: 'amber' },
  PENDING_APPROVAL: { label: 'Chờ MGR duyệt', tone: 'amber' },
  APPROVED: { label: 'Đã phê duyệt', tone: 'emerald' },

  // Chuyến vận tải (TransportTrip)
  UNASSIGNED: { label: 'Chưa phân công', tone: 'amber' },
  ASSIGNED: { label: 'Đã phân xe & tài xế', tone: 'indigo' },
  PICKED_UP: { label: 'Đã nhận hàng', tone: 'cyan' },
  IN_TRANSIT: { label: 'Đang vận chuyển', tone: 'blue' },
  DELIVERED: { label: 'Đã giao hàng', tone: 'purple' },

  // Sự cố
  OPEN: { label: 'Đang xử lý sự cố', tone: 'rose' },
  RESOLVED: { label: 'Đã khắc phục', tone: 'emerald' },

  // Thuê xe (RentalRecord)
  RESERVED: { label: 'Đã giữ xe', tone: 'indigo' },
  HANDED_OVER: { label: 'Đã bàn giao xe', tone: 'blue' },
  RETURNED: { label: 'Đã nhận lại xe', tone: 'purple' },

  // Kho (WarehouseLot & Doc)
  WAITING_RECEIPT: { label: 'Chờ nhập lô đầu', tone: 'amber' },
  IN_STORAGE: { label: 'Đang lưu kho', tone: 'blue' },
  POSTED: { label: 'Đã ghi sổ kho', tone: 'emerald' },

  // Thanh toán & Công nợ
  UNPAID: { label: 'Chưa thanh toán', tone: 'rose' },
  PARTIALLY_PAID: { label: 'Thanh toán một phần', tone: 'amber' },
  PAID: { label: 'Đã thu đủ', tone: 'emerald' },
  NOT_APPLICABLE: { label: 'Không áp dụng (Đơn hủy)', tone: 'slate' },
  REVERSED: { label: 'Đã đảo bút toán', tone: 'rose' },

  // Booking
  HELD: { label: 'Đang giữ lịch', tone: 'indigo' },
  IN_USE: { label: 'Đang khai thác', tone: 'blue' },
  RELEASED: { label: 'Đã giải phóng', tone: 'slate' },
};

export function getStatusDisplay(code: string): StatusDisplay {
  return STATUS_DICTIONARY[code] ?? { label: code, tone: 'slate' };
}
