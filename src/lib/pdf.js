'use strict';
/**
 * Minimal, standard compliant PDF generator for Quote documents (SAL-04(4), REQ-061).
 * Generates valid PDF 1.4 buffers without external dependencies using standard Type 1 Helvetica font.
 */

function escapePdfText(str) {
  if (!str) return '';
  return String(str)
    // Map common Vietnamese accented characters to ASCII equivalents for standard PDF Type 1 font compatibility
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[\\()]/g, (match) => '\\' + match);
}

function formatVnd(num) {
  return Number(num || 0).toLocaleString('vi-VN') + ' VND';
}

function generateQuotePdf({ quote, customer, lines = [] }) {
  const code = quote.code || `BG-${quote.id}`;
  const version = quote.version || 1;
  const status = quote.status || 'SENT';
  const customerName = customer?.name || 'Khach hang';
  const customerPhone = customer?.phone || '';
  const validUntil = quote.valid_until ? String(quote.valid_until).slice(0, 10) : '';
  const totalAmount = formatVnd(quote.total_amount);

  let streamContent = `
BT
/F1 20 Tf
50 780 Td
(CONG TY LOGISTICS OPS - BAO GIA DICH VU) Tj
0 -26 Td
/F1 12 Tf
(Ma bao gia: ${escapePdfText(code)}  |  Phien ban: ${version}  |  Trang thai: ${escapePdfText(status)}) Tj
0 -20 Td
(Khach hang: ${escapePdfText(customerName)}  |  Dien thoai: ${escapePdfText(customerPhone)}) Tj
0 -20 Td
(Hieu luc den: ${escapePdfText(validUntil)}) Tj
0 -30 Td
/F1 14 Tf
(CHI TIET DONG PHI) Tj
0 -20 Td
/F1 11 Tf
(STT   Mo ta chi phi                             So luong      Don gia (VND)        Thanh tien) Tj
0 -15 Td
(----------------------------------------------------------------------------------------------------) Tj
`;

  let yOffset = -18;
  lines.forEach((l, idx) => {
    const stt = String(idx + 1).padEnd(5);
    const desc = escapePdfText(l.description || 'Chi phi').slice(0, 35).padEnd(38);
    const qty = String(l.qty || 1).padStart(8);
    const unitPrice = formatVnd(l.unit_price).padStart(20);
    const lineTotal = formatVnd(l.amount || (l.qty * l.unit_price)).padStart(20);
    streamContent += `0 ${yOffset} Td\n(${stt}${desc}${qty}${unitPrice}${lineTotal}) Tj\n`;
  });

  streamContent += `
0 -20 Td
(----------------------------------------------------------------------------------------------------) Tj
0 -22 Td
/F1 13 Tf
(TONG CONG: ${escapePdfText(totalAmount)}) Tj
0 -30 Td
/F1 10 Tf
(Dieu khoan: Gia tren chua bao gom thue GTGT; thanh toan theo hop dong va quy dinh cong ty.) Tj
ET
`;

  const streamBuffer = Buffer.from(streamContent.trim(), 'latin1');
  const streamLength = streamBuffer.length;

  const objects = [];
  objects.push('1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj');
  objects.push('2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj');
  objects.push('3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>\nendobj');
  objects.push(`4 0 obj\n<</Length ${streamLength}>>\nstream\n${streamContent.trim()}\nendstream\nendobj`);
  objects.push('5 0 obj\n<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>\nendobj');

  let body = '%PDF-1.4\n';
  const xrefOffsets = [0];

  for (let i = 0; i < objects.length; i++) {
    xrefOffsets.push(Buffer.byteLength(body, 'latin1'));
    body += objects[i] + '\n';
  }

  const xrefStart = Buffer.byteLength(body, 'latin1');
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += String(xrefOffsets[i]).padStart(10, '0') + ' 00000 n \n';
  }

  const trailer = `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'latin1');
}

module.exports = {
  generateQuotePdf,
  escapePdfText,
};
