---
doc_code: SOP-SAL-001
title: Quy trình tiếp nhận yêu cầu, khách hàng, báo giá và xử lý đơn kinh doanh
doc_type: SOP
version: "1.0"
status: ACTIVE
effective_date: "2026-11-27"
classification: INTERNAL
allowed_roles: [SAL, MGR]
srs_refs: "02_Sales_and_Service_Orders, SAL-01..SAL-09, PUB-02, BR-05, BR-16"
---

## 1. Tiếp nhận yêu cầu và quản lý khách hàng (SAL-01, SAL-02, BR-16)
Yêu cầu dịch vụ có thể đến từ website (`WEBSITE`) hoặc do nhân viên kinh doanh nhập nội bộ (`INTERNAL`). Yêu cầu từ website không được tự động tạo hồ sơ khách hàng chính thức.

Khi tạo khách hàng mới, nếu số điện thoại chuẩn hóa hoặc email trùng với hồ sơ sẵn có, hệ thống cảnh báo danh sách ứng viên và không tự gộp hồ sơ. Nhân viên kinh doanh phải chọn hồ sơ sẵn có hoặc xác nhận tạo riêng kèm lý do bắt buộc.

Trước khi phát hành báo giá (`SENT`), yêu cầu bắt buộc phải được gán với một khách hàng đang ở trạng thái `ACTIVE`. Khách hàng `INACTIVE` không được tạo đơn mới nhưng vẫn giữ nguyên lịch sử (`BR-16`).

## 2. Quy trình lập, gửi và chấp thuận báo giá (SAL-04, SAL-05, SAL-06, BR-05)
Báo giá đi qua vòng đời `DRAFT` -> `SENT` -> `ACCEPTED` / `REJECTED` / `SUPERSEDED`. Chỉ báo giá ở trạng thái `DRAFT` mới được chỉnh sửa nội dung.

Khi phát hành một phiên bản báo giá mới cho cùng yêu cầu, phiên bản `SENT` trước đó tự động chuyển sang `SUPERSEDED` và không thể chấp thuận lại.

Chấp thuận báo giá để tạo đơn (`SAL-06`) thực hiện nguyên tử theo `BR-05`: hai thao tác chấp thuận đồng thời cùng một báo giá chỉ tạo duy nhất một `service_order` và khóa không cho tạo đơn trùng.

## 3. Đề nghị phụ phí và hủy đơn (SAL-08, SAL-09, BR-15)
Đề nghị phụ phí (`SAL-08`) có thể do `SAL` (mọi dịch vụ), `DSP` (vận tải và thuê xe), hoặc `WHS` (kho) gửi lên ở trạng thái `PENDING`. Chỉ `MGR` mới có quyền phê duyệt (`APPROVED`) hoặc từ chối (`REJECTED`). Không được tạo thêm phụ phí sau khi đơn đã `COMPLETED` hoặc `CANCELLED`.

Để hủy đơn hàng (`SAL-09`), `SAL` gửi đề nghị hủy kèm lý do (`CANCEL_REQUESTED`), sau đó `MGR` thực hiện xác nhận hủy đơn. Đơn vận tải đã nhận hàng hoặc đang thực hiện sẽ bị chặn hủy; đơn đã giữ xe nhưng chưa bàn giao/chưa thu tiền khi hủy phải giải phóng lịch xe (`RELEASED`).
