'use strict';
/** Quan tri: ADM-01..06. */

const express = require('express');
const { nowIso, fmtDate, optionalInput, requireInput, parseLocalDate, endOfDayHcm } = require('../lib/time');
const { E } = require('../lib/errors');
const { tx } = require('../db');
const { requirePermission } = require('../middleware/auth');
const auth = require('../lib/auth');
const audit = require('../lib/audit');
const sanitize = require('../lib/sanitize');
const { ROLES } = require('../lib/rbac');
const orderDomain = require('../domain/order');
const payment = require('../domain/payment');
const catalog = require('../domain/catalog');

module.exports = function adminRoutes(db) {
  const router = express.Router();

  /**
   * ADM-04: doc tham so loc theo ngay cho hop voi mui gio he thong (UTC+7).
   * "yyyy-mm-dd" (khong co gio) duoc hieu la ca ngay VN: from -> 00:00:00,
   * to -> 23:59:59. Truoc day ca hai deu cat tai 00:00 UTC nen loc "to"
   * mat toan bo ban ghi trong ngay va loc "from" mat 00:00-07:00 gio VN.
   * Chuoi co gio van duoc xu ly nhu moc thoi gian chinh xac; chuoi sai
   * dinh dang van la 400 chi ro truong (P1-2 / NFR-10), khong phai 500.
   *
   * @param {*} value gia tri query
   * @param {string} field ten truong de tra ve trong loi 400
   * @param {string} label nhan tieng Viet cua truong
   * @param {'start'|'end'} edge doc la dau ngay hay cuoi ngay
   * @return {?string} ISO-8601 UTC, hoac null khi tham so rong
   */
  function dayFilter(value, field, label, edge) {
    const text = value === null || value === undefined ? '' : String(value).trim();
    if (text === '') return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      const iso = edge === 'end' ? endOfDayHcm(text) : parseLocalDate(text);
      // Ngay khong ton tai (vd 2026-02-31) -> 400, khong duoc lang le bo qua
      if (!iso) throw E.VALIDATION(`${label} khong hop le hoac chua duoc nhap`, field);
      return iso;
    }
    return requireInput(text, field, label);
  }

  // ------------------------------------------------- Tai khoan (ADM-02)
  router.get('/users', requirePermission('user.manage'), (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = 8;
    const allUsers = db.prepare('SELECT * FROM users ORDER BY username').all().map((u) => ({
      ...u,
      roles: db.prepare('SELECT role_code FROM user_roles WHERE user_id = ?').all(u.id).map((r) => r.role_code),
    }));
    const total = allUsers.length;
    const users = allUsers.slice((page - 1) * perPage, page * perPage);
    res.render('admin/users', {
      title: 'Tài khoản', users, ROLES,
      page, perPage, total, pages: Math.max(1, Math.ceil(total / perPage)), query: req.query,
    });
  });

  router.post('/users', requirePermission('user.manage'), (req, res, next) => {
    try {
      const username = String(req.body.username || '').trim();
      if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
        throw E.VALIDATION('Ten dang nhap 3-40 ky tu, chi chu/so/._-', 'username');
      }
      const dup = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
      if (dup) throw E.CONFLICT('Tên đăng nhập đã tồn tại');
      const displayName = String(req.body.display_name || '').trim();
      if (!displayName) throw E.VALIDATION('Tên hiển thị là bắt buộc', 'display_name');
      const password = String(req.body.password || '');
      if (password.length < 8) throw E.VALIDATION('Mật khẩu phải có ít nhất 8 ký tự', 'password');
      const roles = [].concat(req.body.roles || []).filter((r) => ROLES[r]);

      tx(db, () => {
        const info = db.prepare(`
          INSERT INTO users (username, display_name, password_hash, status, must_change_password, created_at)
          VALUES (?, ?, ?, 'ACTIVE', 1, ?)
        `).run(username, displayName, auth.hashPassword(password), nowIso());
        const id = Number(info.lastInsertRowid);
        const stmt = db.prepare('INSERT INTO user_roles (user_id, role_code) VALUES (?, ?)');
        for (const r of roles) stmt.run(id, r);
        audit.record(db, {
          entityType: 'user', entityId: id, action: 'CREATE', actor: req.user,
          after: { username, display_name: displayName, roles },
        });
      });
      req.flash('success', 'Đã tạo tài khoản');
      res.redirect('/app/admin/users');
    } catch (err) { next(err); }
  });

  router.post('/users/:id/roles', requirePermission('user.manage'), (req, res, next) => {
    try {
      const roles = [].concat(req.body.roles || []).filter((r) => ROLES[r]);
      tx(db, () => {
        const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
        if (!u) throw E.NOT_FOUND('tài khoản');
        const before = db.prepare('SELECT role_code FROM user_roles WHERE user_id = ?').all(u.id)
          .map((r) => r.role_code);

        // ADM-02: khong cho bo quyen cua tai khoan ADM hoat dong cuoi cung
        if (before.includes('ADM') && !roles.includes('ADM')) {
          const otherAdmins = db.prepare(`
            SELECT COUNT(*) AS c FROM user_roles r JOIN users x ON x.id = r.user_id
            WHERE r.role_code = 'ADM' AND x.status = 'ACTIVE' AND x.id <> ?
          `).get(u.id).c;
          if (otherAdmins === 0) {
            throw E.CONFLICT('Không thể bỏ quyền của tài khoản ADM hoạt động cuối cùng');
          }
        }

        db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(u.id);
        const stmt = db.prepare('INSERT INTO user_roles (user_id, role_code) VALUES (?, ?)');
        for (const r of roles) stmt.run(u.id, r);
        audit.record(db, {
          entityType: 'user', entityId: u.id, action: 'SET_ROLES', actor: req.user,
          before: { roles: before }, after: { roles },
        });
      });
      req.flash('success', 'Đã cập nhật vai trò');
      res.redirect('/app/admin/users');
    } catch (err) { next(err); }
  });

  router.post('/users/:id/status', requirePermission('user.manage'), (req, res, next) => {
    try {
      tx(db, () => {
        const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
        if (!u) throw E.NOT_FOUND('tài khoản');
        const status = req.body.status === 'LOCKED' ? 'LOCKED' : 'ACTIVE';
        if (status === 'LOCKED' && u.status === 'ACTIVE') {
          const isAdmin = db.prepare("SELECT 1 FROM user_roles WHERE user_id = ? AND role_code = 'ADM'").get(u.id);
          if (isAdmin) {
            const otherAdmins = db.prepare(`
              SELECT COUNT(*) AS c FROM user_roles r JOIN users x ON x.id = r.user_id
              WHERE r.role_code = 'ADM' AND x.status = 'ACTIVE' AND x.id <> ?
            `).get(u.id).c;
            if (otherAdmins === 0) {
              throw E.CONFLICT('Không thể khóa tài khoản ADM hoạt động cuối cùng');
            }
          }
        }
        db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, u.id);
        audit.record(db, {
          entityType: 'user', entityId: u.id, action: 'STATUS_CHANGE', actor: req.user,
          before: { status: u.status }, after: { status },
        });
      });
      req.flash('success', 'Đã cập nhật trạng thái tài khoản');
      res.redirect('/app/admin/users');
    } catch (err) { next(err); }
  });

  router.post('/users/:id/reset-password', requirePermission('user.manage'), (req, res, next) => {
    try {
      const password = String(req.body.password || '');
      if (password.length < 8) throw E.VALIDATION('Mật khẩu phải có ít nhất 8 ký tự', 'password');
      tx(db, () => {
        const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
        if (!u) throw E.NOT_FOUND('tài khoản');
        db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?')
          .run(auth.hashPassword(password), u.id);
        audit.record(db, {
          entityType: 'user', entityId: u.id, action: 'RESET_PASSWORD', actor: req.user,
        });
      });
      req.flash('success', 'Đã đặt lại mật khẩu (phiên đang tồn tại bị vô hiệu)');
      res.redirect('/app/admin/users');
    } catch (err) { next(err); }
  });

  // ------------------------------------------------ Danh mục dùng chung (ADM-03)
  router.get('/catalog', requirePermission('catalog.manage'), (req, res, next) => {
    try {
      const services = catalog.listServices(db);
      const vehicleTypes = catalog.listVehicleTypes(db, { includeInactive: true });
      const rawUnits = catalog.listCargoUnits(db, { includeInactive: true });
      const cargoUnits = rawUnits.map((u) => ({
        ...u,
        is_locked: catalog.isCargoUnitLocked(db, u.code) || catalog.isCargoUnitLocked(db, u.name)
      }));
      const { values: settings } = catalog.getSettings(db);

      res.render('admin/catalog', {
        title: 'Danh mục dùng chung',
        services,
        vehicleTypes,
        cargoUnits,
        settings,
      });
    } catch (err) { next(err); }
  });

  router.post('/catalog/services/:code', requirePermission('catalog.manage'), (req, res, next) => {
    try {
      tx(db, () => {
        catalog.updateService(db, req.params.code, req.body, req.user);
      });
      req.flash('success', 'Đã cập nhật dịch vụ');
      res.redirect('/app/admin/catalog');
    } catch (err) { next(err); }
  });

  router.post('/catalog/vehicle-types', requirePermission('catalog.manage'), (req, res, next) => {
    try {
      tx(db, () => {
        catalog.createVehicleType(db, req.body, req.user);
      });
      req.flash('success', 'Đã tạo mới loại xe');
      res.redirect('/app/admin/catalog');
    } catch (err) { next(err); }
  });

  router.post('/catalog/vehicle-types/:id', requirePermission('catalog.manage'), (req, res, next) => {
    try {
      tx(db, () => {
        catalog.updateVehicleType(db, Number(req.params.id), req.body, req.user);
      });
      req.flash('success', 'Đã cập nhật loại xe');
      res.redirect('/app/admin/catalog');
    } catch (err) { next(err); }
  });

  router.post('/catalog/vehicle-types/:id/status', requirePermission('catalog.manage'), (req, res, next) => {
    try {
      tx(db, () => {
        catalog.setVehicleTypeStatus(db, Number(req.params.id), req.body.status, req.user);
      });
      req.flash('success', 'Đã cập nhật trạng thái loại xe');
      res.redirect('/app/admin/catalog');
    } catch (err) { next(err); }
  });

  router.post('/catalog/units', requirePermission('catalog.manage'), (req, res, next) => {
    try {
      tx(db, () => {
        catalog.createCargoUnit(db, req.body, req.user);
      });
      req.flash('success', 'Đã tạo mới đơn vị đếm hàng');
      res.redirect('/app/admin/catalog');
    } catch (err) { next(err); }
  });

  router.post('/catalog/units/:id', requirePermission('catalog.manage'), (req, res, next) => {
    try {
      tx(db, () => {
        catalog.updateCargoUnit(db, Number(req.params.id), req.body, req.user);
      });
      req.flash('success', 'Đã cập nhật đơn vị đếm hàng');
      res.redirect('/app/admin/catalog');
    } catch (err) { next(err); }
  });

  router.post('/catalog/units/:id/status', requirePermission('catalog.manage'), (req, res, next) => {
    try {
      tx(db, () => {
        catalog.setCargoUnitStatus(db, Number(req.params.id), req.body.status, req.user);
      });
      req.flash('success', 'Đã cập nhật trạng thái đơn vị đếm hàng');
      res.redirect('/app/admin/catalog');
    } catch (err) { next(err); }
  });

  router.post('/catalog/settings', requirePermission('catalog.manage'), (req, res, next) => {
    try {
      tx(db, () => {
        catalog.updateSettings(db, req.body, req.user);
      });
      req.flash('success', 'Đã lưu cấu hình thông tin kho và liên hệ');
      res.redirect('/app/admin/catalog');
    } catch (err) { next(err); }
  });

  // ------------------------------------------------------ Audit (ADM-04)
  router.get('/audit', requirePermission('audit.read'), (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = 8;
    const filters = {
      entityType: req.query.entity_type || null,
      entityId: req.query.entity_id || null,
      actorId: req.query.actor_id ? Number(req.query.actor_id) : null,
      action: req.query.action || null,
      // P1-2: tham so loc sai dinh dang phai la 400 chi ro truong, khong phai 500
      // ADM-04: "yyyy-mm-dd" hieu la ca ngay theo gio VN (00:00:00 -> 23:59:59)
      from: dayFilter(req.query.from, 'from', 'Tu ngay', 'start'),
      to: dayFilter(req.query.to, 'to', 'Den ngay', 'end'),
      limit: 10000,
    };
    const allRows = audit.list(db, filters);
    const total = allRows.length;
    const rows = allRows.slice((page - 1) * perPage, page * perPage);
    const users = db.prepare('SELECT id, display_name FROM users ORDER BY display_name').all();
    const actions = db.prepare('SELECT DISTINCT action FROM audit_log ORDER BY action').all().map((r) => r.action);
    const types = db.prepare('SELECT DISTINCT entity_type FROM audit_log ORDER BY entity_type').all()
      .map((r) => r.entity_type);
    res.render('admin/audit', {
      title: 'Lịch sử thao tác', rows, filters, users, actions, types,
      page, perPage, total, pages: Math.max(1, Math.ceil(total / perPage)), query: req.query,
    });
  });

  // --------------------------------------------------- Noi dung (PUB-05)
  router.get('/content', requirePermission('content.manage'), (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = 8;
    const allPages = db.prepare('SELECT * FROM content_pages ORDER BY page_type, id').all();
    const total = allPages.length;
    const pages = allPages.slice((page - 1) * perPage, page * perPage);
    res.render('admin/content', {
      title: 'Nội dung website', pages,
      page, perPage, total, totalPages: Math.max(1, Math.ceil(total / perPage)), query: req.query,
    });
  });

  router.post('/content/:id', requirePermission('content.manage'), (req, res, next) => {
    try {
      tx(db, () => {
        const p = db.prepare('SELECT * FROM content_pages WHERE id = ?').get(req.params.id);
        if (!p) throw E.NOT_FOUND('nội dung');
        const status = ['DRAFT', 'PUBLISHED', 'HIDDEN'].includes(req.body.status) ? req.body.status : p.status;

        // PUB-05: khong cho an ca ba trang dich vu
        if (p.page_type === 'SERVICE' && status !== 'PUBLISHED') {
          const publishedServices = db.prepare(`
            SELECT COUNT(*) AS c FROM content_pages
            WHERE page_type = 'SERVICE' AND status = 'PUBLISHED' AND id <> ?
          `).get(p.id).c;
          if (publishedServices === 0) {
            throw E.CONFLICT('Không thể ẩn cả ba trang dịch vụ khi website đang phục vụ khách hàng');
          }
        }

        // PUB-05: khong cho an trang lien he duy nhat (slug = contact)
        if ((p.page_type === 'CONTACT' || p.slug === 'contact') && status !== 'PUBLISHED') {
          const publishedContacts = db.prepare(`
            SELECT COUNT(*) AS c FROM content_pages
            WHERE (page_type = 'CONTACT' OR slug = 'contact') AND status = 'PUBLISHED' AND id <> ?
          `).get(p.id).c;
          if (publishedContacts === 0) {
            throw E.CONFLICT('Không thể ẩn trang liên hệ duy nhất của công ty (PUB-05)');
          }
        }

        // P1-3 / NFR-12: lam sach HTML truoc khi luu (allowlist the + thuoc tinh,
        // loai bo <script>, thuoc tinh on*, giao thuc javascript:).
        const bodySafe = sanitize.sanitizeHtml(String(req.body.body || p.body));
        db.prepare('UPDATE content_pages SET title = ?, body = ?, status = ?, updated_by = ?, updated_at = ? WHERE id = ?')
          .run(String(req.body.title || p.title), bodySafe, status, req.user.id, nowIso(), p.id);
        audit.record(db, {
          entityType: 'content_page', entityId: p.id, action: 'UPDATE', actor: req.user,
          before: { title: p.title, status: p.status }, after: { title: req.body.title, status },
        });
      });
      req.flash('success', 'Đã cập nhật nội dung');
      res.redirect('/app/admin/content');
    } catch (err) { next(err); }
  });

  // ------------------------------------------- Dashboard chi tiet (ADM-05)
  router.get('/dashboard-detail', requirePermission('dashboard.read'), (req, res) => {
    const metric = String(req.query.metric || '');
    // P1-2: "to" van hieu la het ngay theo mui gio VN (giu nguyen hanh vi cu),
    // nhung sai dinh dang thi tra 400 thay vi RangeError -> 500.
    const from = optionalInput(req.query.from, 'from', 'Tu ngay');
    const toText = String(req.query.to || '').trim();
    const to = toText ? optionalInput(`${toText}T23:59:59+07:00`, 'to', 'Den ngay') : null;

    let rows = [];
    let columns = [];
    let label = '';

    if (metric === 'orders_new') {
      label = 'Đơn mới theo ngày xác nhận';
      columns = ['Ma don', 'Khách hàng', 'Dich vu', 'Ngày xác nhận', 'Trạng thái'];
      rows = db.prepare(`
        SELECT o.code, c.name AS customer, o.service_type, o.created_at, o.status
        FROM service_orders o JOIN customers c ON c.id = o.customer_id
        WHERE (? IS NULL OR o.created_at >= ?) AND (? IS NULL OR o.created_at <= ?)
        ORDER BY o.created_at DESC
      `).all(from, from, to, to).map((r) => [r.code, r.customer, r.service_type, fmtDate(r.created_at), r.status]);
    } else if (metric === 'orders_completed') {
      label = 'Đơn hoàn tất theo ngày hoàn tất';
      columns = ['Ma don', 'Khách hàng', 'Dich vu', 'Ngày hoàn tất'];
      rows = db.prepare(`
        SELECT o.code, c.name AS customer, o.service_type, o.updated_at
        FROM service_orders o JOIN customers c ON c.id = o.customer_id
        WHERE o.status = 'COMPLETED'
          AND (? IS NULL OR o.updated_at >= ?) AND (? IS NULL OR o.updated_at <= ?)
        ORDER BY o.updated_at DESC
      `).all(from, from, to, to).map((r) => [r.code, r.customer, r.service_type, fmtDate(r.updated_at)]);
    } else if (metric === 'payments') {
      label = 'Thu tiền theo thời điểm thu/đảo';
      columns = ['Mã giao dịch', 'Ma don', 'So tien', 'Phương thức', 'Thời điểm'];
      rows = db.prepare(`
        SELECT p.code, o.code AS order_code, p.amount, p.method, p.occurred_at
        FROM payments p JOIN service_orders o ON o.id = p.order_id
        WHERE p.status = 'POSTED'
          AND (? IS NULL OR p.occurred_at >= ?) AND (? IS NULL OR p.occurred_at <= ?)
        ORDER BY p.occurred_at DESC
      `).all(from, from, to, to).map((r) => [
        r.code, r.order_code, require('../lib/money').formatVnd(r.amount),
        require('../lib/view-helpers').methodLabel(r.method), fmtDate(r.occurred_at),
      ]);
    } else if (metric === 'outstanding') {
      label = 'Đơn còn phải thu';
      columns = ['Ma don', 'Khách hàng', 'Phải thu', 'Da thu', 'Con lai', 'Qua han'];
      const all = payment.listReceivables(db, {});
      rows = all.filter((r) => r.outstanding > 0).map((r) => [
        r.code, r.customer_name, require('../lib/money').formatVnd(r.total_due),
        require('../lib/money').formatVnd(r.total_collected),
        require('../lib/money').formatVnd(r.outstanding), r.overdue ? 'Co' : 'Khong',
      ]);
    } else {
      label = 'Chọn một chỉ số để xem danh sách chi tiết';
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = 8;
    const total = rows.length;
    const pagedRows = rows.slice((page - 1) * perPage, page * perPage);

    res.render('admin/dashboard-detail', {
      title: label, metric, rows: pagedRows, columns, label, from: req.query.from, to: req.query.to,
      page, perPage, total, pages: Math.max(1, Math.ceil(total / perPage)), query: req.query,
    });
  });

  // ------------------------------------------------ Xuat CSV (ADM-06)
  router.get('/export', requirePermission('report.export'), (req, res, next) => {
    try {
      const kind = String(req.query.kind || 'orders');
      let header = [];
      let data = [];
      let filename = '';

      if (kind === 'orders') {
        header = ['Ma don', 'Khách hàng', 'Dich vu', 'Trạng thái', 'Ngày đến hạn', 'Phải thu', 'Da thu', 'Con lai'];
        const rows = payment.listReceivables(db, {});
        data = rows.map((r) => [
          r.code, r.customer_name, r.service_type, r.status, fmtDate(r.due_date),
          r.total_due, r.total_collected, r.outstanding,
        ]);
        filename = 'don-hang';
      } else if (kind === 'receivables') {
        header = ['Ma don', 'Khách hàng', 'Phải thu', 'Da thu', 'Con lai', 'Qua han'];
        const rows = payment.listReceivables(db, {});
        data = rows.map((r) => [
          r.code, r.customer_name, r.total_due, r.total_collected, r.outstanding, r.overdue ? 'Co' : 'Khong',
        ]);
        filename = 'cong-no';
      } else if (kind === 'schedule') {
        header = ['Xe', 'Tai xe', 'Bat dau', 'Ket thuc', 'Loai', 'Mã nguồn', 'Trạng thái'];
        data = db.prepare(`
          SELECT v.plate, d.name AS driver, b.start_at, b.end_at, b.source_type, b.source_id, b.status
          FROM resource_bookings b JOIN vehicles v ON v.id = b.vehicle_id
          LEFT JOIN drivers d ON d.id = b.driver_id
          WHERE b.status IN ('HELD','IN_USE') ORDER BY b.start_at
        `).all().map((r) => [r.plate, r.driver || '', fmtDate(r.start_at), fmtDate(r.end_at),
          r.source_type, r.source_id, r.status]);
        filename = 'lich-xe';
      } else if (kind === 'stock') {
        header = ['Lo', 'Khách hàng', 'Dòng hàng', 'Đơn vị', 'Nhap', 'Xuat', 'Ton'];
        const lots = db.prepare('SELECT * FROM warehouse_lots ORDER BY id').all();
        const warehouse = require('../domain/warehouse');
        for (const l of lots) {
          const stock = warehouse.lotStock(db, l.id);
          for (const line of stock.lines) {
            data.push([l.code, l.customer_id, line.item_name, line.unit, line.qty_in, line.qty_out, line.on_hand]);
          }
        }
        filename = 'ton-kho';
      } else {
        throw E.VALIDATION('Loại báo cáo không hợp lệ', 'kind');
      }

      // ADM-06: lam an toan truong van ban co the bi coi la cong thuc
      const esc = (v) => {
        let s = v === null || v === undefined ? '' : String(v);
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
        if (/[",\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
        return s;
      };

      const csv = [header.map(esc).join(','), ...data.map((r) => r.map(esc).join(','))].join('\r\n');
      const stamp = nowIso().replace(/[:.]/g, '-');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition',
        `attachment; filename="${filename}-${stamp}.csv"`);
      audit.record(db, {
        entityType: 'report', entityId: kind, action: 'EXPORT', actor: req.user,
        after: { kind, rows: data.length, filters: req.query },
      });
      res.send('\uFEFF' + csv);
    } catch (err) { next(err); }
  });

  return router;
};
