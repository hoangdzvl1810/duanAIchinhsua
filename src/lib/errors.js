'use strict';
/**
 * Loi nghiep vu co ma. Moi loi tra ve truong can sua (SRS muc 5:
 * "Loi chi ro truong can sua, giu du lieu hop le da nhap").
 */

class AppError extends Error {
  constructor(code, message, opts = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = opts.status || 400;
    this.field = opts.field || null;
    this.details = opts.details || null;
    this.expose = opts.expose !== false;
  }
}

const E = {
  VALIDATION: (msg, field) => new AppError('VALIDATION', msg, { field, status: 400 }),
  UNAUTHENTICATED: () => new AppError('UNAUTHENTICATED', 'Vui lòng đăng nhập', { status: 401 }),
  FORBIDDEN: (msg) => new AppError('FORBIDDEN', msg || 'Không có quyền thực hiện thao tác này', { status: 403 }),
  NOT_FOUND: (what) => new AppError('NOT_FOUND', `Không tìm thấy ${what || 'dữ liệu'}`, { status: 404 }),
  CONFLICT: (msg, details) => new AppError('CONFLICT', msg, { status: 409, details }),
  INVALID_STATE: (msg) => new AppError('INVALID_STATE', msg, { status: 409 }),
  RULE: (code, msg) => new AppError(code, msg, { status: 422 }),
  RATE_LIMIT: (msg) => new AppError('RATE_LIMIT', msg, { status: 429 }),
};

/** Loi vi pham quy tac nghiep vu, gan ma BR/NFR de truy vet. */
function ruleError(ruleCode, message) {
  return new AppError(ruleCode, message, { status: 422 });
}

/**
 * VAL-01(5): Kiem tra khoa lac quan (Optimistic Concurrency Control).
 * Nem 409 CONFLICT neu ban ghi da bi cap nhat boi phien khac (changes === 0).
 */
function assertOcc(result, entityLabel = 'Bản ghi') {
  if (!result || result.changes === 0) {
    throw E.CONFLICT(
      `${entityLabel} đã được cập nhật bởi người khác. Vui lòng tải lại trang và thử lại.`,
      { occ: true }
    );
  }
}

module.exports = { AppError, E, ruleError, assertOcc };
