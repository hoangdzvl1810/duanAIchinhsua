---
doc_code: TPL-OPS-001
title: Danh mục biểu mẫu nghiệp vụ chuẩn sử dụng trong hệ thống
doc_type: TEMPLATE
version: "1.0"
status: ACTIVE
effective_date: "2026-11-27"
classification: INTERNAL
allowed_roles: [SAL, DSP, WHS, FIN, MGR]
srs_refs: "02..06 SRS, TPL-TRN-001, TPL-SAL-001, TPL-WHS-001"
---

## 1. TPL-SAL-001 — Biểu mẫu tiếp nhận yêu cầu & báo giá (SAL)
- **Trường lấy từ hệ thống:** Mã yêu cầu (`YC-xxx`), mã báo giá (`BG-xxx`), phiên bản báo giá, thời gian tạo.
- **Trường nhân viên xác nhận/nhập:** Khách hàng ACTIVE (`customer_id`), dòng phí (`description`, `qty`, `unit_price`), ngày hiệu lực (`valid_until`), điều khoản thanh toán.
- **Trường cần phê duyệt:** Đề nghị phụ phí (`MGR` duyệt), đề nghị hủy đơn (`MGR` duyệt).

## 2. TPL-TRN-001 — Biên bản ghi nhận sự cố vận tải (DSP)
- **Trường lấy từ hệ thống:** Mã đơn (`DH-xxx`), mã chuyến, biển số xe, tài xế phụ trách.
- **Trường điều phối nhập:** Loại sự cố (`type`), thời điểm xảy ra (`occurred_at`), mô tả chi tiết (`description`), người xử lý (`handler`), dự kiến khắc phục (`eta_fix`).
- **Trường bằng chứng:** Tệp ảnh/PDF hiện trường (< 5MB). Kết luận bồi thường nếu có phải tách riêng và chờ `MGR` xem xét.

## 3. TPL-WHS-001 — Biểu mẫu đề nghị điều chỉnh tồn kho (WHS)
- **Trường lấy từ hệ thống:** Mã lô (`LO-xxx`), mã phiếu nguồn `IN`/`OUT` đã `POSTED`, số lượng gốc của dòng hàng.
- **Trường nhân viên kho nhập:** Số lượng điều chỉnh (`qty`), lý do chênh lệch (`reason`), ghi chú sai lệch (`discrepancy_note`).
- **Trường cần phê duyệt:** Trạng thái duyệt của `MGR` trước khi phiếu `ADJUST` chuyển `POSTED`.
