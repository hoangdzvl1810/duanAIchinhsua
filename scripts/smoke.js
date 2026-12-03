'use strict';
/**
 * Smoke test qua HTTP that: dang nhap tung vai tro va crawl moi trang noi bo.
 * Bat loi render view, route thieu, quyen sai.
 * Chay: node --experimental-sqlite scripts/smoke.js
 */

const BASE = process.env.BASE_URL || 'http://localhost:3000';

const ACCOUNTS = [
  { user: 'sal', pw: 'Sal@12345', expect: ['/app', '/app/sales/requests', '/app/sales/customers', '/app/sales/orders'] },
  { user: 'dsp', pw: 'Dsp@12345', expect: ['/app', '/app/dispatch/trips', '/app/dispatch/rentals', '/app/dispatch/vehicles', '/app/dispatch/schedule'] },
  { user: 'whs', pw: 'Whs@12345', expect: ['/app', '/app/warehouse/lots'] },
  { user: 'fin', pw: 'Fin@12345', expect: ['/app', '/app/finance'] },
  { user: 'mgr', pw: 'Mgr@12345', expect: ['/app', '/app/admin/audit'] },
  { user: 'adm', pw: 'Adm@12345', expect: ['/app', '/app/admin/users', '/app/admin/content', '/app/admin/audit'] },
];

/** Cookie jar toi gian. */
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
  header() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

async function req(jar, path, opts = {}) {
  // P1-5: khong con header bypass CSRF. Moi POST phai gui _csrf that lay tu form.
  const headers = { ...(opts.headers || {}) };
  if (jar.cookies.size) headers.cookie = jar.header();
  const res = await fetch(BASE + path, {
    method: opts.method || 'GET',
    headers,
    body: opts.body,
    redirect: 'manual',
  });
  jar.absorb(res);
  const text = opts.method && opts.method !== 'GET' ? '' : await res.text();
  return { status: res.status, location: res.headers.get('location'), text };
}

/** Doc token CSRF cua phien tu mot trang noi bo. */
async function csrfOf(jar, path = '/app') {
  const page = await req(jar, path);
  const m = page.text.match(/name="_csrf" value="([^"]+)"/);
  return m ? m[1] : '';
}

const problems = [];
const oks = [];

function record(label, ok, detail) {
  if (ok) oks.push(label);
  else problems.push(`${label}: ${detail}`);
}

async function main() {
  console.log(`Smoke test: ${BASE}\n`);

  // 1. Public pages
  const pubJar = new Jar();
  const PUBLIC = ['/', '/gioi-thieu', '/dich-vu', '/dich-vu/transport', '/dich-vu/rental',
    '/dich-vu/warehouse', '/lien-he', '/yeu-cau', '/tra-cuu', '/auth/login'];
  for (const p of PUBLIC) {
    const r = await req(pubJar, p);
    record(`PUBLIC ${p}`, r.status === 200, `status ${r.status}`);
    if (r.status === 200 && r.text.includes('ERR-')) {
      record(`PUBLIC ${p} khong co loi render`, false, 'co ma loi trong HTML');
    }
  }

  // 2. Noi dung nhap/an khong lo ra ngoai
  const draftRes = await req(pubJar, '/dich-vu/service-draft');
  record('PUB-01 noi dung nhap khong hien thi', draftRes.status === 404, `status ${draftRes.status}`);

  // 3. Dang nhap va crawl theo vai tro
  for (const acc of ACCOUNTS) {
    const jar = new Jar();
    // Lay CSRF token tu trang login
    const loginPage = await req(jar, '/auth/login');
    const m = loginPage.text.match(/name="_csrf" value="([^"]+)"/);
    const csrf = m ? m[1] : '';

    const body = new URLSearchParams({
      _csrf: csrf, username: acc.user, password: acc.pw, next: '',
    });
    const login = await req(jar, '/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    record(`LOGIN ${acc.user}`, login.status === 302 && login.location === '/app',
      `status ${login.status} -> ${login.location}`);

    for (const p of acc.expect) {
      const r = await req(jar, p);
      record(`${acc.user} ${p}`, r.status === 200, `status ${r.status}`);
      if (r.status === 200) {
        if (r.text.includes('ERR-') && /Error|stack/i.test(r.text)) {
          record(`${acc.user} ${p} khong loi render`, false, 'co loi trong HTML');
        }
        // Khong lo stack trace
        if (/at Object\.|node_modules\//.test(r.text)) {
          record(`${acc.user} ${p} khong lo stack trace`, false, 'co stack trace');
        }
      }
    }
    // Dang xuat (phien da cap lai token sau khi dang nhap nen phai doc lai)
    const appCsrf = await csrfOf(jar, '/app');
    const out = await req(jar, '/auth/logout', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: appCsrf }).toString(),
    });
    record(`LOGOUT ${acc.user}`, out.status === 302, `status ${out.status}`);
  }

  // 4. Phan quyen: SAL doc duoc lo kho (WHS-01) nhung khong vao duoc quan tri
  const salJar = new Jar();
  const lp = await req(salJar, '/auth/login');
  const mm = lp.text.match(/name="_csrf" value="([^"]+)"/);
  await req(salJar, '/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: mm ? mm[1] : '', username: 'sal', password: 'Sal@12345' }).toString(),
  });

  // SAL duoc XEM lo kho theo WHS-01
  const salLot = await req(salJar, '/app/warehouse/lots');
  record('PHAN QUYEN SAL xem duoc lo kho', salLot.status === 200, `status ${salLot.status}`);

  // SAL khong duoc vao quan tri
  for (const p of ['/app/admin/users', '/app/admin/audit']) {
    const r = await req(salJar, p);
    record(`PHAN QUYEN SAL bi chan ${p}`, r.status === 403, `status ${r.status} (mong doi 403)`);
  }

  // SAL khong POSTED duoc phieu kho (NFR-01: kiem tra o backend, khong chi an nut)
  const { can } = require('../src/lib/rbac');
  const salUser = { roles: ['SAL'] };
  record('PHAN QUYEN SAL khong co quyen whdoc.post', !can(salUser, 'whdoc.post'), 'SAL khong duoc xac nhan phieu kho');
  record('PHAN QUYEN SAL khong co quyen payment.write', !can(salUser, 'payment.write'), 'SAL khong duoc ghi thu');
  record('PHAN QUYEN SAL khong co quyen trip.assign', !can(salUser, 'trip.assign'), 'SAL khong duoc phan xe');

  // 5. Tai khoan bi khoa khong dang nhap duoc
  const lockJar = new Jar();
  const lpage = await req(lockJar, '/auth/login');
  const lm = lpage.text.match(/name="_csrf" value="([^"]+)"/);
  const lockedLogin = await req(lockJar, '/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: lm ? lm[1] : '', username: 'locked', password: 'Locked@12345' }).toString(),
  });
  record('ADM-01 tai khoan khoa khong dang nhap duoc',
    lockedLogin.status === 400, `status ${lockedLogin.status}`);

  // 6. Tra cuu cong khai voi token sai
  const lookupJar = new Jar();
  const lpg = await req(lookupJar, '/tra-cuu');
  const lm2 = lpg.text.match(/name="_csrf" value="([^"]+)"/);
  const badLookup = await req(lookupJar, '/tra-cuu', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: lm2 ? lm2[1] : '', code: 'YC-000000-9999', token: 'sai-token' }).toString(),
  });
  record('PUB-04 token sai bi tu choi', badLookup.status === 404, `status ${badLookup.status}`);

  // 7. CSV export
  const admJar = new Jar();
  const ap = await req(admJar, '/auth/login');
  const am = ap.text.match(/name="_csrf" value="([^"]+)"/);
  await req(admJar, '/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: am ? am[1] : '', username: 'adm', password: 'Adm@12345' }).toString(),
  });

  for (const kind of ['orders', 'receivables', 'schedule', 'stock']) {
    const r = await req(admJar, `/app/admin/export?kind=${kind}`);
    record(`ADM-06 export ${kind}`, r.status === 200 && r.text.length > 0, `status ${r.status}`);
  }

  // Ket qua
  console.log("=".repeat(60));
  if (problems.length === 0) {
    console.log(`SMOKE PASS: ${oks.length}/${oks.length} kiem tra`);
  } else {
    console.log(`SMOKE: ${oks.length} PASS, ${problems.length} FAIL`);
    console.log('');
    for (const p of problems) console.log('  FAIL ' + p);
  }
  console.log("=".repeat(60));
  process.exit(problems.length > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Smoke test loi:', err);
  process.exit(1);
});
