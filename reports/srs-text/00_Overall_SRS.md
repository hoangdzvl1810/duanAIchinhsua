<!-- page 1 -->

# SRS tổng thể

<!-- figure: 1 shape(s), page 1 -->

## 1 Mục tiêu và phạm vi

Hệ thống hỗ trợ công ty tiếp nhận nhu cầu, báo giá, xác nhận đơn, tổ chức thực hiện và theo dõi thu tiền cho ba dịch vụ. Nhân viên có thẩm quyền kiểm tra dữ liệu và đưa ra quyết định nghiệp vụ; hệ thống thực thi các kiểm soát, trạng thái và quyền đã được phê duyệt.

### 1.1 Giả định nghiệp vụ

Một công ty, một đội xe và một kho trung chuyển; giao dịch bằng VND, hiển thị thời gian theo Asia/Ho_Chi_Minh. Vận tải nội địa, một điểm lấy và một điểm giao trên mỗi chuyến; mỗi đơn vận tải có một chuyến.

Cho thuê xe không kèm tài xế; một đơn thuê có một xe và một khoảng thời gian đặt trước.

Kho lưu ngắn hạn, quản lý theo lô và dòng hàng; chưa quản lý vị trí kệ, nhiệt độ hoặc hàng nguy hiểm. Mỗi đơn có một loại dịch vụ chính. Đơn kho và đơn vận tải có thể liên kết cùng lô hàng nhưng có trạng thái và khoản phải thu riêng. Khách hàng không cần tài khoản. Nhân viên ghi nhận việc khách chấp thuận báo giá và bằng chứng liên quan. Tài liệu giao dịch là chứng từ nghiệp vụ điện tử có lịch sử và quyền truy cập. Khoản thu được nhân viên Tài chính ghi nhận sau khi đối chiếu chứng từ; chưa tích hợp trực tiếp với ngân hàng.

### 1.2 Ngoài phạm vi

GPS thời gian thực; tối ưu tuyến; ứng dụng di động riêng; nhiều chi nhánh/kho; kế toán tổng hợp; hóa đơn điện tử; cổng thanh toán/ngân hàng; tích hợp trực tiếp với hệ thống đối tác; hợp đồng đa dịch vụ phức tạp; tự động quyết định giá; quản lý bảo dưỡng phương tiện đầy đủ.

## 2 Vai trò và quyền

Mã Vai trò	Quyền nghiệp vụ trong hệ thống

| GST | Khách truy<br>cập | Xem nội dung công khai, gửi yêu cầu, tra cứu một hồsơ bằng thông tin tru<br>cập được cấp. | y |
| --- | --- | --- | --- |
| SAL | Kinh doan | Quản lý khách hàng/yêu cầu, báo giá, tạo đơn, xem tiến độvà sốdư đơn;<br>h<br>không xác nhận giao nhận hoặc thu tiền. |  |
| DSP | Điều phối | Quản lý xe/tài xế, xem đơn vận tải/thuê, giữvà phân công xe, cập nhật thực<br>hiện/giao nhận; không sửa báo giá đã chấp thuận. |  |
| WH | Nhân viên<br>S<br>kho | Xem đơn kho, quản lý lô, lập/xác nhận chứng từnhập/xuất; chỉxem thông t<br>vận tải liên kết cần cho giao hàng. | in |
| FIN | Theo dõi<br>thanh toán | Xem đơn và giá trịđã chốt, ghi nhận/đảo giao dịch thu, tra cứu công nợ;<br>không sửa vận hành. |  |

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- page 2 -->

| Mã | Vai trò | Quyền nghiệp vụtrong hệthống |
| --- | --- | --- |
| MGR | Quản lý | Xem toàn bộnghiệp vụ/dashboard/audit, chốt hủy  đơn đủđiều kiện, chấp<br>nhận phụphí và thực hiện các thao tác ngoại lệđược quy  định. |

Quản trị hệ Quản lý tài khoản/vai trò, danh mục và nội dung website; không mặc nhiên có

ADM

thống	quyền sửa giao dịch kinh doanh.

Một tài khoản có thể được gán nhiều vai trò; quyền hiệu lực là tổng quyền được cấp. Các vai trò nội bộ có phạm vi trong một công ty; chưa tách dữ liệu theo chi nhánh hoặc theo người phụ trách. Tài xế chưa có tài khoản riêng, điều phối nhập cập nhật từ tài xế. MGR không thay thế SAL/DSP/WHS/FIN nếu chưa được gán vai trò đó.

Mọi thao tác ghi và dữ liệu nội bộ phải kiểm tra quyền tại backend. Ẩn nút trên UI không thay thế kiểm soát quyền. Không có quyền thì không trả dữ liệu chi tiết hoặc thực hiện thay đổi.

## 3 Quy tắc nghiệp vụ chung

Mã Quy tắc

<!-- figure: 2 shape(s), page 2 -->

BR Mã yêu cầu, khách hàng, báo giá, đơn, chuyến, lô và chứng từ là duy nhất, được hệ thống cấp; 01 không cho sửa mã sau khi tạo. Mã tra cứu không thay thế thông tin xác thực công khai.

<!-- figure: 1 shape(s), page 2 -->

BR Một yêu cầu thuộc một loại dịch vụ; các trường bắt buộc phụ thuộc loại dịch vụ. Muốn đổi loại 02 sau khi đã phát hành báo giá phải đóng yêu cầu cũ và tạo yêu cầu mới có liên kết.

<!-- figure: 1 shape(s), page 2 -->

Báo giá gồm dòng phí có số lượng dương, đơn giá không âm; ít nhất một dòng có giá trị dương. BR Thành tiền dòng được làm tròn đến đồng; tổng là tổng các dòng đã làm tròn. Hệ thống dùng 03 giá cuối cùng bằng VND và chưa tự động tính thuế; thuế và nội dung hóa đơn được xử lý trong

quy trình tài chính hiện hành.

<!-- figure: 2 shape(s), page 2 -->

Mỗi yêu cầu chỉ có một phiên bản báo giá đang chờ phản hồi. Phát hành bản mới thì bản đang BR chờ cũ chuyển SUPERSEDED. Chỉ bản SENT, chưa quá ngày hiệu lực, chưa bị thay thế mới 04 được ghi nhận ACCEPTED hoặc REJECTED. Ngày hiệu lực tính đến 23:59:59 theo múi giờ hệ

thống.

<!-- figure: 2 shape(s), page 2 -->

Một yêu cầu chỉ sinh tối đa một đơn dịch vụ từ báo giá ACCEPTED. Tạo lại cùng yêu cầu trả về

BR

đơn đã có. Việc ghi nhận chấp thuận và tạo đơn phải nhất quán, không để chấp thuận thành

05

công nhưng sinh hai đơn.

<!-- figure: 2 shape(s), page 2 -->

BR Phân biệt hoàn thành vận hành và thanh toán. Đơn có thể COMPLETED khi chưa thu đủ; thanh 06 toán đủ không tự làm đơn hoàn thành.

<!-- figure: 2 shape(s), page 2 -->

Khoảng lịch dùng dạng [bắt đầu, kết thúc): kết thúc phải lớn hơn bắt đầu; hai lịch chồng nếu

BR

bắt đầu A < kết thúc B và bắt đầu B < kết thúc A. Lịch vận tải và thuê xe kiểm tra trên cùng

07

nguồn dữ liệu; lịch tài xế được kiểm tra tương tự với vận tải.

<!-- figure: 1 shape(s), page 2 -->

Chỉ xe ACTIVE, đủ tải trọng khai báo và không bị chặn bảo dưỡng/ngừng sử dụng mới được

BR

giữ/phân công. Chỉ tài xế ACTIVE được phân công. Việc kiểm tra xung đột và giữ lịch phải thực

08

hiện nhất quán cả khi có hai người thao tác đồng thời.

<!-- figure: 1 shape(s), page 2 -->

<!-- page 3 -->

Mã Quy tắc

Khi xe chưa thực sự được trả/giải phóng hoặc chuyến chưa kết thúc, hệ thống không cho bắt

BR

đầu chuyến/bàn giao thuê tiếp theo dù giờ kết thúc dự kiến đã qua. Khi dự kiến kéo dài làm

09

chồng lịch tương lai, báo xung đột và yêu cầu điều phối xử lý; không âm thầm ghi đè lịch.

<!-- figure: 1 shape(s), page 3 -->

Từng dòng hàng trong lô dùng một đơn vị đếm cố định như kiện/thùng/pallet và số lượng

BR

nguyên dương. Không cộng các đơn vị khác nhau; không quy đổi đơn vị. Khối lượng kg của lô

10

được lưu riêng khi cần vận tải.

<!-- figure: 2 shape(s), page 3 -->

Tồn theo dòng hàng = tổng nhập đã xác nhận − tổng xuất đã xác nhận. Bản nháp không thay

BR

đổi tồn; xác nhận xuất phải chống tồn âm và ghi lặp kể cả khi đồng thời. Hủy bản nháp được

11

phép; không sửa/xóa chứng từ đã xác nhận.

<!-- figure: 2 shape(s), page 3 -->

Giao dịch sai trên chứng từ đã xác nhận được xử lý bằng chứng từ điều chỉnh có liên kết nguồn, BR lý do và người phê duyệt MGR. Điều chỉnh giảm tồn phải kiểm tra đủ tồn; không cho điều chỉnh 12 nhập giảm dưới lượng đã xuất. Không điều chỉnh tăng/giảm vượt số lượng còn được điều chỉnh

của nguồn.

<!-- figure: 2 shape(s), page 3 -->

Với đơn chưa hủy, tổng phải thu = giá báo giá đã chốt + phụ phí đã được MGR chấp nhận. Tổng BR đã thu = các khoản thu hợp lệ trừ các khoản đảo tương ứng. Còn phải thu = tổng phải thu − 13 tổng đã thu. Không nhận khoản thu vượt số còn phải thu; không cho số dư âm. Đơn hủy hợp lệ

có phải thu hiệu lực bằng 0, giữ giá báo giá gốc cho lịch sử và loại khỏi danh sách cần thu.

<!-- figure: 1 shape(s), page 3 -->

Thu tiền thực hiện bằng giao dịch dương gắn đơn. Khoản thu đã xác nhận không sửa/xóa; FIN BR đảo toàn bộ một khoản thu nhập sai với lý do, tối đa một lần mỗi khoản. Hệ thống không phát 14 lệnh hoàn tiền ngân hàng và không quản lý tạm ứng/đặt cọc; các nghiệp vụ này được xử lý theo

quy trình tài chính ngoài hệ thống.

<!-- figure: 2 shape(s), page 3 -->

Chỉ hủy đơn chưa bắt đầu thực hiện và chưa có khoản thu hiệu lực. Nếu đã giữ lịch thì giải BR phóng lịch cùng thao tác hủy. Đơn vận tải đã nhận hàng, thuê đã bàn giao hoặc kho đã có nhập 15 xác nhận không được hủy bằng quy trình chuẩn; trường hợp ngoại lệ phải theo quy trình xử lý

riêng được phê duyệt.

<!-- figure: 2 shape(s), page 3 -->

BR Không hard delete đối tượng đã được tham chiếu bởi giao dịch. Dùng ngừng hoạt động/ẩn/16 đóng hồ sơ phù hợp; dữ liệu lịch sử vẫn xem được.

<!-- figure: 1 shape(s), page 3 -->

BR Mọi lần đổi trạng thái, giá trị, phân công, chứng từ và quyền phải lưu người thực hiện, thời gian, 17 đối tượng, hành động, giá trị trước/sau cần thiết và lý do nếu là hủy/điều chỉnh/đảo.

<!-- figure: 1 shape(s), page 3 -->

Khách chỉ xem trạng thái công khai, mốc thời gian, loại dịch vụ và thông tin hỗ trợ. Không lộ ghi

BR

chú nội bộ, giá vốn, số dư, dữ liệu khách khác, thông tin tài xế riêng tư hoặc tài liệu bàn giao

18

nội bộ.

## 4 Trạng thái và chuyển trạng thái

Backend chỉ cho phép các chuyển trạng thái liệt kê bên dưới. Mọi thao tác ngoài luồng phải bị từ chối và không làm thay đổi dữ liệu.

### 4.1 Yêu cầu và báo giá

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- page 4 -->

Yêu cầu: NEW → CLARIFYING → QUOTING → CONFIRMED. NEW hoặc CLARIFYING có thể sang CLOSED_LOST với lý do; QUOTING có thể sang CLARIFYING để bổ sung hoặc CLOSED_LOST nếu không có báo giá đã chấp thuận. CONFIRMED chỉ đạt khi đơn được tạo thành công. Báo giá: DRAFT → SENT → ACCEPTED / REJECTED / SUPERSEDED. SENT quá hạn hiển thị EXPIRED và không thể chấp thuận; có thể tính trạng thái hết hạn khi đọc. Chỉ DRAFT được sửa. Báo giá REJECTED/EXPIRED có thể làm cơ sở tạo bản DRAFT mới. Sau khi đã có đơn, không sửa báo giá chốt; phụ phí thuộc quy trình riêng. Không hạ yêu cầu CONFIRMED về trạng thái trước đó.

### 4.2 Đơn dịch vụ

Trạng thái chung: CONFIRMED → IN_PROGRESS → COMPLETED; CONFIRMED → CANCELLED nếu BR-15 thỏa mãn. Trạng thái chi tiết của vận tải/thuê/kho được hiển thị cùng trạng thái chung, không dùng chung một trường để chứa hai ý nghĩa.

Dịch

Trạng thái chi tiết và điều kiện

vụ

| Vận<br>tải | UNASSIGNED→ASSIGNED→PICKED_UP→IN_TRANSIT→DELIVERED→COMPLETED.<br>PICKED_UP làm đơn IN_PROGRESS; COMPLETED làm đơn COMPLETED sau khi đủbằng<br>chứng giao nhận. ASSIGNED có thểquay  UNASSIGNED khi gỡlịch trước nhận hàng. |  |
| --- | --- | --- |
| Thu<br>xe | UNASSIGNED→RESERVED→HANDED_OVER→RETURNED→COMPLETED.<br>ê<br>HANDED_OVER làm đơn IN_PROGRESS; COMPLETED khi biên bản nhận lại và phí phát si<br>đã được xửlý. RESERVED có thểquay  UNASSIGNED khi bỏgiữxe trước bàn giao. | nh |

WAITING_RECEIPT → IN_STORAGE → COMPLETED. Phiếu nhập đầu tiên xác nhận làm đơn IN_PROGRESS/IN_STORAGE. Chỉ đóng COMPLETED khi mọi dòng tồn bằng 0, không còn

Kho

chứng từ nháp và nhân viên kho xác nhận kết thúc tiếp nhận. Không tự đóng ngay khi tồn về 0.

Sự cố/trễ là cờ và nhật ký đi kèm trạng thái, không cho phép bỏ qua bước. Hủy đơn theo BR-15 đồng thời đưa bản ghi vận hành về CANCELLED. Không mở lại đơn COMPLETED/CANCELLED; sửa sai phải dùng chứng từ hoặc giao dịch bổ sung có phê duyệt.

### 4.3 Chứng từ và thanh toán

Phiếu kho: DRAFT → POSTED hoặc DRAFT → CANCELLED. Phiếu điều chỉnh POSTED giữ liên kết tới phiếu nguồn. Khoản thu: POSTED → REVERSED bằng một bản ghi đảo liên kết nguồn; không đảo khoản đảo.

Thanh toán đơn chưa hủy: UNPAID khi đã thu = 0; PARTIALLY_PAID khi 0 < đã thu < phải thu; PAID khi đã thu = phải thu. Đơn CANCELLED hiển thị NOT_APPLICABLE thay vì coi là đã thanh toán. Quá hạn là cờ riêng khi ngày hiện tại > ngày đến hạn và còn phải thu > 0.

## 5 Dữ liệu và kiểm tra đầu vào

Đối tượng	Trường hoặc quan hệ cần quản lý

Mã, cá nhân/doanh nghiệp, tên, người liên hệ, điện thoại, email tùy chọn, địa

Customer

chỉ tùy chọn, trạng thái.

<!-- figure: 1 shape(s), page 4 -->

<!-- figure: 1 shape(s), page 4 -->

<!-- figure: 1 shape(s), page 4 -->

<!-- figure: 1 shape(s), page 4 -->

<!-- figure: 1 shape(s), page 4 -->

<!-- figure: 1 shape(s), page 4 -->

<!-- figure: 1 shape(s), page 4 -->

<!-- page 5 -->

Đối tượng

Trường hoặc quan hệ cần quản lý

Mã, loại dịch vụ, nguồn website/nội bộ, thông tin liên hệ ban đầu, dữ liệu

Service Request

theo dịch vụ, khách hàng đã đối chiếu, phụ trách, trạng thái, lịch sử.

<!-- figure: 1 shape(s), page 5 -->

Mã, yêu cầu, số phiên bản, hạn hiệu lực, các dòng phí, tổng tiền, điều kiện,

Quote / Quote Line

trạng thái và bằng chứng chấp thuận.

<!-- figure: 1 shape(s), page 5 -->

Mã, khách hàng, loại dịch vụ, báo giá chốt, snapshot nội dung/giá, lịch cam

Service Order

kết, trạng thái vận hành, ngày đến hạn thanh toán, phụ phí.

<!-- figure: 1 shape(s), page 5 -->

Xe: biển số duy nhất, loại, tải trọng kg, trạng thái; tài xế: mã, tên, điện thoại,

Vehicle / Driver

trạng thái.

<!-- figure: 1 shape(s), page 5 -->

Xe, tài xế nếu có, thời gian đầu/cuối, loại nguồn vận tải/thuê, mã nguồn và

Resource Booking

trạng thái giữ/đang sử dụng/giải phóng.

<!-- figure: 1 shape(s), page 5 -->

Đơn, điểm lấy/giao, người giao/nhận, hàng và khối lượng kg, lịch, xe/tài xế,

TransportTrip

trạng thái, sự cố, bằng chứng giao nhận.

<!-- figure: 1 shape(s), page 5 -->

Đơn, xe, kỳ thuê, người nhận/trả, biên bản bàn giao/nhận lại, kilomet, tình

RentalRecord

trạng, phụ phí.

<!-- figure: 1 shape(s), page 5 -->

Warehouse Lot /

Đơn kho, khách hàng, mã lô, các dòng hàng, đơn vị và số lượng dự kiến; tồn

LotLine

tính từ giao dịch.

<!-- figure: 1 shape(s), page 5 -->

Loại nhập/xuất/điều chỉnh, lô, dòng hàng/số lượng, nguồn liên kết, trạng thái,

Warehouse Document

người giao/nhận, thời gian, đơn vận tải tùy chọn.

<!-- figure: 1 shape(s), page 5 -->

Khoản thu hoặc đảo, đơn, số tiền, thời gian, phương thức, tham chiếu và lý

Payment / Charge

do; phụ phí có trạng thái chờ/chấp nhận/từ chối.

<!-- figure: 1 shape(s), page 5 -->

Content / User / Audit Nội dung công khai, tài khoản và vai trò, nhật ký thay đổi.

Quy ước kiểm tra:

Chuỗi tên 1–200 ký tự; ghi chú tối đa 2.000 ký tự; loại bỏ khoảng trắng đầu/cuối. Lỗi chỉ rõ trường cần sửa, giữ dữ liệu hợp lệ đã nhập. Điện thoại liên hệ bắt buộc, cho phép dấu + đầu và 8–15 chữ số sau chuẩn hóa; email nếu có phải đúng định dạng. Không coi việc khớp điện thoại là đủ để tự gộp khách hàng. Thời điểm dự kiến tạo mới phải ở hiện tại/tương lai. Thời điểm thực tế do nhân viên nhập không ở tương lai và không trước mốc thực tế trước đó; ghi nhận muộn được phép, lưu riêng thời gian nhập. Khối lượng kg phải dương; số lượng kho theo BR-10; số kilomet không âm và khi trả không nhỏ hơn khi giao. Giá trị tiền lưu chính xác đến đồng, không dùng số thực gây sai lệch tổng. Khi hai người cập nhật cùng hồ sơ đã thay đổi, người lưu sau nhận thông báo tải lại hoặc giải quyết xung đột; không âm thầm ghi đè.

## 6 Yêu cầu phi chức năng

Các chỉ tiêu dưới đây là đường cơ sở nghiệm thu kỹ thuật của hệ thống. Trước go-live, đội vận hành phải xác nhận dung lượng, cửa sổ bảo trì và cảnh báo theo hạ tầng production đã chọn.

<!-- figure: 1 shape(s), page 5 -->

<!-- figure: 1 shape(s), page 5 -->

<!-- figure: 1 shape(s), page 5 -->

<!-- figure: 1 shape(s), page 5 -->

<!-- figure: 1 shape(s), page 5 -->

<!-- page 6 -->

Mã Yêu cầu và cách kiểm tra

<!-- figure: 2 shape(s), page 6 -->

NFR Mọi API nội bộ yêu cầu đăng nhập và đúng quyền; kiểm tra cả truy cập trực tiếp bằng mã đối 01 tượng. Thử ít nhất một thao tác đọc/ghi trái quyền cho từng nhóm vai trò.

<!-- figure: 1 shape(s), page 6 -->

Mật khẩu được lưu bằng cơ chế băm mật khẩu phù hợp; secret tách cấu hình, không có trong

NFR

repository/log/UI; đăng xuất hoặc khóa tài khoản làm mất khả năng dùng phiên đó cho yêu

02

cầu tiếp theo.

<!-- figure: 2 shape(s), page 6 -->

Tra cứu công khai yêu cầu mã hồ sơ và token ngẫu nhiên tối thiểu 128 bit, lưu token dạng NFR băm. Cấp token trên trang gửi thành công, không bắt buộc SMS/email. Token không ở 03 URL/log; có thể thu hồi/cấp lại bởi SAL sau xác minh thủ công. Chặn tạm tra cứu sau 10 lần

thất bại/IP trong 15 phút, trả thông báo chung.

<!-- figure: 2 shape(s), page 6 -->

Với 50 phiên nội bộ và 200 phiên công khai đồng thời, dữ liệu tối thiểu 100.000 đơn, NFR 1.000.000 giao dịch kho và 30 xe, p95 của lượt xem/tìm kiếm chính không quá 2 giây và thao 04 tác ghi không quá 3 giây; đo trong ít nhất 30 phút trên môi trường có cấu hình được ghi nhận,

không tính thời gian truyền tệp.

<!-- figure: 2 shape(s), page 6 -->

Các thao tác xác nhận báo giá/tạo đơn, giữ lịch, nhập/xuất và thu/đảo tiền phải nhất quán;

NFR

kiểm thử gửi lại cùng thao tác và hai yêu cầu cạnh tranh không sinh giao dịch đôi, tồn âm

05

hoặc thu vượt.

<!-- figure: 2 shape(s), page 6 -->

NFR Có phân trang, lọc, tìm kiếm theo mã trên danh sách chính; UI dùng được ở 1366×768 và 06 website công khai ở chiều rộng 390 px, không che thao tác hoặc tràn ngang toàn trang.

<!-- figure: 1 shape(s), page 6 -->

NFR Tệp đính kèm chỉ nhận PDF/JPG/PNG, tối đa 5 MB/tệp; kiểm tra loại/kích thước ở backend, lưu 07 tên an toàn, không thực thi; tải file nghiệp vụ cần đúng quyền.

<!-- figure: 1 shape(s), page 6 -->

NFR Log kỹ thuật có mã lần xử lý để tra lỗi; audit đọc được theo đối tượng/người/thời gian. Không 08 log mật khẩu, token tra cứu hay nội dung cá nhân không cần thiết.

<!-- figure: 1 shape(s), page 6 -->

Sao lưu cơ sở dữ liệu và tệp nghiệp vụ hằng ngày, mục tiêu RPO không quá 24 giờ và RTO

NFR

không quá 8 giờ. Kiểm thử khôi phục trên môi trường tách biệt trước go-live và định kỳ hằng

09

năm; đối chiếu ít nhất một đơn thuộc mỗi loại dịch vụ cùng chứng từ liên quan.

<!-- figure: 1 shape(s), page 6 -->

UI không truy cập thẳng cơ sở dữ liệu. Có hợp đồng API được tài liệu hóa, validation ở

NFR

backend và thông báo lỗi có thể xử lý; lỗi hệ thống không hiển thị stack trace/secret cho

10

người dùng.

<!-- figure: 2 shape(s), page 6 -->

Có cấu hình theo môi trường, quản lý secret ngoài mã nguồn, migration có phiên bản, health NFR check, runbook triển khai và phương án rollback. Một kỹ sư không tham gia thiết lập ban đầu 11 phải triển khai lại được lên staging. UAT và production dùng release tag/commit bất biến; mọi

truy cập qua Internet phải dùng HTTPS.

<!-- figure: 2 shape(s), page 6 -->

Nội dung do người dùng nhập không được thực thi dưới dạng script/HTML nguy hiểm; nội

NFR

dung CMS được làm sạch. Thử đầu vào chứa script, dữ liệu quá dài và gửi form công khai quá

12

nhanh; giới hạn gửi mới 5 yêu cầu/IP trong 10 phút, có thông báo thử lại.

## 7 Điều kiện sẵn sàng go-live

<!-- page 7 -->

Tất cả story Must có bằng chứng kiểm thử đạt; ba luồng dịch vụ trong tài liệu 08 chạy thành công trên release candidate; đáp ứng NFR; không còn lỗi Sev-1/Sev-2 về quyền, tồn kho, công nợ hoặc lịch nguồn lực. Bàn giao mã nguồn, migration, cấu hình theo môi trường, runbook, bộ dữ liệu UAT đã ẩn danh, kết quả kiểm thử, danh sách lỗi còn lại và hồ sơ quyết định thay đổi.

## 8 Tài liệu nghiệp vụ dùng chung

Yêu cầu áp

Tài liệu	Mục đích sử dụng trong SRS

dụng

| ORG-COM-001—Hồ | PUB-01 và        Xác định ba nhóm dịch vụ, thuật ngữcông ty  và nội dung |
| --- | --- |
| sơ công ty  và danh mục | phạm vi toàn       nền. Không dùng hồsơ này  đểsuy  ra giá, lịch hoặc khả |
| dịch vụ | hệthống        năng phục vụtại thời điểm giao dịch. |
| POL-COM-001—Chính | PUB-02,<br>Là n  uồn   u   tắc thu th      hiển th   chỉnh sửa và bảo v |
| sách sửdụng thông tin | g       q  y        ập,        ị,        ệ<br>PUB-04, BR<br>thôn   tin khách hàn. |
| khách hàng | g        g<br>18, NFR-03 |
| POL-COM-002—Chính | BR-17, BR-18,<br>Xác đ nh n  u  ên tắc cấ     u  ền theo vai trò    iới h  n chia |
| sách truy  cập và chia sẻ | ị       g  y        p q  y, g       ạ<br>NFR-01, NFR<br>sẻvà kiểm soát tru   c     hồsơ. |
| thông tin nội bộ | y    ập<br>02 |

POL-COM-003 v1.1 — ADM-04, BR Xác định cách chọn phiên bản ACTIVE, xử lý bản Quy định quản lý tài liệu 17 và toàn bộ SUPERSEDED, phân loại PUBLIC/INTERNAL và quản lý

nghiệp vụ	tài liệu	thay đổi.

### 8.1 Quy tắc sử dụng tài liệu

Policy là nguồn quy tắc và điều kiện kiểm soát; tiêu chí chấp nhận không được trái policy ACTIVE.

SOP mô tả luồng vận hành tham chiếu để thiết kế chức năng, trạng thái và quyền thao tác.

TPL xác định dữ liệu và bằng chứng cần thu thập; mẫu trống không phải bằng chứng giao dịch.

FAQ và website content dùng cho nội dung công khai, hỗ trợ người dùng và kiểm thử nội dung; không thay thế policy. Dữ liệu hiện thời về xe, tồn, lịch, trạng thái và số dư luôn lấy từ hệ thống giao dịch.

<!-- figure: 1 shape(s), page 7 -->

<!-- figure: 1 shape(s), page 7 -->

<!-- figure: 1 shape(s), page 7 -->

<!-- figure: 1 shape(s), page 7 -->

<!-- figure: 1 shape(s), page 7 -->

