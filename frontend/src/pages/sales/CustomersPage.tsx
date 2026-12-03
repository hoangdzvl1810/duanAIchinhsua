// ============================================================================
// SAL-01: QUẢN LÝ KHÁCH HÀNG (CRM)
// - Danh sách / Chi tiết hồ sơ, trạng thái ACTIVE / INACTIVE
// - Cảnh báo khi trùng SĐT hoặc Email: cho phép (1) Chọn hồ sơ có sẵn, hoặc
//   (2) Tạo hồ sơ riêng kèm bắt buộc nhập lý do trùng lặp.
// ============================================================================

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Copy,
  Eye,
  Plus,
  Power,
  Search,
  User,
} from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type { ActiveStatus, Customer, CustomerType } from '../../types/domain';
import { StatusBadge, ServiceTypeBadge } from '../../components/ui/StatusBadge';
import { AlertChip } from '../../components/ui/AlertChip';
import { Modal } from '../../components/ui/Modal';
import { PaginationBar, usePagination } from '../../components/ui/PaginationBar';
import { formatDateVN, formatVnd, normalizePhone } from '../../utils/format';
import { hasPermission } from '../../utils/rbac';

export const CustomersPage: React.FC = () => {
  const { db, setDb, activeRoles, pushToast, appendAudit } = useAppStore();
  const canWrite = hasPermission(activeRoles, 'customer.write');

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ActiveStatus>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | CustomerType>('ALL');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // Form tạo khách hàng
  const [type, setType] = useState<CustomerType>('BUSINESS');
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [address, setAddress] = useState('');
  const [duplicateReason, setDuplicateReason] = useState('');
  const [duplicateMatches, setDuplicateMatches] = useState<Customer[]>([]);
  const [formError, setFormError] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return db.customers.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (typeFilter !== 'ALL' && c.type !== typeFilter) return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.contactName.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        (c.email ?? '').toLowerCase().includes(q)
      );
    });
  }, [db.customers, query, statusFilter, typeFilter]);

  const pagination = usePagination(filtered, 6);

  const openCreateModal = () => {
    setType('BUSINESS');
    setName('');
    setContactName('');
    setPhone('');
    setEmail('');
    setTaxCode('');
    setAddress('');
    setDuplicateReason('');
    setDuplicateMatches([]);
    setFormError('');
    setCreateOpen(true);
  };

  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    if (name.trim().length < 2 || contactName.trim().length < 2) {
      setFormError('Vui lòng nhập đầy đủ Tên khách hàng và Người liên hệ.');
      return;
    }
    const cleanPhone = normalizePhone(phone);
    if (!/^0\d{9,10}$/.test(cleanPhone)) {
      setFormError('Số điện thoại cần gồm 10–11 chữ số hợp lệ.');
      return;
    }

    // Kiểm tra trùng số điện thoại hoặc email
    const normEmail = email.trim().toLowerCase();
    const matches = db.customers.filter(
      (c) =>
        normalizePhone(c.phone) === cleanPhone ||
        (normEmail && c.email && c.email.toLowerCase() === normEmail)
    );

    if (matches.length > 0 && duplicateReason.trim().length < 10) {
      setDuplicateMatches(matches);
      setFormError(
        'Phát hiện trùng SĐT/Email với hồ sơ có sẵn! Hãy chọn hồ sơ có sẵn bên dưới hoặc nhập lý do tạo riêng (>= 10 ký tự).'
      );
      return;
    }

    const nextId = db.customers.length + 1;
    const code = `CUS-2026-${String(nextId).padStart(3, '0')}`;
    const nowIso = new Date().toISOString();
    const newCust: Customer = {
      id: nextId,
      code,
      type,
      name: name.trim(),
      contactName: contactName.trim(),
      phone: cleanPhone,
      email: email.trim() || null,
      taxCode: taxCode.trim() || null,
      address: address.trim() || null,
      status: 'ACTIVE',
      duplicateReason: matches.length > 0 ? duplicateReason.trim() : null,
      createdAt: nowIso,
      updatedAt: nowIso,
      version: 1,
    };

    setDb((prev) => ({ ...prev, customers: [newCust, ...prev.customers] }));
    appendAudit({
      entityType: 'CUSTOMER',
      entityId: code,
      action: matches.length > 0 ? 'CUSTOMER_CREATED_DUPLICATE_ACK' : 'CUSTOMER_CREATED',
      beforeSnapshot: null,
      afterSnapshot: { code, name: newCust.name, phone: newCust.phone },
      reason: matches.length > 0 ? duplicateReason.trim() : null,
    });
    pushToast({
      type: 'success',
      title: `Đã tạo hồ sơ khách hàng ${code}`,
      message: newCust.name,
    });
    setCreateOpen(false);
    setSelectedCustomer(newCust);
  };

  const toggleStatus = (cust: Customer) => {
    if (!canWrite) return;
    const nextStatus: ActiveStatus = cust.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setDb((prev) => ({
      ...prev,
      customers: prev.customers.map((c) =>
        c.id === cust.id
          ? { ...c, status: nextStatus, updatedAt: new Date().toISOString(), version: c.version + 1 }
          : c
      ),
    }));
    appendAudit({
      entityType: 'CUSTOMER',
      entityId: cust.code,
      action: `CUSTOMER_STATUS_${nextStatus}`,
      beforeSnapshot: { status: cust.status },
      afterSnapshot: { status: nextStatus },
      reason: `Chuyển trạng thái hồ sơ khách hàng sang ${nextStatus}`,
    });
    pushToast({
      type: 'info',
      title: `Đã chuyển ${cust.code} sang ${nextStatus}`,
      message:
        nextStatus === 'INACTIVE'
          ? 'Hồ sơ ngừng dùng không thể gắn cho đơn/yêu cầu mới.'
          : 'Hồ sơ đã kích hoạt trở lại.',
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Quản lý Hồ sơ Khách hàng (SAL-01)</h1>
          <p className="text-xs text-slate-600">
            Kiểm soát trùng lặp SĐT/Email, theo dõi lịch sử giao dịch và trạng thái hoạt động.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={openCreateModal}
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            <span>Thêm khách hàng mới</span>
          </button>
        )}
      </div>

      {/* Bộ lọc */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo mã KH, tên công ty, người liên hệ, SĐT (VD: 0912345678 để xem hồ sơ trùng)..."
            className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'ALL' | CustomerType)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
        >
          <option value="ALL">Mọi phân loại</option>
          <option value="BUSINESS">Doanh nghiệp</option>
          <option value="INDIVIDUAL">Cá nhân</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ActiveStatus)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
        >
          <option value="ALL">Mọi trạng thái</option>
          <option value="ACTIVE">Đang hoạt động</option>
          <option value="INACTIVE">Ngừng sử dụng</option>
        </select>
      </div>

      {/* Bảng khách hàng */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Mã KH</th>
                <th className="px-3.5 py-2.5 font-semibold">Tên khách hàng / Phân loại</th>
                <th className="px-3.5 py-2.5 font-semibold">Người liên hệ & SĐT</th>
                <th className="px-3.5 py-2.5 font-semibold">Email / Địa chỉ</th>
                <th className="px-3.5 py-2.5 font-semibold">Trạng thái & Cảnh báo</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagination.pagedItems.map((c) => {
                const orderCount = db.serviceOrders.filter((o) => o.customerId === c.id).length;
                return (
                  <tr key={c.id} className="h-[56px] hover:bg-slate-50/80">
                    <td className="px-3.5 py-2 font-mono-num font-bold text-slate-900 whitespace-nowrap align-middle">
                      {c.code}
                    </td>
                    <td className="px-3.5 py-2 max-w-[260px] align-middle">
                      <div className="flex items-center gap-1.5 leading-tight">
                        {c.type === 'BUSINESS' ? (
                          <Building2 className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                        ) : (
                          <User className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                        )}
                        <span className="font-semibold text-slate-900 truncate">{c.name}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-tight mt-0.5 truncate">
                        {c.type === 'BUSINESS' ? `Doanh nghiệp ${c.taxCode ? `• MST: ${c.taxCode}` : ''}` : 'Cá nhân'} • {orderCount} đơn dịch vụ
                      </p>
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      <p className="font-medium text-slate-900 leading-tight">{c.contactName}</p>
                      <p className="font-mono-num text-slate-600 leading-tight mt-0.5">{c.phone}</p>
                    </td>
                    <td className="px-3.5 py-2 max-w-[240px] align-middle">
                      <p className="text-slate-700 truncate leading-tight">{c.email ?? '—'}</p>
                      <p className="text-[11px] text-slate-500 truncate leading-tight mt-0.5">{c.address ?? '—'}</p>
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={c.status} />
                        {c.duplicateReason && (
                          <AlertChip
                            icon={Copy}
                            label="Trùng SĐT"
                            tone="warning"
                            tooltip={`Hồ sơ tách riêng có giải trình trùng SĐT: ${c.duplicateReason}`}
                          />
                        )}
                      </div>
                    </td>
                    <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedCustomer(c)}
                          className="cursor-pointer inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="h-3 w-3" />
                          Chi tiết
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => toggleStatus(c)}
                            className="cursor-pointer inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                            title="Đổi trạng thái hoạt động/ngừng dùng"
                          >
                            <Power className="h-3 w-3" />
                            {c.status === 'ACTIVE' ? 'Ngừng dùng' : 'Kích hoạt'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <PaginationBar
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          totalItems={pagination.totalItems}
          startIndex={pagination.startIndex}
          endIndex={pagination.endIndex}
          onPageChange={pagination.setPage}
          unitLabel="khách hàng"
        />
      </div>

      {/* Modal Tạo mới Khách hàng + Xử lý Cảnh báo trùng SĐT / Email */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tạo Hồ sơ Khách hàng mới"
        subtitle="Tự động kiểm tra trùng lặp Số điện thoại & Email trên toàn hệ thống"
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700"
            >
              Hủy
            </button>
            <button
              type="submit"
              form="customer-create-form"
              className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              {duplicateMatches.length > 0 ? 'Xác nhận tạo hồ sơ riêng' : 'Lưu hồ sơ khách hàng'}
            </button>
          </>
        }
      >
        <form id="customer-create-form" onSubmit={handleSaveCustomer} className="space-y-4">
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600 flex items-center justify-between">
            <span>Mẹo kiểm thử cảnh báo trùng lặp:</span>
            <button
              type="button"
              onClick={() => {
                setName('Chi nhánh Minh Phát Long An');
                setContactName('Trần Thị Thanh Bình');
                setPhone('0912345678');
                setEmail('binh@minhphat.vn');
              }}
              className="cursor-pointer font-semibold text-blue-600 hover:underline"
            >
              Điền thử SĐT trùng (0912345678)
            </button>
          </div>

          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 font-medium">
              {formError}
            </div>
          )}

          {/* HỘP CẢNH BÁO TRÙNG LẶP CHO PHÉP CHỌN HỒ SƠ CÓ SẴN HOẶC NHẬP LÝ DO TẠO RIÊNG */}
          {duplicateMatches.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3 text-xs">
              <div className="flex items-start gap-2 text-amber-950">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <div>
                  <p className="font-bold">
                    Cảnh báo trùng thông tin liên hệ ({duplicateMatches.length} hồ sơ đang có):
                  </p>
                  <p className="mt-0.5 text-amber-900">
                    Bạn có thể bấm <strong>"Chọn dùng hồ sơ này"</strong> để tránh tạo rác dữ liệu, hoặc nhập lý do hợp lệ bên dưới nếu cần mở mã khách hàng hạch toán độc lập.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                {duplicateMatches.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        <span className="font-mono-num text-blue-700">{m.code}</span> — {m.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Liên hệ: {m.contactName} • SĐT: {m.phone} • Email: {m.email ?? '—'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCreateOpen(false);
                        setSelectedCustomer(m);
                        pushToast({
                          type: 'info',
                          title: `Đã chọn hồ sơ có sẵn ${m.code}`,
                          message: m.name,
                        });
                      }}
                      className="cursor-pointer shrink-0 rounded-md bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700"
                    >
                      Chọn dùng hồ sơ này
                    </button>
                  </div>
                ))}
              </div>

              <div>
                <label className="block font-semibold text-amber-950">
                  Lý do vẫn tạo hồ sơ riêng (Bắt buộc nếu không dùng hồ sơ sẵn có) *
                </label>
                <input
                  type="text"
                  value={duplicateReason}
                  onChange={(e) => setDuplicateReason(e.target.value)}
                  placeholder="VD: Chi nhánh pháp nhân độc lập xuất hóa đơn MST riêng nhưng dùng chung đầu mối mua hàng..."
                  className="mt-1 w-full rounded-lg border border-amber-400 bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-800">Phân loại khách hàng</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as CustomerType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="BUSINESS">Doanh nghiệp (BUSINESS)</option>
                <option value="INDIVIDUAL">Cá nhân (INDIVIDUAL)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800">Mã số thuế (Nếu có)</label>
              <input
                type="text"
                value={taxCode}
                onChange={(e) => setTaxCode(e.target.value)}
                placeholder="031xxxxxxx"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-800">
                Tên Doanh nghiệp / Họ tên khách hàng *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800">Người liên hệ *</label>
              <input
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800">Số điện thoại *</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setDuplicateMatches([]);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setDuplicateMatches([]);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800">Địa chỉ giao dịch</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
        </form>
      </Modal>

      {/* Modal Chi tiết Khách hàng */}
      <Modal
        open={Boolean(selectedCustomer)}
        onClose={() => setSelectedCustomer(null)}
        title={`Chi tiết Hồ sơ Khách hàng — ${selectedCustomer?.code}`}
        subtitle={selectedCustomer?.name}
        size="xl"
      >
        {selectedCustomer && (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div>
                <p className="text-slate-500">Trạng thái</p>
                <div className="mt-1">
                  <StatusBadge status={selectedCustomer.status} />
                </div>
              </div>
              <div>
                <p className="text-slate-500">Người liên hệ</p>
                <p className="mt-1 font-semibold text-slate-900">{selectedCustomer.contactName}</p>
              </div>
              <div>
                <p className="text-slate-500">Điện thoại</p>
                <p className="mt-1 font-mono-num font-semibold text-slate-900">
                  {selectedCustomer.phone}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Email</p>
                <p className="mt-1 font-medium text-slate-900">{selectedCustomer.email ?? '—'}</p>
              </div>
            </div>

            {selectedCustomer.duplicateReason && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                <strong>Giải trình tạo hồ sơ trùng liên hệ:</strong> {selectedCustomer.duplicateReason}
              </div>
            )}

            <div>
              <h4 className="font-bold text-slate-900 mb-2">
                Lịch sử Đơn dịch vụ của khách hàng
              </h4>
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Mã đơn</th>
                      <th className="px-3 py-2">Dịch vụ</th>
                      <th className="px-3 py-2">Trạng thái</th>
                      <th className="px-3 py-2 text-right">Giá trị chốt</th>
                      <th className="px-3 py-2">Hạn thanh toán</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {db.serviceOrders
                      .filter((o) => o.customerId === selectedCustomer.id)
                      .map((o) => (
                        <tr key={o.id}>
                          <td className="px-3 py-2 font-mono-num font-semibold">{o.code}</td>
                          <td className="px-3 py-2">
                            <ServiceTypeBadge serviceType={o.serviceType} />
                          </td>
                          <td className="px-3 py-2">
                            <StatusBadge status={o.status} />
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num font-semibold">
                            {formatVnd(o.quotedAmount)}
                          </td>
                          <td className="px-3 py-2 font-mono-num">{formatDateVN(o.dueDate)}</td>
                        </tr>
                      ))}
                    {db.serviceOrders.filter((o) => o.customerId === selectedCustomer.id).length ===
                      0 && (
                      <tr>
                        <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                          Chưa phát sinh đơn dịch vụ nào.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
