---
doc_code: SOP-RNT-001
title: Quy trình cho thuê xe vận tải, bàn giao và thu hồi xe
doc_type: SOP
version: "1.0"
status: ACTIVE
effective_date: "2026-11-27"
classification: INTERNAL
allowed_roles: [DSP, SAL, MGR]
srs_refs: "04_Vehicle_Rental, RNT-01..RNT-05, BR-07, BR-08"
---

## 1. Giữ xe và bàn giao thuê xe (RNT-01, RNT-02)
Đơn thuê xe sử dụng chung bảng `resource_bookings` với chuyến vận tải để đảm bảo một xe không thể vừa giữ cho thuê vừa chạy vận tải cùng khung giờ.

Vòng đời đơn thuê xe: `UNASSIGNED` -> `RESERVED` -> `HANDED_OVER` -> `RETURNED` -> `COMPLETED`. Khi bàn giao xe (`HANDED_OVER`), điều phối viên phải ghi nhận người nhận, số km bàn giao (`handover_km`), tình trạng xe, mức nhiên liệu và phụ kiện kèm theo.

## 2. Nhận lại xe và xử lý trả muộn (RNT-03, RNT-04)
Khi nhận lại xe (`RETURNED`), số km trả xe (`return_km`) không được nhỏ hơn `handover_km` (nếu `handover_km` có giá trị) và thời điểm trả không được trước thời điểm bàn giao.

Trường hợp khách trả xe muộn hơn `period_end`, hệ thống cảnh báo quá hạn nhưng KHÔNG tự động sinh tiền phạt. Nếu có phát sinh chi phí trả muộn hoặc hư hỏng, nhân viên kinh doanh hoặc điều phối phải lập đề nghị phụ phí (`PENDING`) để `MGR` xem xét phê duyệt.
