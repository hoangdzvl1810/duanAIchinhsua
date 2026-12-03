---
doc_code: POL-ADM-001
title: Quy định quản trị hệ thống, bảo mật tài khoản và xuất báo cáo nội bộ
doc_type: POLICY
version: "1.0"
status: ACTIVE
effective_date: "2026-11-27"
classification: RESTRICTED_ADMIN
allowed_roles: [ADM, MGR]
srs_refs: "07_Administration_and_Reporting, ADM-01..ADM-06, NFR-01, NFR-02"
---

## 1. Quản trị tài khoản và vô hiệu hóa phiên (ADM-01, ADM-02, NFR-02)
Tài khoản mới tạo hoặc vừa đặt lại mật khẩu có cờ `must_change_password = 1` và bị chặn truy cập các phân hệ `/app/*` cho đến khi đổi mật khẩu thành công.

Khi `ADM` khóa tài khoản (`LOCKED`), thu hồi vai trò hoặc đặt lại mật khẩu, hệ thống tăng `session_version` ngay lập tức để vô hiệu hóa toàn bộ phiên đang đăng nhập của người dùng đó. Hệ thống nghiêm cấm khóa tài khoản `ADM` cuối cùng đang `ACTIVE` (`NEG-22`).

## 2. Quản lý danh mục dùng chung và nội dung website (ADM-03, PUB-05)
Chỉ `ADM` được cấu hình `service_catalog`, `vehicle_types`, `cargo_units`, `site_settings` và xuất bản `content_pages`. Mọi nội dung CMS trước khi lưu đều được làm sạch HTML để chặn XSS và liên kết `javascript:` (`REG-10`).

## 3. Quy tắc truy cập Dashboard và xuất CSV (ADM-05, ADM-06)
Số liệu drill-down trên Dashboard và chức năng xuất CSV (`orders`, `receivables`, `schedule`, `stock`) bắt buộc kiểm tra quyền theo từng phân hệ tại backend (`canAccessDashboardMetric`, `canExportReportKind`), không dựa vào ẩn nút trên giao diện.
