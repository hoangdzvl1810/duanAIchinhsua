---
doc_code: SOP-FIN-001
title: Quy trình ghi nhận thu tiền, đảo khoản thu và theo dõi công nợ
doc_type: SOP
version: "1.0"
status: ACTIVE
effective_date: "2026-11-27"
classification: INTERNAL
allowed_roles: [FIN, SAL, MGR]
srs_refs: "06_Payment_Tracking, PAY-01..PAY-04, BR-13, BR-14, BR-15"
---

## 1. Ghi nhận thanh toán và chống thu vượt (PAY-01, PAY-02, BR-13, BR-14)
Chỉ vai trò `FIN` có quyền ghi nhận thanh toán (`payment.write`) và đảo khoản thu (`payment.reverse`). Phương thức hợp lệ gồm `CASH` (Tiền mặt) và `BANK_TRANSFER` (Chuyển khoản).

Tổng tiền đã thu (`POSTED`, chưa bị đảo) không được vượt quá tổng phải thu hiệu lực của đơn hàng (`quote.total_amount + APPROVED surcharges`). Mọi thao tác thu tiền sử dụng khóa idempotency để chống ghi đôi khi gửi lặp.

## 2. Đảo khoản thu (PAY-03)
Không xóa hoặc sửa trực tiếp chứng từ thu đã `POSTED`. Khi cần điều chỉnh sai sót, `FIN` thực hiện đảo khoản thu (`REVERSED`) kèm lý do bắt buộc. Mỗi khoản thu chỉ được đảo duy nhất một lần (`uq_payment_reversal`). Việc đảo khoản thu cập nhật lại số dư công nợ nhưng không mở lại đơn đã `COMPLETED` về trạng thái đang thực hiện.

## 3. Theo dõi công nợ quá hạn (PAY-04)
Khoản phải thu đúng ngày đến hạn (`due_date`) chưa tính là quá hạn; từ ngày kế tiếp trở đi nếu số dư còn lại `> 0` thì được đánh dấu quá hạn. Đơn hàng `CANCELLED` có công nợ hiệu lực bằng `0` và tự động loại khỏi danh sách cần thu (`BR-15`).
