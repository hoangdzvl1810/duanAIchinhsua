'use strict';
/**
 * Tien te VND.
 * BR-03: gia tri luu chinh xac den dong, khong dung so thuc gay sai lech tong.
 * => Moi so tien la INTEGER dong. Khong bao gio dung float cho tien.
 */

/** Lam tron mot so (co the la float tu phep chia) ve dong nguyen. */
function roundVnd(value) {
  if (!Number.isFinite(value)) throw new Error('roundVnd: giá trị không hợp lệ');
  return Math.round(value);
}

/**
 * Thanh tien mot dong bao gia: qty(so luong, co the le) * unitPrice(dong).
 * BR-03: thanh tien dong duoc lam tron den dong.
 * qty duoc luu dang milli (x1000) de tranh float.
 */
function lineAmount(qtyMilli, unitPrice) {
  assertInt(qtyMilli, 'qtyMilli');
  assertInt(unitPrice, 'unitPrice');
  if (qtyMilli <= 0) throw new Error('Số lượng phải dương');
  if (unitPrice < 0) throw new Error('Đơn giá không được âm');
  // (qtyMilli * unitPrice) / 1000, lam tron nua len
  const raw = qtyMilli * unitPrice;
  return Math.round(raw / 1000);
}

/** BR-03: tong = tong cac dong DA LAM TRON, khong lam tron tong. */
function sumLines(lines) {
  return lines.reduce((acc, l) => acc + l.amount, 0);
}

function assertInt(v, label) {
  if (!Number.isInteger(v)) throw new Error(`${label} phai la so nguyen`);
}

/** Dinh dang hien thi: 2.000.000 d */
function formatVnd(amount) {
  if (amount === null || amount === undefined) return '';
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  return sign + abs.toLocaleString('vi-VN') + ' d';
}

/** Parse chuoi tien nguoi dung nhap ("2.000.000", "2000000", "2,000,000") -> int dong. */
function parseVndInput(text) {
  if (text === null || text === undefined) return null;
  const cleaned = String(text).trim().replace(/[.,\sd₫]/g, '');
  if (cleaned === '') return null;
  if (!/^-?\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!Number.isSafeInteger(n)) return null;
  return n;
}

module.exports = { roundVnd, lineAmount, sumLines, formatVnd, parseVndInput, assertInt };
