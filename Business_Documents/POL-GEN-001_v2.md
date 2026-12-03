---
doc_code: POL-GEN-001
title: Quy định chung về trạng thái, tiền tệ, phân quyền và nhật ký kiểm toán
doc_type: POLICY
version: "2.0"
status: ACTIVE
effective_date: "2026-11-27"
classification: INTERNAL
allowed_roles: [SAL, DSP, WHS, FIN, MGR, ADM]
srs_refs: "00_Overall_SRS, BR-03, BR-04, BR-06, BR-07, BR-13, BR-15, BR-16, BR-17"
---

## 1. Quy tắc tiền tệ và báo giá (BR-03, BR-04, BR-13)
Mọi số tiền trong hệ thống được lưu bằng số nguyên VND (`INTEGER`), tuyệt đối không dùng số thực trôi nổi. Khi tính từng dòng báo giá, hệ thống làm tròn đến đơn vị đồng trước rồi mới cộng tổng.

Ngày hiệu lực báo giá (`valid_until`) được tính đến `23:59:59` theo múi giờ hệ thống (`Asia/Ho_Chi_Minh`). Quá thời điểm này, báo giá hết hiệu lực và không thể chấp thuận để tạo đơn.

Tổng phải thu hiệu lực của một đơn hàng bằng tổng giá trị báo giá gốc đã chấp thuận cộng với các phụ phí có trạng thái `APPROVED`. Phụ phí đang `PENDING` hoặc `REJECTED` không được cộng vào công nợ (ví dụ: đơn 2.000.000đ + phụ phí APPROVED 200.000đ + phụ phí PENDING 100.000đ => tổng phải thu là 2.200.000đ).

## 2. Quy tắc hủy đơn và độc lập thanh toán (BR-06, BR-15)
Hoàn thành vận hành và trạng thái thanh toán là hai luồng độc lập (`BR-06`). Đơn có thể hoàn tất vận hành ngay cả khi công nợ chưa thu đủ, trừ các điều kiện đóng riêng của từng phân hệ.

Khi đơn hàng bị hủy hợp lệ (`CANCELLED`) theo `BR-15`, toàn bộ khoản phải thu hiệu lực của đơn bằng `0` và đơn không còn xuất hiện trong danh sách công nợ cần thu.

## 3. Phân quyền hiệu lực và nhật ký kiểm toán (BR-17, NFR-01)
Quyền hiệu lực của người dùng là tổng hợp quyền của các vai trò được gán (`SAL`, `DSP`, `WHS`, `FIN`, `MGR`, `ADM`). Vai trò `MGR` không tự động thay thế quyền tác nghiệp của `SAL`, `DSP`, `WHS`, `FIN` nếu chưa được gán vai trò tương ứng.

Vai trò `ADM` chỉ quản trị tài khoản, danh mục dùng chung và nội dung website; `ADM` không mặc nhiên có quyền đọc hoặc sửa giao dịch kinh doanh, xuất kho hoặc thu tiền.

Mọi thao tác đổi trạng thái, giá trị, phân công, chứng từ hoặc phân quyền đều phải ghi vào `audit_log` với thông tin người thực hiện, thời gian, giá trị trước/sau và lý do. Nhật ký kiểm toán không thể sửa hoặc xóa.
