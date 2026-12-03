'use strict';
/**
 * Thoi gian. Mui gio he thong: Asia/Ho_Chi_Minh (UTC+7, khong co DST).
 * Luu tru: chuoi ISO-8601 UTC (vd "2026-11-20T01:00:00.000Z").
 * Hien thi: theo gio Viet Nam.
 */

const HCM_OFFSET_MS = 7 * 60 * 60 * 1000;
const HCM_TZ = 'Asia/Ho_Chi_Minh';

function nowIso() {
  return new Date().toISOString();
}

function toDate(v) {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) throw new Error('Thời gian không hợp lệ');
    return v;
  }
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new Error('Thời gian không hợp lệ: ' + v);
  return d;
}

/** ISO UTC -> "2026-11-20 08:00" theo gio VN */
function fmtDateTime(iso) {
  if (!iso) return '';
  const d = toDate(iso);
  const shifted = new Date(d.getTime() + HCM_OFFSET_MS);
  const p = (n) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${p(shifted.getUTCMonth() + 1)}-${p(shifted.getUTCDate())} `
    + `${p(shifted.getUTCHours())}:${p(shifted.getUTCMinutes())}`;
}

/** ISO UTC -> "2026-11-20" theo gio VN */
function fmtDate(iso) {
  if (!iso) return '';
  const d = toDate(iso);
  const shifted = new Date(d.getTime() + HCM_OFFSET_MS);
  const p = (n) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${p(shifted.getUTCMonth() + 1)}-${p(shifted.getUTCDate())}`;
}

/** ISO UTC -> "2026-11-20T08:00" (gia tri cho <input type="datetime-local">) */
function toLocalInput(iso) {
  if (!iso) return '';
  return fmtDateTime(iso).replace(' ', 'T');
}

/**
 * "2026-11-20T08:00" (gio VN) -> ISO UTC.
 * Tra ve null neu khong parse duoc hoac sai lich/gio.
 */
function parseLocalInput(text) {
  if (!text) return null;
  const m = String(text).trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +h > 23 || +mi > 59 || +(s || 0) > 59) {
    return null;
  }
  const utcMs = Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s || 0)) - HCM_OFFSET_MS;
  const date = new Date(utcMs);
  if (Number.isNaN(date.getTime())) return null;
  // Chan ngay khong ton tai (vd 2026-02-31)
  const check = new Date(date.getTime() + HCM_OFFSET_MS);
  if (check.getUTCFullYear() !== +y || check.getUTCMonth() + 1 !== +mo || check.getUTCDate() !== +d) {
    return null;
  }
  return date.toISOString();
}

/**
 * "2026-11-20" (ngay VN) -> ISO UTC cua 00:00:00 ngay do
 */
function parseLocalDate(text) {
  if (!text) return null;
  return parseLocalInput(`${String(text).trim()}T00:00`);
}

/**
 * P1-2: doc mot moc thoi gian tu form/query (NFR-10 - khong bao gio nem RangeError).
 * Chap nhan:
 * - "2026-11-20" (gio VN 00:00)
 * - "2026-11-20T08:00" / "2026-11-20 08:00(:00)" (gio VN UTC+7)
 * - ISO-8601 day du co mui gio ("...Z" hoac "...+07:00" / "...-05:00")
 * Tra ve ISO UTC, hoac null khi rong/khong hop le/sai lich.
 */
function parseInput(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const text = String(value).trim();
  if (text === '') return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return parseLocalDate(text);
  }
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?$/.test(text)) {
    return parseLocalInput(text);
  }

  const isoMatch = text.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})$/i
  );
  if (!isoMatch) return null;

  const [, y, mo, d, h, mi, s, ms, tz] = isoMatch;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +h > 23 || +mi > 59 || +(s || 0) > 59) {
    return null;
  }
  // Chan ngay khong ton tai (vd 2026-02-31T08:00:00Z) truoc khi V8 rollover
  const cal = new Date(Date.UTC(+y, +mo - 1, +d));
  if (cal.getUTCFullYear() !== +y || cal.getUTCMonth() + 1 !== +mo || cal.getUTCDate() !== +d) {
    return null;
  }

  let tzNorm = tz.toUpperCase();
  if (tzNorm !== 'Z' && tzNorm.length === 5) {
    tzNorm = `${tzNorm.slice(0, 3)}:${tzNorm.slice(3)}`;
  }
  if (tzNorm !== 'Z') {
    const offH = Number(tzNorm.slice(1, 3));
    const offM = Number(tzNorm.slice(4, 6));
    if (offH > 23 || offM > 59) return null;
  }

  const secPart = s || '00';
  const msPart = ms ? `.${ms.padEnd(3, '0')}` : '';
  const normalized = `${y}-${mo}-${d}T${h}:${mi}:${secPart}${msPart}${tzNorm}`;
  try {
    const parsed = new Date(normalized);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  } catch {
    return null;
  }
}

/**
 * P1-2: nhu parseInput nhung BAT BUOC - nem VALIDATION chi ro truong.
 */
function requireInput(value, field, label) {
  const iso = parseInput(value);
  if (!iso) {
    const { E } = require('./errors');
    throw E.VALIDATION(`${label} không hợp lệ hoặc chưa được nhập`, field);
  }
  return iso;
}

/**
 * P1-2: dung cho tham so loc KHONG bat buoc - rong thi bo qua (null),
 * nhung co nhap ma sai dinh dang thi bao loi 400 thay vi 500.
 */
function optionalInput(value, field, label) {
  const text = value === null || value === undefined ? '' : String(value).trim();
  if (text === '') return null;
  return requireInput(text, field, label);
}

/** BR-04: ngay hieu luc tinh den 23:59:59 theo mui gio he thong. */
function endOfDayHcm(dateText) {
  const start = parseLocalDate(dateText);
  if (!start) return null;
  return new Date(toDate(start).getTime() + 24 * 60 * 60 * 1000 - 1000).toISOString();
}

/** Hom nay (VN) -> "2026-11-20" */
function todayHcm() {
  return fmtDate(nowIso());
}

/** BR-07: khoang [bat dau, ket thuc). Chong lich khi A.start < B.end && B.start < A.end */
function overlaps(aStart, aEnd, bStart, bEnd) {
  const a1 = toDate(aStart).getTime();
  const a2 = toDate(aEnd).getTime();
  const b1 = toDate(bStart).getTime();
  const b2 = toDate(bEnd).getTime();
  return a1 < b2 && b1 < a2;
}

/** BR-07: ket thuc phai lon hon bat dau */
function validRange(startIso, endIso) {
  if (!startIso || !endIso) return false;
  return toDate(endIso).getTime() > toDate(startIso).getTime();
}

/** So ngay lich (lam tron xuong) giua 2 moc, theo ngay VN. Dung cho tuoi lo. */
function daysBetweenHcm(fromIso, toIso) {
  const a = parseLocalDate(fmtDate(fromIso));
  const b = parseLocalDate(fmtDate(toIso));
  return Math.floor((toDate(b).getTime() - toDate(a).getTime()) / 86400000);
}

/** So gio lech (co the le), dung cho hien thi tra muon. */
function hoursBetween(fromIso, toIso) {
  return (toDate(toIso).getTime() - toDate(fromIso).getTime()) / 3600000;
}

/** Cong them phut vao ISO */
function addMinutes(iso, minutes) {
  return new Date(toDate(iso).getTime() + minutes * 60000).toISOString();
}

/** Cong them ngay vao ISO */
function addDays(iso, days) {
  return new Date(toDate(iso).getTime() + days * 86400000).toISOString();
}

/** BR-04: SENT qua han => EXPIRED (tinh khi doc) */
function isExpired(validUntilIso, atIso) {
  if (!validUntilIso) return false;
  return toDate(atIso || nowIso()).getTime() > toDate(validUntilIso).getTime();
}

/** PAY-04: qua han khi ngay hien tai (VN) > ngay den han, va con phai thu > 0 */
function isOverdue(dueDateIso, outstanding, atIso) {
  if (!dueDateIso || !(outstanding > 0)) return false;
  const today = fmtDate(atIso || nowIso());
  return today > fmtDate(dueDateIso);
}

module.exports = {
  HCM_TZ,
  toDate,
  nowIso,
  fmtDateTime,
  fmtDate,
  toLocalInput,
  parseLocalInput,
  parseLocalDate,
  parseInput,
  requireInput,
  optionalInput,
  endOfDayHcm,
  todayHcm,
  overlaps,
  validRange,
  daysBetweenHcm,
  hoursBetween,
  addMinutes,
  addDays,
  isExpired,
  isOverdue,
};
