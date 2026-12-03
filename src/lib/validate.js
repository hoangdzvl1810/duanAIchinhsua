'use strict';
/**
 * Kiem tra dau vao theo SRS muc 5 "Quy uoc kiem tra".
 * Moi ham nem AppError co field de UI to dung truong.
 */

const { E } = require('./errors');
const { parseInput, endOfDayHcm, nowIso: timeNowIso } = require('./time');

/** Chuoi ten 1-200 ky tu, trim dau/cuoi. */
function str(value, field, label, { min = 1, max = 200, required = true } = {}) {
  const raw = value === null || value === undefined ? '' : String(value);
  const v = raw.trim();
  if (v === '') {
    if (required) throw E.VALIDATION(`${label} là bắt buộc`, field);
    return null;
  }
  if (v.length < min) throw E.VALIDATION(`${label} phải có ít nhất ${min} ký tự`, field);
  if (v.length > max) throw E.VALIDATION(`${label} không được vượt quá ${max} ký tự`, field);
  return v;
}

/** Ghi chu toi da 2.000 ky tu. */
function note(value, field, label, max = 2000) {
  return str(value, field, label, { required: false, max });
}

/**
 * Dien thoai: cho phep dau + o dau va 8-15 chu so sau chuan hoa.
 * Tra ve { raw, norm }.
 */
function phone(value, field = 'phone', label = 'Điện thoại') {
  const raw = str(value, field, label, { max: 40 });
  const norm = raw.replace(/[\s.\-()]/g, '');
  const m = norm.match(/^\+?(\d{8,15})$/);
  if (!m) throw E.VALIDATION(`${label} không hợp lệ (8-15 chữ số, cho phép dấu + ở đầu)`, field);
  return { raw, norm: m[1] };
}

/** Email neu co phai dung dinh dang. */
function email(value, field = 'email', label = 'Email') {
  const v = str(value, field, label, { required: false, max: 200 });
  if (v === null) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) {
    throw E.VALIDATION(`${label} không đúng định dạng`, field);
  }
  return v;
}

/** So nguyen duong. */
function positiveInt(value, field, label) {
  const n = Number(String(value ?? '').trim());
  if (!Number.isInteger(n) || n <= 0) {
    throw E.VALIDATION(`${label} phải là số nguyên dương`, field);
  }
  return n;
}

/** So nguyen khong am. */
function nonNegativeInt(value, field, label) {
  const n = Number(String(value ?? '').trim());
  if (!Number.isInteger(n) || n < 0) {
    throw E.VALIDATION(`${label} phải là số nguyên không âm`, field);
  }
  return n;
}

/** Khoi luong kg phai duong (SRS muc 5). */
function weightKg(value, field = 'weight_kg', label = 'Khối lượng') {
  return positiveInt(value, field, label);
}

/** Mot trong cac gia tri cho phep. */
function oneOf(value, allowed, field, label) {
  const v = String(value ?? '').trim();
  if (!allowed.includes(v)) {
    throw E.VALIDATION(`${label} phải là một trong: ${allowed.join(', ')}`, field);
  }
  return v;
}

/** Thoi diem du kien phai hop le va o hien tai/tuong lai (SRS muc 5). */
function futureOrNow(iso, field, label, nowIso) {
  if (!iso) throw E.VALIDATION(`${label} là bắt buộc`, field);
  const parsed = parseInput(iso);
  if (!parsed) throw E.VALIDATION(`${label} không hợp lệ`, field);
  const refNow = nowIso ? (parseInput(nowIso) || timeNowIso()) : timeNowIso();
  if (new Date(parsed).getTime() < new Date(refNow).getTime() - 60_000) {
    throw E.VALIDATION(`${label} phải ở hiện tại hoặc tương lai`, field);
  }
  return parsed;
}

/** Thoi diem thuc te phai hop le, khong o tuong lai va khong truoc moc thuc te truoc do. */
function actualTime(iso, field, label, nowIso, previousIso = null) {
  if (!iso) throw E.VALIDATION(`${label} là bắt buộc`, field);
  const parsed = parseInput(iso);
  if (!parsed) throw E.VALIDATION(`${label} không hợp lệ`, field);
  const t = new Date(parsed).getTime();
  const refNow = nowIso ? (parseInput(nowIso) || timeNowIso()) : timeNowIso();
  if (t > new Date(refNow).getTime() + 60_000) {
    throw E.VALIDATION(`${label} không được ở tương lai`, field);
  }
  if (previousIso) {
    const prevParsed = parseInput(previousIso);
    if (prevParsed && t < new Date(prevParsed).getTime()) {
      throw E.VALIDATION(`${label} không được trước mốc thời gian trước đó`, field);
    }
  }
  return parsed;
}

/**
 * Parse va kiem tra ngay/gio ISO an toan (400 thay vi RangeError -> 500).
 */
function safeIsoDate(value, field, label, opts = {}) {
  const {
    required = true,
    futureOrNow: checkFuture = false,
    maxNow = false,
    previousIso = null,
    nowIso = null,
    endOfDay = false,
  } = opts;

  const text = value === null || value === undefined ? '' : String(value).trim();
  if (text === '') {
    if (required) throw E.VALIDATION(`${label} là bắt buộc`, field);
    return null;
  }

  const iso = endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? endOfDayHcm(text)
    : parseInput(text);

  if (!iso) {
    throw E.VALIDATION(`${label} không hợp lệ`, field);
  }
  if (checkFuture) {
    return futureOrNow(iso, field, label, nowIso);
  }
  if (maxNow) {
    return actualTime(iso, field, label, nowIso, previousIso);
  }
  return iso;
}

/** Danh sach dong bao gia: qty > 0, don gia >= 0, it nhat 1 dong co gia tri duong. */
function quoteLines(lines) {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw E.VALIDATION('Báo giá phải có ít nhất một dòng phí', 'lines');
  }
  const out = lines.map((l, i) => {
    const description = str(l.description, `lines[${i}].description`, `Mô tả dòng ${i + 1}`);
    const qtyMilli = positiveInt(l.qty_milli ?? l.qtyMilli, `lines[${i}].qty`, `Số lượng dòng ${i + 1}`);
    const unitPrice = nonNegativeInt(l.unit_price ?? l.unitPrice, `lines[${i}].unit_price`, `Đơn giá dòng ${i + 1}`);
    return { line_no: i + 1, description, qty_milli: qtyMilli, unit_price: unitPrice };
  });
  if (!out.some((l) => l.unit_price > 0)) {
    throw E.VALIDATION('Báo giá phải có ít nhất một dòng có giá trị dương', 'lines');
  }
  return out;
}

module.exports = {
  str, note, phone, email, positiveInt, nonNegativeInt, weightKg, oneOf,
  futureOrNow, actualTime, safeIsoDate, quoteLines,
};
