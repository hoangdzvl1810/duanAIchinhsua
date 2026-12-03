<!-- page 1 -->

# Public website

<!-- figure: 1 shape(s), page 1 -->

Phạm vi: Thông tin công ty, ba dịch vụ, gửi yêu cầu và tra cứu công khai. Vai trò: GST; ADM quản lý nội dung. Phụ thuộc: SRS tổng thể, Kinh doanh.

## PUB-01 Xem thông tin công ty và dịch vụ

Ưu tiên: Must.

User Story: Là khách truy cập, tôi muốn hiểu công ty cung cấp gì và cách liên hệ để chọn dịch vụ phù hợp.

Yêu cầu: Trang chủ, giới thiệu, danh sách và chi tiết ba dịch vụ, loại xe/tải trọng tham khảo, kho, quy trình, FAQ và liên hệ. Giá hiển thị nếu có phải ghi rõ là tham khảo; không được coi là báo giá cam kết.

Tiêu chí chấp nhận:

Given nội dung đã xuất bản, When truy cập website không đăng nhập, Then xem được nội dung và đi đến form theo loại dịch vụ. Given một nội dung đang nháp/ẩn, When truy cập trực tiếp đường dẫn, Then không hiển thị nội dung chưa công bố. When chọn điện thoại/email hoặc gửi yêu cầu từ trang dịch vụ, Then thông tin liên hệ đúng và loại dịch vụ được chọn sẵn khi phù hợp. Nội dung hoạt động ở màn hình desktop/mobile theo NFR-06, không yêu cầu plugin hoặc tài khoản.

## PUB-02 Gửi yêu cầu dịch vụ

Ưu tiên: Must.

User Story: Là khách hàng, tôi muốn mô tả nhu cầu để công ty tiếp nhận và liên hệ tư vấn. Đầu vào chung: Loại dịch vụ, tên khách hàng/tổ chức, người liên hệ, điện thoại, email tùy chọn, ghi chú và xác nhận đã đọc thông tin sử dụng dữ liệu liên hệ.

Dịch

Trường bắt buộc bổ sung

vụ

| Vận tả | Điểm lấy/giao, tên hoặc mô tảhàng, khối lượng ước tính kg, thời gian lấy  dựkiến; t<br>i<br>yêu cầu bảo quản tùy  chọn. | hểtí | ch v | à |
| --- | --- | --- | --- | --- |
| Thuê<br>xe | Loại xe/tải trọng mong muốn, bắt đầu/kết thúc dựkiến, mục đích sửdụng. |  |  |  |

Tên/mô tả hàng, ít nhất một dòng số lượng nguyên dương và đơn vị đếm, thời gian nhập/xuất

Kho

dự kiến; khối lượng tùy chọn.

Tiêu chí chấp nhận:

Given form hợp lệ, When gửi, Then lưu một yêu cầu NEW có nguồn WEBSITE; chưa tự tạo khách hàng chính thức, báo giá, đơn hoặc giữ xe.

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- page 2 -->

Given thiếu trường bắt buộc, sai khoảng thời gian hoặc số lượng không hợp lệ, When gửi, Then chỉ rõ trường lỗi và không tạo yêu cầu. Given mạng chậm và khách bấm gửi lại cùng lần gửi, Then chỉ tạo một hồ sơ và trả cùng kết quả. Lần gửi có chủ đích mới được cấp khóa thao tác mới. Given chưa xác nhận thông tin sử dụng dữ liệu, Then không hoàn tất gửi; trang có nội dung giải thích mục đích liên hệ và người hỗ trợ. Áp dụng NFR-12 cho giới hạn gửi và dữ liệu chứa script.

## PUB-03 Nhận mã và hướng dẫn sau khi gửi

Ưu tiên: Must.

User Story: Là khách vừa gửi yêu cầu, tôi muốn nhận thông tin xác nhận để biết yêu cầu đã được tiếp nhận và theo dõi về sau.

Tiêu chí chấp nhận:

Given gửi thành công, Then hiển thị mã yêu cầu, thời điểm, loại dịch vụ, tóm tắt nhu cầu và thông tin liên hệ công ty. Hiển thị token tra cứu để khách lưu lại, giải thích cần giữ riêng; token tuân thủ NFR-03 và không tự ghi vào URL. Thông báo phân biệt đã tiếp nhận với đã xác nhận cung cấp dịch vụ; không khẳng định đã giữ xe hoặc chốt giá. Given lưu thất bại, Then không hiển thị mã thành công giả; khách có thể thử lại mà không tạo bản ghi đôi.

## PUB-04 Tra cứu tiến độ

Ưu tiên: Must. User Story: Là khách hàng, tôi muốn tra cứu hồ sơ của mình để biết nhu cầu hoặc dịch vụ đang được xử lý đến đâu.

Đầu vào: Mã yêu cầu hoặc mã đơn và token của yêu cầu tương ứng. Khi phát sinh đơn, cùng token được dùng cho đơn đó; một yêu cầu chỉ có một đơn theo BR-05.

Tiêu chí chấp nhận:

Given mã/token đúng, When tra cứu, Then hiển thị trạng thái yêu cầu, mã đơn nếu có, trạng thái công khai và các mốc thực tế đã ghi nhận. Given mã/token sai, hết hiệu lực hoặc bị thu hồi, Then trả thông báo chung, không cho biết mã tồn tại hay khách nào sở hữu. Chỉ hiển thị dữ liệu BR-18; không trả trường nội bộ trong response dù UI không hiển thị trường đó.

Mốc vận hành do nhân viên cập nhật phải xuất hiện ở lần tra cứu tiếp theo; không tạo vị trí GPS giả.

Khi vượt ngưỡng thử sai áp dụng NFR-03; không chặn xem các trang giới thiệu công khai.

## PUB-05 Quản lý nội dung công khai

Ưu tiên: Must.

User Story: Là quản trị nội dung, tôi muốn chỉnh sửa thông tin dịch vụ và liên hệ để website phản ánh thông tin được công ty duyệt.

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

Tiêu chí chấp nhận:

Given tài khoản ADM, When tạo/sửa nội dung, Then lưu được tiêu đề, nội dung, loại trang và trạng thái DRAFT/PUBLISHED/HIDDEN. Chỉ PUBLISHED xuất hiện công khai; việc ẩn nội dung không làm mất các yêu cầu dịch vụ đã phát sinh.

Không cho ẩn cả ba trang dịch vụ hoặc xóa phương thức liên hệ cuối cùng khi website đang ở trạng thái phục vụ khách hàng. Nội dung được làm sạch theo NFR-12, có preview và lịch sử người/thời gian cập nhật; tài khoản không có quyền không sửa được qua API.

## Màn hình và dữ liệu bàn giao

Trang chủ; giới thiệu; danh sách/chi tiết dịch vụ; FAQ/liên hệ; form theo dịch vụ; xác nhận gửi; tra cứu; màn hình CMS nội bộ. Bộ dữ liệu UAT phải có nội dung đủ ba dịch vụ, ít nhất một nội dung nháp và các hồ sơ đại diện cho tra cứu thành công, không tìm thấy và hết hiệu lực.

## Tài liệu nghiệp vụ áp dụng

Tài liệu	User Story	Cách sử dụng đúng

| GUIDE-PUB-001—Nội dung<br>PUB-01, PUB-05<br>giới thiệu ba dịch vụ | Nguồn nội dung khởi tạo cho trang dịch vụvà<br>dữliệu kiểm thửCMS; không mã hóa cứng vào<br>giao diện. |
| --- | --- |
| POL-PUB-001—Chính sách<br>PUB-02  PUB-03 | Xác định trường bắt buộc, thông báo sau gửi và |
| tiếp nhận yêu cầu<br>, | giới hạn của yêu cầu trực tuyến. |
| POL-PUB-002—Chính sách<br>PUB-04<br>tra cứu tiến độ | Xác định dữliệu được phép công khai và phản<br>hồi tra cứu; không trảdữliệu nội bộhoặc lịch sử<br>nhạy  cảm. |
| FAQ-PUB-001—FAQ        PUB-01, PUB-02, | Nguồn nội dung FAQ và kiểm thửhiển thị; không |
| website và yêu cầu dịch vụ        PUB-04, PUB-05 | được dùng đểnới điều kiện của policy. |

POL-COM-001 — Chính sách

Kiểm soát thông tin khách được thu thập và hiển

sử dụng thông tin khách PUB-02, PUB-04

thị.

hàng

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

