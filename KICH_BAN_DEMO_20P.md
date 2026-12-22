# Kịch bản demo 20 phút cho thầy: full flow trên bản đang chạy

Dùng khi demo trực tiếp, không slide. Tài khoản: [TEST_ACCOUNTS.md](TEST_ACCOUNTS.md). Văn bản dán sẵn, chuẩn bị và xử lý sự cố: dùng lại mục 1, 5, 6 của [KICH_BAN_BAO_VE_15P.md](KICH_BAN_BAO_VE_15P.md).

Mạch demo: **dựng chiến dịch (nói nhanh) → quản lý SOS (nói nhanh) → một SOS chạy trọn từ người dân đến lúc đóng (trọng tâm) → phần hàng cứu trợ và kho (nói nhanh) → giám sát, lịch sử**.

Quy tắc nhắc lại khi cần: **cứu hộ** là đưa đội đến cứu người, **cứu trợ** là đưa hàng. SOS tick cả hai sẽ được tách thành 2 SOS khi xác minh. Tuyến cứu hộ không ghé kho, tuyến cứu trợ có điểm lấy hàng. AI chỉ gợi ý, người quyết định.

## 0. Thiết bị và tài khoản

| Thiết bị | Đăng nhập sẵn |
|---|---|
| Laptop, profile 1 | `dieuphoi1` (điều phối chính) |
| Laptop, profile 2 | `vanhanh1` (quản lý vận hành, kho) |
| Laptop, profile 3 | `admin` |
| Điện thoại A | `nguoidan1` |
| Điện thoại B | `doitruongdn1` (Đội Đà Nẵng 1) |

Trước buổi bảo vệ, triển khai bản mới theo quy trình thường, kiểm tra `C48_DEMO_KEEP_TEAM_POSITIONS=on` trên Response, mở Grafana → bảng AI → hàng ⑥ (tập test có 80 ca), rồi mở `GHEPDN0002` và kiểm tra ba đội còn rảnh. Chỉ khi đã dùng hết cả nhóm SOS dự phòng và được phép xóa dữ liệu demo mới đặt lại, muộn nhất vào tối hôm trước để còn kiểm tra lại. Không có hạn 24 giờ cho phần giờ làm.

## 1. Bảng thời gian

| Phút | Phần | Màn hình |
|---|---|---|
| 0:00–1:30 | A. Giới thiệu vai trò | 💻 admin |
| 1:30–4:30 | B. Tạo chiến dịch | 💻 dieuphoi1 |
| 4:30–6:00 | C. Quản lý SOS tổng quan | 💻 dieuphoi1 |
| **6:00–14:30** | **D. Một SOS chạy trọn vòng đời** | 📱A, 💻, 📱B |
| 14:30–16:30 | E. Gộp tuyến cứu hộ | 💻 |
| 16:30–18:30 | F. Phần cứu trợ và kho | 💻 dieuphoi1, vanhanh1 |
| 18:30–20:00 | G. Giám sát, lịch sử, kết | 💻 |

Chậm hơn 2 phút ở mốc 6:00 thì bỏ C. Chậm ở mốc 14:30 thì bỏ E và chỉ nói phần tuyến cứu trợ ở F.

## A. Giới thiệu vai trò (1:30) · 💻 admin

| Thao tác | Lời nói |
|---|---|
| **Người dùng** → danh sách tài khoản | "Hệ thống có 6 nhóm: người dân, đội cứu hộ, điều phối, vận hành kho, người duyệt độc lập và quản trị. Người dân và đội dùng app điện thoại, còn lại dùng Web." |
| Mở một tài khoản → chỉ phần vai trò và phạm vi (Toàn hệ thống / Theo chiến dịch) | "Quyền gắn theo vai trò và phạm vi. Điều phối viên phụ chỉ thấy chiến dịch được giao. Mọi lần cấp quyền đều ghi nhật ký." |

## B. Tạo chiến dịch (3:00) · 💻 dieuphoi1

| Thao tác | Lời nói |
|---|---|
| **Chiến dịch và điều phối** → tab **Bản đồ SOS** | "Đây là màn chính của điều phối: các vùng chiến dịch, SOS đang mở và thời tiết." |
| Chỉ thẻ đỏ **… SOS chưa có chiến dịch** | "SOS ngoài mọi vùng không bị bỏ sót, chúng nằm ở hàng chờ chung này." |
| Cách 1 (nên dùng): bấm thẻ đỏ → bảng **Cụm** → **Tạo chiến dịch cho cụm** | "Hệ thống gom các SOS chưa có vùng thành cụm và đề xuất sẵn tâm, bán kính." |
| Cách 2: **＋ Vẽ mới** → chạm bản đồ ở chỗ **không chồng** lên vùng khác → kéo ✥ để dời, kéo ↔ để đổi bán kính | "Điều phối khoanh vùng bằng tay, từ 500 m đến 300 km." |
| Gõ **Tên chiến dịch**, ví dụ `Demo cứu trợ lũ` → **Tạo và kích hoạt** | "Kích hoạt xong, SOS chưa có vùng nằm trong vòng tròn được tự gắn vào chiến dịch nhờ PostGIS, và kho trong vùng được tự gán để phục vụ chiến dịch." |
| Tab **Danh sách chiến dịch** → chỉ chiến dịch vừa tạo, các nút Tạm dừng / Kết thúc | "Chiến dịch có 4 trạng thái: nháp, hoạt động, tạm dừng, kết thúc. Kết thúc phải ghi lý do." |

Vẽ chồng lên vùng có sẵn thì SOS ở phần chồng sẽ thành "trùng vùng" và phải chọn tay. Đừng vẽ vào Đà Nẵng: phần D dùng chiến dịch Đà Nẵng có sẵn.

## C. Quản lý SOS tổng quan (1:30) · 💻 dieuphoi1

| Thao tác | Lời nói |
|---|---|
| Quay lại **Bản đồ SOS** → đổi lớp **Mật độ SOS**, bật **Radar mưa** | "Điều phối thấy chỗ nào dồn SOS và mưa đang ở đâu trên cùng một bản đồ." |
| Tab **Xử lý SOS** → chọn chiến dịch Đà Nẵng → chỉ các cột trạng thái, ưu tiên, nhu cầu, và bộ lọc | "Mỗi chiến dịch có hàng đợi riêng, xếp theo mức khẩn cấp và thời gian chờ. Một điều phối viên phụ trách tối đa vài chiến dịch cùng lúc để không ôm quá nhiều." |
| Tab **Đang phụ trách** (chỉ, không bấm sâu) | "Ở đây là các chiến dịch em đang nhận. Bây giờ em cho thầy xem một SOS thật đi từ đầu đến cuối." |

## D. Một SOS chạy trọn vòng đời (8:30) · trọng tâm

Thao tác chi tiết, lời nói và văn bản dán như **D1–D3** của bản 15 phút. Tóm tắt:

1. **📱A gửi SOS (1:30).** **GỬI YÊU CẦU CỨU NẠN** → **Lũ lụt** → ghim tay `Chợ Hàn, Đà Nẵng` → 4 người, 1 trẻ em, 1 người cao tuổi → tick **Cần đội cứu hộ** và **Cần hàng cứu trợ** → nhu yếu phẩm (5.1b) → mô tả (5.1) → gửi → đọc mã tra cứu → **Theo dõi tiến độ**.
2. **💻 Xác minh và tách (2:30).** SOS mới lên đầu hàng đợi → chỉ gợi ý AI và cảnh báo trùng → **Bắt đầu xác minh** → **Xác minh và chọn mức ưu tiên** → **Đã đủ thông tin** → loại hỗ trợ **Cả hai (tách thành 2 SOS)** → lý do (5.2) → xác nhận. Chỉ dòng **Đã tách ra**: SOS cứu trợ mới có mã riêng. *Ghi nhớ mã này cho phần F.*
3. **💻 Giao đội (1:00).** Tab **Điều phối** → xem khoảng cách, giờ làm trong 24 giờ qua và đội đề xuất → **Đội Đà Nẵng 1** → nếu khác gợi ý, ghi “Đội đã xác nhận sẵn sàng qua ứng dụng” rồi bấm **Giao nhiệm vụ**.
4. **📱B đội trưởng (2:00).** **Mới nhận** → **Xem chi tiết** → chỉ chỉ đường, gọi điện → **Tiếp Nhận Nhiệm Vụ** → **Bắt đầu di chuyển** → **Xác nhận đã tiếp cận** → báo hoàn thành (5.3) → gửi.
5. **📱A và 💻 kết quả (1:30).** 📱A làm mới: thấy tiến độ đội và khung **SOS liên quan**. 💻: SOS cứu hộ tự đóng sau khoảng 4 giây, SOS cứu trợ con vẫn mở. "Vòng đời trọn vẹn: gửi, xác minh, tách, giao, ứng cứu, đóng."

## E. Gộp tuyến cứu hộ (2:00) · 💻

Đăng nhập Web bằng `dieuphoi1` → Xử lý SOS → `GHEPDN0002` (Đà Nẵng, cứu hộ P2) → Điều phối. Xem gợi ý **trước khi gộp tuyến**. Ba đội xuồng là lực lượng ngoài, tự lo vật tư, không ghé kho.

| Đội | Cách SOS | Giờ làm trong 24 giờ | Điều phối viên thấy gì? |
|---|---:|---:|---|
| Đội xuồng 01 | 20 m | 16,5 | Cần nghỉ từ 16 giờ, vẫn hiện nhưng không được gợi ý |
| Đội xuồng 02 | 60 m | 4 | Gần nhất còn đủ điều kiện, sẽ được gợi ý nếu là P1 |
| Đội xuồng 03 | 120 m | 0 | Được gợi ý cho P2 vì nằm trong 60 + 500 = 560 m và làm ít giờ hơn |

Nói “P1 ưu tiên đội 02 để đến sớm. Với P2 này, đi thêm 60 mét thì có thể giao cho đội 03 chưa làm giờ nào. Đội 01 gần nhất nhưng đã cần nghỉ.”

Chọn thử **01** để chỉ ô **Lý do chọn đội (bắt buộc)**. Ví dụ giả định “Trực ban xác nhận đã thay toàn bộ kíp trực.” Quay lại, **không giao**. Bấm chọn đội được gợi ý có thể giao ngay.

Cứ 5 phút hệ thống kiểm tra tuổi vị trí. Khi đọc danh sách, hệ thống dịch mốc giờ của hai nhiệm vụ mẫu theo giờ hiện tại, giữ nguyên nhật ký chỉ được ghi thêm. Tắt bằng `C48_DEMO_KEEP_TEAM_POSITIONS=off` ngoài demo.

Như **D4** của bản 15 phút: `GHEPDN0002` → **Gộp SOS vào một tuyến** → thêm `GHEPDN0003`, `GHEPDN0004` → **Đội dự phòng GA2** → nếu khác gợi ý, nhập “GA2 đã khảo sát cả ba điểm” → **Tính tuyến và giao** (chờ 6–11 giây) → chỉ bản đồ tuyến không có điểm ghé kho → hoàn thành điểm 1. Nhóm dự phòng: `GHEPDP0001`.

## F. Phần cứu trợ và kho (2:00) · nói nhanh

*Chưa chạy thử trọn vẹn trên prod: tập trước một lần, lỗi ở bước nào thì dừng ở bước đó và nói tiếp bằng lời.*

| Thao tác | Lời nói |
|---|---|
| 💻 dieuphoi1: mở SOS cứu trợ đã tách ở D → **Xác định ưu tiên** P3 → tab **Điều phối** → giao **Đội Đà Nẵng 2** | "SOS cứu trợ đi luồng riêng." |
| Chỉ màn tuyến: **điểm lấy hàng tại kho** đứng trước điểm SOS | "Tuyến cứu trợ luôn ghé kho trước. Hệ thống tự tạo yêu cầu cấp hàng cho đội, kho giữ hàng lại." |
| 💻 vanhanh1: **Tổng quan** → **Giao hàng cho đội** | "Đội đến kho đọc mã 6 số để nhận đúng phần hàng đã giữ. Sổ kho chỉ ghi thêm, không sửa số dư trực tiếp." |
| (nói, không làm) **Nhập kho quyên góp** | "Hàng quyên góp vào kho sau khi nhân viên kiểm đếm thực tế. Nếu có tranh chấp, người không tham gia lần nhận đầu mới được đếm lại." |

Đội ngoài như quân đội tự mang vật tư nên không có bước kho nào.

## G. Giám sát, lịch sử, kết (1:30) · 💻

| Thao tác | Lời nói |
|---|---|
| dieuphoi1: **Bảng điều khiển** | "Tổng hợp SOS, đội và chiến dịch để điều phối nhìn nhanh tình hình." |
| Tab **Lịch sử** của chiến dịch Đà Nẵng → thấy các sự kiện vừa demo | "Mọi chuyển trạng thái được ghi vào bảng sự kiện chỉ ghi thêm, có trigger chặn sửa và xóa." |
| admin: **Lịch sử thao tác** | "Thao tác quản trị cũng được lưu để kiểm tra." |
| Kết | "Hệ thống chạy thật trên AWS, có sao lưu hằng ngày lên S3, giám sát bằng Prometheus và Grafana. Em xin hết phần demo." |

**Nếu cần minh họa gợi ý ưu tiên.** Mở SOS Đà Nẵng `NHAPDN0001`. Chỉ vào gợi ý **P2** và căn cứ “Có người mắc kẹt «không thể ra ngoài»”. Hỏi thêm người trong nhà còn trả lời được không, có khói, nước dâng hay nguy cơ sập không. Gemini trích dữ kiện kèm nguyên văn. Nếu Gemini lỗi, Ollama dùng cùng mẫu. Máy chủ bỏ trích dẫn không có trong lời báo và tra bảng theo tầng từ P1 đến P4. Hệ thống giữ mức gấp hơn khi đối chiếu với luật từ khóa. Nếu cả hai mô hình lỗi, luật từ khóa vẫn hoạt động. Điều phối viên xác minh, chốt ưu tiên và giao đội.

**Khi mở Grafana hàng ⑥**, nói “Ba thành viên nhóm chấm nhãn 80 ca kiểm tra. Gemini kết hợp bảng luật đạt κ 0,879 nhưng bỏ sót 3/20 P1 nên chưa đạt ngưỡng 10%. Điều phối viên quyết định.”
