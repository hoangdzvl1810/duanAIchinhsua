'use strict';
/**
 * Reusable opaque-box HTTP workflow fixtures for E2E tests.
 * Zero src/ imports — interacts strictly via HTTP and HTML parsing.
 */

const assert = require('node:assert/strict');
const harness = require('./harness');

const HCM_OFFSET_MS = 7 * 60 * 60 * 1000;

const ROLE_CREDS = Object.freeze({
  SAL:    { username: 'sal',    password: 'Sal@12345',    roles: ['SAL'],        status: 'ACTIVE' },
  DSP:    { username: 'dsp',    password: 'Dsp@12345',    roles: ['DSP'],        status: 'ACTIVE' },
  WHS:    { username: 'whs',    password: 'Whs@12345',    roles: ['WHS'],        status: 'ACTIVE' },
  FIN:    { username: 'fin',    password: 'Fin@12345',    roles: ['FIN'],        status: 'ACTIVE' },
  MGR:    { username: 'mgr',    password: 'Mgr@12345',    roles: ['MGR'],        status: 'ACTIVE' },
  ADM:    { username: 'adm',    password: 'Adm@12345',    roles: ['ADM'],        status: 'ACTIVE' },
  DUAL:   { username: 'dual',   password: 'Dual@12345',   roles: ['SAL', 'WHS'], status: 'ACTIVE' },
  LOCKED: { username: 'locked', password: 'Locked@12345', roles: ['SAL'],        status: 'LOCKED' },
});

let phoneCounter = 0;

function resolveCreds(roleOrUser) {
  if (!roleOrUser) {
    throw new Error('resolveCreds requires a role key or { username, password } object');
  }
  if (typeof roleOrUser === 'object') {
    if (!roleOrUser.username || roleOrUser.password === undefined) {
      throw new Error('Credential object must have username and password');
    }
    return { username: roleOrUser.username, password: roleOrUser.password };
  }
  const key = String(roleOrUser).trim().toUpperCase();
  if (ROLE_CREDS[key]) return ROLE_CREDS[key];
  const byUsername = Object.values(ROLE_CREDS).find(
    (c) => c.username.toLowerCase() === String(roleOrUser).trim().toLowerCase()
  );
  if (byUsername) return byUsername;
  throw new Error(`Unknown seeded role/user: "${roleOrUser}"`);
}

// ---------------------------------------------------------------------------
// Local UTC+7 Time Helpers (zero src/ imports)
// ---------------------------------------------------------------------------

function pad2(n) {
  return String(n).padStart(2, '0');
}

function addDaysIso(days = 0, baseMs = Date.now()) {
  return new Date(baseMs + Number(days) * 86400000).toISOString();
}

function toLocalDate(iso) {
  const d = iso instanceof Date ? iso : new Date(iso);
  const shifted = new Date(d.getTime() + HCM_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

function toLocalDateTime(iso) {
  const d = iso instanceof Date ? iso : new Date(iso);
  const shifted = new Date(d.getTime() + HCM_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`
    + `T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
}

// ---------------------------------------------------------------------------
// HTML / Form / ID Parsing Helpers
// ---------------------------------------------------------------------------

function extractFormBlock(html, actionPattern) {
  return harness.extractFormHtml(html, actionPattern);
}

function extractHiddenInputs(html, actionPattern = null) {
  return harness.extractHiddenInputs(html, actionPattern);
}

function hasMultipartForm(html, actionPattern) {
  const block = extractFormBlock(html, actionPattern);
  if (!block) return false;
  const openTagMatch = block.match(/<form\b[^>]*>/i);
  if (!openTagMatch) return false;
  const attrs = harness.parseTagAttrs(openTagMatch[0]);
  return String(attrs.enctype || '').toLowerCase().includes('multipart/form-data');
}

function hasFormField(html, actionPattern, fieldName) {
  const block = extractFormBlock(html, actionPattern);
  if (!block) return false;
  const escaped = String(fieldName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\bname\\s*=\\s*(?:"${escaped}"|'${escaped}'|${escaped}\\b)`, 'i');
  return re.test(block);
}

function parseIdFromLocation(location, pattern = /\/(\d+)(?:[?#]|$)/) {
  if (!location) {
    throw new Error(`Expected Location header matching ${pattern}, got empty/null`);
  }
  const m = String(location).match(pattern);
  if (!m) {
    throw new Error(`Location "${location}" did not match expected pattern ${pattern}`);
  }
  return Number(m[1]);
}

function findLinkId(html, pattern) {
  const m = String(html || '').match(pattern);
  return m ? Number(m[1]) : null;
}

function extractFlash(html) {
  return {
    errors: harness.extractFlashErrors(html),
    successes: harness.extractFlashSuccess(html),
  };
}

// ---------------------------------------------------------------------------
// Reusable HTTP Workflow Fixtures
// ---------------------------------------------------------------------------

async function loginAs(server, roleOrUser, opts = {}) {
  const { username, password } = resolveCreds(roleOrUser);
  const client = server.client();

  if (opts.allowFailure) {
    await client.login(username, password, { expectSuccess: false, next: opts.next });
    return client;
  }

  const loginRes = await client.login(username, password, {
    expectSuccess: true,
    next: opts.next,
  });

  const loc = String(loginRes.location || '');
  if (opts.primeCsrf !== false && !loc.includes('/auth/change-password')) {
    await client.fetchCsrf(opts.primePath || '/app');
  }

  return client;
}

async function submitPublicRequest(client, serviceType = 'TRANSPORT', overrides = {}, opts = {}) {
  const type = String(serviceType || 'TRANSPORT').toUpperCase();
  const formRes = await client.get(`/yeu-cau?dich_vu=${encodeURIComponent(type)}`);
  harness.assertStatus(formRes, 200, 'GET /yeu-cau form');

  const hidden = extractHiddenInputs(formRes.text, '/yeu-cau');
  const submitKey = overrides.submit_key
    ?? hidden.submit_key
    ?? `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const fields = {
    _csrf: hidden._csrf || '',
    submit_key: submitKey,
    service_type: type,
    customer_name: 'Cong ty E2E Logistics',
    contact_name: 'Nguyen Van E2E',
    phone: '0901234567',
    email: 'e2e@example.vn',
    note: 'Yeu cau tao tu E2E fixture',
  };

  if (overrides.consent !== false && overrides.consent !== null && overrides.consent !== '') {
    fields.consent = '1';
  }

  if (type === 'TRANSPORT') {
    Object.assign(fields, {
      pickup_address: 'Kho Song Than, Binh Duong',
      delivery_address: 'Cang Cat Lai, TP. HCM',
      cargo_desc: 'Hang tieu dung dong thung',
      weight_kg: '1200',
      pickup_at: toLocalDateTime(addDaysIso(3)),
      volume_note: '4 m3',
      storage_note: '',
    });
  } else if (type === 'RENTAL') {
    Object.assign(fields, {
      vehicle_type: 'Xe tai trung',
      capacity_kg: '2000',
      start_at: toLocalDateTime(addDaysIso(4)),
      end_at: toLocalDateTime(addDaysIso(6)),
      purpose: 'Van chuyen noi bo',
    });
  } else if (type === 'WAREHOUSE') {
    Object.assign(fields, {
      cargo_desc: 'Hang pallet luu kho ngan han',
      item_name: ['Kien hang A'],
      item_unit: ['kien'],
      item_qty: ['50'],
      expected_in_at: toLocalDateTime(addDaysIso(3)),
      expected_out_at: toLocalDate(addDaysIso(10)),
      weight_kg: '',
    });
  }

  for (const [k, v] of Object.entries(overrides || {})) {
    if (k === 'items' && Array.isArray(v)) {
      fields.item_name = v.map((it) => String(it.item_name ?? it.name ?? ''));
      fields.item_unit = v.map((it) => String(it.unit ?? it.item_unit ?? ''));
      fields.item_qty = v.map((it) => String(it.qty ?? it.item_qty ?? ''));
      continue;
    }
    if (v === undefined || v === null) {
      delete fields[k];
    } else {
      fields[k] = v;
    }
  }

  const res = await client.postForm('/yeu-cau', fields, { followRedirects: false });
  const code = (res.text.match(/YC-\d{6}-\d{4}/) || [])[0] || null;
  const tokenMatch = res.text.match(/class=["'][^"']*\btoken-box\b[^"']*["'][^>]*>([^<]+)</i);
  const token = tokenMatch ? harness.decodeHtmlEntities(tokenMatch[1]).trim() : null;

  if (!opts.raw) {
    harness.assertStatus(res, 200, `POST /yeu-cau (${type})`);
    assert.ok(code, `Expected YC-... request code in /yeu-cau response HTML`);
    assert.ok(token, `Expected .token-box lookup token in /yeu-cau response HTML`);
  }

  return {
    res,
    status: res.status,
    code,
    token,
    submitKey: fields.submit_key,
  };
}

async function createCustomer(salClient, overrides = {}, opts = {}) {
  const newRes = await salClient.get('/app/sales/customers/new');
  harness.assertStatus(newRes, 200, 'GET /app/sales/customers/new');
  const hidden = extractHiddenInputs(newRes.text, '/app/sales/customers');

  phoneCounter += 1;
  const uniquePhone = `09${String(10000000 + ((Date.now() + phoneCounter) % 89999999)).slice(0, 8)}`;

  const fields = {
    _csrf: hidden._csrf || salClient.lastCsrf || '',
    type: 'BUSINESS',
    name: `Cong ty Khach E2E ${phoneCounter}`,
    contact_name: 'Tran Dai Dien',
    phone: uniquePhone,
    email: `khach${phoneCounter}@example.vn`,
    address: '123 Le Loi, Q.1, TP. HCM',
  };

  for (const [k, v] of Object.entries(overrides || {})) {
    if (v === undefined || v === null) {
      delete fields[k];
    } else {
      fields[k] = v;
    }
  }

  const res = await salClient.postForm('/app/sales/customers', fields, { followRedirects: false });
  let customerId = null;
  if (!opts.raw && !overrides._raw) {
    harness.assertRedirect(res, /\/app\/sales\/customers\/\d+/, 'POST /app/sales/customers');
    customerId = parseIdFromLocation(res.location, /\/app\/sales\/customers\/(\d+)/);
  } else if (res.location && /\/app\/sales\/customers\/\d+/.test(res.location)) {
    customerId = parseIdFromLocation(res.location, /\/app\/sales\/customers\/(\d+)/);
  }

  return {
    customerId,
    res,
    phone: fields.phone,
  };
}

async function linkCustomerToRequest(salClient, requestId, customerId, opts = {}) {
  const detailRes = await salClient.get(`/app/sales/requests/${requestId}`);
  harness.assertStatus(detailRes, 200, `GET /app/sales/requests/${requestId}`);

  const hidden = extractHiddenInputs(detailRes.text, '/link-customer');
  const fields = {
    ...hidden,
    _csrf: hidden._csrf || salClient.lastCsrf || '',
    customer_id: String(customerId),
  };

  const res = await salClient.postForm(
    `/app/sales/requests/${requestId}/link-customer`,
    fields,
    { followRedirects: false }
  );

  if (!opts.raw) {
    harness.assertStatus(res, 302, `POST /app/sales/requests/${requestId}/link-customer`);
  }
  return res;
}

async function createAndSendQuote(salClient, requestId, lines = null, opts = {}) {
  const quoteLines = Array.isArray(lines) && lines.length
    ? lines
    : [{ description: 'Cuoc dich vu E2E', qty: '1', unit_price: '2000000' }];

  const formRes = await salClient.get(`/app/sales/requests/${requestId}/quotes/new`);
  harness.assertStatus(formRes, 200, `GET /app/sales/requests/${requestId}/quotes/new`);
  const hidden = extractHiddenInputs(formRes.text, '/quotes');

  const fields = {
    ...hidden,
    _csrf: hidden._csrf || salClient.lastCsrf || '',
    valid_until: opts.valid_until || toLocalDate(addDaysIso(7)),
    terms: opts.terms ?? 'Thanh toan trong 15 ngay ke tu ngay hoan tat',
    line_description: quoteLines.map((l) => String(l.description ?? l.desc ?? '')),
    line_qty: quoteLines.map((l) => String(l.qty ?? '1')),
    line_unit_price: quoteLines.map((l) => String(l.unit_price ?? l.unitPrice ?? '0')),
  };

  const createRes = await salClient.postForm(
    `/app/sales/requests/${requestId}/quotes`,
    fields,
    { followRedirects: false }
  );

  if (opts.raw) {
    return { quoteId: null, createRes, sendRes: null };
  }

  harness.assertRedirect(createRes, /\/app\/sales\/quotes\/\d+/, 'Create quote');
  const quoteId = parseIdFromLocation(createRes.location, /\/app\/sales\/quotes\/(\d+)/);

  let sendRes = null;
  if (opts.send !== false) {
    const detailRes = await salClient.get(`/app/sales/quotes/${quoteId}`);
    harness.assertStatus(detailRes, 200, `GET /app/sales/quotes/${quoteId}`);
    const sendHidden = extractHiddenInputs(detailRes.text, '/send');
    sendRes = await salClient.postForm(
      `/app/sales/quotes/${quoteId}/send`,
      { ...sendHidden, _csrf: sendHidden._csrf || salClient.lastCsrf || '' },
      { followRedirects: false }
    );
    harness.assertStatus(sendRes, 302, `Send quote #${quoteId}`);
  }

  return { quoteId, createRes, sendRes };
}

async function acceptQuote(salClient, quoteId, opts = {}) {
  const detailRes = await salClient.get(`/app/sales/quotes/${quoteId}`);
  harness.assertStatus(detailRes, 200, `GET /app/sales/quotes/${quoteId}`);

  const acceptPath = `/app/sales/quotes/${quoteId}/accept`;
  const hidden = extractHiddenInputs(detailRes.text, '/accept');
  const isMultipart = Boolean(opts.file) || hasMultipartForm(detailRes.text, '/accept');

  const fields = {
    ...hidden,
    _csrf: hidden._csrf || salClient.lastCsrf || '',
    evidence: opts.evidence ?? 'Email xac nhan cua khach hang',
    due_date: opts.due_date ?? toLocalDate(addDaysIso(15)),
    committed_start: opts.committed_start !== undefined
      ? opts.committed_start
      : toLocalDateTime(addDaysIso(2)),
    committed_end: opts.committed_end !== undefined
      ? opts.committed_end
      : toLocalDateTime(addDaysIso(4)),
  };

  if (opts.response_channel !== undefined || hasFormField(detailRes.text, '/accept', 'response_channel')) {
    fields.response_channel = opts.response_channel ?? 'EMAIL';
  }

  for (const [k, v] of Object.entries(opts.extraFields || {})) {
    if (v === undefined || v === null) delete fields[k];
    else fields[k] = v;
  }

  const res = isMultipart
    ? await salClient.postMultipart(acceptPath, { fields, file: opts.file || null }, { followRedirects: false })
    : await salClient.postForm(acceptPath, fields, { followRedirects: false });

  if (opts.raw) {
    return { orderId: null, res };
  }

  harness.assertRedirect(res, /\/app\/sales\/orders\/\d+/, `Accept quote #${quoteId}`);
  const orderId = parseIdFromLocation(res.location, /\/app\/sales\/orders\/(\d+)/);
  return { orderId, res };
}

function inferCsrfPathFromEvidenceUrl(url) {
  let m = String(url).match(/\/trips\/(\d+)\/evidence/);
  if (m) return `/app/dispatch/trips/${m[1]}`;
  m = String(url).match(/\/rentals\/(\d+)\/evidence/);
  if (m) return `/app/dispatch/rentals/${m[1]}`;
  m = String(url).match(/\/docs\/(\d+)\/evidence/);
  if (m) return `/app/warehouse/docs/${m[1]}`;
  m = String(url).match(/\/quotes\/(\d+)\//);
  if (m) return `/app/sales/quotes/${m[1]}`;
  return null;
}

async function uploadEvidence(
  client,
  url,
  phase,
  buf,
  filename = 'evidence.png',
  mimeType = 'image/png',
  opts = {}
) {
  const csrfPath = opts.csrfPath !== undefined ? opts.csrfPath : inferCsrfPathFromEvidenceUrl(url);
  let csrf = opts._csrf || null;
  if (!csrf && csrfPath) {
    csrf = await client.fetchCsrf(csrfPath);
  }
  if (!csrf) {
    csrf = client.lastCsrf || '';
  }

  const fields = {
    _csrf: csrf,
    ...(opts.extraFields || {}),
  };
  if (phase !== undefined && phase !== null && phase !== '') {
    fields.phase = phase;
  }

  const filePayload = buf === null
    ? null
    : {
        field: opts.fileField || 'file',
        buffer: buf,
        filename,
        mimeType,
      };

  const res = await client.postMultipart(url, { fields, file: filePayload }, { followRedirects: false });
  if (!opts.raw) {
    harness.assertStatus(res, 302, `Upload evidence to ${url}`);
  }
  return res;
}

async function getOrderOperationalLinks(client, orderId) {
  const res = await client.get(`/app/sales/orders/${orderId}`);
  harness.assertStatus(res, 200, `GET /app/sales/orders/${orderId}`);
  const html = res.text;
  return {
    res,
    tripId: findLinkId(html, /\/app\/dispatch\/trips\/(\d+)/),
    rentalId: findLinkId(html, /\/app\/dispatch\/rentals\/(\d+)/),
    lotId: findLinkId(html, /\/app\/warehouse\/lots\/(\d+)/),
    orderCode: (html.match(/DH-\d{6}-\d{4}/) || [])[0] || null,
  };
}

module.exports = {
  ROLE_CREDS,
  resolveCreds,
  // Time helpers
  addDaysIso,
  toLocalDate,
  toLocalDateTime,
  // Parsing helpers
  extractFormBlock,
  extractHiddenInputs,
  hasMultipartForm,
  hasFormField,
  parseIdFromLocation,
  findLinkId,
  extractFlash,
  // Workflow helpers
  loginAs,
  submitPublicRequest,
  createCustomer,
  linkCustomerToRequest,
  createAndSendQuote,
  acceptQuote,
  uploadEvidence,
  getOrderOperationalLinks,
};
