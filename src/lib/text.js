'use strict';
/**
 * Chuan hoa chuoi de tim kiem khong phu thuoc dau tieng Viet.
 * "Nguyễn Văn An" -> "nguyen van an"
 * Dung cho cot *_norm; khong dung de hien thi.
 */

/** Bo dau tieng Viet, ha chu thuong, gop khoang trang. */
function deaccent(text) {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Chuan hoa de so khop ma/tu khoa: bo dau, bo ky tu khong phai chu/so. */
function key(text) {
  return deaccent(text).replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
}

module.exports = { deaccent, key };
