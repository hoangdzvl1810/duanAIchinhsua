# Ma trận truy vết SRS → code → bằng chứng test

**Dự án:** `C:/hocAI/duancuoimonAI` — Logistics Ops
**Người thực hiện:** 严过关 (yan-qa)
**Ngày:** 2026-11-25
**Phạm vi:** SRS 00–08 (bản text tại `reports/srs-text/`), toàn bộ `src/`, `tests/`, `scripts/`.

> Tài liệu này được lập lại từ đầu: mọi dòng đều đối chiếu trực tiếp với mã nguồn hiện tại và
> các lần chạy test do tôi tự thực hiện trong phiên này. Không chép số liệu từ
> `reports/qa-audit.md` hay `reports/eng-fixes.md`.

---

## 0. Nền bằng chứng (đã tự chạy lại)

| Bộ kiểm thử | Cách chạy | Kết quả thực tế |
|---|---|---|
| Domain + NEG + NFR + BR + REG | `npm test` | **51/51 PASS** (bao gồm E2E-01/02/03 ở mức domain) |
| Smoke HTTP | `BASE_URL=http://127.0.0.1:3021 node --experimental-sqlite scripts/smoke.js` | **54/54 PASS** |
| Evidence HTTP (NFR-07) | `... scripts/test-evidence.js` | **15/15 PASS** |
| Public flow HTTP | `... scripts/test-public-flow.js` | **18/18 PASS** |
| Internal E2E UI HTTP | `... scripts/test-e2e-ui.js` | **34/34 PASS** |
| Probe HTTP có sẵn | `node --experimental-sqlite scripts/qa-probe.js` | **28/29 PASS + 1 KNOWN-GAP (ADM-03), 0 FAIL** |
| **3 kịch bản E2E qua HTTP thật** (báo cáo `flow-execution.md`) | `node --experimental-sqlite reports/flow-http.js` | **49/49 bước đạt** |
| **Probe điểm lệch SRS** (báo cáo này, mục 6) | `node --experimental-sqlite reports/flow-probe.js` | **0/8 đạt** (8 điểm lệch được xác nhận) |

Môi trường: Node v22.22.2, Windows 11, DB tạm riêng (`flowtmp/`), server tạm port 3020/3021.
Không dùng port 3000, không chạm `data/app.db`.

**Lưu ý về chất lượng bằng chứng:** bộ `npm test` chạy ở mức **domain function**, không qua
HTTP. Vì vậy một test PASS không đồng nghĩa route/UI tương ứng hoạt động. Ở các dòng dưới,
tôi phân biệt rõ "bằng chứng domain" và "bằng chứng HTTP".

---

## 1. Bảng trạng thái tổng hợp

| Nhóm | Số yêu cầu | ĐẠT | ĐẠT-MỘT-PHẦN | THIẾU | KHÔNG-CÓ-BẰNG-CHỨNG |
|---|---:|---:|---:|---:|---:|
| User Story (PUB/SAL/TRN/RNT/WHS/PAY/ADM) | 40 | 26 | 13 | **1** | 0 |
| Quy tắc nghiệp vụ BR-01..18 | 18 | 17 | 1 | 0 | 0 |
| Ngoại lệ NEG-01..24 | 24 | 20 | 4 | 0 | 0 |
| Kịch bản E2E-01..03 | 3 | 3 | 0 | 0 | 0 |
| NFR-01..12 | 12 | 3 | 7 | **1** | 1 |
| **TỔNG** | **97** | **69** | **25** | **2** | **1** |

### (a) Yêu cầu **Must** bị THIẾU → chặn go-live theo SRS 08 mục 7

| Mã | Nội dung | Bằng chứng |
|---|---|---|
| **ADM-03** | Quản lý danh mục dùng chung (loại xe, đơn vị đếm, thông tin kho/liên hệ). Có permission `catalog.manage` trong `src/lib/rbac.js:83` nhưng **không có bảng, route, view**. `GET /app/admin/catalog` trả **404**. | `reports/flow-probe-results.json` mục ADM-03; `grep -rn catalog src/` chỉ ra 1 dòng rbac.js |

NFR-09 (sao lưu/khôi phục RPO≤24h, RTO≤8h) cũng **THIẾU** — không có script backup/restore,
không có biên bản diễn tập khôi phục. SRS 00 mục 7 yêu cầu "đáp ứng NFR" trước go-live, nên
đây là chặn thứ hai (dù NFR không gắn nhãn Must/Should).

### (b) Yêu cầu **không thể** kiểm bằng test tự động — cần UAT thủ công

| Mã | Vì sao cần thủ công |
|---|---|
| NFR-04 | Cần tải thật 50 phiên nội bộ + 200 phiên công khai, 100.000 đơn, 1.000.000 giao dịch kho, đo p95 ≥30 phút trên cấu hình ghi nhận. Không thể suy ra từ unit test. |
| NFR-06 | Kiểm hình ảnh 1366×768 và website 390px "không che thao tác/tràn ngang" — phải xem bằng mắt; CSS breakpoint có nhưng không chứng minh được bố cục. |
| NFR-09 | Phải diễn tập khôi phục thật trên môi trường tách biệt, đối chiếu đơn/phiếu/tệp. Hiện không có công cụ để diễn tập. |
| NFR-11 | "Một kỹ sư không tham gia thiết lập ban đầu triển khai lại được" — chỉ chứng minh được bằng người thật làm theo runbook. |
| NFR-08 | "Lần theo một lỗi kỹ thuật bằng mã lần xử lý" trên môi trường thật (log tập trung) — repo chỉ có `console.error`. |
| PUB-05 | Preview nội dung và trải nghiệm CMS phải đánh giá bằng mắt; lịch sử người/thời gian thì kiểm được tự động (đã có). |
| SAL-04 | "Cho xem/in bản báo giá" — chất lượng bản in/PDF phải kiểm thủ công (và hiện **chưa có** chức năng xuất). |
| ADM-05 | "Số trên dashboard khớp danh sách chi tiết" — cần người đối chiếu từng bộ lọc; tự động chỉ kiểm được từng trang riêng lẻ. |
| E2E-01/02/03 | Tôi đã chạy được qua HTTP, nhưng SRS 08 mục 1 yêu cầu UAT **trên UI với tài khoản vai trò và dữ liệu ẩn danh** — vẫn phải có biên bản UAT do đại diện nghiệp vụ ký. |
| BR-18, PUB-03 | Nội dung hiển thị cho khách (câu chữ, thông tin hỗ trợ) cần đại diện nghiệp vụ chấp nhận. |

### (c) Điểm lệch SRS phát hiện trong vòng này (xác nhận bằng HTTP thật)

| # | Điểm lệch | Mức | Bằng chứng |
|---|---|---|---|
| 1 | **ADM-03 chưa triển khai** — `GET /app/admin/catalog` = 404 | Must, chặn go-live | probe #1 |
| 2 | **ADM-06: SAL/DSP/WHS/FIN bị 403** dù có quyền `report.export`, vì route export nằm dưới mount `/app/admin` chỉ cho `user.manage/audit.read/content.manage` (`src/app.js:87`) | Should | probe #2 |
| 3 | **ADM-05: SAL bị 403** khi mở `dashboard-detail` dù có `dashboard.read` — cùng nguyên nhân mount | Must | probe #3 |
| 4 | **WHS-04/NFR-01: WHS đọc được toàn bộ danh sách khách hàng** (`/app/sales/customers` = 200) trái với "không mở quyền xem toàn bộ khách hàng cho WHS" | Must | probe #4 |
| 5 | **ADM-02/NEG-22: đặt lại mật khẩu không vô hiệu phiên đang tồn tại** — phiên cũ vẫn 200 sau khi reset | Must | probe #5 |
| 6 | **ADM-02: `must_change_password` không được thực thi** — user mới vẫn vào thẳng nghiệp vụ | Must | probe #6 |
| 7 | **SRS 00 §5: không kiểm "thời điểm dự kiến ở hiện tại/tương lai"** — gửi yêu cầu với `pickup_at` 30 ngày trong quá khứ vẫn tạo hồ sơ. `V.futureOrNow` được viết nhưng **không nơi nào gọi** (`src/lib/validate.js:82`) | Must (quy ước kiểm tra) | probe #7 |
| 8 | **NFR-02: secret mặc định nằm trong repo** — `src/app.js:40` `SESSION_SECRET \|\| 'dev-only-secret-change-in-production'` | Must | probe #8 |
| 9 | **Không có kiểm soát xung đột khi 2 người sửa cùng hồ sơ** (SRS 00 §5 "không âm thầm ghi đè"). Test NEG-24 lại **khẳng định hành vi ngược lại** ("thay đổi sau cùng thắng") | Must | `tests/neg.js:1105-1160` |
| 10 | **PAY-02: không idempotent theo khóa thao tác** — route thu tiền không dùng `guards.once`; gửi lặp 1 khoản thu một phần sẽ tạo 2 bản ghi. NEG-17 không kiểm nhánh này | Must | `src/routes/finance.js:45-60` |
| 11 | **SAL-04: không có chức năng xuất/in PDF báo giá** | Must | `grep -rn pdf src/` chỉ có nhãn upload |
| 12 | **WHS-01: không có màn hình thêm/sửa dòng lô trước phiếu nhập đầu** và **không hiển thị yêu cầu bảo quản** trên trang lô | Must | `src/views/warehouse/lot-detail.ejs:1-45`; không có route lot-line |
| 13 | **TRN-04/NEG-09: giao thất bại không tự tạo sự cố** — chỉ ném lỗi, người dùng phải tự ghi sự cố | Must | `src/domain/transport.js:339-341`; `tests/neg.js` NEG-09 |
| 14 | **PUB-04: token tra cứu không có thời hạn** — chỉ có thu hồi, không có "hết hiệu lực" | Must | `src/routes/public.js:207-210` (chỉ lọc `token_revoked_at IS NULL`) |
| 15 | **PUB-05: không chặn ẩn trang liên hệ cuối cùng**, không có preview | Must | `src/routes/admin.js:221-230` chỉ chặn trang SERVICE |
| 16 | **NFR-11: không có health check, không có bảng version migration, không có rollback** | Must | `src/app.js`, `src/db/index.js:44` migrate ad-hoc |

---

## 2. User Story

### 2.1 Public website (SRS 01)

| Mã | Tóm tắt | Trạng thái | Thực thi | Bằng chứng | Ghi chú |
|---|---|---|---|---|---|
| PUB-01 | Xem thông tin công ty và 3 dịch vụ | **ĐẠT** | `src/routes/public.js:48` (trang chủ), `:58` (giới thiệu), `:64` (danh sách DV), `:71` (chi tiết DV); chỉ đọc `status='PUBLISHED'` | `smoke` 54/54; flow HTTP bước E2E-01/1a (200); NEG-23 PASS (nháp/ẩn không trả về) | Giá tham khảo không hiển thị số cứng — không có giá trên trang DV, nên không vi phạm |
| PUB-02 | Gửi yêu cầu dịch vụ | **ĐẠT-MỘT-PHẦN** | `src/routes/public.js:114`; `src/domain/sales.js:100` (payload theo DV), `:149` (createRequest) | `test-public-flow` 18/18 (thiếu consent, SĐT sai, báo đúng trường lỗi); NEG-01 PASS; flow E2E-01/1b, E2E-02/1a, E2E-03/1a | **Thiếu:** không kiểm "thời điểm dự kiến phải ở hiện tại/tương lai" (probe #7) |
| PUB-03 | Nhận mã + token sau khi gửi | **ĐẠT** | `src/routes/public.js:143-159`; view `public/request-success.ejs:6,16` | flow E2E-01/1b: mã `YC-202611-0001` + token 32 ký tự; NFR-03 test PASS | Token không vào URL (render POST); thông báo phân biệt "tiếp nhận" ≠ "xác nhận cung cấp" (`request-success.ejs:21`) |
| PUB-04 | Tra cứu tiến độ | **ĐẠT-MỘT-PHẦN** | `src/routes/public.js:178-244`; `buildPublicView` `:293` | flow E2E-01/7a (200, không lộ ghi chú nội bộ/số dư), 7b (404 thông báo chung); NEG-02 PASS; `test-public-flow` | **Thiếu:** token không có TTL → không có nhánh "hết hiệu lực" (điểm lệch #14) |
| PUB-05 | Quản lý nội dung công khai | **ĐẠT-MỘT-PHẦN** | `src/routes/admin.js:202-245`; `content.manage` = ADM | NEG-23 PASS; REG-10 PASS (chặn `javascript:` entity); `CTRL-PUBLIC-SEED` PASS | **Thiếu:** không có preview; không chặn ẩn trang liên hệ cuối cùng (điểm lệch #15) |

### 2.2 Kinh doanh & đơn dịch vụ (SRS 02)

| Mã | Tóm tắt | Trạng thái | Thực thi | Bằng chứng | Ghi chú |
|---|---|---|---|---|---|
| SAL-01 | Quản lý hồ sơ khách hàng | **ĐẠT** | `src/domain/sales.js:15,43,56,82`; route `sales.js:21-115` | NEG-03 PASS (trùng ĐT cảnh báo, không tự gộp; khách INACTIVE không tạo đơn); REG-02 PASS; probe `SAL-01-UPDATE-TYPE` PASS | Snapshot đơn đã chốt không bị sửa vì lưu trong `snapshot_json` (`order.js:51-64`) |
| SAL-02 | Tiếp nhận & làm rõ yêu cầu | **ĐẠT** | `sales.js:149,186,205,222,239`; reissue token `routes/sales.js:238-261` | flow E2E-01/2b–2d; NEG-01/03 PASS; smoke | Đóng không tiếp tục bắt buộc lý do (`sales.js:193`) |
| SAL-03 | Phân công & lưu trao đổi | **ĐẠT** | `sales.js:222` (chỉ SAL + ACTIVE), `:239` (event append-only) | flow E2E-01/2c–2d (302); smoke | |
| SAL-04 | Lập & kiểm tra báo giá | **ĐẠT-MỘT-PHẦN** | `src/domain/quote.js:49` (createDraft), `:133` (sendQuote), `:36` (hạn hiệu lực) | flow E2E-01/3a–3c (tổng 2.000.000, SENT, yêu cầu QUOTING); NEG-04 PASS; BR-03 PASS; probe `SAL-04-PRICE-GARBAGE`/`UPDATE-EXPIRED` PASS | **Thiếu:** không xuất/in PDF (điểm lệch #11) |
| SAL-05 | Phiên bản & phản hồi báo giá | **ĐẠT-MỘT-PHẦN** | `quote.js:133-174` (SUPERSEDED), `:180` (assertAcceptable), `:201`, `:213` | NEG-04 PASS (bản 2 làm bản 1 không chấp thuận được; hết hạn bị chặn) | **Thiếu:** không ghi "kênh liên hệ" khi ghi nhận phản hồi (chỉ evidence + reason) |
| SAL-06 | Xác nhận báo giá & tạo đơn | **ĐẠT** | `src/domain/order.js:21-92`; `initOperationalRecord` `:95` | NEG-05 PASS; flow E2E-01/3d–3e (1 đơn, trip UNASSIGNED); E2E-02/1b; E2E-03/1b | Transaction `BEGIN IMMEDIATE` (`src/db/index.js:105`) |
| SAL-07 | Theo dõi & cập nhật đơn | **ĐẠT-MỘT-PHẦN** | `routes/sales.js:405-421` (order-detail), quyền tách riêng | smoke; flow E2E-01 trang đơn | **Thiếu:** không kiểm soát xung đột (điểm lệch #9) |
| SAL-08 | Ghi nhận & duyệt phụ phí | **ĐẠT** | `order.js:211` (request), `:234` (decide); route duyệt `routes/orders.js:31` | NEG-16 PASS; flow E2E-02/4b (PENDING), 5a (APPROVED → phải thu 3.300.000); REG-07 PASS | Duyệt lặp không cộng 2 lần nhờ chặn `status !== 'PENDING'` |
| SAL-09 | Hủy đơn trước thực hiện | **ĐẠT** | `order.js:258` (assertCancellable), `:309` (cancelOrder); route MGR `routes/orders.js:20`; đề nghị `routes/sales.js:438` | NEG-19 PASS; BR-15 PASS; REG-06 PASS; probe `AUTHZ-CANCEL-NEG` PASS (SAL/DSP bị 403) | |

### 2.3 Vận tải (SRS 03)

| Mã | Tóm tắt | Trạng thái | Thực thi | Bằng chứng | Ghi chú |
|---|---|---|---|---|---|
| TRN-01 | Quản lý xe & tài xế | **ĐẠT** | `src/domain/transport.js:21,48,78,95` | NEG-08 PASS (ngừng xe còn lịch bị chặn); smoke; flow E2E-01/4a | Chuẩn hoá biển số `:17` |
| TRN-02 | Điều phối & đổi phân công | **ĐẠT** | `transport.js:144,182,229`; `booking.js:21,65` | NEG-06/07/08 PASS; flow E2E-01/4a (booking HELD) | Đổi thất bại giữ booking cũ (`:202-207`) |
| TRN-03 | Nhận hàng & vận chuyển | **ĐẠT** | `transport.js:253,312` | NEG-09 PASS; flow E2E-01/5a–5b (PICKED_UP → đơn IN_PROGRESS) | "Thời điểm nhập" chỉ có trong audit `created_at`, không có cột riêng |
| TRN-04 | Giao hàng & hoàn tất | **ĐẠT-MỘT-PHẦN** | `transport.js:332` (delivered), `:369` (complete) | flow E2E-01/5c–5e (DELIVERED → COMPLETED, booking RELEASED); NEG-09 PASS; `test-evidence` 15/15 | **Thiếu:** giao thất bại không tự tạo sự cố (điểm lệch #13) |
| TRN-05 | Sự cố & chậm tiến độ | **ĐẠT** | `transport.js:405,427,444,484` | NEG-10 PASS (kéo dài chồng lịch báo xung đột, không ghi đè) | |

### 2.4 Thuê xe (SRS 04)

| Mã | Tóm tắt | Trạng thái | Thực thi | Bằng chứng | Ghi chú |
|---|---|---|---|---|---|
| RNT-01 | Tra cứu & giữ xe | **ĐẠT** | `src/domain/rental.js:35,53` | NEG-06/07 PASS; flow E2E-02/2a–2b (RESERVED, 2 đơn cùng xe không chồng lịch) | |
| RNT-02 | Đổi / bỏ giữ xe | **ĐẠT** | `rental.js:90,129` | NEG-08 PASS (đổi xung đột giữ booking cũ); smoke | |
| RNT-03 | Biên bản bàn giao xe | **ĐẠT** | `rental.js:150`; bằng chứng `src/domain/evidence.js:61` | flow E2E-02/2c–2d (HANDED_OVER + đơn IN_PROGRESS); `test-evidence` 15/15 | |
| RNT-04 | Ghi nhận trả xe | **ĐẠT** | `rental.js:205` (km ≥ giao), `:245` (lateHours) | flow E2E-02/4a (km 10.250, RETURNED, booking RELEASED); NEG-11 PASS; REG-05 PASS | Trả muộn không tự sinh tiền phạt — đúng SRS |
| RNT-05 | Hoàn tất hồ sơ thuê | **ĐẠT** | `rental.js:252` | flow E2E-02/5b (COMPLETED, đơn COMPLETED); E2E-02 domain PASS | |

### 2.5 Kho (SRS 05)

| Mã | Tóm tắt | Trạng thái | Thực thi | Bằng chứng | Ghi chú |
|---|---|---|---|---|---|
| WHS-01 | Tạo lô từ đơn kho | **ĐẠT-MỘT-PHẦN** | `order.js:117-139` (tạo lô + dòng khi tạo đơn) | flow E2E-03/1b (lô WAITING_RECEIPT, 1 dòng 100 kiện, tồn 0); NEG-14 PASS (khoá đơn vị) | **Thiếu:** không có route/view thêm–sửa dòng trước phiếu nhập đầu; không hiển thị yêu cầu bảo quản (điểm lệch #12) |
| WHS-02 | Lập & xác nhận phiếu nhập | **ĐẠT** | `warehouse.js:89,136,154,173` | flow E2E-03/2 (60 → 100 qua 2 phiếu POSTED); NEG-12 PASS; NEG-15 PASS | Nhận khác số dự kiến được phép nhưng không **bắt buộc** nhập lý do chênh lệch |
| WHS-03 | Lập & xác nhận phiếu xuất từng phần | **ĐẠT** | `warehouse.js:217,274` | flow E2E-03/3a (DRAFT không trừ tồn = 100), 3b (POSTED → 70), 5a (→ 0); NEG-12 PASS | Chống tồn âm trong transaction |
| WHS-04 | Tra cứu tồn & liên kết vận tải | **ĐẠT-MỘT-PHẦN** | `warehouse.js:37,77,247,503`; route `routes/warehouse.js:49` | flow E2E-03/4b (liên kết phiếu 70 ↔ đơn vận tải cùng khách); NEG-14 PASS | **Thiếu:** WHS đọc được toàn bộ khách hàng (điểm lệch #4) |
| WHS-05 | Điều chỉnh chứng từ đã xác nhận | **ĐẠT** | `warehouse.js:318,383` | NEG-13 PASS (giảm nhập 30 bị chặn; hoàn 5 xuất → tồn 20→25); REG-04 PASS | Chỉ MGR duyệt (`whdoc.adjust_approve`) |
| WHS-06 | Kết thúc dịch vụ kho | **ĐẠT** | `warehouse.js:455` | flow E2E-03/6a (lô COMPLETED, đơn COMPLETED); NEG-15 PASS; REG-06 PASS | Chặn khi còn DRAFT/phụ phí PENDING |

### 2.6 Thanh toán (SRS 06)

| Mã | Tóm tắt | Trạng thái | Thực thi | Bằng chứng | Ghi chú |
|---|---|---|---|---|---|
| PAY-01 | Xác định khoản phải thu | **ĐẠT** | `order.js:161` (receivable); `payment.js` | BR-13 PASS (2.000.000 + 200.000 = 2.200.000); flow E2E-01/6b; E2E-02/5a | Đơn CANCELLED → `NOT_APPLICABLE`, phải thu 0 |
| PAY-02 | Ghi nhận thu tiền | **ĐẠT-MỘT-PHẦN** | `payment.js:16` | flow E2E-01/6a,6c (1.000.000 → PAID); E2E-02/5c; NEG-17 PASS (chặn vượt, chặn trùng tham chiếu) | **Thiếu:** idempotency theo khóa thao tác (điểm lệch #10) |
| PAY-03 | Đảo khoản thu nhập sai | **ĐẠT** | `payment.js:81`; unique index `schema.sql:361` | NEG-18 PASS (đảo 1 lần đúng số dư; đảo lần 2 bị chặn; đơn COMPLETED không mở lại) | |
| PAY-04 | Tra cứu công nợ & lịch sử | **ĐẠT** | `payment.js:130,160,171`; route `routes/finance.js:15,75` | NEG-20 PASS (đúng ngày đến hạn chưa quá hạn); smoke; flow E2E-03/6b | |

### 2.7 Quản trị (SRS 07)

| Mã | Tóm tắt | Trạng thái | Thực thi | Bằng chứng | Ghi chú |
|---|---|---|---|---|---|
| ADM-01 | Đăng nhập & quản lý phiên | **ĐẠT** | `src/lib/auth.js:47` (5 lần sai/15 phút → khoá 15 phút), `:88` (idle 30 phút); `routes/auth.js:16` | NEG-22 PASS (phần khoá tài khoản + chặn sai 5 lần); smoke | Không có đăng ký từ website |
| ADM-02 | Quản lý tài khoản & phân quyền | **ĐẠT-MỘT-PHẦN** | `routes/admin.js:61,93,126,155`; chặn khoá ADM cuối `:103,132` | NEG-21 PASS (ADM đơn vai trò không thu tiền/xuất kho); smoke; `AUTHZ-*` PASS | **Thiếu 2 nhánh:** reset mật khẩu không vô hiệu phiên (#5); `must_change_password` không thực thi (#6) |
| ADM-03 | Quản lý danh mục dùng chung | **THIẾU** | Chỉ có permission `rbac.js:83`; không bảng/route/view | probe #1: `GET /app/admin/catalog` = **404**; `qa-probe` KNOWN-GAP | **Chặn go-live** |
| ADM-04 | Tra cứu lịch sử thao tác | **ĐẠT** | `src/lib/audit.js:22,60`; `routes/admin.js:174-199` | NEG-24 PASS (audit đổi giá/lịch/quyền/chứng từ; không route sửa/xoá); BR-17 PASS; `ADM-04-DAY-FILTER` PASS | Không chứa secret/token |
| ADM-05 | Dashboard vận hành & tài chính | **ĐẠT-MỘT-PHẦN** | `routes/dashboard.js:14-85`; `routes/admin.js:248-314` | smoke; NEG-20 PASS (dashboard không đếm đôi) | **Thiếu:** không có bộ lọc ngày trên dashboard; `dashboard-detail` trả **403** với SAL (probe #3) |
| ADM-06 | Xuất danh sách báo cáo (Should) | **ĐẠT-MỘT-PHẦN** | `routes/admin.js:317-383` (CSV + chống công thức Excel) | `ADM-06-CSV-EXPORT` PASS (khi gọi bằng ADM); probe #2: SAL/DSP/WHS/FIN bị **403** | Should — lỗi phân quyền mount `src/app.js:87` |

---

## 3. Quy tắc nghiệp vụ BR-01..BR-18

| Mã | Tóm tắt | Trạng thái | Thực thi | Bằng chứng |
|---|---|---|---|---|
| BR-01 | Mã duy nhất, hệ thống cấp, không sửa | ĐẠT | `src/lib/ids.js:45`; counters trong `schema.sql:396` | REG-08 PASS |
| BR-02 | Một yêu cầu một loại DV; đổi loại phải đóng + tạo mới có liên kết | **ĐẠT-MỘT-PHẦN** | `service_requests.service_type` cố định; `sales.js:178` chuyển trạng thái | NEG-01 PASS | Không có cơ chế "yêu cầu mới có liên kết" (`service_requests` không có cột link) |
| BR-03 | Dòng phí dương, đơn giá ≥ 0, ≥1 dòng dương; làm tròn từng dòng | ĐẠT | `src/lib/money.js:19-32`; `validate.js:104-118` | BR-03 PASS; `SAL-04-PRICE-GARBAGE` PASS |
| BR-04 | Một bản chờ; SUPERSEDED; chỉ SENT còn hạn mới ACCEPT/REJECT; 23:59:59 | ĐẠT | `quote.js:14,36,133,180`; `time.js:114` | NEG-04 PASS; BR-04 PASS |
| BR-05 | Tối đa 1 đơn/yêu cầu, nguyên tử | ĐẠT | `order.js:24-36`; `uq_orders_quote` `schema.sql:150` | NEG-05 PASS |
| BR-06 | Hoàn tất vận hành ≠ thanh toán | ĐẠT | `transport.js:369-401`, `rental.js:252`; `order.js:189-193` | BR-06 PASS; flow E2E-01/6b (COMPLETED + PARTIALLY_PAID) |
| BR-07 | Khoảng [start,end); chồng lịch; lịch vận tải + thuê chung nguồn | ĐẠT | `time.js:126-138`; `booking.js:21` | BR-07 PASS; NEG-06 PASS |
| BR-08 | Xe ACTIVE đủ tải, tài xế ACTIVE; nhất quán khi đồng thời | ĐẠT | `booking.js:42,54,65`; `db/index.js:105` | NEG-07 PASS |
| BR-09 | Xe chưa trả thực tế chặn việc sau; kéo dài chồng lịch báo xung đột | ĐẠT | `booking.js:32-38` (IN_USE chiếm [start,∞)); `transport.js:444` | NEG-10 PASS; flow E2E-02/3b (bị chặn kèm thông báo) |
| BR-10 | Đơn vị cố định, số nguyên dương, không quy đổi | ĐẠT | `schema.sql:311` (`unit_locked`); `warehouse.js` | BR-10 PASS; NEG-14 PASS |
| BR-11 | Tồn = nhập − xuất đã xác nhận; chống tồn âm | ĐẠT | `warehouse.js:37-74,274-310` | NEG-12 PASS; flow E2E-03 (100→70→0) |
| BR-12 | Điều chỉnh có liên kết nguồn + MGR duyệt; không vượt nguồn | ĐẠT | `warehouse.js:318,383` | NEG-13 PASS; REG-04 PASS |
| BR-13 | Phải thu = giá chốt + phụ phí APPROVED; không thu vượt | ĐẠT | `order.js:161-207`; `payment.js:40-44` | BR-13 PASS; NEG-17 PASS |
| BR-14 | Khoản thu không sửa/xoá; đảo toàn bộ tối đa 1 lần | ĐẠT | `payment.js:81-115`; `schema.sql:361` | NEG-18 PASS |
| BR-15 | Chỉ hủy đơn chưa thực hiện, chưa thu; giải phóng lịch | ĐẠT | `order.js:258-355` | BR-15 PASS; NEG-19 PASS; REG-06 PASS |
| BR-16 | Không hard delete; ngừng hoạt động/ẩn | ĐẠT | Không có route DELETE nào; `sales.js:82`, `admin.js:126` | NEG-03 PASS |
| BR-17 | Audit đủ người/thời gian/trước-sau/lý do | ĐẠT | `src/lib/audit.js:22`; gọi ở mọi domain | BR-17 PASS; NEG-24 PASS |
| BR-18 | Khách chỉ xem dữ liệu công khai | ĐẠT | `public.js:293-335` | NEG-02 PASS; flow E2E-01/7a (không lộ ghi chú nội bộ, số dư) |

---

## 4. Ngoại lệ NEG-01..NEG-24 (SRS 08 mục 4)

| Mã | Trạng thái | Bằng chứng (test đã chạy) | Ghi chú |
|---|---|---|---|
| NEG-01 | ĐẠT | `npm test` PASS | Thiếu/ sai SĐT/ số âm/ khoảng sai đều bị chặn; gửi lặp 1 hồ sơ |
| NEG-02 | ĐẠT | PASS | Token sai không lộ hồ sơ, không trả ghi chú nội bộ |
| NEG-03 | ĐẠT | PASS | Trùng ĐT cảnh báo, không tự gộp; khách INACTIVE không tạo đơn |
| NEG-04 | ĐẠT | PASS | Bản 2 làm bản 1 không chấp thuận; hết hạn bị chặn |
| NEG-05 | ĐẠT | PASS | 2 người xác nhận → 1 đơn, không thành công một phần |
| NEG-06 | ĐẠT | PASS + flow E2E-02/3b | Lịch liền nhau vẫn chặn nếu xe chưa trả thực tế |
| NEG-07 | ĐẠT | PASS | Thiếu tải/MAINTENANCE/tài xế INACTIVE bị chặn; 2 lệnh cạnh tranh 1 thành công |
| NEG-08 | ĐẠT | PASS | Đổi thất bại giữ booking cũ; ngừng xe còn lịch bị chặn |
| NEG-09 | **ĐẠT-MỘT-PHẦN** | PASS | Chặn đúng thứ tự + thiếu bằng chứng. **Nhưng** "giao không thành công ... có sự cố": hệ thống chỉ ném lỗi, sự cố do người dùng tự tạo (`tests/neg.js` phải gọi `addIncident` thủ công) |
| NEG-10 | ĐẠT | PASS | Kéo dài trùng lịch báo xung đột, không ghi đè |
| NEG-11 | ĐẠT | PASS | Km trả < giao bị chặn; trả muộn không tự sinh phạt |
| NEG-12 | ĐẠT | PASS + flow E2E-03/3a | 2 phiếu xuất 7 khi tồn 10: chỉ 1 xác nhận, tồn 3 |
| NEG-13 | ĐẠT | PASS | Giảm nhập 30 bị chặn; hoàn 5 xuất được duyệt → 25 |
| NEG-14 | ĐẠT | PASS | Không gắn phiếu xuất khác khách; không đổi đơn vị; không cộng kiện+pallet |
| NEG-15 | ĐẠT | PASS + flow E2E-03/6a | Tồn 0 nhưng còn nháp/phụ phí chờ thì chưa đóng |
| NEG-16 | ĐẠT | PASS + flow E2E-02/4b,5a | Phụ phí chưa duyệt không cộng tiền; duyệt 2 lần cộng 1 |
| NEG-17 | **ĐẠT-MỘT-PHẦN** | PASS | Chặn vượt số dư + trùng tham chiếu. **Nhưng** "gửi lại cùng thao tác không ghi đôi" không có test và không có cơ chế (điểm lệch #10) |
| NEG-18 | ĐẠT | PASS | Đảo 1 lần đúng số dư; đảo lần 2 bị chặn |
| NEG-19 | ĐẠT | PASS | Hủy đơn đã giữ xe giải phóng lịch; đã nhận hàng chặn hủy |
| NEG-20 | ĐẠT | PASS | Đúng ngày đến hạn chưa quá hạn; dashboard không đếm đôi |
| NEG-21 | ĐẠT | PASS + probe `AUTHZ-*` | Sai vai trò/sửa mã đối tượng đều bị chặn |
| NEG-22 | **ĐẠT-MỘT-PHẦN** | PASS (test) | Khoá tài khoản/thu hồi vai trò hiệu lực ngay. **Nhưng** đặt lại mật khẩu **không** vô hiệu phiên (probe #5); test hiện tại không kiểm nhánh này |
| NEG-23 | ĐẠT | PASS + `test-evidence` 15/15 | Nháp/ẩn không công khai; script không thực thi; tệp sai loại/quá 5MB không lưu |
| NEG-24 | **ĐẠT-MỘT-PHẦN** | PASS | Audit xem/không sửa đúng. **Nhưng** "hai người sửa một hồ sơ không âm thầm mất thay đổi" đang bị test khẳng định **ngược lại** (`tests/neg.js:1153-1160`: "thay đổi sau cùng thắng") |

---

## 5. Kịch bản đầu cuối E2E-01..03 (SRS 08 mục 3)

| Mã | Trạng thái | Bằng chứng domain | Bằng chứng HTTP thật |
|---|---|---|---|
| E2E-01 | **ĐẠT** | `tests/e2e.js:31` PASS | `reports/flow-http-results.json` — 23/23 bước PASS (từ gửi nhu cầu 1.200 kg → PAID, còn 0) |
| E2E-02 | **ĐẠT** | `tests/e2e.js:161` PASS | 15/15 bước PASS (gồm bước 3 "bàn giao xe cho việc tiếp theo" bị chặn kèm thông báo) |
| E2E-03 | **ĐẠT** | `tests/e2e.js:293` PASS | 11/11 bước PASS (tồn 100 → 70 → 0, thanh toán riêng từng đơn) |

Chi tiết từng bước, thông báo lỗi và trạng thái trung gian: xem `reports/flow-execution.md`.

---

## 6. NFR-01..NFR-12

| Mã | Tóm tắt | Trạng thái | Thực thi | Bằng chứng | Ghi chú |
|---|---|---|---|---|---|
| NFR-01 | Mọi API nội bộ cần đăng nhập + đúng quyền, kể cả truy cập bằng mã đối tượng | **ĐẠT-MỘT-PHẦN** | `src/middleware/auth.js:40`; `rbac.js:23`; mount `src/app.js:70-88` | `AUTHZ-CANCEL-NEG`, `AUTHZ-DECIDE-NEG`, `NFR-01-SAL-WH-POST`, `NFR-01-FIN-ASSIGN`, `NFR-01-GST-API`, `NFR-07-EVID-SAL` đều PASS | **Vượt quyền:** WHS đọc toàn bộ khách hàng (probe #4) |
| NFR-02 | Băm mật khẩu; secret ngoài repo; logout/khoá làm mất phiên | **ĐẠT-MỘT-PHẦN** | `auth.js:21` (bcrypt cost 10), `:88`; `routes/auth.js:37` | NEG-22 PASS (phần khoá); smoke | **Lệch:** fallback secret trong `src/app.js:40` (probe #8); reset mật khẩu không hủy phiên |
| NFR-03 | Token ≥128 bit, lưu băm, không ở URL/log, thu hồi/cấp lại, chặn 10 lần sai/IP/15 phút | ĐẠT | `public.js:23-30` (192 bit, SHA-256), `:184-193`; `routes/sales.js:238` | NFR-03 PASS; flow E2E-01/7a–7b; `test-public-flow` | |
| NFR-04 | p95 ≤2s/≤3s với 100.000 đơn, 1.000.000 giao dịch, 50+200 phiên | **KHÔNG-CÓ-BẰNG-CHỨNG** | Không có script tải | Không có | Không thể suy đoán là đạt |
| NFR-05 | Gửi lặp/cạnh tranh không sinh giao dịch đôi, tồn âm, thu vượt | **ĐẠT-MỘT-PHẦN** | `guards.js:15`; `db/index.js:105` (BEGIN IMMEDIATE) | NFR-05 PASS; NEG-05/07/12/17 PASS | **Thiếu** idempotency cho thu tiền (điểm lệch #10) |
| NFR-06 | Phân trang/lọc/tìm theo mã; 1366×768 và 390px | **ĐẠT-MỘT-PHẦN** | `perPage=8` ở mọi danh sách; CSS breakpoint | NFR-06 PASS (tĩnh); smoke | Kiểm hình ảnh phải làm thủ công (mục 1b) |
| NFR-07 | Chỉ PDF/JPG/PNG ≤5MB, kiểm backend, tên an toàn, tải cần quyền | ĐẠT | `evidence.js:27` (magic bytes), `:61`, `:133` | `test-evidence` 15/15; NFR-07 PASS; NEG-23 PASS | |
| NFR-08 | Log có mã lần xử lý; audit đọc theo đối tượng/người/thời gian; không log secret | **ĐẠT-MỘT-PHẦN** | `middleware/errors.js:21`; `audit.js:60` | NFR-08 PASS; NEG-24 PASS | Chỉ `console.error`, không có log tập trung/tương quan request |
| NFR-09 | Sao lưu hằng ngày RPO≤24h RTO≤8h, diễn tập khôi phục | **THIẾU** | Không có script backup/restore | Không có | Chặn go-live theo SRS 00 §7 |
| NFR-10 | UI không truy cập DB trực tiếp; validation backend; lỗi không lộ stack/secret | **ĐẠT-MỘT-PHẦN** | `middleware/errors.js:52`; `validate.js` | NFR-10 PASS; `NFR-10-NO-STACK` PASS | **Thiếu:** không có hợp đồng API được tài liệu hoá |
| NFR-11 | Cấu hình theo môi trường, secret ngoài mã, migration có phiên bản, health check, runbook, rollback | **ĐẠT-MỘT-PHẦN** | `db/index.js:12` (env DATA_DIR/DB_FILE), `app.js:40`; README §7 | smoke; kiểm thủ công | **Thiếu:** health check, bảng version migration (`migrate()` ad-hoc `db/index.js:44`), kế hoạch rollback |
| NFR-12 | Nội dung người dùng không thực thi script; CMS làm sạch; giới hạn 5 yêu cầu/IP/10 phút | ĐẠT | `src/lib/sanitize.js`; `public.js:117`; `admin.js:234` | NFR-12 PASS; REG-10 PASS; NEG-23 PASS; `NFR-12-XSS-ENTITY` PASS | |

---

## 7. Kết luận về điều kiện go-live (SRS 08 mục 7)

1. **Không đạt** "tất cả story Must có bằng chứng kiểm thử đạt": ADM-03 **THIẾU** hoàn toàn.
2. **Không đạt** "đáp ứng NFR": NFR-09 thiếu; NFR-04 không có bằng chứng; NFR-02/NFR-11 lệch.
3. **Đạt** "ba luồng dịch vụ trong tài liệu 08 chạy thành công": đã chạy lại qua HTTP thật, 49/49 bước.
4. **Chưa đạt** "không còn lỗi Sev-1/Sev-2 về quyền, tồn kho, công nợ hoặc lịch nguồn lực":
   - Sev-2 về **quyền**: WHS đọc toàn bộ khách hàng; ADM-06/ADM-05 bị chặn nhầm vai trò.
   - Sev-2 về **công nợ**: PAY-02 không idempotent.
   - Sev-2 về **phiên**: reset mật khẩu không vô hiệu phiên.
   (Không phát hiện lỗi tồn kho hay lịch nguồn lực trong các luồng đã chạy.)

**Khuyến nghị xử lý trước go-live (theo thứ tự):** ADM-03 → NFR-09 → reset mật khẩu hủy phiên
→ phân quyền mount `/app/admin` cho `report.export`/`dashboard.read` → thu hồi `customer.read`
của WHS → idempotency thu tiền → kiểm soát xung đột hồ sơ → TTL token tra cứu.
