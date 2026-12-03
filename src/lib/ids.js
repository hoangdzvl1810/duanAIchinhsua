'use strict';
/**
 * Sinh ma duy nhat (BR-01: ma do he thong cap, khong cho sua sau khi tao).
 * Dung counters trong DB de dam bao tuan tu va duy nhat trong mot transaction.
 */

const PREFIX = {
  CUSTOMER: 'KH',
  REQUEST: 'YC',
  QUOTE: 'BG',
  ORDER: 'DH',
  TRIP: 'CH',
  LOT: 'LO',
  DOC_IN: 'PN',
  DOC_OUT: 'PX',
  DOC_ADJ: 'DC',
  PAYMENT: 'TT',
  REVERSAL: 'DT',
};

function pad(n, width) {
  return String(n).padStart(width, '0');
}

/**
 * Lay so tiep theo cho mot counter, trong cung transaction.
 * @param {object} db  DatabaseSync instance
 * @param {string} name ten counter
 */
function nextSeq(db, name) {
  db.prepare(`
    INSERT INTO counters (name, value) VALUES (?, 1)
    ON CONFLICT(name) DO UPDATE SET value = value + 1
  `).run(name);
  const row = db.prepare('SELECT value FROM counters WHERE name = ?').get(name);
  return row.value;
}

/**
 * Ma dang PREFIX-YYYYMM-#### theo thang tao (gio VN).
 * @param {object} db
 * @param {string} kind  khoa trong PREFIX
 * @param {string} iso   thoi diem tao (ISO UTC)
 */
function nextCode(db, kind, iso) {
  const prefix = PREFIX[kind];
  if (!prefix) throw new Error('Loại mã không hỗ trợ: ' + kind);
  const d = new Date(iso);
  const shifted = new Date(d.getTime() + 7 * 3600 * 1000);
  const ym = `${shifted.getUTCFullYear()}${pad(shifted.getUTCMonth() + 1, 2)}`;
  const seq = nextSeq(db, `${kind}:${ym}`);
  return `${prefix}-${ym}-${pad(seq, 4)}`;
}

/** Ma lo co the dung lai ham tren voi kind LOT. */
module.exports = { nextCode, nextSeq, PREFIX, pad };
