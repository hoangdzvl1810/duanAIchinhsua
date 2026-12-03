<!-- page 1 -->

# Nghiệm thu và truy vết yêu cầu

## 1 Cách nghiệm thu

Đội dự án thực hiện UAT trên release candidate đã gắn release tag/commit và được triển khai bằng cấu hình dự kiến cho production. Sử dụng bộ dữ liệu UAT đã ẩn danh, tài khoản theo vai trò và thao tác thực tế trên UI; kiểm tra quyền, cạnh tranh dữ liệu và gửi lặp có thể bổ sung bằng công cụ gọi API. Không dùng ảnh chụp giao diện để thay kết quả lưu/truy xuất thực.

Mỗi kết quả ghi: mã test, requirement/story/BR/NFR, điều kiện ban đầu, input, bước thực hiện, kết quả mong đợi, kết quả thực tế, pass/fail, bằng chứng và phiên bản. Kiểm tra lại lỗi đã sửa, giữ cả kết quả trước và sau.

## 2 Bộ dữ liệu UAT và tài khoản kiểm thử

Nhóm dữ liệu Nội dung cần có

| Tài khoản | Ít nhất một tài khoản riêng cho SAL, DSP, WHS, FIN, MGR, ADM; thêm tài khoản bị<br>khóa và một tài khoản kiêm hai vai trò đểkiểm tra quyền. |  |
| --- | --- | --- |
| Khách hàng | Ít nhất 5 khách, gồm cá nhân/doanh nghiệp, hồsơ ngừng dùng và hai hồsơ cần cả<br>báo trùng thông tin liên hệ. | nh |
| Xe/tài xế | Ít nhất 6 xeở2 mức tải trọng, có xe ACTIVE/MAINTENANCE/INACTIVE; ít nhất 4 tài<br>xế, có một INACTIVE. |  |
| Website/yê<br>cầu | u        Nội dung đủba dịch vụ, bản nháp/ẩn; ít nhất 12 yêu cầu, có dữliệu thiếu, đóng<br>không tiếp tục và yêu cầu đã tạo đơn. |  |
| Báo giá/đơn | Ít nhất 9 đơn, mỗi dịch vụ3 đơnởcác trạng thái khác nhau; có báo giá nhiều phiên<br>bản, hết hiệu lực và bịtừchối. |  |
| Kho | Ít nhất 3 lô, có lô 2 dòng khác đơn vị, nhập nhiều lần, xuất một phần, điều chỉnh và<br>một lô tồn 0 chờkết thúc. |  |

Có đơn chưa thu/thu một phần/thu đủ/quá hạn, khoản thu đã đảo và đơn hoàn tất

Thanh toán

còn phải thu.

Số lượng này phục vụ demo nghiệp vụ. Kiểm tra NFR-04 cần tập dữ liệu và lượt truy cập riêng theo quy mô nêu trong SRS; không phải nhập thủ công toàn bộ dữ liệu đó.

## 3 Kịch bản đầu cuối bắt buộc

### E2E-01 Vận tải từ website tới hoàn tất và thu tiền

Yêu cầu liên quan: PUB-01 đến PUB-04; SAL-01 đến SAL-07; TRN-01 đến TRN-04; PAY-01/02/04; ADM 04/05.

1. Khách xem dịch vụ, gửi nhu cầu vận tải 1.200 kg và lưu mã/token.

2. SAL tiếp nhận, đối chiếu khách, phân công phụ trách và ghi trao đổi.

<!-- page 2 -->

3. Lập/phát hành báo giá 2.000.000 đồng còn hiệu lực; ghi khách chấp thuận để sinh đơn.

4. DSP phân xe tải trọng 2.000 kg và tài xế rảnh cho khoảng lịch xác định.

5. Ghi nhận nhận hàng, đang vận chuyển, giao hàng cùng bằng chứng và hoàn tất.

6. FIN ghi thu 1.000.000 đồng rồi 1.000.000 đồng còn lại.

7. Khách tra cứu; MGR đối chiếu dashboard và audit.

Kỳ vọng: Một yêu cầu/một đơn/một chuyến; trạng thái đi đúng luồng; đơn có thể hoàn tất trước khi PAID; cuối cùng PAID, còn phải thu 0. Khách không xem được ghi chú hoặc số dư nội bộ.

### E2E-02 Thuê xe và trả muộn có phát sinh

Yêu cầu liên quan: PUB-02/03; SAL-02/04/05/06/07/08; TRN-01; RNT-01 đến RNT-05; PAY-01/02/04; ADM-04/05.

1. Tiếp nhận nhu cầu thuê, báo giá chốt 3.000.000 đồng và tạo đơn.

2. DSP giữ xe không xung đột, bàn giao có kilomet, tình trạng và bằng chứng.

3. Thiết lập tình huống đã quá giờ hẹn trả nhưng chưa nhận lại; thử bàn giao xe cho công việc tiếp theo.

4. Ghi nhận trả muộn, kilomet trả hợp lệ, đề nghị phụ phí 300.000 đồng.

5. MGR chấp nhận phụ phí; DSP hoàn tất; FIN ghi thu đủ 3.300.000 đồng.

Kỳ vọng: Trước khi trả, xe vẫn bận thực tế và không thể bàn giao tiếp; quá hạn được đánh dấu. Sau nhận lại, xe được giải phóng nếu đủ điều kiện. Phụ phí chỉ vào phải thu sau chấp nhận, hoàn tất không còn đề nghị chờ.

### E2E-03 Kho nhập nhiều lần xuất từng phần và nối vận tải

Yêu cầu liên quan: SAL-02/04/06/07; WHS-01 đến WHS-04/06; TRN-02/03/04; PAY-01/02; ADM-04/05.

1. Tạo đơn kho và lô với một dòng 100 kiện dự kiến.

2. Nhập thực tế 60 kiện rồi 40 kiện bằng hai phiếu POSTED.

3. Lập nháp xuất 30 kiện; kiểm tra tồn vẫn 100; xác nhận xuất thì tồn 70.

4. Tạo đơn vận tải riêng cùng khách, điểm lấy là kho; liên kết phiếu xuất đợt sau 70 kiện với đơn này.

5. Xác nhận xuất 70, DSP xác nhận nhận hàng và thực hiện chuyến theo quy trình vận tải.

6. Kiểm tra tồn 0; WHS xác nhận kết thúc nhận thêm, chốt đơn kho; ghi thanh toán cho từng đơn riêng.

Kỳ vọng: Tồn 100 → 70 → 0 theo phiếu xác nhận; không có tồn âm. Liên kết không tự ghi mốc nhận hàng/giao hàng hoặc cộng chung khoản phải thu hai đơn. Đơn kho chỉ hoàn tất khi đủ điều kiện WHS-06.

## 4 Kiểm tra ngoại lệ và kiểm soát nghiệp vụ

Mã

Tình huống và kết quả cần có	Truy vết chính

test

| NEG | Gửi form thiếu điện thoại/sai ngày/sốlượng âm; không tạo yêu cầu, lỗi | PUB-02/03; BR |
| --- | --- | --- |
| 01 | đúng trường. Gửi lại cùng lần gửi hợp lệchỉcó một hồsơ. | 02; NFR-05/12 |
| NEG | Tra cứu mã đúng/token sai hoặc token đã thu hồi; không lộhồsơ. Thử | PUB-04; SAL-02; |
| 02 | quá giới hạn bịchặn tạm; không trảghi chú nội bộkểcảtoken đúng. | BR-18; NFR-03 |

<!-- page 3 -->

| Mã<br>test | Tình huống và kết quảcần có | Truy  vết chính |
| --- | --- | --- |
| NEG | Tạo hồsơ trùng điện thoại thì cảnh báo, không tựgộp; khách | SAL 01  BR  16 |
| 03 | INACTIVE không tạo đơn mới. | -;      - |
| NEG | Phát hành báo giá bản 2 làm bản 1 không thểchấp thuận; báo giá hết | SAL-04/05; BR |
| 04 | ngày  hiệu lực không chấp thuận được. | 03/04 |
| NEG | Hai người xác nhận cùng báo giá: chỉmột đơn và một bản ghi vận | SAL-06; BR-05; |
| 05 | hành; thửgây  lỗi giữa chừng không báo thành công một phần. | NFR-05 |
| NEG | Gán chuyến vào xe đã giữcho thuê cùng giờbịtừchối. Lịch 08:00–<br>10:00 và 10:00–12:00 đư  c đ  t liền nhau  vẫn ch  n bắt đầu vi  c sau | TRN-02/03; RNT |
| 06 | ợ     ặ;        ặ        ệ<br>nếu xe chưa trảthực tế. | 01/03; BR-07/09 |
| NEG | Xe thiếu tải, MAINTENANCE hoặc tài xếINACTIVE bịtừchối; hai lệnh | TRN-01/02; RNT<br>01  BR  08  NFR |
| 07 | cạnh tranh giữcùng xe chỉmột thành công. | ;      -;        <br>05 |
| NEG | Đổi xe/lịch mới xung đột thất bại phải giữbooking cũ. Ngừng xe đang | TRN-01/02; RNT |
| 08 | có lịch tương lai yêu cầu xửlý lịch trước. | 02; BR-08 |
| NEG | Ghi giao hàng trước nhận hàng, bỏqua trạng thái hoặc thiếu bằng | TRN  03/04/05 |
| 09 | chứng bịtừchối; giao không thành công giữtrạng thái và có sựcố. | - |
| NEG | Kéo dài chuyến trùng lịch tiếp theo cảnh báo các lịch liên quan, không | TRN-05; RNT-04; |
| 10 | ghi đè; xe đang thực hiện chặn bắt đầu lượt sau. | BR-09 |
| NEG | Kilomet trảnhỏhơn giao hoặc trảtrước bàn giao bịtừchối; trảmuộn | RNT 03/04/05 |
| 11 | không tựsinh tiền phạt. | - |
| NEG | Hai phiếu mỗi phiếu xuất 7 trong khi tồn 10: chỉmột được xác nhận;<br>hiếu còn l  i vẫn nhá    tồn 3. Xác nh  n l  i   hiếu đã   hi khôn   trừlần | WHS-02/03; BR |
| 12 | p        ạ        p,        ậ    ạ  p        g        g<br>nữa. | 11; NFR-05 |
| NEG | Nhập 100, xuất 80, đềnghịđiều chỉnh giảm nhập 30 bịchặn. Hoàn lại<br>ấ        ồ        ề |  |
| 13 | 5 đã xu  t sai được MGR duyệt làm t  n từ20 lên 25; không đi  u chỉnh<br>lặp hoặc vượt nguồn. | WHS-05; BR-12 |
| NEG | Không gắn phiếu xuất với đơn vận tải khác khách; không sửa mã đơn vị | WHS-01/04; ADM |
| 14 | của dòng đã giao dịch; không cộng kiện với pallet thành tổng sốlượng. | 03/05; BR-10 |
| NEG | Tồn về0 nhưng còn phiếu nháp/điều chỉnh/phụphí chờthì chưa đóng | WHS  06  SAL 08 |
| 15 | đơn; đóng xong không nhận thêm hàng. | -;       - |
| NEG | Phụphí chưa duyệt không cộng tiền; chấp nhận hai lần chỉcộng một. | SAL-08; PAY-01; |
| 16 | Không tạo phụphí mới sau hoàn tất. | BR-13 |
| NEG | Thu lớn hơn sốdư hoặc hai lần cạnh tranh gây  vượt thu bịtừchối; gửi | PAY-02; BR-13/14; |
| 17 | lại cùng thao tác không ghi đôi. | NFR-05 |
| NEG | Đảo khoản thu một lần làm sốdư đúng; đảo lần hai bịtừchối. Đơn | PAY-03/04; BR |
| 18 | hoàn tất không mởlại vì đảo thu. | 06/14 |

<!-- figure: 2 shape(s), page 3 -->

<!-- figure: 2 shape(s), page 3 -->

<!-- page 4 -->

Mã

Tình huống và kết quả cần có	Truy vết chính

test

MGR hủy đơn đã giữ xe nhưng chưa thực hiện/chưa thu: giải phóng

NEG

lịch. Đã nhận hàng/bàn giao xe/nhập kho hoặc còn khoản thu hiệu lực SAL-09; BR-15

19

thì chặn hủy.

<!-- figure: 2 shape(s), page 4 -->

Khoản còn thu đúng ngày đến hạn chưa quá hạn; qua ngày kế tiếp thì

NEG

quá hạn. Dashboard đối chiếu đúng từng bộ lọc, không đếm đôi dòng PAY-04; ADM-05

20

phí.

<!-- figure: 3 shape(s), page 4 -->

NEG Truy cập API sai vai trò, sửa mã đối tượng để đọc/ghi hồ sơ trái quyền

ADM-02; NFR-01

21 đều bị chặn. ADM đơn vai trò không có quyền thu tiền/xuất kho.

<!-- figure: 2 shape(s), page 4 -->

NEG Khóa tài khoản/thu hồi vai trò/đặt lại mật khẩu làm phiên mất quyền ADM-01/02; NFR 22 ngay; không khóa ADM hoạt động cuối cùng.

02

<!-- figure: 2 shape(s), page 4 -->

NEG Nội dung nháp/ẩn không xuất hiện công khai; input script không thực PUB-01/05; NFR 23 thi; tệp sai loại/quá 5 MB không được lưu hoặc tải trái quyền.

07/12

<!-- figure: 2 shape(s), page 4 -->

NEG Xem audit đổi giá/lịch/quyền/chứng từ; không sửa audit. Hai người sửa SAL-03/07; ADM 24 một hồ sơ không âm thầm mất thay đổi của người trước.

04; BR-17

## 5 Truy vết các User Story

Phân hệ User Story

Bằng chứng tích hợp chính

<!-- figure: 1 shape(s), page 4 -->

Public PUB-01, PUB-02, PUB-03, PUB

E2E-01/02; NEG-01/02/23 và kiểm tra nội dung CMS.

website 04, PUB-05

<!-- figure: 3 shape(s), page 4 -->

SAL-01, SAL-02, SAL-03, SAL

Kinh

04, SAL-05, SAL-06, SAL-07, Ba E2E; NEG-02/03/04/05/16/19/24.

doanh

SAL-08, SAL-09

<!-- figure: 3 shape(s), page 4 -->

TRN-01, TRN-02, TRN-03, TRN

Vận tải

E2E-01/03; NEG-06/07/08/09/10.

04, TRN-05

<!-- figure: 3 shape(s), page 4 -->

RNT-01, RNT-02, RNT-03, RNT

Thuê xe

E2E-02; NEG-06/07/08/10/11.

04, RNT-05

<!-- figure: 3 shape(s), page 4 -->

WHS-01, WHS-02, WHS-03,

Kho

E2E-03; NEG-12/13/14/15.

WHS-04, WHS-05, WHS-06

<!-- figure: 3 shape(s), page 4 -->

Thanh PAY-01, PAY-02, PAY-03, PAY

Ba E2E; NEG-16/17/18/20.

toán 04

<!-- figure: 3 shape(s), page 4 -->

ADM-01, ADM-02, ADM-03,

Quản trị

Ba E2E; NEG-14/20/21/22/24.

ADM-04, ADM-05

<!-- figure: 3 shape(s), page 4 -->

Xuất báo

Nếu triển khai: đối chiếu bản CSV với bộ lọc/quyền và

ADM-06 — Should

cáo

kiểm tra văn bản có thể bị diễn giải thành công thức.

## 6 Kiểm tra phi chức năng

<!-- page 5 -->

Yêu cầu Cách xác nhận

| NFR<br>01/02/03 | NEG-02/21/22 và kiểm tra đăng nhập sai, hết phiên, token không nằm trong URL/log<br>hoặc dữliệu xuất. |  |
| --- | --- | --- |
| NFR-04 | Ghi cấu hình môi trường, dữliệu và kịch bản 20 phiên; đo sốlượt, p95 và tỷlệlỗi; khô<br>chỉđo một lần tải trang. | ng |
| NFR-05 | NEG-01/05/07/12/16/17/18; so sốbản ghi và tồn/sốdư trước/sau gửi lặp và cạnh tranh. |  |
| NFR-06 | Kiểm tra màn hình 1366×768 và website 390 px; phân trang/tìm kiếm trên dữliệu đủ<br>nhiều hơn một trang. |  |
| NFR-07/1 | NEG-01/23; thửfile sai định dạng, quá dung lượng, script trong input/CMS và ngưỡng<br>2<br>gửi form. |  |
| NFR-08 | NEG-24; lần theo một lỗi kỹthuật bằng mã lần xửlý, kiểm tra log/audit không chứa<br>secret. |  |
| NFR-09 | Sao lưu, khôi phụcởmôi trường thử, đối chiếu đơn, phiếu và tệp liên quan. |  |

Một kỹ sư không tham gia thiết lập ban đầu phải triển khai lại theo runbook; kiểm tra

NFR-10/11

API/validation và smoke test trên URL nghiệm thu cùng release tag.

## 7 Bộ bàn giao và tiêu chí kết thúc

Bộ SRS/User Story và change log thể hiện phạm vi đã thống nhất; backlog gắn mã story.

Public website, cổng nội bộ, cơ sở dữ liệu và vùng lưu tệp trên môi trường UAT; cấu hình tương đương production ở các thành phần ảnh hưởng hành vi hệ thống. Repository, release tag, cấu hình mẫu, API documentation, dữ liệu/tài khoản thử, hướng dẫn sử dụng và vận hành. Kết quả kiểm thử từng tiêu chí Must, ba E2E, các ngoại lệ và NFR; danh sách lỗi/hạn chế còn lại.

Báo cáo tiến độ, rủi ro, quyết định thay đổi, biên bản UAT, kế hoạch cutover và danh sách vấn đề tồn đọng có chủ sở hữu.

Hệ thống đủ điều kiện go-live khi các Must và NFR đạt trên release candidate, số tồn/số tiền/lịch đối chiếu đúng, không còn lỗi Sev-1/Sev-2, các lỗi còn lại có chủ sở hữu và kế hoạch xử lý, và đại diện nghiệp vụ ký biên bản UAT. Các Should đã đưa vào phạm vi phát hành phải qua tiêu chí tương ứng. Bộ SRS, kết quả UAT và release tag được lưu làm đường cơ sở quản lý thay đổi.

## 8 Kiểm soát tài liệu nghiệp vụ và lịch sử phiên bản

### 8.1 Kiểm tra cách sử dụng

Loại tài liệu Kiểm tra bắt buộc

| Polic | Ít nhất một test xác nhận điều kiện cho phép và một test từchối trường hợp vi<br>y<br>phạm. Khi policy  có nhiều phiên bản, test phải ghi phiên bản ACTIVE được dùng. |  |
| --- | --- | --- |
| SOP | E2E hoặc integration test phải bao phủthứtựbước, vai trò và chuyển trạng thái<br>chính; không biến mọi hướng dẫn thao tác thành quy  tắc nếu policy  không yêu cầ | u. |

<!-- figure: 1 shape(s), page 5 -->

<!-- figure: 1 shape(s), page 5 -->

<!-- figure: 1 shape(s), page 5 -->

<!-- figure: 1 shape(s), page 5 -->

<!-- figure: 1 shape(s), page 5 -->

<!-- page 6 -->

Loại tài liệu Kiểm tra bắt buộc

| Template | Kiểm tra trường bắt buộc, bằng chứng, người/thời gian ghi nhận và tính bất biế<br>sau xác nhận. Mẫu trống không được coi là giao dịch. | n |
| --- | --- | --- |
| FAQ/websit<br>content | e        Kiểm tra hiển thị, tìm kiếm và quyền công khai. Không lấy  câu trảlời FAQ đểvư<br>policy  hoặc quyết định sốdư, tồn, lịch, tải trọng hay  phí. | ợt |

Company	Kiểm tra nội dung công ty và danh mục dịch vụ; không dùng để xác nhận năng lực

profile	còn trống tại thời điểm đặt dịch vụ.

### 8.2 Phiên bản lưu lịch sử

Các file dưới đây phải còn truy cập được để kiểm toán thay đổi nhưng không được dùng làm nguồn yêu cầu hiện hành:

Mã	File lịch sử Phiên bản thay thế đang áp dụng

| POL-COM-003 | v1.0 | v1.1 ACTIVE |
| --- | --- | --- |
| POL-TRN-001 | v1.0 | v2.0 ACTIVE |
| POL-TRN-001 | v1.1 | v2.0 ACTIVE |
| SOP-WHS-001 | v1.0 | v1.1 ACTIVE |

SOP-ADM-001 v1.0	v1.1 ACTIVE

Tiêu chí nghiệm thu: tìm kiếm toàn bộ test case và backlog không được thấy file SUPERSEDED làm nguồn kỳ vọng. Nếu cần kiểm thử nâng cấp dữ liệu hoặc so sánh thay đổi, test phải ghi rõ đó là kiểm thử migration/version history, không phải quy tắc vận hành.

