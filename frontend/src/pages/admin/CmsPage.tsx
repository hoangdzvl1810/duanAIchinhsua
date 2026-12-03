// ============================================================================
// PUB-05: MÀN HÌNH QUẢN TRỊ NỘI DUNG CÔNG KHAI (CMS — DÀNH CHO ADM)
// - Quản lý trạng thái DRAFT / PUBLISHED / HIDDEN
// - Chặn ẩn bài viết SERVICE hoặc CONTACT duy nhất đang xuất bản
// - Có chế độ Xem trước (Preview) giao diện công khai & Lịch sử cập nhật phiên bản
// ============================================================================

import React, { useState } from 'react';
import { Edit3, Eye, History, Lock, Plus, ShieldAlert } from 'lucide-react';
import { useAppStore } from '../../hooks/useAppStore';
import type { ContentPage, ContentPageType, ContentStatus, ServiceType } from '../../types/domain';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { AlertChip } from '../../components/ui/AlertChip';
import { Modal } from '../../components/ui/Modal';
import { PaginationBar, usePagination } from '../../components/ui/PaginationBar';
import { formatDateTimeVN } from '../../utils/format';
import { hasPermission } from '../../utils/rbac';

export const CmsPage: React.FC = () => {
  const { db, setDb, activeRoles, currentUser, pushToast, appendAudit } = useAppStore();
  const canManage = hasPermission(activeRoles, 'cms.manage');

  const [statusFilter, setStatusFilter] = useState<'ALL' | ContentStatus>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | ContentPageType>('ALL');
  const [editingPage, setEditingPage] = useState<ContentPage | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [previewPage, setPreviewPage] = useState<ContentPage | null>(null);
  const [historyPage, setHistoryPage] = useState<ContentPage | null>(null);

  // Form state
  const [slug, setSlug] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [pageType, setPageType] = useState<ContentPageType>('FAQ');
  const [service, setService] = useState<ServiceType | ''>('');
  const [status, setStatus] = useState<ContentStatus>('DRAFT');
  const [summaryNote, setSummaryNote] = useState('');
  const [formError, setFormError] = useState('');

  const filteredPages = db.contentPages.filter((p) => {
    if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
    if (typeFilter !== 'ALL' && p.pageType !== typeFilter) return false;
    return true;
  });
  const cmsPagination = usePagination(filteredPages, 6);

  const openEdit = (p: ContentPage) => {
    setIsCreating(false);
    setEditingPage(p);
    setSlug(p.slug);
    setTitle(p.title);
    setBody(p.body);
    setPageType(p.pageType);
    setService(p.service ?? '');
    setStatus(p.status);
    setSummaryNote('');
    setFormError('');
  };

  const openCreate = () => {
    setIsCreating(true);
    setEditingPage(null);
    setSlug('');
    setTitle('');
    setBody('');
    setPageType('FAQ');
    setService('');
    setStatus('DRAFT');
    setSummaryNote('Tạo mới bài viết CMS');
    setFormError('');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (title.trim().length < 5 || body.trim().length < 10) {
      setFormError('Tiêu đề cần tối thiểu 5 ký tự và nội dung tối thiểu 10 ký tự.');
      return;
    }

    const actor = currentUser?.displayName ?? 'Quản trị viên';
    const nowIso = new Date().toISOString();

    if (isCreating) {
      const cleanSlug =
        slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-') || `bai-viet-${Date.now()}`;
      if (db.contentPages.some((p) => p.slug === cleanSlug)) {
        setFormError('Đường dẫn (slug) này đã tồn tại.');
        return;
      }
      const newPage: ContentPage = {
        id: db.contentPages.length + 1,
        slug: cleanSlug,
        title: title.trim(),
        body: body.trim(),
        pageType,
        service: service ? (service as ServiceType) : null,
        status,
        updatedBy: actor,
        updatedAt: nowIso,
        version: 1,
        history: [
          {
            version: 1,
            title: title.trim(),
            summary: summaryNote.trim() || 'Khởi tạo nội dung mới',
            status,
            updatedBy: actor,
            updatedAt: nowIso,
          },
        ],
      };
      setDb((prev) => ({ ...prev, contentPages: [newPage, ...prev.contentPages] }));
      appendAudit({
        entityType: 'CMS_CONTENT',
        entityId: cleanSlug,
        action: 'CMS_CREATED',
        beforeSnapshot: null,
        afterSnapshot: { title: newPage.title, status: newPage.status, version: 1 },
        reason: summaryNote.trim() || 'Khởi tạo nội dung mới',
      });
      pushToast({ type: 'success', title: 'Đã tạo bài viết CMS mới', message: newPage.title });
      setIsCreating(false);
      return;
    }

    if (!editingPage) return;

    // Kiểm tra không cho phép ẩn trang CONTACT hoặc SERVICE duy nhất đang PUBLISHED
    if (editingPage.status === 'PUBLISHED' && status !== 'PUBLISHED') {
      if (editingPage.pageType === 'CONTACT') {
        const otherPublishedContact = db.contentPages.filter(
          (p) => p.id !== editingPage.id && p.pageType === 'CONTACT' && p.status === 'PUBLISHED'
        );
        if (otherPublishedContact.length === 0) {
          setFormError(
            'Không thể chuyển sang DRAFT/HIDDEN: Cổng công khai bắt buộc phải có ít nhất 1 trang Liên hệ (CONTACT) đang PUBLISHED.'
          );
          return;
        }
      }
      if (editingPage.pageType === 'SERVICE' && editingPage.service) {
        const otherSvc = db.contentPages.filter(
          (p) =>
            p.id !== editingPage.id &&
            p.service === editingPage.service &&
            p.status === 'PUBLISHED'
        );
        if (otherSvc.length === 0) {
          setFormError(
            `Không thể ẩn bài giới thiệu duy nhất đang xuất bản của dịch vụ ${editingPage.service}.`
          );
          return;
        }
      }
    }

    const nextVer = editingPage.version + 1;
    setDb((prev) => ({
      ...prev,
      contentPages: prev.contentPages.map((p) =>
        p.id === editingPage.id
          ? {
              ...p,
              title: title.trim(),
              body: body.trim(),
              status,
              updatedBy: actor,
              updatedAt: nowIso,
              version: nextVer,
              history: [
                {
                  version: nextVer,
                  title: title.trim(),
                  summary: summaryNote.trim() || `Cập nhật trạng thái ${status}`,
                  status,
                  updatedBy: actor,
                  updatedAt: nowIso,
                },
                ...p.history,
              ],
            }
          : p
      ),
    }));

    appendAudit({
      entityType: 'CMS_CONTENT',
      entityId: editingPage.slug,
      action: 'CMS_UPDATED',
      beforeSnapshot: { title: editingPage.title, status: editingPage.status, version: editingPage.version },
      afterSnapshot: { title: title.trim(), status, version: nextVer },
      reason: summaryNote.trim() || null,
    });

    pushToast({
      type: 'success',
      title: `Đã lưu phiên bản v${nextVer}`,
      message: `Trạng thái hiện tại: ${status}`,
    });
    setEditingPage(null);
  };

  if (!canManage) {
    return (
      <div className="rounded-xl border border-rose-200 bg-white p-6 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-rose-600" />
        <p className="mt-2 text-sm font-bold text-slate-900">
          Chức năng Quản trị CMS (PUB-05) chỉ dành cho vai trò Quản trị hệ thống (ADM)
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Quản trị Nội dung Website Công khai (PUB-05 • CMS)
          </h1>
          <p className="text-xs text-slate-600">
            Chỉ những nội dung ở trạng thái <strong>PUBLISHED</strong> mới hiển thị trên cổng khách hàng; <strong>DRAFT</strong> và <strong>HIDDEN</strong> được ẩn hoàn toàn.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          <span>Soạn nội dung mới</span>
        </button>
      </div>

      {/* Bộ lọc */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ContentStatus)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
        >
          <option value="ALL">Mọi trạng thái ({db.contentPages.length})</option>
          <option value="PUBLISHED">Đang xuất bản (PUBLISHED)</option>
          <option value="DRAFT">Bản nháp (DRAFT)</option>
          <option value="HIDDEN">Đang ẩn (HIDDEN)</option>
        </select>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'ALL' | ContentPageType)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
        >
          <option value="ALL">Mọi phân mục</option>
          <option value="HOME">Trang chủ (HOME)</option>
          <option value="ABOUT">Giới thiệu (ABOUT)</option>
          <option value="SERVICE">Dịch vụ (SERVICE)</option>
          <option value="FAQ">Câu hỏi FAQ</option>
          <option value="CONTACT">Liên hệ (CONTACT)</option>
        </select>
      </div>

      {/* Bảng danh sách nội dung */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Slug / Phân mục</th>
                <th className="px-3.5 py-2.5 font-semibold">Tiêu đề nội dung</th>
                <th className="px-3.5 py-2.5 font-semibold">Trạng thái</th>
                <th className="px-3.5 py-2.5 font-semibold">Phiên bản</th>
                <th className="px-3.5 py-2.5 font-semibold">Cập nhật cuối</th>
                <th className="px-3.5 py-2.5 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cmsPagination.pagedItems.map((p) => {
                const isSoleProtected =
                  p.status === 'PUBLISHED' &&
                  ((p.pageType === 'CONTACT' &&
                    db.contentPages.filter(
                      (x) => x.pageType === 'CONTACT' && x.status === 'PUBLISHED'
                    ).length <= 1) ||
                    (p.pageType === 'SERVICE' &&
                      Boolean(p.service) &&
                      db.contentPages.filter(
                        (x) =>
                          x.pageType === 'SERVICE' &&
                          x.service === p.service &&
                          x.status === 'PUBLISHED'
                      ).length <= 1));

                return (
                  <tr key={p.id} className="h-[56px] hover:bg-slate-50/80">
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      <p className="font-mono-num font-semibold text-slate-900 leading-tight">{p.slug}</p>
                      <span className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 leading-none">
                        {p.pageType}
                        {p.service ? ` • ${p.service}` : ''}
                      </span>
                    </td>
                    <td className="px-3.5 py-2 max-w-[300px] align-middle">
                      <p className="font-semibold text-slate-900 truncate leading-tight">{p.title}</p>
                      <p className="text-[11px] text-slate-500 truncate leading-tight mt-0.5">{p.body}</p>
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap align-middle">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={p.status} />
                        {isSoleProtected && (
                          <AlertChip
                            icon={Lock}
                            tone="info"
                            tooltip="Bài xuất bản duy nhất của phân mục bắt buộc — hệ thống bảo vệ không cho phép ẩn hết"
                          />
                        )}
                      </div>
                    </td>
                    <td className="px-3.5 py-2 font-mono-num text-slate-700 whitespace-nowrap align-middle">
                      v{p.version}
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap text-slate-600 align-middle">
                      <p className="font-mono-num leading-tight">{formatDateTimeVN(p.updatedAt)}</p>
                      <p className="text-[11px] text-slate-400 leading-tight mt-0.5">{p.updatedBy}</p>
                    </td>
                    <td className="px-3.5 py-2 text-right whitespace-nowrap align-middle">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewPage(p)}
                        className="cursor-pointer inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Eye className="h-3 w-3" />
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => setHistoryPage(p)}
                        className="cursor-pointer inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <History className="h-3 w-3" />
                        Lịch sử ({p.history.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="cursor-pointer inline-flex items-center gap-1 rounded bg-blue-50 border border-blue-200 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        <Edit3 className="h-3 w-3" />
                        Sửa
                      </button>
                    </div>
                  </td>
                </tr>
              );
              })}
            </tbody>
          </table>
        </div>
        <PaginationBar
          currentPage={cmsPagination.currentPage}
          totalPages={cmsPagination.totalPages}
          totalItems={cmsPagination.totalItems}
          startIndex={cmsPagination.startIndex}
          endIndex={cmsPagination.endIndex}
          onPageChange={cmsPagination.setPage}
          unitLabel="nội dung CMS"
        />
      </div>

      {/* Modal Chỉnh sửa / Tạo mới CMS */}
      <Modal
        open={Boolean(editingPage) || isCreating}
        onClose={() => {
          setEditingPage(null);
          setIsCreating(false);
        }}
        title={isCreating ? 'Soạn bài viết CMS mới' : `Chỉnh sửa CMS: ${editingPage?.slug}`}
        subtitle="Hỗ trợ lưu nháp (DRAFT), xuất bản công khai (PUBLISHED) hoặc tạm ẩn (HIDDEN)"
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setEditingPage(null);
                setIsCreating(false);
              }}
              className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700"
            >
              Đóng
            </button>
            <button
              type="submit"
              form="cms-edit-form"
              className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Lưu cập nhật CMS
            </button>
          </>
        }
      >
        <form id="cms-edit-form" onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 font-medium">
              {formError}
            </div>
          )}

          {isCreating && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-800">Slug định danh</label>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="faq-chinh-sach-moi"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-800">Phân mục trang</label>
                <select
                  value={pageType}
                  onChange={(e) => setPageType(e.target.value as ContentPageType)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="FAQ">Câu hỏi FAQ</option>
                  <option value="ABOUT">Giới thiệu (ABOUT)</option>
                  <option value="SERVICE">Dịch vụ (SERVICE)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-800">Gắn dịch vụ</label>
                <select
                  value={service}
                  onChange={(e) => setService(e.target.value as ServiceType | '')}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="">Không gắn riêng</option>
                  <option value="TRANSPORT">TRANSPORT</option>
                  <option value="RENTAL">RENTAL</option>
                  <option value="WAREHOUSE">WAREHOUSE</option>
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-800">Tiêu đề hiển thị *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800">Trạng thái hiển thị *</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ContentStatus)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
              >
                <option value="DRAFT">DRAFT (Bản nháp)</option>
                <option value="PUBLISHED">PUBLISHED (Xuất bản)</option>
                <option value="HIDDEN">HIDDEN (Tạm ẩn)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800">Nội dung bài viết *</label>
            <textarea
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm leading-relaxed"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800">
              Ghi chú lịch sử phiên bản
            </label>
            <input
              type="text"
              value={summaryNote}
              onChange={(e) => setSummaryNote(e.target.value)}
              placeholder="VD: Cập nhật biểu mẫu hướng dẫn khách doanh nghiệp..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
        </form>
      </Modal>

      {/* Modal Xem trước (Preview) */}
      <Modal
        open={Boolean(previewPage)}
        onClose={() => setPreviewPage(null)}
        title="Xem trước hiển thị trên Cổng Công khai (CMS Preview)"
        subtitle={previewPage ? `Slug: /${previewPage.slug} • Phiên bản v${previewPage.version}` : ''}
        size="lg"
      >
        {previewPage && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs">
              <span>Trạng thái hiện hành:</span>
              <StatusBadge status={previewPage.status} showCode />
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3 shadow-2xs">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-600">
                {previewPage.pageType} {previewPage.service ? `• ${previewPage.service}` : ''}
              </span>
              <h2 className="text-xl font-bold text-slate-900">{previewPage.title}</h2>
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                {previewPage.body}
              </p>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Lịch sử cập nhật */}
      <Modal
        open={Boolean(historyPage)}
        onClose={() => setHistoryPage(null)}
        title={`Lịch sử phiên bản — ${historyPage?.slug}`}
        subtitle="Theo dõi đầy đủ người cập nhật, thời điểm và trạng thái từng bản sửa đổi"
        size="md"
      >
        {historyPage && (
          <ol className="space-y-3">
            {historyPage.history.map((rev) => (
              <li
                key={rev.version}
                className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono-num font-bold text-slate-900">
                    Phiên bản v{rev.version}
                  </span>
                  <StatusBadge status={rev.status} />
                </div>
                <p className="font-semibold text-slate-800">{rev.title}</p>
                <p className="text-slate-600">{rev.summary}</p>
                <p className="text-[11px] text-slate-400 font-mono-num">
                  {formatDateTimeVN(rev.updatedAt)} — bởi {rev.updatedBy}
                </p>
              </li>
            ))}
          </ol>
        )}
      </Modal>
    </div>
  );
};
