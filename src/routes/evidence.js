'use strict';
/** Tai len / tai xuong tep bang chung (NFR-07). */

const express = require('express');
const multer = require('multer');
const evidence = require('../domain/evidence');
const { tx } = require('../db');
const { requirePermission } = require('../middleware/auth');
const { verifyCsrfAfterParse } = require('../middleware/csrf');
const { can } = require('../lib/rbac');
const { E } = require('../lib/errors');
const audit = require('../lib/audit');

// Giu tep trong bo nho de kiem tra magic bytes truoc khi ghi dia
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: evidence.MAX_BYTES, files: 1 },
});

/** Bat loi multer thanh loi nghiep vu doc duoc. */
function handleUpload(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return next(E.VALIDATION('Tệp vượt quá 5 MB. Vui lòng chọn tệp nhỏ hơn', 'file'));
    }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      return next(E.VALIDATION('Chỉ được tải lên một tệp mỗi lần', 'file'));
    }
    return next(E.VALIDATION('Không đọc được tệp tải lên', 'file'));
  });
}

module.exports = function evidenceRoutes(db) {
  const router = express.Router();

  // TRN-04: bang chung giao hang
  // P0-1: handleUpload (multer) phai chay TRUOC verifyCsrfAfterParse thi moi
  // doc duoc _csrf nam trong body multipart.
  router.post('/trips/:id/evidence', requirePermission('trip.progress'), handleUpload,
    verifyCsrfAfterParse, (req, res, next) => {
      try {
        const tripId = Number(req.params.id);
        tx(db, () => evidence.save(db, {
          entityType: 'transport_trip',
          entityId: tripId,
          phase: req.body.phase === 'PICKUP' ? 'PICKUP' : 'DELIVERY',
          file: req.file,
          actor: req.user,
        }));
        req.flash('success', 'Đã tải lên tệp bằng chứng');
        res.redirect(`/app/dispatch/trips/${tripId}`);
      } catch (err) { next(err); }
    });

  // RNT-03/RNT-04: bien ban ban giao va nhan lai
  router.post('/rentals/:id/evidence', requirePermission('rental.read'), handleUpload,
    verifyCsrfAfterParse, (req, res, next) => {
      try {
        const rentalId = Number(req.params.id);
        const phase = req.body.phase === 'RETURN' ? 'RETURN' : 'HANDOVER';
        // Ghi tep can quyen tuong ung voi giai doan
        const needed = phase === 'RETURN' ? 'rental.return' : 'rental.handover';
        if (!can(req.user, needed)) {
          throw E.FORBIDDEN(`Không có quyền tải bằng chứng giai đoạn ${phase}`);
        }
        tx(db, () => evidence.save(db, {
          entityType: 'rental_record',
          entityId: rentalId,
          phase,
          file: req.file,
          actor: req.user,
        }));
        req.flash('success', 'Đã tải lên tệp bằng chứng');
        res.redirect(`/app/dispatch/rentals/${rentalId}`);
      } catch (err) { next(err); }
    });

  // Tai xuong co kiem quyen, khong dung static
  router.get('/evidence/:id/download', (req, res, next) => {
    try {
      if (!req.user) throw E.UNAUTHENTICATED();
      const { row, fullPath } = evidence.getForDownload(db, Number(req.params.id), req.user, can);
      audit.record(db, {
        entityType: row.entity_type, entityId: row.entity_id, action: 'DOWNLOAD_EVIDENCE', actor: req.user,
        after: { evidence_id: row.id },
      });
      res.setHeader('Content-Type', row.mime);
      res.setHeader('Content-Disposition',
        `inline; filename*=UTF-8''${encodeURIComponent(row.original_name)}`);
      // NFR-12: khong cho trinh duyet doan loai noi dung
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'");
      res.sendFile(fullPath);
    } catch (err) { next(err); }
  });

  return router;
};
