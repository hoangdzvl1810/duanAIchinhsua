// ============================================================================
// DOMAIN TYPES — Hệ thống Vận tải, Cho thuê xe, Kho trung chuyển & Cổng công khai
// Chuẩn hóa theo SRS 00-08: Tiền tệ VND nguyên (integer), thời gian UTC ISO-8601
// hiển thị theo múi giờ Asia/Ho_Chi_Minh.
// ============================================================================

export type RoleCode = 'GST' | 'SAL' | 'DSP' | 'WHS' | 'FIN' | 'MGR' | 'ADM';

export type ServiceType = 'TRANSPORT' | 'RENTAL' | 'WAREHOUSE';

export type UserStatus = 'ACTIVE' | 'LOCKED';

export interface UserAccount {
  id: number;
  username: string;
  displayName: string;
  password: string; // Chỉ phục vụ mô phỏng đăng nhập phía client mock
  roles: RoleCode[];
  status: UserStatus;
  mustChangePassword: boolean;
  sessionVersion: number;
  failedLogins: number;
  failedWindowStart: string | null;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

// ---------- Danh mục dùng chung (ADM-03) ----------
export interface ServiceCatalogItem {
  code: ServiceType;
  name: string;
  description: string;
  referenceRates: Array<{
    item: string;
    unit: string;
    priceVnd: number;
    note?: string;
  }>;
  status: 'ACTIVE'; // 3 dịch vụ cố định luôn ACTIVE
  updatedBy: string;
  updatedAt: string;
  version: number;
}

export interface VehicleTypeItem {
  id: number;
  code: string;
  name: string;
  defaultCapacityKg: number;
  description: string;
  status: 'ACTIVE' | 'INACTIVE';
  updatedAt: string;
  version: number;
}

export interface CargoUnitItem {
  id: number;
  code: string;
  name: string;
  description: string;
  status: 'ACTIVE' | 'INACTIVE';
  unitLocked: boolean; // Khóa khi đã được dùng trong lô kho
  updatedAt: string;
  version: number;
}

export interface SiteSettings {
  companyName: string;
  hotline: string;
  email: string;
  headquarters: string;
  warehouseAddress: string;
  workingHours: string;
  updatedAt: string;
  updatedBy: string;
}

// ---------- CMS & Cổng công khai (PUB-01..05) ----------
export type ContentPageType = 'HOME' | 'ABOUT' | 'SERVICE' | 'FAQ' | 'CONTACT';
export type ContentStatus = 'DRAFT' | 'PUBLISHED' | 'HIDDEN';

export interface ContentRevision {
  version: number;
  title: string;
  summary: string;
  status: ContentStatus;
  updatedBy: string;
  updatedAt: string;
}

export interface ContentPage {
  id: number;
  slug: string;
  title: string;
  body: string;
  pageType: ContentPageType;
  service: ServiceType | null;
  status: ContentStatus;
  updatedBy: string;
  updatedAt: string;
  version: number;
  history: ContentRevision[];
}

export interface ContactInquiry {
  id: number;
  name: string;
  phone: string;
  email?: string;
  message: string;
  createdAt: string;
}

// ---------- Khách hàng (SAL-01) ----------
export type CustomerType = 'INDIVIDUAL' | 'BUSINESS';
export type ActiveStatus = 'ACTIVE' | 'INACTIVE';

export interface Customer {
  id: number;
  code: string;
  type: CustomerType;
  name: string;
  contactName: string;
  phone: string;
  email: string | null;
  taxCode?: string | null;
  address: string | null;
  status: ActiveStatus;
  duplicateReason?: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

// ---------- Yêu cầu dịch vụ (PUB-02, SAL-02) ----------
export type RequestSource = 'WEBSITE' | 'INTERNAL';
export type RequestStatus = 'NEW' | 'CLARIFYING' | 'QUOTING' | 'CONFIRMED' | 'CLOSED_LOST';

export interface TransportRequestPayload {
  pickupAddress: string;
  deliveryAddress: string;
  cargoDesc: string;
  weightKg: number;
  pickupAt: string;
  volumeNote?: string;
  storageNote?: string;
}

export interface RentalRequestPayload {
  vehicleType: string;
  capacityKg: number;
  startAt: string;
  endAt: string;
  purpose: string;
}

export interface WarehouseRequestItem {
  itemName: string;
  unitCode: string;
  unitName: string;
  qty: number;
}

export interface WarehouseRequestPayload {
  cargoDesc: string;
  items: WarehouseRequestItem[];
  expectedInAt: string;
  expectedOutAt?: string;
  weightKg?: number;
}

export type ServiceRequestPayload =
  | TransportRequestPayload
  | RentalRequestPayload
  | WarehouseRequestPayload;

export interface RequestEventLog {
  id: number;
  requestId: number;
  kind: 'SYSTEM' | 'PHONE' | 'EMAIL' | 'ZALO' | 'MEETING' | 'STATUS_CHANGE' | 'TOKEN_REISSUE';
  note: string;
  occurredAt: string;
  followUpAction?: string;
  actorName: string;
  createdAt: string;
}

export interface ServiceRequest {
  id: number;
  code: string;
  serviceType: ServiceType;
  source: RequestSource;
  customerName: string;
  contactName: string;
  phone: string;
  email: string | null;
  note: string | null;
  payload: ServiceRequestPayload;
  customerId: number | null;
  assignedToId: number | null;
  status: RequestStatus;
  closedReason: string | null;
  // Token tra cứu công khai (chỉ dùng nội bộ mock store để đối chiếu tra cứu PUB-04)
  lookupTokenHash: string | null;
  demoPlainTokenHint?: string; // Gợi ý kiểm thử UAT cho mẫu seed (không lộ trên API thật)
  tokenIssuedAt: string | null;
  tokenRevokedAt: string | null;
  tokenExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  events: RequestEventLog[];
}

// Kết quả tra cứu công khai bảo mật (BR-18: không lộ ghi chú nội bộ/công nợ/tài xế)
export interface PublicLookupResult {
  requestCode: string;
  serviceType: ServiceType;
  publicStageLabel: string;
  isServiceConfirmed: boolean;
  orderCode: string | null;
  submittedAt: string;
  milestones: Array<{
    time: string;
    label: string;
    detail: string;
    completed: boolean;
  }>;
}

// ---------- Báo giá (SAL-04, SAL-05) ----------
export type QuoteStatus = 'DRAFT' | 'SENT' | 'ACCEPTED' | 'REJECTED' | 'SUPERSEDED' | 'EXPIRED';

export interface QuoteLine {
  id: number;
  lineNo: number;
  description: string;
  qty: number; // Cho phép thập phân tối đa 3 chữ số (qty_milli / 1000)
  unit: string;
  unitPrice: number; // VND integer >= 0
  amount: number; // Math.round(qty * unitPrice) làm tròn đồng chính xác
}

export interface Quote {
  id: number;
  code: string;
  requestId: number;
  versionNo: number; // v1, v2...
  validUntil: string; // YYYY-MM-DD
  terms: string;
  lines: QuoteLine[];
  totalAmount: number; // VND integer
  status: QuoteStatus;
  acceptedEvidence?: string | null;
  acceptedAt?: string | null;
  acceptedBy?: string | null;
  responseChannel?: string | null;
  rejectedAt?: string | null;
  rejectedReason?: string | null;
  parentQuoteId?: number | null;
  createdBy: string;
  createdAt: string;
  sentAt?: string | null;
  recordVersion: number;
}

// ---------- Bằng chứng đính kèm (PDF/JPG/PNG <= 5MB) ----------
export interface EvidenceFile {
  id: number;
  entityType: 'SURCHARGE' | 'TRIP' | 'RENTAL' | 'WAREHOUSE_DOC';
  entityId: number;
  phase: string;
  originalName: string;
  mime: 'application/pdf' | 'image/jpeg' | 'image/png';
  sizeBytes: number;
  uploadedBy: string;
  uploadedAt: string;
}

// ---------- Đơn dịch vụ & Phụ phí (SAL-06, SAL-08) ----------
export type OrderStatus = 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type SurchargeStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface OrderSurcharge {
  id: number;
  orderId: number;
  amount: number; // VND integer > 0
  reason: string;
  status: SurchargeStatus;
  evidenceFile: EvidenceFile | null;
  evidenceNote?: string | null;
  requestedBy: string;
  requestedRole: RoleCode;
  decidedBy?: string | null;
  decidedNote?: string | null;
  decidedAt?: string | null;
  createdAt: string;
}

export interface CancelRequestInfo {
  requestedBy: string;
  requestedAt: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'DISMISSED';
}

export interface ServiceOrder {
  id: number;
  code: string;
  customerId: number;
  requestId: number;
  serviceType: ServiceType;
  quoteId: number;
  quoteCode: string;
  quoteVersion: number;
  quotedAmount: number; // Giá chốt bất biến từ Quote
  committedStart: string | null;
  committedEnd: string | null;
  contactNote: string | null;
  status: OrderStatus;
  dueDate: string; // YYYY-MM-DD
  dueDateUpdatedReason?: string | null;
  completedAt: string | null;
  cancelledReason: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  cancelRequest: CancelRequestInfo | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

// ---------- Đội xe, Tài xế & Lịch đặt nguồn lực (TRN-01, BR-07..09) ----------
export type VehicleStatus = 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE';
export type DriverStatus = 'ACTIVE' | 'INACTIVE';

export interface Vehicle {
  id: number;
  plate: string;
  plateNorm: string;
  type: string;
  capacityKg: number;
  description: string;
  currentKm: number;
  status: VehicleStatus;
  createdAt: string;
  version: number;
}

export interface Driver {
  id: number;
  code: string;
  name: string;
  phone: string;
  licenseClass: string;
  status: DriverStatus;
  createdAt: string;
  version: number;
}

export interface ResourceBooking {
  id: number;
  vehicleId: number;
  driverId: number | null;
  startAt: string;
  endAt: string;
  sourceType: 'TRANSPORT' | 'RENTAL';
  sourceId: number;
  sourceCode: string;
  status: 'HELD' | 'IN_USE' | 'RELEASED';
  createdAt: string;
  releasedAt?: string | null;
  releaseReason?: string | null;
}

// ---------- Điều phối Vận tải (TRN-02..05) ----------
export type TripStatus =
  | 'UNASSIGNED'
  | 'ASSIGNED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'CANCELLED';

export interface TripIncident {
  id: number;
  tripId: number;
  type: string;
  occurredAt: string;
  description: string;
  handler: string;
  etaFix: string | null;
  status: 'OPEN' | 'RESOLVED';
  resolution: string | null;
  createdBy: string;
  createdAt: string;
}

export interface TransportTrip {
  id: number;
  code: string;
  orderId: number;
  orderCode: string;
  customerId: number;
  pickupAddress: string;
  deliveryAddress: string;
  senderName: string | null;
  receiverName: string | null;
  cargoDesc: string;
  weightKg: number;
  actualWeightKg: number | null;
  plannedStart: string;
  plannedEnd: string;
  vehicleId: number | null;
  driverId: number | null;
  status: TripStatus;
  pickedUpAt: string | null;
  inTransitAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  releasedAt: string | null;
  cargoCondition: string | null;
  discrepancyNote: string | null;
  incidents: TripIncident[];
  evidences: EvidenceFile[];
  createdAt: string;
  version: number;
}

// ---------- Thuê xe không tài xế (RNT-01..05) ----------
export type RentalStatus =
  | 'UNASSIGNED'
  | 'RESERVED'
  | 'HANDED_OVER'
  | 'RETURNED'
  | 'COMPLETED'
  | 'CANCELLED';

export interface RentalRecord {
  id: number;
  code: string;
  orderId: number;
  orderCode: string;
  customerId: number;
  requestedVehicleType: string;
  requestedCapacityKg: number;
  purpose: string;
  vehicleId: number | null;
  periodStart: string;
  periodEnd: string;
  status: RentalStatus;
  handoverAt: string | null;
  handoverBy: string | null;
  handoverPerson: string | null;
  handoverKm: number | null;
  handoverFuel: string | null;
  handoverAccessories: string | null;
  handoverCondition: string | null;
  returnAt: string | null;
  returnBy: string | null;
  returnPerson: string | null;
  returnKm: number | null;
  returnFuel: string | null;
  returnAccessories: string | null;
  returnCondition: string | null;
  completedAt: string | null;
  evidences: EvidenceFile[];
  createdAt: string;
  version: number;
}

// ---------- Kho bãi trung chuyển (WHS-01..06) ----------
export type WarehouseLotStatus = 'WAITING_RECEIPT' | 'IN_STORAGE' | 'COMPLETED' | 'CANCELLED';
export type WarehouseDocType = 'IN' | 'OUT' | 'ADJUST';
export type WarehouseDocStatus = 'DRAFT' | 'POSTED' | 'CANCELLED';
export type AdjustmentDecisionStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export interface LotLine {
  id: number;
  lotId: number;
  lineNo: number;
  itemCode: string;
  itemName: string;
  unitCode: string;
  unitName: string;
  expectedQty: number;
  inboundPostedQty: number;
  outboundPostedQty: number;
  adjustedNetQty: number; // Âm hoặc dương từ phiếu ADJUST đã APPROVED
  unitLocked: boolean;
}

export interface WarehouseDocLine {
  id: number;
  lotLineId: number;
  itemCode: string;
  itemName: string;
  unitName: string;
  qty: number; // Với ADJUST có thể mang dấu delta (+/-) hoặc lưu delta rõ ràng
  deltaQty?: number; // Dùng riêng cho phiếu điều chỉnh (+ tăng / - giảm tồn)
  note?: string;
}

export interface WarehouseDocument {
  id: number;
  code: string;
  docType: WarehouseDocType;
  lotId: number;
  lotCode: string;
  status: WarehouseDocStatus;
  adjustmentApprovalStatus?: AdjustmentDecisionStatus;
  sourceDocId: number | null;
  sourceDocCode: string | null;
  reason: string | null;
  discrepancyNote: string | null;
  counterparty: string | null;
  occurredAt: string;
  linkedTransportOrderId: number | null;
  linkedTransportOrderCode: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  approvalNote: string | null;
  createdBy: string;
  createdAt: string;
  postedAt: string | null;
  lines: WarehouseDocLine[];
  version: number;
}

export interface WarehouseLot {
  id: number;
  code: string;
  orderId: number;
  orderCode: string;
  customerId: number;
  cargoDesc: string;
  expectedInAt: string | null;
  expectedOutAt: string | null;
  status: WarehouseLotStatus;
  firstInAt: string | null;
  completedAt: string | null;
  completedBy: string | null;
  lines: LotLine[];
  createdAt: string;
  version: number;
}

// ---------- Theo dõi Thanh toán & Công nợ (PAY-01..04) ----------
export type PaymentMethod = 'CASH' | 'BANK_TRANSFER';
export type PaymentRecordStatus = 'POSTED' | 'REVERSED';
export type ReceivableStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'NOT_APPLICABLE';

export interface PaymentRecord {
  id: number;
  code: string;
  orderId: number;
  orderCode: string;
  amount: number; // VND integer (dương với phiếu thu gốc, âm đối ứng hoặc đánh dấu đảo toàn phần)
  isReversalEntry: boolean; // true nếu là bút toán đảo đối ứng
  occurredAt: string;
  method: PaymentMethod;
  reference: string | null; // Bắt buộc nếu BANK_TRANSFER
  note: string | null;
  status: PaymentRecordStatus;
  reversalOfId: number | null;
  reversedById: number | null;
  reason: string | null;
  createdBy: string;
  createdAt: string;
}

export interface OrderReceivableSummary {
  order: ServiceOrder;
  customer: Customer;
  quotedAmount: number;
  approvedSurchargesTotal: number;
  pendingSurchargesTotal: number;
  rejectedSurchargesTotal: number;
  totalReceivable: number; // 0 nếu CANCELLED, ngược lại = quotedAmount + approvedSurchargesTotal
  netPaid: number; // Tổng POSTED không bị REVERSED
  remainingAmount: number; // Math.max(0, totalReceivable - netPaid)
  paymentStatus: ReceivableStatus;
  isOverdue: boolean; // today > dueDate && remainingAmount > 0 && order.status !== 'CANCELLED'
  daysOverdue: number;
}

// ---------- Audit Log (ADM-04 — Append-only Read-only) ----------
export interface AuditLogEntry {
  id: number;
  entityType:
    | 'USER'
    | 'CUSTOMER'
    | 'SERVICE_REQUEST'
    | 'QUOTE'
    | 'SERVICE_ORDER'
    | 'SURCHARGE'
    | 'VEHICLE'
    | 'DRIVER'
    | 'TRANSPORT_TRIP'
    | 'RENTAL_RECORD'
    | 'WAREHOUSE_LOT'
    | 'WAREHOUSE_DOC'
    | 'PAYMENT'
    | 'CMS_CONTENT'
    | 'CATALOG';
  entityId: string;
  action: string;
  actorName: string;
  actorRoles: RoleCode[];
  beforeSnapshot: Record<string, unknown> | null;
  afterSnapshot: Record<string, unknown> | null;
  reason: string | null;
  createdAt: string;
}

// ---------- Lỗi chuẩn hóa từ Mock API ----------
export interface ApiFieldErrors {
  [field: string]: string;
}

export class DomainError extends Error {
  code: string;
  fieldErrors?: ApiFieldErrors;
  conflicts?: Array<{ code: string; startAt: string; endAt: string; detail: string }>;
  duplicateCustomers?: Customer[];

  constructor(
    message: string,
    code = 'VALIDATION_ERROR',
    options?: {
      fieldErrors?: ApiFieldErrors;
      conflicts?: Array<{ code: string; startAt: string; endAt: string; detail: string }>;
      duplicateCustomers?: Customer[];
    }
  ) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.fieldErrors = options?.fieldErrors;
    this.conflicts = options?.conflicts;
    this.duplicateCustomers = options?.duplicateCustomers;
  }
}
