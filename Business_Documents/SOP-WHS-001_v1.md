---
doc_code: SOP-WHS-001
title: Quy trình quản lý kho trung chuyển, nhập xuất và điều chỉnh tồn
doc_type: SOP
version: "1.0"
status: ACTIVE
effective_date: "2026-11-27"
classification: INTERNAL
allowed_roles: [WHS, SAL, DSP, MGR]
srs_refs: "05_Transshipment_Warehouse, WHS-01..WHS-06, BR-10, BR-11, BR-12"
---

## 1. Quy tắc đơn vị đếm và tồn kho không âm (BR-10, BR-11, WHS-01)
Mỗi dòng hàng trong lô kho (`lot_lines`) có đơn vị đếm cố định (`unit_code` như `KIEN`, `THUNG`, `PALLET`, `BAO`, `CUON`) và số lượng nguyên dương (`expected_qty > 0`). Không tự động quy đổi giữa các đơn vị khác nhau (ví dụ không cộng `kiện` với `pallet`). Khi dòng hàng đã phát sinh giao dịch kho, đơn vị bị khóa (`unit_locked = 1`).

Tồn kho thực tế tại mọi thời điểm phải `>= 0` (`BR-11`). Khi hai phiếu xuất cùng cạnh tranh lượng tồn còn lại, hệ thống khóa giao dịch và chỉ cho phép phiếu hợp lệ đầu tiên chuyển `POSTED`; phiếu còn lại giữ nguyên `DRAFT` và báo lỗi thiếu tồn.

## 2. Phiếu nhập, phiếu xuất, nối vận tải và điều chỉnh tồn (WHS-02..WHS-06, BR-12)
Phiếu kho có 3 loại: `IN` (Phiếu nhập), `OUT` (Phiếu xuất) và `ADJUST` (Phiếu điều chỉnh). Phiếu mới tạo ở trạng thái `DRAFT` và chưa làm thay đổi tồn cho đến khi chuyển `POSTED`.

Phiếu xuất nối vận tải (`WHS-04`) chỉ được gắn với đơn vận tải (`TRANSPORT`) thuộc cùng một khách hàng (`customer_id`).

Phiếu điều chỉnh (`ADJUST`) phải liên kết tới chứng từ nguồn (`source_doc_id` đã `POSTED`). Điều chỉnh dựa trên chứng từ nguồn `IN` làm giảm tồn; điều chỉnh dựa trên chứng từ nguồn `OUT` làm tăng tồn (`REG-04`) nhưng không được vượt quá số lượng gốc của chứng từ nguồn và không làm tồn âm. Nhân viên kho (`WHS`) gửi đề nghị điều chỉnh, `MGR` là người phê duyệt.

Để đóng lô kho (`COMPLETED` - `WHS-06`), tồn tất cả dòng hàng phải về `0`, không còn phiếu `DRAFT`/`IN`/`OUT`/`ADJUST` chưa xử lý và không còn phụ phí `PENDING`.
