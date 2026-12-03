// ============================================================================
// PUB-02: FORM GỬI YÊU CẦU DỊCH VỤ CÔNG KHAI
// - Validation chi tiết từng trường theo từng loại dịch vụ (TRANSPORT / RENTAL / WAREHOUSE)
// - Checkbox bắt buộc xác nhận chính sách bảo vệ dữ liệu
// - Khóa chống bấm đúp (Idempotency submitKey + isSubmitting)
// - Chuyển tới PUB-03 qua bộ nhớ ứng dụng, TUYỆT ĐỐI KHÔNG đưa token lên URL
// ============================================================================

import React, { useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Boxes,
  Check,
  Info,
  KeyRound,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  Truck,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type {
  ServiceRequestPayload,
  ServiceType,
  WarehouseRequestItem,
} from '../../types/domain';
import { fromDatetimeLocalVN, getTodayDateVN, toDatetimeLocalVN } from '../../utils/format';
import { simulateLatency } from '../../mocks/mockApi';

export const RequestFormPage: React.FC = () => {
  const { db, setDb, setLastSubmissionReceipt, pushToast } = useAppStore();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialSvc = (searchParams.get('dich_vu') as ServiceType) || 'TRANSPORT';
  const [serviceType, setServiceType] = useState<ServiceType>(
    ['TRANSPORT', 'RENTAL', 'WAREHOUSE'].includes(initialSvc) ? initialSvc : 'TRANSPORT'
  );

  // Thông tin khách hàng chung
  const [customerName, setCustomerName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [consent, setConsent] = useState(false);

  // Trường riêng Vận tải
  const [pickupAddress, setPickupAddress] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [cargoDesc, setCargoDesc] = useState('');
  const [weightKg, setWeightKg] = useState('1500');
  const [pickupAtLocal, setPickupAtLocal] = useState(() =>
    toDatetimeLocalVN(new Date(Date.now() + 24 * 3600 * 1000).toISOString())
  );
  const [volumeNote, setVolumeNote] = useState('');

  // Trường riêng Thuê xe
  const activeVehicleTypes = db.vehicleTypes.filter((v) => v.status === 'ACTIVE');
  const [rentalVehicleType, setRentalVehicleType] = useState(
    activeVehicleTypes[0]?.name ?? 'Xe tải nhẹ 1 tấn'
  );
  const [rentalCapacityKg, setRentalCapacityKg] = useState(
    String(activeVehicleTypes[0]?.defaultCapacityKg ?? 1000)
  );
  const [rentalStartLocal, setRentalStartLocal] = useState(() =>
    toDatetimeLocalVN(new Date(Date.now() + 24 * 3600 * 1000).toISOString())
  );
  const [rentalEndLocal, setRentalEndLocal] = useState(() =>
    toDatetimeLocalVN(new Date(Date.now() + 72 * 3600 * 1000).toISOString())
  );
  const [rentalPurpose, setRentalPurpose] = useState('');

  // Trường riêng Kho trung chuyển
  const activeUnits = db.cargoUnits.filter((u) => u.status === 'ACTIVE');
  const [whCargoDesc, setWhCargoDesc] = useState('');
  const [expectedInAt, setExpectedInAt] = useState(() => getTodayDateVN());
  const [expectedOutAt, setExpectedOutAt] = useState('');
  const [whItems, setWhItems] = useState<WarehouseRequestItem[]>([
    {
      itemName: '',
      unitCode: activeUnits[0]?.code ?? 'KIEN',
      unitName: activeUnits[0]?.name ?? 'Kiện',
      qty: 20,
    },
  ]);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitKeyRef = useRef<string>(`SUB-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  const addWhLine = () => {
    setWhItems((prev) => [
      ...prev,
      {
        itemName: '',
        unitCode: activeUnits[0]?.code ?? 'KIEN',
        unitName: activeUnits[0]?.name ?? 'Kiện',
        qty: 10,
      },
    ]);
  };

  const removeWhLine = (idx: number) => {
    if (whItems.length <= 1) return;
    setWhItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const validateForm = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    if (customerName.trim().length < 2) {
      errs.customerName = 'Vui lòng nhập tên doanh nghiệp hoặc cá nhân đặt dịch vụ.';
    }
    if (contactName.trim().length < 2) {
      errs.contactName = 'Vui lòng nhập họ tên người liên hệ trực tiếp.';
    }
    const cleanPhone = phone.replace(/\s+/g, '');
    if (!/^0\d{9,10}$/.test(cleanPhone)) {
      errs.phone = 'Số điện thoại không hợp lệ (cần 10–11 chữ số bắt đầu bằng 0).';
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'Địa chỉ email không đúng định dạng.';
    }

    if (serviceType === 'TRANSPORT') {
      if (pickupAddress.trim().length < 5) errs.pickupAddress = 'Vui lòng nhập địa chỉ lấy hàng cụ thể.';
      if (deliveryAddress.trim().length < 5) errs.deliveryAddress = 'Vui lòng nhập địa chỉ giao hàng cụ thể.';
      if (cargoDesc.trim().length < 3) errs.cargoDesc = 'Vui lòng mô tả loại hàng hóa vận chuyển.';
      const w = Number(weightKg);
      if (!Number.isFinite(w) || w <= 0 || w > 30000) {
        errs.weightKg = 'Khối lượng hàng cần lớn hơn 0 kg và không vượt quá 30.000 kg.';
      }
      if (!pickupAtLocal) errs.pickupAtLocal = 'Vui lòng chọn thời gian lấy hàng dự kiến.';
    } else if (serviceType === 'RENTAL') {
      if (!rentalVehicleType) errs.rentalVehicleType = 'Vui lòng chọn loại xe cần thuê.';
      const cap = Number(rentalCapacityKg);
      if (!Number.isFinite(cap) || cap <= 0) errs.rentalCapacityKg = 'Tải trọng yêu cầu phải > 0 kg.';
      if (!rentalStartLocal) errs.rentalStartLocal = 'Chọn thời điểm nhận xe.';
      if (!rentalEndLocal) errs.rentalEndLocal = 'Chọn thời điểm trả xe.';
      if (
        rentalStartLocal &&
        rentalEndLocal &&
        new Date(rentalEndLocal).getTime() <= new Date(rentalStartLocal).getTime()
      ) {
        errs.rentalEndLocal = 'Thời điểm trả xe phải sau thời điểm nhận xe.';
      }
      if (rentalPurpose.trim().length < 4) {
        errs.rentalPurpose = 'Vui lòng nêu rõ mục đích/khu vực khai thác xe tự lái.';
      }
    } else if (serviceType === 'WAREHOUSE') {
      if (whCargoDesc.trim().length < 3) {
        errs.whCargoDesc = 'Vui lòng nhập mô tả chung về lô hàng lưu kho.';
      }
      if (!expectedInAt) errs.expectedInAt = 'Vui lòng chọn ngày dự kiến nhập kho.';
      if (expectedOutAt && expectedInAt && expectedOutAt < expectedInAt) {
        errs.expectedOutAt = 'Ngày dự kiến xuất không được nhỏ hơn ngày dự kiến nhập.';
      }
      whItems.forEach((item, idx) => {
        if (item.itemName.trim().length < 2) {
          errs[`whItem_${idx}`] = `Dòng #${idx + 1}: Nhập tên mặt hàng.`;
        }
        if (!Number.isInteger(Number(item.qty)) || Number(item.qty) <= 0) {
          errs[`whQty_${idx}`] = `Dòng #${idx + 1}: Số lượng phải là số nguyên dương.`;
        }
      });
    }

    if (!consent) {
      errs.consent = 'Quý khách cần tích xác nhận đồng ý chính sách xử lý dữ liệu để gửi yêu cầu.';
    }
    return errs;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return; // Chống bấm đúp

    const errs = validateForm();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) {
      pushToast({
        type: 'error',
        title: 'Thông tin biểu mẫu chưa hợp lệ',
        message: 'Vui lòng kiểm tra các trường được đánh dấu màu đỏ.',
      });
      return;
    }

    setIsSubmitting(true);
    await simulateLatency(380);

    const submitKey = submitKeyRef.current;
    const existingByKey = db.processedSubmitKeys[submitKey];
    if (existingByKey) {
      setIsSubmitting(false);
      navigate('/yeu-cau/xac-nhan');
      return;
    }

    let payload: ServiceRequestPayload;
    if (serviceType === 'TRANSPORT') {
      payload = {
        pickupAddress: pickupAddress.trim(),
        deliveryAddress: deliveryAddress.trim(),
        cargoDesc: cargoDesc.trim(),
        weightKg: Math.round(Number(weightKg)),
        pickupAt: fromDatetimeLocalVN(pickupAtLocal),
        volumeNote: volumeNote.trim() || undefined,
      };
    } else if (serviceType === 'RENTAL') {
      payload = {
        vehicleType: rentalVehicleType,
        capacityKg: Math.round(Number(rentalCapacityKg)),
        startAt: fromDatetimeLocalVN(rentalStartLocal),
        endAt: fromDatetimeLocalVN(rentalEndLocal),
        purpose: rentalPurpose.trim(),
      };
    } else {
      payload = {
        cargoDesc: whCargoDesc.trim(),
        items: whItems.map((it) => ({
          itemName: it.itemName.trim(),
          unitCode: it.unitCode,
          unitName: it.unitName,
          qty: Math.round(Number(it.qty)),
        })),
        expectedInAt,
        expectedOutAt: expectedOutAt || undefined,
      };
    }

    const nextId = db.serviceRequests.length + 1;
    const reqCode = `REQ-2026-${String(nextId).padStart(3, '0')}`;
    const randPart = Math.random().toString(36).substring(2, 6).toUpperCase();
    const numPart = Math.floor(1000 + Math.random() * 9000);
    const plainToken = `VLX-${numPart}-${randPart}`;
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + 30 * 86400000).toISOString();

    setDb((prev) => ({
      ...prev,
      processedSubmitKeys: {
        ...prev.processedSubmitKeys,
        [submitKey]: { code: reqCode, token: plainToken },
      },
      serviceRequests: [
        {
          id: nextId,
          code: reqCode,
          serviceType,
          source: 'WEBSITE',
          customerName: customerName.trim(),
          contactName: contactName.trim(),
          phone: phone.replace(/\s+/g, ''),
          email: email.trim() || null,
          note: note.trim() || null,
          payload,
          customerId: null,
          assignedToId: null,
          status: 'NEW',
          closedReason: null,
          lookupTokenHash: plainToken,
          demoPlainTokenHint: plainToken,
          tokenIssuedAt: nowIso,
          tokenRevokedAt: null,
          tokenExpiresAt: expiresIso,
          createdAt: nowIso,
          updatedAt: nowIso,
          version: 1,
          events: [
            {
              id: Date.now(),
              requestId: nextId,
              kind: 'SYSTEM',
              note: 'Tiếp nhận yêu cầu mới từ cổng Website công khai (PUB-02)',
              occurredAt: nowIso,
              actorName: 'Cổng Website',
              createdAt: nowIso,
            },
          ],
        },
        ...prev.serviceRequests,
      ],
    }));

    // Lưu biên nhận vào bộ nhớ Context (KHÔNG truyền token qua query/URL!)
    setLastSubmissionReceipt({
      requestCode: reqCode,
      lookupToken: plainToken,
      serviceType,
      customerName: customerName.trim(),
      submittedAt: nowIso,
    });

    setIsSubmitting(false);
    navigate('/yeu-cau/xac-nhan');
  };

  return (
    <div>
      {/* Sub-Hero có ảnh nền sống động */}
      <section className="relative overflow-hidden bg-[#091e3a] py-12 sm:py-16 text-white">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: "url('/assets/img/hero-logistics.jpg')" }}
          aria-hidden="true"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(110deg, rgba(9, 30, 58, 0.92) 0%, rgba(0, 51, 102, 0.78) 100%)',
          }}
          aria-hidden="true"
        />
        <div className="relative z-10 mx-auto max-w-4xl px-4 sm:px-6 space-y-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/12 px-3.5 py-1 text-xs font-semibold text-amber-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            PUB-02 · Tiếp nhận yêu cầu trực tuyến 24/7
          </span>
          <h1 className="text-2xl sm:text-4xl font-extrabold text-white">
            Gửi Yêu cầu Dịch vụ &amp; Nhận Báo giá
          </h1>
          <p className="text-sm sm:text-base text-blue-100/95 leading-relaxed">
            Điền thông tin chi tiết theo nhu cầu thực tế. Sau khi gửi, hệ thống sẽ cấp ngay <strong>Mã yêu cầu</strong> và <strong>Token tra cứu bí mật</strong>.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-8 sm:py-12 space-y-6">
      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        {/* BƯỚC 1: CHỌN LOẠI DỊCH VỤ CÓ HÌNH ẢNH */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xs space-y-4">
          <h2 className="text-base font-bold text-[#091e3a]">
            1. Chọn loại dịch vụ cần yêu cầu <span className="text-rose-600">*</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {(
              [
                {
                  code: 'TRANSPORT',
                  label: 'Vận tải hàng hóa',
                  sub: 'Điểm lấy → Điểm giao, tính theo tải trọng',
                  img: '/assets/img/svc-transport.jpg',
                  icon: Truck,
                },
                {
                  code: 'RENTAL',
                  label: 'Thuê xe không tài xế',
                  sub: 'Tự lái theo ngày, bàn giao Odo & nhiên liệu',
                  img: '/assets/img/svc-rental.jpg',
                  icon: KeyRound,
                },
                {
                  code: 'WAREHOUSE',
                  label: 'Kho bãi trung chuyển',
                  sub: 'Lưu kho theo lô & đơn vị đếm riêng biệt',
                  img: '/assets/img/svc-warehouse.jpg',
                  icon: Boxes,
                },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = serviceType === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => {
                    setServiceType(opt.code);
                    setFieldErrors({});
                  }}
                  className={`group cursor-pointer flex flex-col overflow-hidden rounded-2xl border text-left transition-all ${
                    active
                      ? 'border-[#ff8800] bg-orange-50/40 ring-2 ring-orange-500/20 shadow-md'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm'
                  }`}
                >
                  <div className="relative h-28 w-full overflow-hidden bg-[#091e3a]">
                    <img
                      src={opt.img}
                      alt={opt.label}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#091e3a]/75 to-transparent" />
                    <div className="absolute top-2.5 left-2.5 flex h-7 w-7 items-center justify-center rounded-lg bg-white/90 text-[#003366]">
                      <Icon className="h-4 w-4" />
                    </div>
                    {active && (
                      <div className="absolute top-2.5 right-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#ff8800] text-white shadow">
                        <Check className="h-3.5 w-3.5" />
                      </div>
                    )}
                  </div>
                  <div className="p-3.5">
                    <p className="text-sm font-bold text-[#091e3a]">{opt.label}</p>
                    <p className="mt-0.5 text-xs text-slate-500 leading-snug">{opt.sub}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* BƯỚC 2: THÔNG TIN KHÁCH HÀNG */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900">2. Thông tin đơn vị / người liên hệ</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="rf-cust" className="block text-xs font-semibold text-slate-800">
                Tên Doanh nghiệp / Khách hàng <span className="text-rose-600">*</span>
              </label>
              <input
                id="rf-cust"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="VD: Công ty TNHH Thương mại ABC"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
              {fieldErrors.customerName && (
                <p className="mt-1 text-xs text-rose-600">{fieldErrors.customerName}</p>
              )}
            </div>

            <div>
              <label htmlFor="rf-contact" className="block text-xs font-semibold text-slate-800">
                Người liên hệ trực tiếp <span className="text-rose-600">*</span>
              </label>
              <input
                id="rf-contact"
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="VD: Nguyễn Văn Minh"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
              {fieldErrors.contactName && (
                <p className="mt-1 text-xs text-rose-600">{fieldErrors.contactName}</p>
              )}
            </div>

            <div>
              <label htmlFor="rf-phone" className="block text-xs font-semibold text-slate-800">
                Số điện thoại di động <span className="text-rose-600">*</span>
              </label>
              <input
                id="rf-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0901234567"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num focus:border-blue-600 focus:outline-none"
              />
              {fieldErrors.phone && (
                <p className="mt-1 text-xs text-rose-600">{fieldErrors.phone}</p>
              )}
            </div>

            <div>
              <label htmlFor="rf-email" className="block text-xs font-semibold text-slate-800">
                Email nhận báo giá PDF
              </label>
              <input
                id="rf-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="minh.nguyen@congty.vn"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
              {fieldErrors.email && (
                <p className="mt-1 text-xs text-rose-600">{fieldErrors.email}</p>
              )}
            </div>
          </div>
        </div>

        {/* BƯỚC 3: THÔNG SỐ NGHIỆP VỤ THEO DỊCH VỤ */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900">
            3. Chi tiết yêu cầu —{' '}
            {serviceType === 'TRANSPORT'
              ? 'Vận tải hàng hóa'
              : serviceType === 'RENTAL'
              ? 'Thuê xe không tài xế'
              : 'Kho bãi trung chuyển'}
          </h2>

          {serviceType === 'TRANSPORT' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="tr-pickup" className="block text-xs font-semibold text-slate-800">
                    Địa chỉ lấy hàng <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="tr-pickup"
                    type="text"
                    value={pickupAddress}
                    onChange={(e) => setPickupAddress(e.target.value)}
                    placeholder="Số nhà, đường, KCN, Quận/Huyện, Tỉnh/TP"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                  />
                  {fieldErrors.pickupAddress && (
                    <p className="mt-1 text-xs text-rose-600">{fieldErrors.pickupAddress}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="tr-deliver" className="block text-xs font-semibold text-slate-800">
                    Địa chỉ giao hàng <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="tr-deliver"
                    type="text"
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Kho nhận, KCN, Quận/Huyện, Tỉnh/TP"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                  />
                  {fieldErrors.deliveryAddress && (
                    <p className="mt-1 text-xs text-rose-600">{fieldErrors.deliveryAddress}</p>
                  )}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="tr-cargo" className="block text-xs font-semibold text-slate-800">
                  Mô tả hàng hóa & quy cách đóng gói <span className="text-rose-600">*</span>
                </label>
                <input
                  id="tr-cargo"
                  type="text"
                  value={cargoDesc}
                  onChange={(e) => setCargoDesc(e.target.value)}
                  placeholder="VD: 40 thùng linh kiện điện tử đóng pallet quấn màng PE"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
                {fieldErrors.cargoDesc && (
                  <p className="mt-1 text-xs text-rose-600">{fieldErrors.cargoDesc}</p>
                )}
              </div>

              <div>
                <label htmlFor="tr-weight" className="block text-xs font-semibold text-slate-800">
                  Tổng khối lượng dự kiến (kg) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="tr-weight"
                  type="number"
                  min={1}
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num focus:border-blue-600 focus:outline-none"
                />
                {fieldErrors.weightKg && (
                  <p className="mt-1 text-xs text-rose-600">{fieldErrors.weightKg}</p>
                )}
              </div>

              <div>
                <label htmlFor="tr-time" className="block text-xs font-semibold text-slate-800">
                  Thời điểm lấy hàng dự kiến (Giờ VN) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="tr-time"
                  type="datetime-local"
                  value={pickupAtLocal}
                  onChange={(e) => setPickupAtLocal(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num focus:border-blue-600 focus:outline-none"
                />
                {fieldErrors.pickupAtLocal && (
                  <p className="mt-1 text-xs text-rose-600">{fieldErrors.pickupAtLocal}</p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="tr-vol" className="block text-xs font-semibold text-slate-800">
                  Ghi chú thể tích / kích thước thùng xe yêu cầu (Tùy chọn)
                </label>
                <input
                  id="tr-vol"
                  type="text"
                  value={volumeNote}
                  onChange={(e) => setVolumeNote(e.target.value)}
                  placeholder="VD: Khoảng 8 m³, cần xe có bửng nâng hạ..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          )}

          {serviceType === 'RENTAL' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="rn-type" className="block text-xs font-semibold text-slate-800">
                  Chủng loại xe cần thuê <span className="text-rose-600">*</span>
                </label>
                <select
                  id="rn-type"
                  value={rentalVehicleType}
                  onChange={(e) => {
                    const selected = activeVehicleTypes.find((v) => v.name === e.target.value);
                    setRentalVehicleType(e.target.value);
                    if (selected) setRentalCapacityKg(String(selected.defaultCapacityKg));
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  {activeVehicleTypes.map((vt) => (
                    <option key={vt.id} value={vt.name}>
                      {vt.name} ({vt.defaultCapacityKg.toLocaleString('vi-VN')} kg)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="rn-cap" className="block text-xs font-semibold text-slate-800">
                  Tải trọng tối thiểu cần đáp ứng (kg) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="rn-cap"
                  type="number"
                  min={100}
                  value={rentalCapacityKg}
                  onChange={(e) => setRentalCapacityKg(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num focus:border-blue-600 focus:outline-none"
                />
                {fieldErrors.rentalCapacityKg && (
                  <p className="mt-1 text-xs text-rose-600">{fieldErrors.rentalCapacityKg}</p>
                )}
              </div>

              <div>
                <label htmlFor="rn-start" className="block text-xs font-semibold text-slate-800">
                  Thời gian nhận bàn giao xe <span className="text-rose-600">*</span>
                </label>
                <input
                  id="rn-start"
                  type="datetime-local"
                  value={rentalStartLocal}
                  onChange={(e) => setRentalStartLocal(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num focus:border-blue-600 focus:outline-none"
                />
                {fieldErrors.rentalStartLocal && (
                  <p className="mt-1 text-xs text-rose-600">{fieldErrors.rentalStartLocal}</p>
                )}
              </div>

              <div>
                <label htmlFor="rn-end" className="block text-xs font-semibold text-slate-800">
                  Thời gian hoàn trả xe dự kiến <span className="text-rose-600">*</span>
                </label>
                <input
                  id="rn-end"
                  type="datetime-local"
                  value={rentalEndLocal}
                  onChange={(e) => setRentalEndLocal(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num focus:border-blue-600 focus:outline-none"
                />
                {fieldErrors.rentalEndLocal && (
                  <p className="mt-1 text-xs text-rose-600">{fieldErrors.rentalEndLocal}</p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="rn-purpose" className="block text-xs font-semibold text-slate-800">
                  Mục đích sử dụng & khu vực di chuyển <span className="text-rose-600">*</span>
                </label>
                <input
                  id="rn-purpose"
                  type="text"
                  value={rentalPurpose}
                  onChange={(e) => setRentalPurpose(e.target.value)}
                  placeholder="VD: Tự chở hàng nội bộ tuyến TP.HCM - Bình Dương"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
                {fieldErrors.rentalPurpose && (
                  <p className="mt-1 text-xs text-rose-600">{fieldErrors.rentalPurpose}</p>
                )}
              </div>
            </div>
          )}

          {serviceType === 'WAREHOUSE' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-3">
                  <label htmlFor="wh-desc" className="block text-xs font-semibold text-slate-800">
                    Mô tả chung lô hàng lưu kho <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="wh-desc"
                    type="text"
                    value={whCargoDesc}
                    onChange={(e) => setWhCargoDesc(e.target.value)}
                    placeholder="VD: Hàng bao bì & phụ kiện khô chờ gom container xuất khẩu"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                  />
                  {fieldErrors.whCargoDesc && (
                    <p className="mt-1 text-xs text-rose-600">{fieldErrors.whCargoDesc}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="wh-in" className="block text-xs font-semibold text-slate-800">
                    Ngày dự kiến nhập kho <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="wh-in"
                    type="date"
                    value={expectedInAt}
                    onChange={(e) => setExpectedInAt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num focus:border-blue-600 focus:outline-none"
                  />
                  {fieldErrors.expectedInAt && (
                    <p className="mt-1 text-xs text-rose-600">{fieldErrors.expectedInAt}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="wh-out" className="block text-xs font-semibold text-slate-800">
                    Ngày dự kiến xuất hết (Tùy chọn)
                  </label>
                  <input
                    id="wh-out"
                    type="date"
                    value={expectedOutAt}
                    onChange={(e) => setExpectedOutAt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num focus:border-blue-600 focus:outline-none"
                  />
                  {fieldErrors.expectedOutAt && (
                    <p className="mt-1 text-xs text-rose-600">{fieldErrors.expectedOutAt}</p>
                  )}
                </div>
              </div>

              <div className="space-y-2.5 border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-800">
                    Danh sách dòng hàng & Đơn vị đếm độc lập (BR-10)
                  </p>
                  <button
                    type="button"
                    onClick={addWhLine}
                    className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm dòng hàng
                  </button>
                </div>

                {whItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <div className="sm:col-span-6">
                      <label className="block text-[11px] font-medium text-slate-600">
                        Tên mặt hàng #{idx + 1}
                      </label>
                      <input
                        type="text"
                        value={item.itemName}
                        onChange={(e) =>
                          setWhItems((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, itemName: e.target.value } : it
                            )
                          )
                        }
                        placeholder="VD: Kiện hàng tiêu dùng mã A1"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      {fieldErrors[`whItem_${idx}`] && (
                        <p className="mt-0.5 text-[11px] text-rose-600">
                          {fieldErrors[`whItem_${idx}`]}
                        </p>
                      )}
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-medium text-slate-600">
                        Đơn vị đếm
                      </label>
                      <select
                        value={item.unitCode}
                        onChange={(e) => {
                          const found = activeUnits.find((u) => u.code === e.target.value);
                          setWhItems((prev) =>
                            prev.map((it, i) =>
                              i === idx
                                ? {
                                    ...it,
                                    unitCode: e.target.value,
                                    unitName: found?.name ?? e.target.value,
                                  }
                                : it
                            )
                          );
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        {activeUnits.map((u) => (
                          <option key={u.id} value={u.code}>
                            {u.name} ({u.code})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-600">
                        Số lượng
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={item.qty}
                        onChange={(e) =>
                          setWhItems((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, qty: Number(e.target.value) } : it
                            )
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                      />
                      {fieldErrors[`whQty_${idx}`] && (
                        <p className="mt-0.5 text-[11px] text-rose-600">
                          {fieldErrors[`whQty_${idx}`]}
                        </p>
                      )}
                    </div>
                    <div className="sm:col-span-1 flex items-end justify-end">
                      <button
                        type="button"
                        disabled={whItems.length <= 1}
                        onClick={() => removeWhLine(idx)}
                        className="cursor-pointer rounded p-1.5 text-slate-400 hover:bg-rose-100 hover:text-rose-600 disabled:opacity-30"
                        title="Xóa dòng"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <label htmlFor="rf-note" className="block text-xs font-semibold text-slate-800">
              Ghi chú bổ sung cho Chuyên viên Kinh doanh (Tùy chọn)
            </label>
            <textarea
              id="rf-note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Yêu cầu xuất hóa đơn VAT, giờ cấm tải nội đô hoặc lưu ý bảo quản đặc biệt..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        {/* BƯỚC 4: XÁC NHẬN DỮ LIỆU & GỬI */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <label className="flex cursor-pointer items-start gap-3 text-xs text-slate-700 leading-relaxed">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => {
                setConsent(e.target.checked);
                if (fieldErrors.consent) {
                  setFieldErrors((prev) => ({ ...prev, consent: '' }));
                }
              }}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>
              Tôi xác nhận các thông tin kê khai là chính xác và đồng ý với{' '}
              <strong className="text-slate-900">Chính sách bảo mật & xử lý dữ liệu khách hàng</strong>{' '}
              của ViệtLogix nhằm mục đích liên hệ tư vấn, phát hành báo giá và thực hiện dịch vụ.{' '}
              <span className="text-rose-600 font-bold">*</span>
            </span>
          </label>
          {fieldErrors.consent && (
            <p className="text-xs font-medium text-rose-600">{fieldErrors.consent}</p>
          )}

          <div className="flex items-start gap-2 rounded-lg bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-600">
            <Info className="h-4 w-4 shrink-0 text-blue-600 mt-0.5" />
            <span>
              Việc gửi biểu mẫu này giúp hệ thống <strong>tiếp nhận nhu cầu báo giá (NEW)</strong>, chưa phát sinh nghĩa vụ thanh toán cho tới khi Quý khách đồng ý chốt Bản báo giá chính thức.
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-1">
            <button
              type="submit"
              disabled={isSubmitting}
              className="cursor-pointer inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#ff8800] to-[#ff6a00] px-7 py-3.5 text-sm font-semibold text-white shadow-md shadow-orange-500/25 transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              <span>
                {isSubmitting ? 'Đang xử lý & cấp Token bảo mật...' : 'Gửi yêu cầu dịch vụ'}
              </span>
            </button>
          </div>
        </div>
      </form>
      </div>
    </div>
  );
};
