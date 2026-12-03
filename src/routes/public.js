'use strict';
/**
 * Public website: PUB-01..05.
 * NFR-03: tra cuu cong khai can ma ho so + token >= 128 bit, luu dang bam,
 * token khong o URL/log, chan tam sau 10 lan sai/IP/15 phut.
 * NFR-12: gioi han 5 yeu cau/IP/10 phut.
 */

const crypto = require('node:crypto');
const express = require('express');
const { nowIso } = require('../lib/time');
const { E, ruleError } = require('../lib/errors');
const guards = require('../lib/guards');
const sales = require('../domain/sales');
const { tx } = require('../db');

const LOOKUP_MAX_FAIL = 10;
const LOOKUP_WINDOW_MIN = 15;
const SUBMIT_MAX = 5;
const SUBMIT_WINDOW_MIN = 10;

/** NFR-03: token ngau nhien >= 128 bit, luu dang bam. */
function generateToken() {
  const raw = crypto.randomBytes(24).toString('base64url'); // 192 bit
  return { raw, hash: hashToken(raw) };
}

function hashToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

function clientIp(req) {
  return (req.ip || req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
}

module.exports = function publicRoutes(db) {
  const router = express.Router();

  const published = (slug) => db.prepare(
    "SELECT * FROM content_pages WHERE slug = ? AND status = 'PUBLISHED'"
  ).get(slug);

  const publishedByService = (service) => db.prepare(
    "SELECT * FROM content_pages WHERE service = ? AND page_type = 'SERVICE' AND status = 'PUBLISHED'"
  ).get(service);

  // ---------------------------------------------------------- PUB-01
  router.get('/', (req, res) => {
    const home = published('home');
    const services = ['TRANSPORT', 'RENTAL', 'WAREHOUSE']
      .map((s) => publishedByService(s)).filter(Boolean);
    const faqs = db.prepare(
      "SELECT * FROM content_pages WHERE page_type = 'FAQ' AND status = 'PUBLISHED' ORDER BY id"
    ).all();
    res.render('public/home', { title: 'Trang chủ', home, services, faqs });
  });

  router.get('/gioi-thieu', (req, res) => {
    const page = published('about');
    if (!page) throw E.NOT_FOUND('trang');
    res.render('public/page', { title: page.title, page });
  });

  router.get('/dich-vu', (req, res) => {
    const services = ['TRANSPORT', 'RENTAL', 'WAREHOUSE']
      .map((s) => publishedByService(s)).filter(Boolean);
    res.render('public/services', { title: 'Dich vu', services });
  });

  // PUB-01: noi dung nhap/an khong hien thi du truy cap truc tiep duong dan
  router.get('/dich-vu/:service', (req, res) => {
    const service = String(req.params.service || '').toUpperCase();
    if (!sales.SERVICE_TYPES.includes(service)) throw E.NOT_FOUND('dich vu');
    const page = publishedByService(service);
    if (!page) throw E.NOT_FOUND('dich vu');
    const vehicles = db.prepare("SELECT * FROM vehicles WHERE status = 'ACTIVE' ORDER BY capacity_kg").all();
    res.render('public/service-detail', { title: page.title, page, service, vehicles });
  });

  router.get('/lien-he', (req, res) => {
    const page = published('contact');
    res.render('public/contact', { title: 'Liên hệ', page });
  });

  router.post('/lien-he', (req, res, next) => {
    try {
      guards.enforce(db, `contact:${clientIp(req)}`, 5, 10,
        'Bạn đã gửi quá nhiều tin nhắn. Vui lòng thử lại sau ít phút.');
      const name = String(req.body.name || '').trim();
      const phone = String(req.body.phone || '').trim();
      const message = String(req.body.message || '').trim();
      if (!name || !phone || !message) {
        req.flash('error', 'Vui lòng điền đầy đủ Họ tên, Số điện thoại và Nội dung liên hệ.');
        return res.redirect('/lien-he');
      }
      req.flash('success', 'Cảm ơn bạn đã liên hệ! Bộ phận tư vấn Logistics Ops sẽ phản hồi trong thời gian sớm nhất.');
      return res.redirect('/lien-he');
    } catch (err) {
      return next(err);
    }
  });

  // ---------------------------------------------------------- PUB-02
  router.get('/yeu-cau', (req, res) => {
    const service = String(req.query.dich_vu || '').toUpperCase();
    res.render('public/request-form', {
      title: 'Gửi yêu cầu dịch vụ',
      service: sales.SERVICE_TYPES.includes(service) ? service : '',
      values: {},
      errors: [],
    });
  });

  router.post('/yeu-cau', (req, res, next) => {
    try {
      // NFR-12: gioi han 5 yeu cau/IP/10 phut
      guards.enforce(db, `submit:${clientIp(req)}`, SUBMIT_MAX, SUBMIT_WINDOW_MIN,
        'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.');

      if (!req.body.consent) {
        throw E.VALIDATION('Vui lòng xác nhận đã đọc thông tin sử dụng dữ liệu liên hệ', 'consent');
      }

      const serviceType = String(req.body.service_type || '').toUpperCase();
      const payload = buildPayload(serviceType, req.body);

      // PUB-02: gui lai cung lan gui chi tao mot ho so
      const submitKey = req.body.submit_key || null;

      const result = tx(db, () => {
        return guards.once(db, 'public.submit_request', submitKey, () => {
          const id = sales.createRequest(db, {
            service_type: serviceType,
            source: 'WEBSITE',
            customer_name: req.body.customer_name,
            contact_name: req.body.contact_name,
            phone: req.body.phone,
            email: req.body.email,
            note: req.body.note,
            payload,
          }, null);

          const { raw, hash } = generateToken();
          db.prepare(`
            UPDATE service_requests SET lookup_token_hash = ?, token_issued_at = ? WHERE id = ?
          `).run(hash, nowIso(), id);

          const row = db.prepare('SELECT * FROM service_requests WHERE id = ?').get(id);
          return { id, code: row.code, token: raw };
        });
      });

      // PUB-03: hien thi ma + token mot lan, khong ghi vao URL
      res.render('public/request-success', {
        title: 'Đã tiếp nhận yêu cầu',
        code: result.code,
        token: result.token,
        request: db.prepare('SELECT * FROM service_requests WHERE id = ?').get(result.id),
      });
    } catch (err) {
      if (err instanceof E.VALIDATION.constructor || err.code === 'VALIDATION') {
        return res.status(400).render('public/request-form', {
          title: 'Gửi yêu cầu dịch vụ',
          service: String(req.body.service_type || '').toUpperCase(),
          values: req.body,
          errors: [{ field: err.field, message: err.message }],
        });
      }
      next(err);
    }
  });

  // ---------------------------------------------------------- PUB-04
  router.get('/tra-cuu', (req, res) => {
    res.render('public/lookup', { title: 'Tra cứu tiến độ', result: null, error: null });
  });

  router.post('/tra-cuu', (req, res, next) => {
    try {
      const ip = clientIp(req);
      // NFR-03: chan tam sau 10 lan THAT BAI/IP/15 phut.
      // P1-4: chi DOC bo dem truoc (khong tang), chi tang khi xac thuc that bai -
      // neu tang truoc thi lan tra cuu DUNG thu 11 se bi 429.
      const bucket = `lookup:${ip}`;
      const state = guards.peek(db, bucket, LOOKUP_MAX_FAIL, LOOKUP_WINDOW_MIN);
      if (!state.allowed) {
        return res.status(429).render('public/lookup', {
          title: 'Tra cứu tiến độ', result: null,
          error: 'Quá nhiều lần tra cứu không thành công. Vui lòng thử lại sau ít phút.',
        });
      }
      /** Ghi nhan mot lan tra cuu that bai vao bo dem. */
      const countFailure = () => guards.hit(db, bucket, LOOKUP_MAX_FAIL, LOOKUP_WINDOW_MIN);

      const code = String(req.body.code || '').trim().toUpperCase();
      const token = String(req.body.token || '').trim();
      const generic = 'Không tìm thấy hồ sơ phù hợp với mã và mã tra cứu đã nhập.';

      if (!code || !token) {
        countFailure();
        return res.status(400).render('public/lookup', {
          title: 'Tra cứu tiến độ', result: null, error: generic,
        });
      }

      const hash = hashToken(token);
      let row = db.prepare(`
        SELECT * FROM service_requests
        WHERE code = ? AND lookup_token_hash = ? AND token_revoked_at IS NULL
      `).get(code, hash);

      let order = null;
      if (!row) {
        // Cung token duoc dung cho don phat sinh tu yeu cau (PUB-04)
        order = db.prepare(`
          SELECT o.* FROM service_orders o
          JOIN service_requests r ON r.id = (SELECT request_id FROM quotes WHERE id = o.quote_id)
          WHERE o.code = ? AND r.lookup_token_hash = ? AND r.token_revoked_at IS NULL
        `).get(code, hash);
        if (order) {
          row = db.prepare('SELECT * FROM service_requests WHERE id = (SELECT request_id FROM quotes WHERE id = ?)')
            .get(order.quote_id);
        }
      } else {
        order = db.prepare(`
          SELECT o.* FROM service_orders o JOIN quotes q ON q.id = o.quote_id
          WHERE q.request_id = ?
        `).get(row.id);
      }

      if (!row) {
        countFailure();
        return res.status(404).render('public/lookup', {
          title: 'Tra cứu tiến độ', result: null, error: generic,
        });
      }

      // BR-18: chi du lieu cong khai
      const view = buildPublicView(db, row, order);
      return res.render('public/lookup', { title: 'Tra cứu tiến độ', result: view, error: null });
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------- PUB-02 AI (SRI-01/04)
  router.post('/api/public/ai/sri/analyze', async (req, res, next) => {
    try {
      guards.enforce(db, `pub_ai:${clientIp(req)}`, 15, 10,
        'Bạn đã dùng tính năng hỗ trợ điền nhanh quá nhiều lần. Vui lòng nhập trực tiếp.');
      const rawText = String(req.body.raw_text || '');
      if (!rawText.trim()) {
        return res.status(400).json({ ok: false, error: 'Vui lòng nhập mô tả nhu cầu cần phân tích.' });
      }
      const pythonClient = require('../ai/python-client');
      const hint = req.body.service_type_hint ? String(req.body.service_type_hint).toUpperCase() : null;
      const out = await pythonClient.runSri(db, {
        rawText,
        serviceTypeHint: hint,
        actor: null,
        inputRef: 'PUB-02',
      });
      return res.json({ ok: true, data: out });
    } catch (err) {
      return next(err);
    }
  });

  return router;
};

/** Gop du lieu form thanh payload theo dich vu. */
function buildPayload(serviceType, body) {
  if (serviceType === 'TRANSPORT') {
    return {
      pickup_address: body.pickup_address,
      delivery_address: body.delivery_address,
      cargo_desc: body.cargo_desc,
      weight_kg: body.weight_kg,
      pickup_at: body.pickup_at ? new Date(body.pickup_at).toISOString() : '',
      volume_note: body.volume_note,
      storage_note: body.storage_note,
    };
  }
  if (serviceType === 'RENTAL') {
    return {
      vehicle_type: body.vehicle_type,
      capacity_kg: body.capacity_kg,
      start_at: body.start_at ? new Date(body.start_at).toISOString() : '',
      end_at: body.end_at ? new Date(body.end_at).toISOString() : '',
      purpose: body.purpose,
    };
  }
  const items = [];
  const names = [].concat(body.item_name || []);
  const units = [].concat(body.item_unit || []);
  const qtys = [].concat(body.item_qty || []);
  for (let i = 0; i < names.length; i += 1) {
    if (String(names[i] || '').trim() === '') continue;
    items.push({ item_name: names[i], unit: units[i], qty: qtys[i] });
  }
  return {
    cargo_desc: body.cargo_desc,
    items,
    expected_in_at: body.expected_in_at ? new Date(body.expected_in_at).toISOString() : '',
    expected_out_at: body.expected_out_at || '',
    weight_kg: body.weight_kg || null,
  };
}

/**
 * BR-18: khach chi xem trang thai cong khai, moc thoi gian, loai dich vu va
 * thong tin ho tro. KHONG lo ghi chu noi bo, gia von, so du, du lieu khach
 * khac, thong tin tai xe rieng tu, tai lieu ban giao noi bo.
 */
function buildPublicView(db, request, order) {
  const view = {
    request_code: request.code,
    service_type: request.service_type,
    request_status: request.status,
    created_at: request.created_at,
    order_code: order ? order.code : null,
    order_status: order ? order.status : null,
    detail_status: null,
    milestones: [],
  };

  if (order) {
    if (order.service_type === 'TRANSPORT') {
      const t = db.prepare('SELECT * FROM transport_trips WHERE order_id = ?').get(order.id);
      if (t) {
        view.detail_status = t.status;
        if (t.picked_up_at) view.milestones.push({ label: 'Đã nhận hàng', at: t.picked_up_at });
        if (t.delivered_at) view.milestones.push({ label: 'Đã giao hàng', at: t.delivered_at });
        if (t.completed_at) view.milestones.push({ label: 'Hoàn tất chuyến', at: t.completed_at });
      }
    } else if (order.service_type === 'RENTAL') {
      const r = db.prepare('SELECT * FROM rental_records WHERE order_id = ?').get(order.id);
      if (r) {
        view.detail_status = r.status;
        if (r.handover_at) view.milestones.push({ label: 'Đã bàn giao xe', at: r.handover_at });
        if (r.return_at) view.milestones.push({ label: 'Đã nhận lại xe', at: r.return_at });
        if (r.completed_at) view.milestones.push({ label: 'Hoàn tất hồ sơ', at: r.completed_at });
      }
    } else {
      const lot = db.prepare('SELECT * FROM warehouse_lots WHERE order_id = ?').get(order.id);
      if (lot) {
        view.detail_status = lot.status;
        if (lot.first_in_at) view.milestones.push({ label: 'Bắt đầu lưu kho', at: lot.first_in_at });
        if (lot.completed_at) view.milestones.push({ label: 'Kết thúc lưu kho', at: lot.completed_at });
      }
    }
  }

  view.milestones.push({ label: 'Tiếp nhận yêu cầu', at: request.created_at });
  view.milestones.sort((a, b) => new Date(a.at) - new Date(b.at));
  return view;
}

module.exports.generateToken = generateToken;
module.exports.hashToken = hashToken;
