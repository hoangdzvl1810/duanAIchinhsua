<!-- page 1 -->

# Theo dõi thanh toán

<!-- figure: 1 shape(s), page 1 -->

Phạm vi: Khoản phải thu và thu tiền thủ công theo từng đơn; không thay thế phần mềm kế toán. Vai trò: FIN ghi nhận; SAL/MGR xem số dư; DSP/WHS chỉ xem thông tin cần phối hợp của đơn được cấp. Quy tắc: BR-03, BR-06, BR-13 đến BR-17 trong SRS tổng thể.

## PAY-01 Xác định khoản phải thu

Ưu tiên: Must.

User Story: Là nhân viên theo dõi thanh toán, tôi muốn xem khoản phải thu theo giá đã chốt để biết khách cần trả bao nhiêu.

Tiêu chí chấp nhận:

Khi có đơn CONFIRMED, hiển thị giá báo giá chốt, các phụ phí APPROVED, tổng phải thu, ngày đến hạn, đã thu và còn lại. Tính theo BR-13, không lấy giá của bản báo giá nháp hoặc phụ phí PENDING/REJECTED.

FIN không sửa báo giá/phụ phí để thay tổng; mọi thay đổi có nguồn và quyết định tương ứng.

Đơn CANCELLED không còn nghĩa vụ thu trong hệ thống và không xuất hiện ở danh sách cần thu; giá báo giá gốc vẫn được giữ để tra cứu lịch sử. Nghĩa vụ tài chính ngoại lệ, nếu có, được xử lý theo hồ sơ được Tài chính phê duyệt. Hoàn thành dịch vụ không tự tạo khoản thu hoặc chuyển PAID.

## PAY-02 Ghi nhận thu tiền

Ưu tiên: Must. User Story: Là nhân viên theo dõi thanh toán, tôi muốn ghi từng lần thu để biết số còn phải thu của đơn. Đầu vào: Đơn, số tiền nguyên dương VND, thời điểm thực tế, phương thức CASH/BANK_TRANSFER, tham chiếu tùy chọn và ghi chú. BANK_TRANSFER bắt buộc tham chiếu chứng từ; đây là thông tin nhân viên nhập, không xác nhận tiền qua ngân hàng.

Tiêu chí chấp nhận:

Chỉ thu cho đơn CONFIRMED/IN_PROGRESS/COMPLETED còn số phải thu; không thu cho CANCELLED. Số tiền không vượt số còn phải thu tại thời điểm xác nhận; hai người ghi đồng thời không thu vượt.

Thành công tạo POSTED, cập nhật số dư và trạng thái UNPAID/PARTIALLY_PAID/PAID theo SRS; không đổi trạng thái vận hành. Gửi lại cùng khóa thao tác trả cùng giao dịch. Nếu một tham chiếu chuyển khoản đã dùng trên cùng đơn, từ chối tạo bản mới và chỉ rõ giao dịch đã có để kiểm tra. Khoản thu đã xác nhận không sửa/xóa; thông tin lỗi không để lộ dữ liệu đơn ngoài quyền.

## PAY-03 Đảo khoản thu nhập sai

Ưu tiên: Must. User Story: Là nhân viên theo dõi thanh toán, tôi muốn đính chính một khoản thu nhập sai để số dư đúng mà lịch sử không bị mất.

<!-- figure: 1 shape(s), page 1 -->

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

Tiêu chí chấp nhận:

Chọn khoản POSTED chưa đảo, nhập lý do và xác nhận; chỉ FIN được thao tác.

Tạo bản ghi đảo toàn bộ khoản gốc, giữ nguyên bản gốc và liên kết hai bản; không đảo một phần, không đảo khoản đảo. Cùng khoản gốc chỉ có tối đa một lần đảo hiệu lực kể cả thao tác đồng thời/gửi lặp.

Cập nhật lại số đã thu/còn phải thu/trạng thái; đơn COMPLETED vẫn COMPLETED dù thanh toán chuyển lại UNPAID/PARTIALLY_PAID. Đây là thao tác sửa sai bản ghi, không phát sinh lệnh hoàn tiền tại ngân hàng. Lịch sử ghi rõ người, thời gian, số tiền, lý do và giao dịch nguồn.

## PAY-04 Tra cứu công nợ và lịch sử

Ưu tiên: Must.

User Story: Là nhân viên theo dõi thanh toán hoặc quản lý, tôi muốn biết đơn còn tiền và quá hạn để phối hợp thu hồi.

Tiêu chí chấp nhận:

Danh sách lọc theo khách, loại dịch vụ, trạng thái thanh toán, ngày đến hạn và cờ quá hạn; tìm theo mã đơn.

Cờ quá hạn khi ngày hiện tại theo múi giờ hệ thống lớn hơn ngày đến hạn và số còn phải thu dương; đúng ngày đến hạn chưa là quá hạn. Tổng hợp số phải thu/đã thu/còn lại trên cùng tập đơn theo bộ lọc; không cộng khoản đảo như một khoản thu mới, không tính đơn CANCELLED. Mở chi tiết xem được báo giá chốt, phụ phí và chuỗi thu/đảo; không cho thay dữ liệu gốc qua báo cáo.

Ngày đến hạn được SAL hoặc FIN cập nhật với lý do và audit khi đơn chưa hủy; thay ngày không sửa lịch vận hành hoặc che lịch sử quá hạn trước đó.

## Ví dụ đối chiếu bắt buộc

Đơn có giá chốt 2.000.000 đồng, phụ phí APPROVED 200.000 đồng và phụ phí PENDING 100.000 đồng thì phải thu là 2.200.000 đồng. Thu 1.000.000 đồng còn 1.200.000 đồng. Đảo khoản thu này thì đã thu về 0 và còn 2.200.000 đồng. Từ chối phụ phí đang chờ không làm đổi tổng; phụ phí chờ phải được xử lý trước khi hoàn tất dịch vụ.

## Tài liệu nghiệp vụ áp dụng

Tài liệu	User Story Cách sử dụng đúng

| POL-PAY-001—Chính<br>- | Nguồn khoản phải thu, ghi nhận thu, trạng thái và đối |
| --- | --- |
| PAY 01 đến<br>sách thanh toán và đối<br>PAY-04<br>ế | chiếu; bản ghi nội bộkhông phải xác nhận ngân hàng |
| chi  u | hoặc hóa đơn. |
| SOP-PAY-001—Quy<br>PAY-01 đến<br>trình thu  đảo và đối | Nguồn trình tựkiểm sốdư, ghi nhận, đảo toàn phần và |
| ,<br>PAY-04<br>chiếu | đối chiếu; dùng cho ví dụbắt buộc. |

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

| Tài liệu | User Story | Cách sửdụng đúng |
| --- | --- | --- |
| TPL-PAY-001—Phiếu ghi | PAY-02, PAY | Xác định sốtiền, phương thức, tham chiếu, bằng chứng, |
| nhận và đính chính | 03, PAY-04 | người ghi và liên kết bản đảo; không phải lệnh hoàn tiền. |

FAQ-PAY-001 — FAQ PAY-01 đến Nguồn giải thích và UAT; không dùng để quyết định số

thanh toán	PAY-04	dư hoặc xác nhận tiền vào ngân hàng.

