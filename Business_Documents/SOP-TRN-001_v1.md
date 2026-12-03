---
doc_code: SOP-TRN-001
title: Quy trình điều phối đội xe, tài xế và thực hiện chuyến vận tải
doc_type: SOP
version: "1.0"
status: ACTIVE
effective_date: "2026-11-27"
classification: INTERNAL
allowed_roles: [DSP, SAL, MGR]
srs_refs: "03_Freight_Transportation, TRN-01..TRN-05, BR-07, BR-08, BR-09"
---

## 1. Kiểm tra năng lực và chống xung đột lịch (TRN-01, BR-07, BR-08)
Khoảng thời gian đặt lịch sử dụng quy ước nửa mở `[start_at, end_at)` với `end_at > start_at`. Hai lịch liền kề nhau (kết thúc đúng bằng bắt đầu của lượt sau) được phép; mọi trường hợp giao nhau đều bị từ chối.

Khi phân công chuyến vận tải (`ASSIGNED`), xe phải ở trạng thái `ACTIVE`, đủ tải trọng (`capacity_kg >= weight_kg`), tài xế ở trạng thái `ACTIVE`, và cả xe lẫn tài xế không có lịch trùng trên bảng `resource_bookings`. Xe `MAINTENANCE` hoặc `INACTIVE` bị chặn phân công.

## 2. Đổi xe, đổi lịch và trạng thái chuyến (TRN-02, TRN-03, TRN-04)
Khi đổi xe hoặc đổi lịch chuyến vận tải, nếu lịch mới bị xung đột, hệ thống phải hủy thao tác và giữ nguyên booking cũ, tuyệt đối không làm mất giữ chỗ hiện có.

Vòng đời trạng thái chuyến vận tải: `UNASSIGNED` -> `ASSIGNED` -> `PICKED_UP` -> `IN_TRANSIT` -> `DELIVERED` -> `COMPLETED`. Không được bỏ qua bước trung gian hoặc ghi giao hàng trước khi nhận hàng. Mốc thời gian thực tế không được ở tương lai và không được nhỏ hơn mốc trước đó.

## 3. Ghi nhận bằng chứng và xử lý sự cố (TRN-05)
Chuyển trạng thái nhận hàng (`PICKED_UP`) và giao hàng (`DELIVERED`) phải kèm bằng chứng hợp lệ (tệp ảnh/PDF dưới 5MB). Khi xảy ra sự cố trên đường, điều phối viên tạo bản ghi sự cố (`OPEN`), theo dõi hướng xử lý và đóng (`RESOLVED`) khi khắc phục xong; sử dụng mẫu `TPL-TRN-001` khi cần lập biên bản sự cố chính thức.
