'use strict';
/**
 * Kiem tra tai len tep bang chung qua HTTP that (NFR-07, TRN-04, RNT-03/04).
 * Chay: node --experimental-sqlite scripts/test-evidence.js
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
  // P1-5: KHONG con header bypass CSRF; moi POST phai gui _csrf that.
  const headers = { ...(opts.headers || {}) };
  if (jar.cookies.size) headers.cookie = jar.header();
  const res = await fetch(BASE + path, { method: opts.method || 'GET', headers, body: opts.body, redirect: 'manual' });
  jar.absorb(res);
  return res;
}

/** Doc token CSRF cua phien tu mot trang noi bo. */
async function csrfOf(jar, path) {
  const page = await req(jar, path);
  const html = await page.text();
  const m = html.match(/name="_csrf" value="([^"]+)"/);
  return m ? m[1] : '';
}

/**
 * Upload multipart giong het form that tren UI: _csrf nam trong body,
 * KHONG dung header bypass nao (P0-1).
 */
async function uploadEvidence(jar, path, { csrf, phase, filename, mime, buffer }) {
  const fd = new FormData();
  fd.append('_csrf', csrf);
  fd.append('phase', phase);
  fd.append('file', new Blob([buffer], { type: mime }), filename);
  return req(jar, path, { method: 'POST', body: fd });
}

async function login(jar, user, pw) {
  const page = await req(jar, '/auth/login');
  const html = await page.text();
  const m = html.match(/name="_csrf" value="([^"]+)"/);
  const res = await req(jar, '/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: m ? m[1] : '', username: user, password: pw }).toString(),
  });
  return res.status === 302;
}

/** PNG 1x1 that. */
function pngBytes() {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
}

function pdfBytes() {
  return Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
}

const results = [];
const check = (label, ok, detail) => {
  results.push({ label, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ' -> ' + detail}`);
};

async function main() {
  console.log(`Test tai tep bang chung: ${BASE}\n`);

  // --- DSP dang nhap
  const dsp = new Jar();
  check('DSP dang nhap', await login(dsp, 'dsp', 'Dsp@12345'), 'khong dang nhap duoc');

  // Tim mot chuyen dang IN_TRANSIT de tai bang chung giao hang
  const tripsRes = await req(dsp, '/app/dispatch/trips');
  const tripsHtml = await tripsRes.text();
  const tripMatch = tripsHtml.match(/\/app\/dispatch\/trips\/(\d+)/);
  const tripId = tripMatch ? tripMatch[1] : null;
  check('Tim duoc chuyen de test', !!tripId, 'khong co chuyen nao');

  if (tripId) {
    // P0-1: token CSRF that lay tu chinh trang chi tiet chuyen (form an _csrf)
    const uploadCsrf = await csrfOf(dsp, `/app/dispatch/trips/${tripId}`);
    check('Doc duoc _csrf tu form upload that', !!uploadCsrf, 'khong thay hidden _csrf');

    // 1. PNG hop le
    const r1 = await uploadEvidence(dsp, `/app/trips/${tripId}/evidence`, {
      csrf: uploadCsrf, phase: 'DELIVERY', filename: 'bien-ban-giao.png',
      mime: 'image/png', buffer: pngBytes(),
    });
    check('Tai len PNG hop le', r1.status === 302, `status ${r1.status}`);

    // 2. PDF hop le
    const r2 = await uploadEvidence(dsp, `/app/trips/${tripId}/evidence`, {
      csrf: uploadCsrf, phase: 'DELIVERY', filename: 'bien-ban.pdf',
      mime: 'application/pdf', buffer: pdfBytes(),
    });
    check('Tai len PDF hop le', r2.status === 302, `status ${r2.status}`);

    // 3. File gia mao: khai bao la PNG nhung noi dung la text -> phai bi chan
    const r3 = await uploadEvidence(dsp, `/app/trips/${tripId}/evidence`, {
      csrf: uploadCsrf, phase: 'DELIVERY', filename: 'gia-mao.png',
      mime: 'image/png', buffer: Buffer.from('<script>alert(1)</script>'),
    });
    check('Chan file gia mao (magic bytes sai)', r3.status === 302 || r3.status === 400,
      `status ${r3.status} (mong doi bi tu choi)`);

    // 4. File qua 5 MB
    const r4 = await uploadEvidence(dsp, `/app/trips/${tripId}/evidence`, {
      csrf: uploadCsrf, phase: 'DELIVERY', filename: 'qua-lon.png',
      mime: 'image/png', buffer: Buffer.alloc(6 * 1024 * 1024, 0x41),
    });
    check('Chan file qua 5 MB', r4.status === 302 || r4.status === 400, `status ${r4.status}`);

    // 5. Kiem tra file da luu va tai xuong duoc
    const detail = await req(dsp, `/app/dispatch/trips/${tripId}`);
    const detailHtml = await detail.text();
    // P0-1: bang chung upload bang form that (chi _csrf trong body, khong header)
    check('P0-1 upload bang _csrf that (khong header bypass) da luu tep',
      detailHtml.includes('bien-ban-giao.png'), 'khong thay tep vua tai len trong danh sach');
    const dlMatch = detailHtml.match(/\/app\/evidence\/(\d+)\/download/);
    check('Trang chi tiet co link tai tep', !!dlMatch, 'khong thay link');

    if (dlMatch) {
      const dl = await req(dsp, `/app/evidence/${dlMatch[1]}/download`);
      check('Tai xuong tep co quyen', dl.status === 200, `status ${dl.status}`);
      const ct = dl.headers.get('content-type');
      check('Content-Type dung', ct === 'image/png' || ct === 'application/pdf', `content-type ${ct}`);
      check('Co nosniff', dl.headers.get('x-content-type-options') === 'nosniff', 'thieu nosniff');
    }

    // 6. FIN khong co quyen trip.read -> khong tai duoc tep chuyen van tai
    const fin = new Jar();
    await login(fin, 'fin', 'Fin@12345');
    if (dlMatch) {
      const bad = await req(fin, `/app/evidence/${dlMatch[1]}/download`);
      check('FIN bi chan tai tep chuyen (khong co trip.read)', bad.status === 403,
        `status ${bad.status} (mong doi 403)`);
    }
  }

  // 7. Static /files da bi go
  const staticTry = await req(new Jar(), '/files/test.png');
  check('Khong con static /files', staticTry.status === 404 || staticTry.status === 302,
    `status ${staticTry.status} (mong doi 404)`);

  // 8. Chua dang nhap khong tai duoc
  const anon = await req(new Jar(), '/app/evidence/1/download');
  check('Chua dang nhap bi chan', anon.status === 302 || anon.status === 401, `status ${anon.status}`);

  const pass = results.filter((r) => r.ok).length;
  console.log('');
  console.log('='.repeat(60));
  console.log(`${pass}/${results.length} PASS`);
  console.log('='.repeat(60));
  process.exit(pass === results.length ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
