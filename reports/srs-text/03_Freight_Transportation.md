<!-- page 1 -->

# Vận tải hàng hóa

<!-- figure: 1 shape(s), page 1 -->

Phạm vi: Quản lý nguồn lực và thực hiện một chuyến cho một đơn vận tải. Vai trò: DSP thao tác; SAL/MGR xem theo quyền. Quy tắc: BR-06 đến BR-09, BR-15 đến BR-17 trong SRS tổng thể.

## TRN-01 Quản lý xe và tài xế

Ưu tiên: Must.

User Story: Là điều phối viên, tôi muốn quản lý đội xe và tài xế để biết nguồn lực có thể sử dụng. Đầu vào: Xe có biển số, loại, tải trọng kg, mô tả và trạng thái ACTIVE/MAINTENANCE/INACTIVE. Tài xế có mã, tên, điện thoại và ACTIVE/INACTIVE. Lịch rảnh/bận được tính từ booking và việc sử dụng thực tế, không nhập tay thay cho lịch.

Tiêu chí chấp nhận:

Tạo/sửa được xe và tài xế; không nhận biển số trùng sau chuẩn hóa viết hoa, khoảng trắng và dấu phân cách; tải trọng phải dương. Xe/tài xế đã được dùng trong giao dịch không xóa; ngừng hoạt động vẫn giữ lịch sử.

Khi chuyển xe/tài xế sang không sẵn sàng mà còn lịch tương lai, hiển thị các lịch cần xử lý; không cho hoàn tất thay đổi trước khi gỡ/đổi các phân công đó. Không chuyển nguồn lực đang sử dụng sang INACTIVE để bỏ qua quy trình kết thúc. Xe MAINTENANCE/INACTIVE và tài xế INACTIVE không xuất hiện như nguồn lực có thể chọn mới; backend vẫn từ chối nếu gửi mã trực tiếp.

## TRN-02 Điều phối và thay đổi phân công

Ưu tiên: Must.

User Story: Là điều phối viên, tôi muốn phân xe và tài xế phù hợp để thực hiện đơn đúng lịch và tải trọng. Đầu vào: Đơn đã xác nhận, điểm lấy/giao, khối lượng kg, thời điểm bắt đầu/kết thúc dự kiến, xe và tài xế. Khoảng này bao gồm toàn bộ thời gian xe dự kiến bị chiếm dụng, do điều phối ước lượng; không có thuật toán tính thời gian tuyến.

Tiêu chí chấp nhận:

Given chuyến UNASSIGNED và đủ dữ liệu, When phân công hợp lệ, Then chuyến sang ASSIGNED và tạo booking xe/tài xế. Kiểm tra tải trọng, trạng thái, trùng lịch xe với cả vận tải và thuê, trùng lịch tài xế theo BR-07/08. Từ chối thì không tạo booking một phần. Chỉ được đổi hoặc gỡ phân công trước PICKED_UP. Đổi thành công giải phóng lịch cũ và giữ lịch mới nhất quán; đổi thất bại giữ nguyên phân công cũ. Hai điều phối cùng giữ một xe/tài xế trong lịch chồng chỉ một thao tác thành công; người còn lại được thông báo kiểm tra lại lịch. Hiển thị lịch xe và tài xế dạng danh sách theo ngày/khoảng ngày, có mã đơn và loại dịch vụ; không bắt buộc giao diện kéo thả.

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- page 2 -->

## TRN-03 Ghi nhận nhận hàng và vận chuyển

Ưu tiên: Must. User Story: Là điều phối viên, tôi muốn cập nhật thực hiện từ thông tin tài xế cung cấp để các bộ phận theo dõi đúng tiến độ.

Tiêu chí chấp nhận:

Chỉ ASSIGNED mới được ghi PICKED_UP; kiểm tra xe/tài xế đã phân công chưa đang thực hiện việc khác theo BR-09. Nhận hàng ghi thời điểm thực tế, người bàn giao, mô tả số lượng/tình trạng và ghi chú chênh lệch; đổi đơn sang IN_PROGRESS. Nếu phát hiện khối lượng thực tế vượt tải trọng xe, không xác nhận nhận hàng; giữ ASSIGNED để điều phối đổi nguồn lực hoặc xử lý lại với kinh doanh. Chỉ PICKED_UP mới chuyển IN_TRANSIT. Không cho chuyển từ UNASSIGNED thẳng DELIVERED.

Mỗi cập nhật lưu thời điểm thực tế và thời điểm nhập; tra cứu công khai chỉ hiển thị phần được phép theo BR-18.

## TRN-04 Xác nhận giao hàng và hoàn tất

Ưu tiên: Must.

User Story: Là điều phối viên, tôi muốn ghi nhận giao hàng và bằng chứng để kết thúc chuyến có căn cứ.

Tiêu chí chấp nhận:

Chỉ IN_TRANSIT mới xác nhận DELIVERED; cần thời điểm giao, người nhận, kết quả giao và ít nhất một tệp bằng chứng PDF/JPG/PNG theo NFR-07. Thời điểm giao không trước nhận hàng; nếu giao không thành công thì giữ IN_TRANSIT và tạo sự cố, không đánh dấu đã giao. Khi DELIVERED, được chốt COMPLETED sau khi đủ bằng chứng và không còn phụ phí PENDING. Hoàn tất lưu thời điểm xe/tài xế thực sự được giải phóng, không trước thời điểm giao và không ở tương lai. Hoàn tất cập nhật đơn COMPLETED và giải phóng nguồn lực; không phụ thuộc đã thu đủ tiền hay chưa.

Gửi lại xác nhận không nhân đôi mốc/bằng chứng giao dịch; không sửa/xóa lịch sử đã xác nhận. Hệ thống không hỗ trợ giao một phần hoặc mở lại chuyến đã hoàn tất.

## TRN-05 Quản lý sự cố và chậm tiến độ

Ưu tiên: Must.

User Story: Là điều phối viên, tôi muốn ghi sự cố và ảnh hưởng lịch để chủ động phối hợp xử lý.

Tiêu chí chấp nhận:

Ghi sự cố gồm loại, thời điểm, mô tả, người xử lý, dự kiến khắc phục và trạng thái OPEN/RESOLVED; đóng sự cố có kết quả xử lý. Cờ quá hạn vận hành xuất hiện khi thời gian hiện tại vượt kết thúc cam kết mà chuyến chưa DELIVERED/COMPLETED/CANCELLED. Khi cập nhật thời gian kết thúc dự kiến, kiểm tra lại lịch; nếu chồng lịch tiếp theo, giữ lịch đang có và hiển thị các booking xung đột để điều phối đổi/dời booking tương lai. Việc xe đang sử dụng vẫn

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- page 3 -->

chặn bắt đầu công việc sau theo BR-09. Sự cố không tự làm chuyến hoàn thành hoặc tự đổi giá; phụ phí theo SAL-08.

Hệ thống không tự suy diễn vị trí GPS hoặc trạng thái giao từ thời gian dự kiến; trạng thái chỉ đổi theo sự kiện nghiệp vụ đã được ghi nhận.

## Màn hình và dữ liệu chính

Danh sách/chi tiết xe và tài xế; lịch nguồn lực; danh sách/chi tiết chuyến; phân công/đổi lịch; cập nhật mốc; tải bằng chứng; nhật ký sự cố. Dữ liệu nghiệm thu cần có xe đủ/không đủ tải, xe ngừng sử dụng và trường hợp trùng lịch với một đơn thuê xe.

## Tài liệu nghiệp vụ áp dụng

Tài liệu	User Story Cách sử dụng đúng

| POL-TRN-001 v2.0— | TRN-02 đến | Nguồn điều kiện nhận hàng, phân xe, giao hàng, ngoại |
| --- | --- | --- |
| Chính sách vận tải | TRN-05 | lệvà hoàn tất. Chỉphiên bản 2.0 ACTIVE được dùng. |
| SOP-TRN-001—Quy | TRN-01 đến | Nguồn trình tựphân công, đổi xe/tài xế, chuyển trạng |
| trình điều phối chuyến | TRN-05 | thái và xửlý chậm; dùng cho E2E-01. |
| TPL-TRN-001—Biên | TRN-03, TRN | Xác định trường giao nhận, tình trạng, sai lệch, bằng |
| bản giao nhận và sựcố | 04, TRN-05 | chứng và người ghi nhận. |

FAQ-TRN-001 — FAQ TRN-02 đến Nguồn nội dung trợ giúp và UAT; không dùng để xác

vận tải	TRN-05	nhận tải trọng, phụ phí hoặc bồi thường.

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

