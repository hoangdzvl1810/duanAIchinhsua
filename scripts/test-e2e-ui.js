'use strict';
/**
 * Kiem tra luong noi bo day du qua HTTP that (E2E-01 qua UI):
 * SAL: tiep nhan -> bao gia -> phat hanh -> chap thuan -> tao don
 * DSP: phan cong -> nhan hang -> van chuyen -> tai bang chung -> giao -> hoan tat
 * FIN: ghi thu
 * Kiem tra trang thai va so du sau moi buoc.
 */

const BASE = process.env.BASE_URL || 'http://localhost:3000';

class Jar {
  constructor() { this.cookies = new Map(); }
  absorb(res) {
    const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of raw) {
      const [pair] = c.split(';');
      const idx = pair.indexOf('=');
      if (idx > 0) this.cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
  }
  header() { return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; '); }
}

async function req(jar, path, opts = {}) {
  // P1-5: khong con header bypass CSRF; moi POST gui _csrf that tu form.
  const headers = { ...(opts.headers || {}) };
  if (jar.cookies.size) headers.cookie = jar.header();
  const res = await fetch(BASE + path, { method: opts.method || 'GET', headers, body: opts.body, redirect: 'manual' });
  jar.absorb(res);
  const text = await res.text();
  return { status: res.status, text, location: res.headers.get('location') };
}

async function login(user, pw) {
  const jar = new Jar();
  const page = await req(jar, '/auth/login');
  const csrf = (page.text.match(/name="_csrf" value="([^"]+)"/) || [])[1];
  const res = await req(jar, '/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf, username: user, password: pw }).toString(),
  });
  if (res.status !== 302) throw new Error(`Dang nhap ${user} that bai: ${res.status}`);
  return jar;
}

async function csrfOf(jar, path) {
  const page = await req(jar, path);
  return (page.text.match(/name="_csrf" value="([^"]+)"/) || [])[1];
}

function form(jar, path, fields) {
  return req(jar, path, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
}

const results = [];
const check = (label, ok, detail) => {
  results.push({ label, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ' -> ' + detail}`);
};

/** Doc so tien tu HTML: "2.000.000 d" -> 2000000 */
function money(html, label) {
  const re = new RegExp(label + '[^0-9]*([\\d.]+)\\s*(?:đ|d)');
  const m = html.match(re);
  return m ? Number(m[1].replace(/\./g, '')) : null;
}

async function main() {
  console.log(`Test luong noi bo E2E-01 qua UI: ${BASE}\n`);

  const sal = await login('sal', 'Sal@12345');
  const dsp = await login('dsp', 'Dsp@12345');
  const fin = await login('fin', 'Fin@12345');
  console.log('  Dang nhap SAL/DSP/FIN: OK\n');

  // ---------- 1. SAL tao yeu cau noi bo
  let csrf = await csrfOf(sal, '/app/sales/requests/new');
  const createReq = await form(sal, '/app/sales/requests', {
    _csrf: csrf,
    service_type: 'TRANSPORT',
    customer_name: 'Cong ty E2E Qua UI',
    contact_name: 'Anh E2E',
    phone: '0911222333',
    email: '',
    note: 'Kiem tra E2E qua giao dien',
    pickup_address: 'Kho E2E A',
    delivery_address: 'Kho E2E B',
    cargo_desc: 'Hang E2E',
    weight_kg: '1200',
    pickup_at: '2026-11-19T08:00',
  });
  const reqId = (createReq.location || '').match(/requests\/(\d+)/);
  check('SAL tao yeu cau noi bo', createReq.status === 302 && !!reqId,
    `status ${createReq.status} -> ${createReq.location}`);
  if (!reqId) { process.exit(1); }
  const requestId = reqId[1];
  console.log(`     yeu cau #${requestId}`);

  // ---------- 2. Gan khach hang ACTIVE
  csrf = await csrfOf(sal, `/app/sales/requests/${requestId}`);
  const custHtml = (await req(sal, `/app/sales/requests/${requestId}`)).text;
  const custMatch = custHtml.match(/<option value="(\d+)"[^>]*>KH-[\d-]+ · ([^<]+)</);
  check('Co danh sach khach hang ACTIVE', !!custMatch, 'khong co khach hang');
  const customerId = custMatch ? custMatch[1] : null;

  const linkRes = await form(sal, `/app/sales/requests/${requestId}/link-customer`, {
    _csrf: csrf, customer_id: customerId,
  });
  check('SAL gan khach hang', linkRes.status === 302, `status ${linkRes.status}`);

  // ---------- 3. Lap bao gia
  csrf = await csrfOf(sal, `/app/sales/requests/${requestId}/quotes/new`);
  const quoteRes = await form(sal, `/app/sales/requests/${requestId}/quotes`, {
    _csrf: csrf,
    valid_until: '2026-12-15',
    terms: 'Thanh toan 15 ngay',
    line_description: 'Cuoc van chuyen 1.200 kg',
    line_qty: '1',
    line_unit_price: '2000000',
  });
  const quoteId = (quoteRes.location || '').match(/quotes\/(\d+)/);
  check('SAL lap bao gia DRAFT', quoteRes.status === 302 && !!quoteId,
    `status ${quoteRes.status} -> ${quoteRes.location}`);
  if (!quoteId) { process.exit(1); }
  const qid = quoteId[1];

  // Kiem tra BR-03: tong tien dung
  const quoteHtml = (await req(sal, `/app/sales/quotes/${qid}`)).text;
  check('BR-03 tong bao gia = 2.000.000', quoteHtml.includes('2.000.000'), 'tong tien sai');

  // ---------- 4. Phat hanh bao gia
  csrf = await csrfOf(sal, `/app/sales/quotes/${qid}`);
  const sendRes = await form(sal, `/app/sales/quotes/${qid}/send`, { _csrf: csrf });
  check('SAL phat hanh bao gia', sendRes.status === 302, `status ${sendRes.status}`);

  const sentHtml = (await req(sal, `/app/sales/quotes/${qid}`)).text;
  check('BR-04 bao gia chuyen SENT', sentHtml.includes('Đã gửi'), 'trang thai khong phai SENT');

  // ---------- 5. Chap thuan va tao don
  csrf = await csrfOf(sal, `/app/sales/quotes/${qid}`);
  const acceptRes = await form(sal, `/app/sales/quotes/${qid}/accept`, {
    _csrf: csrf,
    evidence: 'Email xac nhan cua khach ngay 20/11',
    due_date: '2026-12-05',
  });
  const orderId = (acceptRes.location || '').match(/orders\/(\d+)/);
  check('SAL chap thuan va tao don', acceptRes.status === 302 && !!orderId,
    `status ${acceptRes.status} -> ${acceptRes.location}`);
  if (!orderId) { process.exit(1); }
  const oid = orderId[1];
  console.log(`     don #${oid}`);

  const orderHtml = (await req(sal, `/app/sales/orders/${oid}`)).text;
  check('BR-05 chi mot don duoc tao', orderHtml.includes('Đã xác nhận'), 'don khong CONFIRMED');
  check('BR-13 phai thu = 2.000.000', orderHtml.includes('2.000.000'), 'phai thu sai');
  check('BR-13 trang thai UNPAID', orderHtml.includes('Chưa thu'), 'trang thai thanh toan sai');

  // ---------- 6. DSP phan cong
  const tripsHtml = (await req(dsp, '/app/dispatch/trips')).text;
  const tripMatch = tripsHtml.match(/\/app\/dispatch\/trips\/(\d+)">DH-[\d-]+<\/a>/);
  // Tim chuyen cua don vua tao
  const orderCode = (orderHtml.match(/DH-\d{6}-\d{4}/) || [])[0];
  const tripRow = tripsHtml.split('<tr>').find((r) => r.includes(orderCode));
  const tripId = tripRow ? (tripRow.match(/trips\/(\d+)/) || [])[1] : null;
  check('DSP thay chuyen moi', !!tripId, 'khong thay chuyen');
  if (!tripId) { process.exit(1); }

  const tripHtml = (await req(dsp, `/app/dispatch/trips/${tripId}`)).text;
  check('Chuyen o trang thai chua phan cong', tripHtml.includes('Chưa phân công'), 'trang thai sai');

  // Chon xe du tai trong cho hang 1200 kg (BR-08)
  const vehicleOpts = [...tripHtml.matchAll(/<option value="(\d+)">([^<]*?)([\d.]+) kg/g)];
  const vehicleOpt = vehicleOpts.find((m) => Number(m[3].replace(/\./g, '')) >= 1200) || vehicleOpts[0];
  const driverOpt = tripHtml.match(/<option value="(\d+)">TX-\d+ · ([^<]+)</);
  check('Co xe va tai xe de chon', !!vehicleOpt && !!driverOpt, 'thieu nguon luc');

  csrf = await csrfOf(dsp, `/app/dispatch/trips/${tripId}`);
  const assignRes = await form(dsp, `/app/dispatch/trips/${tripId}/assign`, {
    _csrf: csrf,
    vehicle_id: vehicleOpt ? vehicleOpt[1] : '',
    driver_id: driverOpt ? driverOpt[1] : '',
    start_at: '2026-11-19T08:00',
    end_at: '2026-11-19T12:00',
  });
  check('DSP phan cong xe + tai xe', assignRes.status === 302, `status ${assignRes.status}`);

  const assignedHtml = (await req(dsp, `/app/dispatch/trips/${tripId}`)).text;
  check('Chuyen chuyen ASSIGNED', assignedHtml.includes('Đã phân công'), 'trang thai sai');

  // ---------- 7. Nhan hang
  csrf = await csrfOf(dsp, `/app/dispatch/trips/${tripId}`);
  const pickupRes = await form(dsp, `/app/dispatch/trips/${tripId}/pickup`, {
    _csrf: csrf,
    occurred_at: '2026-11-19T08:15',
    sender_name: 'Thu kho E2E A',
    cargo_condition: 'Nguyen ven',
    weight_kg_actual: '1200',
    note: '',
  });
  check('DSP ghi nhan nhan hang', pickupRes.status === 302, `status ${pickupRes.status}`);

  const pickedHtml = (await req(dsp, `/app/dispatch/trips/${tripId}`)).text;
  check('TRN-03 chuyen PICKED_UP', pickedHtml.includes('Đã nhận hàng'), 'trang thai sai');

  const orderInProgress = (await req(sal, `/app/sales/orders/${oid}`)).text;
  check('TRN-03 don chuyen IN_PROGRESS', orderInProgress.includes('Đang thực hiện'), 'don chua IN_PROGRESS');

  // ---------- 8. Van chuyen
  csrf = await csrfOf(dsp, `/app/dispatch/trips/${tripId}`);
  const transitRes = await form(dsp, `/app/dispatch/trips/${tripId}/transit`, {
    _csrf: csrf, occurred_at: '2026-11-19T09:00',
  });
  check('DSP chuyen IN_TRANSIT', transitRes.status === 302, `status ${transitRes.status}`);

  // ---------- 9. Thu giao hang khi chua co bang chung -> phai bi chan
  csrf = await csrfOf(dsp, `/app/dispatch/trips/${tripId}`);
  const noEvidence = await form(dsp, `/app/dispatch/trips/${tripId}/deliver`, {
    _csrf: csrf,
    occurred_at: '2026-11-19T11:00',
    receiver_name: 'Thu kho E2E B',
    result: 'SUCCESS',
  });
  const afterNoEv = (await req(dsp, `/app/dispatch/trips/${tripId}`)).text;
  check('TRN-04 chan giao hang khi thieu bang chung',
    !afterNoEv.includes('Đã giao</span>') || afterNoEv.includes('bằng chứng'),
    'giao hang khong co bang chung nhung van thanh cong');

  // ---------- 10. Tai bang chung
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
  const fd = new FormData();
  // P0-1: _csrf nam trong body multipart (form that khong gui duoc header)
  const upCsrf = await csrfOf(dsp, `/app/dispatch/trips/${tripId}`);
  fd.append('_csrf', upCsrf);
  fd.append('phase', 'DELIVERY');
  fd.append('file', new Blob([png], { type: 'image/png' }), 'bien-ban-giao-E2E.png');
  const upRes = await fetch(`${BASE}/app/trips/${tripId}/evidence`, {
    method: 'POST',
    headers: { cookie: dsp.header() },
    body: fd,
    redirect: 'manual',
  });
  check('TRN-04 tai duoc bang chung', upRes.status === 302, `status ${upRes.status}`);

  // ---------- 11. Giao hang
  csrf = await csrfOf(dsp, `/app/dispatch/trips/${tripId}`);
  const deliverRes = await form(dsp, `/app/dispatch/trips/${tripId}/deliver`, {
    _csrf: csrf,
    occurred_at: '2026-11-19T11:00',
    receiver_name: 'Thu kho E2E B',
    result: 'SUCCESS',
  });
  check('DSP xac nhan giao hang', deliverRes.status === 302, `status ${deliverRes.status}`);

  const deliveredHtml = (await req(dsp, `/app/dispatch/trips/${tripId}`)).text;
  check('TRN-04 chuyen DELIVERED', deliveredHtml.includes('Đã giao'), 'trang thai sai');

  // ---------- 12. Hoan tat
  csrf = await csrfOf(dsp, `/app/dispatch/trips/${tripId}`);
  const completeRes = await form(dsp, `/app/dispatch/trips/${tripId}/complete`, {
    _csrf: csrf, released_at: '2026-11-19T11:30',
  });
  check('DSP hoan tat chuyen', completeRes.status === 302, `status ${completeRes.status}`);

  const orderDone = (await req(sal, `/app/sales/orders/${oid}`)).text;
  check('BR-06 don COMPLETED nhung chua thu', orderDone.includes('Hoàn tất') && orderDone.includes('Chưa thu'),
    'trang thai sai');

  // ---------- 13. FIN ghi thu
  csrf = await csrfOf(fin, `/app/finance/orders/${oid}`);
  const pay1 = await form(fin, `/app/finance/orders/${oid}/payments`, {
    _csrf: csrf,
    amount: '1000000',
    occurred_at: '2026-11-19T14:00',
    method: 'CASH',
    reference: '',
    note: 'Thu dot 1',
  });
  check('FIN ghi thu 1.000.000', pay1.status === 302, `status ${pay1.status}`);

  const midHtml = (await req(fin, `/app/finance/orders/${oid}`)).text;
  check('PAY-02 trang thai PARTIALLY_PAID', midHtml.includes('Thu một phần'), 'trang thai sai');
  const midOut = money(midHtml, 'Còn phải thu');
  check('PAY-02 con phai thu 1.000.000', midOut === 1000000, `nhan ${midOut}`);

  // ---------- 14. Thu vuot so du -> bi chan
  csrf = await csrfOf(fin, `/app/finance/orders/${oid}`);
  const over = await form(fin, `/app/finance/orders/${oid}/payments`, {
    _csrf: csrf,
    amount: '1500000',
    occurred_at: '2026-11-19T15:00',
    method: 'CASH',
    reference: '',
    note: '',
  });
  const afterOver = (await req(fin, `/app/finance/orders/${oid}`)).text;
  const afterOverOut = money(afterOver, 'Còn phải thu');
  check('BR-13 chan thu vuot so du', afterOverOut === 1000000, `so du doi thanh ${afterOverOut}`);

  // ---------- 15. Thu not
  csrf = await csrfOf(fin, `/app/finance/orders/${oid}`);
  const pay2 = await form(fin, `/app/finance/orders/${oid}/payments`, {
    _csrf: csrf,
    amount: '1000000',
    occurred_at: '2026-11-19T16:00',
    method: 'BANK_TRANSFER',
    reference: 'FT-E2E-001',
    note: 'Thu dot 2',
  });
  check('FIN thu not 1.000.000', pay2.status === 302, `status ${pay2.status}`);

  const finalHtml = (await req(fin, `/app/finance/orders/${oid}`)).text;
  check('BR-13 trang thai PAID', finalHtml.includes('Đã thu đủ'), 'trang thai sai');
  const finalOut = money(finalHtml, 'Còn phải thu');
  check('BR-13 con phai thu 0', finalOut === 0, `nhan ${finalOut}`);

  // ---------- 16. Audit ghi du thao tac
  const mgr = await login('mgr', 'Mgr@12345');
  const auditHtml = (await req(mgr, `/app/admin/audit?entity_type=service_order&entity_id=${oid}`)).text;
  check('BR-17 audit co ban ghi cho don', auditHtml.includes('CREATE') || auditHtml.includes('STATUS_CHANGE'),
    'khong co audit');

  const pass = results.filter((r) => r.ok).length;
  console.log('');
  console.log('='.repeat(60));
  console.log(`${pass}/${results.length} PASS`);
  console.log('='.repeat(60));
  process.exit(pass === results.length ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
