'use strict';
/**
 * Lam sach HTML tu CMS truoc khi luu (PUB-05, NFR-12).
 *
 * Chien luoc: allowlist - chi giu the/thuoc tinh da biet. Moi thu khac bi bo:
 * - <script>/<style>/<iframe>/<object>/<embed> bi loai bo ca phan than;
 * - thuoc tinh on* (onclick, onerror...) va style khong duoc phep;
 * - href chi chap nhan duong dan tuong doi hoac http/https/mailto
 *   (chan javascript:, data:, vbscript:, file:).
 *
 * Seed hien tai co "<br>" trong trang lien he nen allowlist phai giu <br>.
 */

/** The duoc phep giu lai. */
const ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'em', 'b', 'i', 'ul', 'ol', 'li', 'h2', 'h3', 'a',
]);

/** The tu dong (khong co the dong). */
const VOID_TAGS = new Set(['br']);

/** Thuoc tinh duoc phep theo tung the. */
const ALLOWED_ATTRS = { a: ['href'] };

/** Cac the bi xoa ca noi dung ben trong. */
const DANGEROUS_BLOCKS = ['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'svg'];

/** Xoa the va toan bo noi dung ben trong (ke ca the khong dong). */
function stripBlocks(html, tagNames) {
  let out = html;
  for (const tag of tagNames) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi'), '');
    out = out.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi'), '');
  }
  return out;
}

/**
 * Escape phan van ban, nhung khong escape lai cac entity da co
 * (&amp;, &#39;, &nbsp;...) de tranh double-escape noi dung cu.
 */
function escapeText(text) {
  return String(text)
    .replace(/&(?!#\d+;|#x[0-9a-fA-F]+;|[a-zA-Z][a-zA-Z0-9]*;)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Bang entity ten pho bien ma trinh duyet van decode trong gia tri thuoc tinh. */
const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  colon: ':', sol: '/', bsol: '\\', tab: '\t', newline: '\n',
  lpar: '(', rpar: ')', num: '#', percnt: '%', period: '.', comma: ',',
  lowbar: '_', hyphen: '-', equals: '=', plus: '+', excl: '!',
  commat: '@', dollar: '$', ast: '*', quest: '?', semi: ';', vert: '|',
};

/** Doi mot ma code point thanh ky tu, an toan voi gia tri rac. */
function fromCodePoint(code, fallback) {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return fallback;
  return String.fromCodePoint(code);
}

/** Decode entity MOT vong (numeric thap phan, hex va cac ten pho bien). */
function decodeOnce(text) {
  return String(text)
    .replace(/&#x([0-9a-fA-F]+);/g, (m, hex) => fromCodePoint(parseInt(hex, 16), m))
    .replace(/&#(\d+);/g, (m, dec) => fromCodePoint(Number(dec), m))
    .replace(/&([a-zA-Z][a-zA-Z0-9]*);/g, (m, name) => {
      const v = NAMED_ENTITIES[name.toLowerCase()];
      return v === undefined ? m : v;
    });
}

/**
 * P1-3b: decode entity toi da `rounds` vong (mac dinh 2) de bat cac kieu
 * lam roi bo loc nhu "&#106;avascript:", "javascript&colon;", "&amp;#106;...".
 */
function decodeEntities(text, rounds = 2) {
  let out = String(text);
  for (let i = 0; i < rounds; i += 1) {
    const next = decodeOnce(out);
    if (next === out) return out;
    out = next;
  }
  return out;
}

/** Con lai entity chua decode duoc? (khong xac dinh duoc thi phai tu choi) */
function hasEntity(text) {
  return /&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/.test(String(text));
}

/**
 * Loc href.
 *
 * P1-3b: trinh duyet decode entity SAU khi parse HTML, nen phai decode truoc
 * roi moi kiem scheme. Neu chi kiem chuoi raw thi "&#106;avascript:alert(1)"
 * lot qua bo loc va thanh "javascript:alert(1)" khi trinh duyet chay.
 *
 * Chien luoc (chon cach chat): sau khi decode + bo ky tu dieu khien/khoang
 * trang + lowercase, CHI chap nhan:
 *   - http:// hoac https://
 *   - mailto:
 *   - duong dan tuyet doi bat dau bang "/" hoac neo "#"
 *   - duong dan tuong doi khong co scheme
 * Moi scheme khac (javascript, data, vbscript, file, blob...) => bo thuoc tinh.
 */
function safeHref(value) {
  const raw = String(value === null || value === undefined ? '' : value).trim();
  if (raw === '') return null;

  const decoded = decodeEntities(raw, 2);
  // Sau 2 vong ma van con entity => khong xac dinh duoc dich => tu choi
  if (hasEntity(decoded)) return null;

  const compact = decoded.replace(/[\u0000-\u0020\u007f]+/g, '').toLowerCase();
  if (compact === '') return null;

  // Scheme duoc phep
  if (/^(https?:\/\/|mailto:)/.test(compact)) return decoded.trim();
  // Duong dan tuyet doi / neo trong trang
  if (/^[/#]/.test(compact)) return decoded.trim();
  // Con lai: neu co dang "scheme:" thi la scheme la => tu choi
  if (/^[a-z][a-z0-9+.-]*:/.test(compact)) return null;
  // Khong bat dau bang ':' (co the bi nham la phan tach scheme, vd ":javascript:")
  if (compact.startsWith(':')) return null;
  // Duong dan tuong doi khong co scheme
  return decoded.trim();
}

/** Doc cac cap thuoc tinh trong phan sau ten the. */
function parseAttrs(text) {
  const attrs = [];
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m = re.exec(text);
  while (m) {
    const value = m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : m[5]);
    attrs.push({ name: m[1].toLowerCase(), value });
    m = re.exec(text);
  }
  return attrs;
}

/** Dung lai the mo chi voi thuoc tinh nam trong allowlist. */
function buildOpenTag(name, rawAttrs) {
  const allowed = ALLOWED_ATTRS[name] || [];
  const parts = [];
  for (const attr of parseAttrs(rawAttrs)) {
    if (!allowed.includes(attr.name)) continue;
    if (attr.name === 'href') {
      const href = safeHref(attr.value);
      if (!href) continue;
      parts.push(`href="${escapeText(href).replace(/"/g, '&quot;')}"`);
    }
  }
  return `<${name}${parts.length ? ' ' + parts.join(' ') : ''}>`;
}

/**
 * Lam sach mot doan HTML. Tra ve chuoi HTML chi con the trong allowlist.
 * Khong bao gio tra ve <script>/thuoc tinh su kien.
 */
function sanitizeHtml(input) {
  if (input === null || input === undefined) return '';
  let html = String(input);
  if (html.trim() === '') return '';

  // 1. Bo comment HTML va cac khoi nguy hiem (ke ca noi dung ben trong)
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  html = stripBlocks(html, DANGEROUS_BLOCKS);

  // 2. Duyet tung the, giu the trong allowlist, escape toan bo phan van ban
  const out = [];
  let index = 0;
  const tagRe = /<[^>]*>/g;
  let m = tagRe.exec(html);
  while (m !== null) {
    out.push(escapeText(html.slice(index, m.index)));
    const tag = m[0];
    index = m.index + tag.length;
    m = tagRe.exec(html);

    const nameMatch = tag.match(/^<\s*\/?\s*([a-zA-Z][a-zA-Z0-9]*)/);
    if (!nameMatch) continue;
    const name = nameMatch[1].toLowerCase();
    if (!ALLOWED_TAGS.has(name)) continue;

    if (/^<\s*\//.test(tag)) {
      if (!VOID_TAGS.has(name)) out.push(`</${name}>`);
      continue;
    }
    const inner = tag
      .replace(/^<\s*[a-zA-Z][a-zA-Z0-9]*/, '')
      .replace(/\/?>$/, '');
    out.push(buildOpenTag(name, inner));
  }
  out.push(escapeText(html.slice(index)));

  return out.join('').trim();
}

module.exports = { sanitizeHtml, safeHref, decodeEntities, ALLOWED_TAGS };
