// ============================================================================
// LIGHTWEIGHT UI MOCK HELPERS — Phục vụ trình diễn & tương tác giao diện
// ============================================================================

import type {
  EvidenceFile,
  LotLine,
  OrderReceivableSummary,
  ResourceBooking,
} from '../types/domain';
import type { MockDatabaseState } from './seedData';
import { calcDaysOverdue, getTodayDateVN, intervalsOverlap } from '../utils/format';

export const UI_DELAY_MS = 220;

export function simulateLatency(ms = UI_DELAY_MS): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Tính tồn thực tế của từng dòng hàng trong lô (không bao giờ cộng gộp khác đơn vị) */
export function getLotLineActualStock(line: LotLine): number {
  return line.inboundPostedQty - line.outboundPostedQty + line.adjustedNetQty;
}

/** Tính tổng hợp công nợ hiển thị UI cho 1 đơn dịch vụ */
export function computeOrderReceivable(
  db: MockDatabaseState,
  orderId: number
): OrderReceivableSummary | null {
  const order = db.serviceOrders.find((o) => o.id === orderId);
  if (!order) return null;
  const customer = db.customers.find((c) => c.id === order.customerId) ?? db.customers[0];

  const orderSurcharges = db.surcharges.filter((s) => s.orderId === order.id);
  const approvedSurchargesTotal = orderSurcharges
    .filter((s) => s.status === 'APPROVED')
    .reduce((sum, s) => sum + s.amount, 0);
  const pendingSurchargesTotal = orderSurcharges
    .filter((s) => s.status === 'PENDING')
    .reduce((sum, s) => sum + s.amount, 0);
  const rejectedSurchargesTotal = orderSurcharges
    .filter((s) => s.status === 'REJECTED')
    .reduce((sum, s) => sum + s.amount, 0);

  const orderPayments = db.payments.filter((p) => p.orderId === order.id);
  // Tổng thu ròng = các khoản thu gốc POSTED (chưa bị REVERSED)
  const netPaid = orderPayments
    .filter((p) => !p.isReversalEntry && p.status === 'POSTED')
    .reduce((sum, p) => sum + p.amount, 0);

  if (order.status === 'CANCELLED') {
    return {
      order,
      customer,
      quotedAmount: order.quotedAmount,
      approvedSurchargesTotal,
      pendingSurchargesTotal,
      rejectedSurchargesTotal,
      totalReceivable: 0,
      netPaid,
      remainingAmount: 0,
      paymentStatus: 'NOT_APPLICABLE',
      isOverdue: false,
      daysOverdue: 0,
    };
  }

  const totalReceivable = order.quotedAmount + approvedSurchargesTotal;
  const remainingAmount = Math.max(0, totalReceivable - netPaid);
  const paymentStatus =
    remainingAmount === 0
      ? 'PAID'
      : netPaid > 0
      ? 'PARTIALLY_PAID'
      : 'UNPAID';

  const today = getTodayDateVN();
  const isOverdue = today > order.dueDate && remainingAmount > 0;
  const daysOverdue = isOverdue ? calcDaysOverdue(order.dueDate, today) : 0;

  return {
    order,
    customer,
    quotedAmount: order.quotedAmount,
    approvedSurchargesTotal,
    pendingSurchargesTotal,
    rejectedSurchargesTotal,
    totalReceivable,
    netPaid,
    remainingAmount,
    paymentStatus,
    isOverdue,
    daysOverdue,
  };
}

/** Kiểm tra trùng lịch xe hoặc tài xế trên cả Vận tải lẫn Thuê xe */
export function findScheduleConflicts(
  bookings: ResourceBooking[],
  params: {
    vehicleId?: number | null;
    driverId?: number | null;
    startAt: string;
    endAt: string;
    ignoreSource?: { sourceType: 'TRANSPORT' | 'RENTAL'; sourceId: number };
  }
): ResourceBooking[] {
  return bookings.filter((b) => {
    if (b.status === 'RELEASED') return false;
    if (
      params.ignoreSource &&
      b.sourceType === params.ignoreSource.sourceType &&
      b.sourceId === params.ignoreSource.sourceId
    ) {
      return false;
    }
    if (!intervalsOverlap(params.startAt, params.endAt, b.startAt, b.endAt)) {
      return false;
    }
    const vehicleClash = params.vehicleId && b.vehicleId === params.vehicleId;
    const driverClash = params.driverId && b.driverId && b.driverId === params.driverId;
    return Boolean(vehicleClash || driverClash);
  });
}

/** Kiểm tra tệp bằng chứng trên UI: chỉ nhận PDF/JPG/PNG <= 5MB */
export function validateEvidenceFile(
  file: File,
  uploadedBy: string,
  entityType: EvidenceFile['entityType'],
  entityId: number,
  phase: string
): { valid: true; evidence: EvidenceFile } | { valid: false; error: string } {
  const allowedMimes = ['application/pdf', 'image/jpeg', 'image/png'];
  const extOk = /\.(pdf|jpg|jpeg|png)$/i.test(file.name);
  if (!allowedMimes.includes(file.type) && !extOk) {
    return {
      valid: false,
      error: 'Định dạng không hợp lệ. Chỉ chấp nhận tệp PDF, JPG hoặc PNG.',
    };
  }
  const maxBytes = 5 * 1024 * 1024;
  if (file.size > maxBytes) {
    return {
      valid: false,
      error: `Dung lượng tệp vượt giới hạn 5 MB (${(file.size / 1048576).toFixed(2)} MB).`,
    };
  }
  const resolvedMime: EvidenceFile['mime'] = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
    ? 'application/pdf'
    : /\.png$/i.test(file.name)
    ? 'image/png'
    : 'image/jpeg';

  return {
    valid: true,
    evidence: {
      id: Date.now() + Math.floor(Math.random() * 1000),
      entityType,
      entityId,
      phase,
      originalName: file.name,
      mime: resolvedMime,
      sizeBytes: file.size,
      uploadedBy,
      uploadedAt: new Date().toISOString(),
    },
  };
}
