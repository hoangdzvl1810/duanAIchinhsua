'use strict';
/**
 * Opaque-box E2E test harness for logistics-ops.
 * - Spawns isolated server-child.js processes with unique os.tmpdir() DATA_DIR/DB_FILE
 * - Stateful HttpClient with CookieJar, multipart/form/JSON support, and HTML/flash parsers
 * - Binary upload fixtures matching evidence sniffMime rules and UTC+7 time helpers
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const CHILD_ENTRY = path.join(__dirname, 'server-child.js');
const HCM_OFFSET_MS = 7 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Binary Fixtures (matching src/domain/evidence.js magic bytes & 5 MB cap)
// ---------------------------------------------------------------------------

const MINIMAL_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
  'ascii'
);

const MINIMAL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

const MINIMAL_JPG = Buffer.from([
  0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00,
  0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xFF, 0xD9,
]);

const INVALID_EXE = Buffer.from('MZ\x90\x00\x03\x00\x00\x00PE_INVALID_E2E', 'latin1');

function oversizedBuffer(extraBytes = 1024) {
  const padSize = 5 * 1024 * 1024 + extraBytes - MINIMAL_PNG.length;
  return Buffer.concat([MINIMAL_PNG, Buffer.alloc(Math.max(1, padSize), 0x41)]);
}

// ---------------------------------------------------------------------------
// UTC+7 (Asia/Ho_Chi_Minh) Time Helpers
// ---------------------------------------------------------------------------

function pad2(n) {
  return String(n).padStart(2, '0');
}

function fmtHcmDate(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const shifted = new Date(d.getTime() + HCM_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

function fmtHcmLocal(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const shifted = new Date(d.getTime() + HCM_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`
    + `T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
}

function futureIso(days = 2) {
  return new Date(Date.now() + Number(days) * 86400000).toISOString();
}

function pastIso(days = 2) {
  return new Date(Date.now() - Number(days) * 86400000).toISOString();
}

function futureDate(days = 2) {
  return fmtHcmDate(new Date(Date.now() + Number(days) * 86400000));
}

function pastDate(days = 2) {
  return fmtHcmDate(new Date(Date.now() - Number(days) * 86400000));
}

function futureLocalDatetime(hours = 24) {
  return fmtHcmLocal(new Date(Date.now() + Number(hours) * 3600000));
}

function pastLocalDatetime(hours = 24) {
  return fmtHcmLocal(new Date(Date.now() - Number(hours) * 3600000));
}

// ---------------------------------------------------------------------------
// HTML / Form / Flash Parsing Helpers
// ---------------------------------------------------------------------------

function decodeHtmlEntities(str) {
  if (!str) return '';
  return String(str)
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function parseTagAttrs(tag) {
  const attrs = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let started = false;
  let m;
  while ((m = attrRegex.exec(tag)) !== null) {
    if (!started) {
      started = true;
      continue; // skip tag name
    }
    const key = m[1].toLowerCase();
    const rawVal = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : ''));
    attrs[key] = decodeHtmlEntities(rawVal);
  }
  return attrs;
}

function extractFormHtml(html, actionSubstring = null) {
  const source = String(html || '');
  if (!actionSubstring) return source;
  const formRe = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let m;
  while ((m = formRe.exec(source)) !== null) {
    const attrs = parseTagAttrs(`<form ${m[1]}>`);
    const action = attrs.action || '';
    const matches = actionSubstring instanceof RegExp
      ? actionSubstring.test(action)
      : action.includes(String(actionSubstring));
    if (matches) {
      return m[0];
    }
  }
  return '';
}

function extractHiddenInputs(html, actionSubstring = null) {
  const scope = extractFormHtml(html, actionSubstring);
  const out = {};
  const inputRe = /<input\b[^>]*>/gi;
  let m;
  while ((m = inputRe.exec(scope)) !== null) {
    const attrs = parseTagAttrs(m[0]);
    if (String(attrs.type || '').toLowerCase() === 'hidden' && attrs.name) {
      out[attrs.name] = attrs.value !== undefined ? attrs.value : '';
    }
  }
  return out;
}

function extractFormInputs(html, actionSubstring = null) {
  const scope = extractFormHtml(html, actionSubstring);
  const out = {};

  const inputRe = /<input\b[^>]*>/gi;
  let m;
  while ((m = inputRe.exec(scope)) !== null) {
    const attrs = parseTagAttrs(m[0]);
    const name = attrs.name;
    if (!name) continue;
    const type = String(attrs.type || 'text').toLowerCase();
    if (type === 'checkbox' || type === 'radio') {
      if (/\bchecked\b/i.test(m[0])) {
        out[name] = attrs.value !== undefined && attrs.value !== '' ? attrs.value : 'on';
      }
    } else if (type !== 'submit' && type !== 'button' && type !== 'reset') {
      out[name] = attrs.value !== undefined ? attrs.value : '';
    }
  }

  const selectRe = /<select\b([^>]*)>([\s\S]*?)<\/select>/gi;
  while ((m = selectRe.exec(scope)) !== null) {
    const sAttrs = parseTagAttrs(`<select ${m[1]}>`);
    if (!sAttrs.name) continue;
    const optRe = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
    let firstVal = null;
    let selectedVal = null;
    let om;
    while ((om = optRe.exec(m[2])) !== null) {
      const oAttrs = parseTagAttrs(`<option ${om[1]}>`);
      const val = oAttrs.value !== undefined ? oAttrs.value : decodeHtmlEntities(om[2].replace(/<[^>]+>/g, '').trim());
      if (firstVal === null) firstVal = val;
      if (/\bselected\b/i.test(om[0])) {
        selectedVal = val;
      }
    }
    out[sAttrs.name] = selectedVal !== null ? selectedVal : (firstVal !== null ? firstVal : '');
  }

  const taRe = /<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/gi;
  while ((m = taRe.exec(scope)) !== null) {
    const tAttrs = parseTagAttrs(`<textarea ${m[1]}>`);
    if (!tAttrs.name) continue;
    out[tAttrs.name] = decodeHtmlEntities(m[2]);
  }

  return out;
}

function extractCsrf(html) {
  return extractHiddenInputs(html)._csrf || null;
}

function extractFlashByClass(html, flashType) {
  const source = String(html || '');
  const results = [];
  const openRe = new RegExp(
    `<div\\b[^>]*class\\s*=\\s*(?:"[^"]*\\bflash-${flashType}\\b[^"]*"|'[^']*\\bflash-${flashType}\\b[^']*')[^>]*>`,
    'gi'
  );
  let m;
  while ((m = openRe.exec(source)) !== null) {
    const startIdx = m.index + m[0].length;
    let depth = 1;
    let pos = startIdx;
    const tagRe = /<\/?div\b[^>]*>/gi;
    tagRe.lastIndex = startIdx;
    let tm;
    let endIdx = source.length;
    while ((tm = tagRe.exec(source)) !== null) {
      if (tm[0].startsWith('</')) {
        depth -= 1;
        if (depth === 0) {
          endIdx = tm.index;
          pos = tm.index + tm[0].length;
          break;
        }
      } else if (!tm[0].endsWith('/>')) {
        depth += 1;
      }
    }
    const inner = source.slice(startIdx, endIdx);
    const clean = decodeHtmlEntities(
      inner
        .replace(/<\/(?:div|li|p|span|tr)>/gi, '\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
    )
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join(' | ');
    if (clean) results.push(clean);
    openRe.lastIndex = Math.max(pos, startIdx);
  }
  return results;
}

function extractFlashErrors(html) {
  return extractFlashByClass(html, 'error');
}

function extractFlashSuccess(html) {
  return extractFlashByClass(html, 'success');
}

function assertStatus(res, expected, msg = '') {
  const allowed = Array.isArray(expected) ? expected : [expected];
  if (!allowed.includes(res.status)) {
    const flashes = extractFlashErrors(res.text || res.body || '');
    const prefix = msg ? `${msg}: ` : '';
    const detail = flashes.length
      ? ` (flash: ${flashes.join('; ')})`
      : (res.location ? ` (location: ${res.location})` : '');
    throw new assert.AssertionError({
      message: `${prefix}Expected HTTP status ${allowed.join(' or ')}, got ${res.status} on ${res.url}${detail}`,
      actual: res.status,
      expected: allowed.length === 1 ? allowed[0] : allowed,
      operator: 'status',
    });
  }
}

function assertRedirect(res, locationSubstring = '', msg = '') {
  if (res.status < 300 || res.status >= 400) {
    const flashes = extractFlashErrors(res.text || res.body || '');
    const prefix = msg ? `${msg}: ` : '';
    throw new assert.AssertionError({
      message: `${prefix}Expected 3xx redirect, got ${res.status} on ${res.url}${flashes.length ? ` (flash: ${flashes.join('; ')})` : ''}`,
      actual: res.status,
      expected: '3xx redirect',
      operator: 'redirect',
    });
  }
  const loc = res.location || '';
  const matches = locationSubstring instanceof RegExp
    ? locationSubstring.test(loc)
    : loc.includes(String(locationSubstring || ''));
  if (!matches) {
    const prefix = msg ? `${msg}: ` : '';
    throw new assert.AssertionError({
      message: `${prefix}Expected redirect location matching ${String(locationSubstring)}, got "${loc}"`,
      actual: loc,
      expected: String(locationSubstring),
      operator: 'location',
    });
  }
}

// ---------------------------------------------------------------------------
// CookieJar & HttpClient
// ---------------------------------------------------------------------------

class CookieJar {
  constructor() {
    this.map = new Map();
  }

  absorb(headers) {
    if (!headers) return;
    let list = [];
    if (typeof headers.getSetCookie === 'function') {
      list = headers.getSetCookie();
    } else if (typeof headers.get === 'function') {
      const single = headers.get('set-cookie');
      if (single) list = [single];
    }
    for (const raw of list) {
      const parts = String(raw).split(';').map((s) => s.trim());
      if (!parts.length) continue;
      const eqIdx = parts[0].indexOf('=');
      if (eqIdx <= 0) continue;
      const name = parts[0].slice(0, eqIdx).trim();
      const val = parts[0].slice(eqIdx + 1).trim();

      let expired = false;
      for (const attr of parts.slice(1)) {
        const lower = attr.toLowerCase();
        if (lower.startsWith('max-age=')) {
          const sec = Number(attr.slice(8).trim());
          if (!Number.isNaN(sec) && sec <= 0) expired = true;
        } else if (lower.startsWith('expires=')) {
          const ts = Date.parse(attr.slice(8).trim());
          if (!Number.isNaN(ts) && ts <= Date.now()) expired = true;
        }
      }

      if (expired) {
        this.map.delete(name);
      } else {
        this.map.set(name, val);
      }
    }
  }

  header() {
    return Array.from(this.map.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  get(name) {
    return this.map.get(name);
  }

  clear() {
    this.map.clear();
  }
}

class HttpClient {
  constructor(baseUrl) {
    this.baseUrl = String(baseUrl).replace(/\/+$/, '');
    this.cookies = new CookieJar();
    this.cookieJar = this.cookies;
    this.lastResponse = null;
    this.lastBody = '';
    this.lastCsrf = null;
  }

  clearCookies() {
    this.cookies.clear();
  }

  async request(method, urlPath, opts = {}) {
    const followRedirects = Boolean(opts.followRedirects);
    const maxRedirects = opts.maxRedirects ?? 5;

    let currentMethod = String(method || 'GET').toUpperCase();
    let currentUrl = new URL(urlPath, `${this.baseUrl}/`).toString();
    let currentBody = opts.body;
    let currentHeaders = { ...(opts.headers || {}) };

    if (!hasHeaderCaseInsensitive(currentHeaders, 'accept')) {
      currentHeaders.accept = opts.accept === 'json'
        ? 'application/json'
        : (opts.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8');
    }

    let redirects = 0;
    while (true) {
      const reqHeaders = { ...currentHeaders };
      const cookieStr = this.cookies.header();
      if (cookieStr && !hasHeaderCaseInsensitive(reqHeaders, 'cookie')) {
        reqHeaders.cookie = cookieStr;
      }

      const fetchOpts = {
        method: currentMethod,
        headers: reqHeaders,
        redirect: 'manual',
      };
      if (currentBody !== undefined && currentMethod !== 'GET' && currentMethod !== 'HEAD') {
        fetchOpts.body = currentBody;
      }

      const res = await fetch(currentUrl, fetchOpts);
      this.cookies.absorb(res.headers);

      const ab = await res.arrayBuffer();
      const buffer = Buffer.from(ab);
      const text = buffer.toString('utf8');
      const location = res.headers.get('location') || null;

      let json = null;
      const ctype = res.headers.get('content-type') || '';
      const trimmed = text.trim();
      if (ctype.includes('json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try { json = JSON.parse(text); } catch { json = null; }
      }

      const response = {
        status: res.status,
        headers: res.headers,
        location,
        url: currentUrl,
        body: text,
        text,
        buffer,
        json,
      };

      this.lastResponse = response;
      this.lastBody = text;
      const maybeCsrf = extractCsrf(text);
      if (maybeCsrf) this.lastCsrf = maybeCsrf;

      const isRedirect = [301, 302, 303, 307, 308].includes(res.status) && location;
      if (!followRedirects || !isRedirect) {
        return response;
      }

      redirects += 1;
      if (redirects > maxRedirects) {
        throw new Error(`Exceeded maxRedirects (${maxRedirects}) at ${currentUrl} -> ${location}`);
      }

      currentUrl = new URL(location, currentUrl).toString();
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && !['GET', 'HEAD'].includes(currentMethod))) {
        currentMethod = 'GET';
        currentBody = undefined;
        deleteHeaderCaseInsensitive(currentHeaders, 'content-type');
        deleteHeaderCaseInsensitive(currentHeaders, 'content-length');
      }
    }
  }

  get(urlPath, opts = {}) {
    return this.request('GET', urlPath, opts);
  }

  postForm(urlPath, fields = {}, opts = {}) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(fields || {})) {
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) {
        for (const item of v) {
          if (item !== undefined && item !== null) {
            sp.append(k, String(item));
          }
        }
      } else {
        sp.append(k, String(v));
      }
    }
    const headers = { ...(opts.headers || {}) };
    if (!hasHeaderCaseInsensitive(headers, 'content-type')) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
    }
    return this.request('POST', urlPath, { ...opts, headers, body: sp.toString() });
  }

  postJson(urlPath, body = {}, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (!hasHeaderCaseInsensitive(headers, 'content-type')) {
      headers['content-type'] = 'application/json';
    }
    if (!hasHeaderCaseInsensitive(headers, 'accept')) {
      headers.accept = 'application/json';
    }
    if (opts.csrf && !hasHeaderCaseInsensitive(headers, 'x-csrf-token')) {
      headers['x-csrf-token'] = opts.csrf;
    }
    return this.request('POST', urlPath, {
      ...opts,
      accept: headers.accept,
      headers,
      body: JSON.stringify(body ?? {}),
    });
  }

  postMultipart(urlPath, { fields = {}, file = null, fileField = 'file' } = {}, opts = {}) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields || {})) {
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) {
        for (const item of v) {
          if (item !== undefined && item !== null) {
            fd.append(k, String(item));
          }
        }
      } else {
        fd.append(k, String(v));
      }
    }

    if (file) {
      const fField = file.field || fileField || 'file';
      const fMime = file.mime || file.mimeType || 'application/octet-stream';
      const fName = file.filename || 'upload.bin';
      const fBuf = Buffer.isBuffer(file.buffer) ? file.buffer : Buffer.from(file.buffer || '');
      fd.append(fField, new Blob([fBuf], { type: fMime }), fName);
    }

    const headers = { ...(opts.headers || {}) };
    deleteHeaderCaseInsensitive(headers, 'content-type');
    return this.request('POST', urlPath, { ...opts, headers, body: fd });
  }

  extractHiddenInputs(html, actionSubstring = null) {
    return extractHiddenInputs(html, actionSubstring);
  }

  extractFormInputs(html, actionSubstring = null) {
    return extractFormInputs(html, actionSubstring);
  }

  extractCsrf(html) {
    return extractCsrf(html);
  }

  async fetchCsrf(formPath = '/yeu-cau') {
    const res = await this.get(formPath);
    const token = extractCsrf(res.text);
    if (token) this.lastCsrf = token;
    return token;
  }

  async login(username, password, opts = {}) {
    const getRes = await this.get('/auth/login');
    const hidden = extractHiddenInputs(getRes.text, '/auth/login');
    const fields = {
      _csrf: hidden._csrf || '',
      username,
      password,
    };
    if (opts.next !== undefined) {
      fields.next = opts.next;
    } else if (hidden.next !== undefined) {
      fields.next = hidden.next;
    }

    const postRes = await this.postForm('/auth/login', fields, { followRedirects: false });
    if (opts.expectSuccess === false) {
      return postRes;
    }

    assertStatus(postRes, 302, `Login failed for user "${username}"`);
    const target = postRes.location || '/app';
    const afterRes = await this.get(target);
    const postCsrf = extractCsrf(afterRes.text);
    if (postCsrf) this.lastCsrf = postCsrf;

    return {
      status: postRes.status,
      location: postRes.location,
      redirectRes: afterRes,
      body: afterRes.text,
      text: afterRes.text,
      res: postRes,
    };
  }

  async logout() {
    let csrf = this.lastCsrf || extractCsrf(this.lastBody);
    if (!csrf) {
      csrf = await this.fetchCsrf('/app');
    }
    const res = await this.postForm('/auth/logout', { _csrf: csrf || '' }, { followRedirects: false });
    this.cookies.clear();
    this.lastCsrf = null;
    return res;
  }

  extractFlashErrors(html = this.lastBody) {
    return extractFlashErrors(html);
  }

  extractFlashSuccess(html = this.lastBody) {
    return extractFlashSuccess(html);
  }

  assertStatus(res, expected, msg = '') {
    return assertStatus(res, expected, msg);
  }

  assertRedirect(res, locationSubstring = '', msg = '') {
    return assertRedirect(res, locationSubstring, msg);
  }
}

function hasHeaderCaseInsensitive(headers, name) {
  const target = name.toLowerCase();
  return Object.keys(headers).some((k) => k.toLowerCase() === target);
}

function deleteHeaderCaseInsensitive(headers, name) {
  const target = name.toLowerCase();
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === target) delete headers[k];
  }
}

// ---------------------------------------------------------------------------
// Isolated Child Server Lifecycle
// ---------------------------------------------------------------------------

async function rmDirWithRetry(dirPath, maxAttempts = 12, delayMs = 60) {
  if (!dirPath || !fs.existsSync(dirPath)) return;
  let lastErr = null;
  for (let i = 0; i < maxAttempts; i += 1) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      if (!fs.existsSync(dirPath)) return;
    } catch (err) {
      lastErr = err;
      if (!['EBUSY', 'EPERM', 'ENOTEMPTY', 'EACCES'].includes(err.code)) {
        throw err;
      }
    }
    await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
  }
  if (fs.existsSync(dirPath) && lastErr) {
    throw lastErr;
  }
}

function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let done = false;
    const onExit = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      child.removeListener('exit', onExit);
      resolve(false);
    }, timeoutMs);
    child.once('exit', onExit);
  });
}

async function startIsolatedServer({ seedOps = true, env = {}, reuseTmpDir = null } = {}) {
  const tmpDir = reuseTmpDir || fs.mkdtempSync(path.join(os.tmpdir(), 'logistics-e2e-'));
  const dbFile = env.DB_FILE || path.join(tmpDir, 'app.db');

  const childEnv = {
    ...process.env,
    DATA_DIR: tmpDir,
    DB_FILE: dbFile,
    PORT: '0',
    NODE_ENV: 'test',
    SESSION_SECRET: 'e2e-test-session-secret-32bytes-min',
    SEED_OPS: seedOps ? '1' : '0',
  };

  if (!Object.prototype.hasOwnProperty.call(env, 'ALLOW_CSRF_TEST_BYPASS')) {
    delete childEnv.ALLOW_CSRF_TEST_BYPASS;
  }

  for (const [k, v] of Object.entries(env)) {
    if (v === undefined || v === null) {
      delete childEnv[k];
    } else {
      childEnv[k] = String(v);
    }
  }

  const child = spawn(process.execPath, ['--experimental-sqlite', CHILD_ENTRY], {
    cwd: REPO_ROOT,
    env: childEnv,
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
  });

  const stdoutChunks = [];
  const stderrChunks = [];

  const readyInfo = await new Promise((resolve, reject) => {
    let settled = false;
    let lineBuf = '';

    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(bootTimer);
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      reject(err);
    };

    const bootTimer = setTimeout(() => {
      const stderrText = Buffer.concat(stderrChunks).toString('utf8');
      const stdoutText = Buffer.concat(stdoutChunks).toString('utf8');
      fail(new Error(
        `Isolated server boot timed out after 15000ms.\n`
        + `stdout: ${stdoutText || '<empty>'}\n`
        + `stderr: ${stderrText || '<empty>'}`
      ));
    }, 15000);

    child.stdout.on('data', (chunk) => {
      stdoutChunks.push(chunk);
      lineBuf += chunk.toString('utf8');
      const lines = lineBuf.split(/\r?\n/);
      lineBuf = lines.pop() || '';
      for (const line of lines) {
        const m = line.match(/^READY (\{.+\})$/);
        if (m) {
          try {
            const parsed = JSON.parse(m[1]);
            settled = true;
            clearTimeout(bootTimer);
            resolve(parsed);
            return;
          } catch (parseErr) {
            fail(new Error(`Invalid READY JSON "${line}": ${parseErr.message}`));
            return;
          }
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      stderrChunks.push(chunk);
    });

    child.once('error', (err) => {
      fail(new Error(`Failed to spawn server-child.js: ${err.message}`));
    });

    child.once('exit', (code, signal) => {
      if (settled) return;
      const stderrText = Buffer.concat(stderrChunks).toString('utf8');
      const stdoutText = Buffer.concat(stdoutChunks).toString('utf8');
      fail(new Error(
        `server-child.js exited prematurely (code=${code}, signal=${signal}).\n`
        + `stdout: ${stdoutText || '<empty>'}\n`
        + `stderr: ${stderrText || '<empty>'}`
      ));
    });
  });

  const port = Number(readyInfo.port);
  const baseUrl = `http://127.0.0.1:${port}`;
  let stopped = false;

  async function stop(keepFiles = false) {
    if (!stopped) {
      stopped = true;
      try {
        if (child.connected) child.send('shutdown');
      } catch { /* ignore */ }
      try {
        if (child.stdin && !child.stdin.destroyed) child.stdin.end();
      } catch { /* ignore */ }

      const exitedGracefully = await waitForExit(child, 3000);
      if (!exitedGracefully) {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
        await waitForExit(child, 2000);
      }
    }

    if (!keepFiles) {
      await rmDirWithRetry(tmpDir);
    }
  }

  async function restart(newOpts = {}) {
    await stop(true);
    const mergedEnv = newOpts.env ? { ...env, ...newOpts.env } : env;
    const nextSeedOps = newOpts.seedOps !== undefined ? newOpts.seedOps : seedOps;
    return startIsolatedServer({
      ...newOpts,
      seedOps: nextSeedOps,
      env: mergedEnv,
      reuseTmpDir: tmpDir,
    });
  }

  function queryDb(sql, params = []) {
    const db = new DatabaseSync(dbFile);
    try {
      db.exec('PRAGMA busy_timeout = 5000');
      const args = Array.isArray(params) ? params : [params];
      return db.prepare(sql).all(...args);
    } finally {
      db.close();
    }
  }

  function execDb(sql, params = []) {
    const db = new DatabaseSync(dbFile);
    try {
      db.exec('PRAGMA busy_timeout = 5000');
      const args = Array.isArray(params) ? params : [params];
      return db.prepare(sql).run(...args);
    } finally {
      db.close();
    }
  }

  return {
    baseUrl,
    port,
    pid: readyInfo.pid,
    tmpDir,
    dbFile,
    stop,
    restart,
    client: () => new HttpClient(baseUrl),
    queryDb,
    execDb,
  };
}

module.exports = {
  startIsolatedServer,
  HttpClient,
  CookieJar,
  // HTML & assertions
  decodeHtmlEntities,
  parseTagAttrs,
  extractFormHtml,
  extractHiddenInputs,
  extractFormInputs,
  extractCsrf,
  extractFlashErrors,
  extractFlashSuccess,
  assertStatus,
  assertRedirect,
  // Binary upload fixtures
  MINIMAL_PDF,
  MINIMAL_PNG,
  MINIMAL_JPG,
  INVALID_EXE,
  oversizedBuffer,
  // UTC+7 time helpers
  fmtHcmDate,
  fmtHcmLocal,
  futureIso,
  pastIso,
  futureDate,
  pastDate,
  futureLocalDatetime,
  pastLocalDatetime,
};
