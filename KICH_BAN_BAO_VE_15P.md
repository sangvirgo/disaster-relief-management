# Kịch bản bảo vệ 15 phút: slide + demo Mobile và Web

Bản demo 20 phút không slide: [KICH_BAN_DEMO_20P.md](KICH_BAN_DEMO_20P.md).

Đi kèm slide [Reliva](docs/Slide/Reliva.pptx.pptx) (25 trang) và [TEST_ACCOUNTS.md](TEST_ACCOUNTS.md). Câu hỏi khó: [BAO_VE_HOI_DAP.md](BAO_VE_HOI_DAP.md).

Ý tưởng: **một SOS chạy trọn từ đầu tới cuối trước mặt hội đồng**. Người dân gửi trên điện thoại, tick cả **cứu hộ** lẫn **cần hàng cứu trợ**. Điều phối xác minh trên Web, hệ thống **tách thành 2 SOS**: SOS cứu hộ giữ mã cũ, phần hàng sang một SOS cứu trợ mới có mã riêng. Đội trưởng nhận SOS cứu hộ và báo tiến độ trên điện thoại khác, người dân thấy tiến độ và mã SOS cứu trợ trên máy của mình. Sau đó trình diễn gộp tuyến cứu hộ (không ghé kho) trên Web.

Quy tắc nói xuyên suốt (2026-12-15): **cứu hộ** là đưa đội đến cứu người, **cứu trợ** là đưa hàng. Cờ "nguy hiểm tính mạng" là ô riêng, không bắt buộc với SOS cứu hộ. Một SOS đã xác minh chỉ phục vụ một nhu cầu; tuyến cứu hộ và tuyến cứu trợ không bao giờ gộp chung.

## 0. Phân vai và thiết bị

| Người | Việc |
|---|---|
| Sang | Nói slide 1–17 và 24–25, dẫn lời trong lúc demo |
| Sơn | Thao tác Web (laptop chiếu lên màn hình) |
| Trí | Cầm 2 điện thoại, đưa lên camera hoặc chiếu qua scrcpy |

| Thiết bị | Đăng nhập sẵn | Dùng ở |
|---|---|---|
| Điện thoại A (người dân) | `nguoidan1` | D1, D3 |
| Điện thoại B (đội trưởng) | `doitruongdn1` (Đội Đà Nẵng 1) | D3 |
| Laptop, tab 1 | `dieuphoi1`: Chiến dịch và điều phối → Xử lý SOS | D2, D3, D4 |
| Laptop, tab 2 | slide | |

Phải đăng nhập trước giờ: mỗi lần đăng nhập mất 2–4 giây và nginx giới hạn số lần đăng nhập mỗi phút.

## 1. Chuẩn bị

Trước buổi bảo vệ, triển khai bản mới theo quy trình thường, kiểm tra `C48_DEMO_KEEP_TEAM_POSITIONS=on` trên Response, mở Grafana → bảng AI → hàng ⑥ (tập test có 80 ca), rồi mở `GHEPDN0002` và kiểm tra ba đội còn rảnh. Chỉ khi đã dùng hết cả nhóm SOS dự phòng và được phép xóa dữ liệu demo mới đặt lại, muộn nhất vào tối hôm trước để còn kiểm tra lại. Không có hạn 24 giờ cho phần giờ làm.

Nếu đã tập mà không reset được: ở D1 đổi sang loại **Mắc kẹt** hoặc ghim chỗ khác cách hơn 1 km (ví dụ "Cầu Rồng, Đà Nẵng"). Ở D2, nếu SOS gửi trực tiếp hỏng, mở `TACHDN0001` (đã gửi sẵn, cần cả hai; dự phòng tiếp `TACHDN0002`, `TACHHN0001`). Ở D4 dùng nhóm dự phòng `GHEPDP0001` (đội dùng app GB1, `doitruonggb1`).

**30 phút trước:**
1. Mở `reliva.tansang.dpdns.org`, đăng nhập đủ 3 tài khoản.
2. Trên Web, mở `GHEPDN0002` → tab Điều phối: thấy đội `Đội dự phòng GA2`, không báo thiếu vị trí.
3. Trên điện thoại B: tab "Mới nhận" trống, Đội Đà Nẵng 1 không có nhiệm vụ đang mở. Nếu đội đang bận thì đổi sang `doitruongdn2`.
4. Chép các đoạn văn ở mục 5 vào ghi chú của cả 2 điện thoại và laptop để dán, không gõ.
5. Tắt thông báo, bật không làm phiền, sạc đầy pin, độ sáng tối đa.

## 2. Bảng thời gian

| Phút | Slide | Nội dung | Ai |
|---|---|---|---|
| 0:00–0:40 | 1–3 | Mở đầu, thành viên, mục lục | Sang |
| 0:40–1:40 | 4–5 | Bối cảnh và công cụ hiện có | Sang |
| 1:40–3:20 | 6–10 | Kiến trúc và dữ liệu | Sang |
| 3:20–4:10 | 11–12 | Vai trò, tách SOS | Sang |
| 4:10–5:50 | 13–14 | Ưu tiên và kết quả thử nghiệm | Sang |
| 5:50–6:30 | 15–17 | Cứu hộ, ví dụ và công thức chọn đội | Sang |
| 6:30–13:30 | Web và Mobile | Demo | Sơn, Trí, Sang |
| 13:30–14:30 | 24 | Kết quả và hướng phát triển | Sang |
| 14:30–15:00 | 25 | Cảm ơn, mời hỏi | Sang |

Để trang 18–23 cho phần hỏi đáp về tuyến và kho. Nếu chậm, bỏ D5.

## 3. Lời nói theo slide

**1–3.** “Nhóm em giới thiệu Reliva qua hành trình một tin SOS, từ khi người dân gửi đến khi đội hoàn thành nhiệm vụ.”

**4–5.** “Lũ lên nhanh, nhiều người cùng báo về một hộ. Điều phối cần biết tin nào trùng, ai đã nhận và còn ai chưa được giúp.”

**6–10.** “Web và ứng dụng di động gọi ba dịch vụ NestJS. Mỗi dịch vụ quản lý dữ liệu riêng. PostGIS giúp tìm đội gần SOS. Trên sơ đồ, từ yêu cầu có thể lần ra nhiệm vụ, đội và nhật ký tiến độ.”

**11–12.** “Cùng một hộ có thể cần cả người đến cứu và hàng tiếp tế. Khi xác minh, hai nhu cầu có hai mã theo dõi để việc cứu người không phải chờ giao hàng.”

**13.** “Gemini trích nguyên văn «bất tỉnh». Bảng theo tầng gợi ý P1. Điều phối viên xác minh và quyết định. Nếu mô hình lỗi vẫn có luật từ khóa.”

**14.** “Ba thành viên nhóm chấm nhãn, chưa có chuyên gia đối chứng. Trên 80 ca kiểm tra, hai cách cũ M0 và M0-FT không nhận ra ca nào trong 20 ca P1. Bảng từ khóa M1 đạt κ 0,823 nhưng bỏ sót 7 ca. Gemini kết hợp bảng luật, luồng đang chạy, đạt κ 0,879 và bỏ sót 3 ca, vẫn vượt giới hạn 2 ca. Chưa phương pháp nào đạt, nên con người quyết định mức cuối. Có thể xem lại ở Grafana hàng ⑥.”

**15–16.** “Điều phối quyết định mức ưu tiên. P1 xét gần nhất sau khi loại đội cần nghỉ khỏi gợi ý. P2 cho phép thêm 500 mét để ưu tiên đội ít giờ làm.”

**17.** “Đây là công thức tổng quát. Mốc 16 giờ dựa trên quy định làm 2 giờ nghỉ 1 giờ, còn 500 mét và 2 km do nhóm chọn. Em sẽ chỉ ngay trên Web.” Lời nói đầy đủ (khoảng 1 phút rưỡi) nằm trong ghi chú slide 17, dùng khi hội đồng hỏi sâu.

## 4. Demo (7 phút): để slide 17 trên màn hình rồi chuyển sang laptop

Ký hiệu: 📱A = điện thoại người dân, 📱B = điện thoại đội trưởng, 💻 = Web điều phối.

### D1. Người dân gửi SOS (6:30–7:40) · 📱A

| Thao tác | Lời nói |
|---|---|
| Trang chủ → **GỬI YÊU CẦU CỨU NẠN** | "Người dân mở app, bấm một nút lớn." |
| Chọn loại sự cố **Lũ lụt** | |
| **Ghim vị trí trên bản đồ** → ô tìm gõ `Chợ Hàn, Đà Nẵng` → chọn gợi ý → xác nhận ghim | "Ngoài đời app lấy GPS tự động. Ở đây đang ở TP.HCM nên em ghim tay vào Đà Nẵng, nơi có chiến dịch đang mở." **Bắt buộc ghim tay**: GPS thật ở TP.HCM sẽ rơi vào chiến dịch khác |
| Tổng số người `4`, Trẻ em `1`, Người cao tuổi `1` | |
| Tick **Cần đội cứu hộ** và **Cần hàng cứu trợ** (tick thêm **Nguy cơ đe dọa tính mạng tức thời** vì nước đang lên) → app hiện dòng "Bạn chọn cả hai: điều phối viên sẽ tách thành 2 SOS riêng…" → ô **Nhu yếu phẩm cần hỗ trợ** dán `Nước uống, sữa cho bé` | "Người dân không phải biết quy trình: cần cả người lẫn hàng thì tick cả hai. Cờ nguy hiểm tính mạng là ô riêng, ở đây tick vì nước đang lên nên SOS được gợi ý mức cao." |
| Dán **Mô tả** (mục 5.1), kiểm tra Số điện thoại | "Mô tả để người dân tự viết, không bắt buộc điền nhiều." |
| **XÁC NHẬN GỬI YÊU CẦU CỨU NẠN** → màn "Đã tiếp nhận SOS" → đọc to mã tra cứu → **Theo dõi tiến độ** | "Gửi xong có ngay mã tra cứu. Người dân không còn phải đoán đã có ai nhận chưa." |

Để 📱A ở màn theo dõi, đặt sang một bên. AI đánh giá xong khoảng 8 giây sau khi gửi.

### D2. Điều phối xác minh và giao đội (7:40–9:10) · 💻

| Thao tác | Lời nói |
|---|---|
| Hàng đợi tự làm mới khoảng 3 giây → SOS mới ở đầu danh sách → mở | "SOS vừa gửi đã lên hàng đợi, đã tự gắn vào chiến dịch Đà Nẵng nhờ PostGIS so tọa độ với vùng chiến dịch." |
| Chỉ cột **Nhu cầu** = Cả hai, dòng nhắc "SOS cần cả cứu hộ và nhu yếu phẩm. Khi xác minh, phần nhu yếu phẩm sẽ được tách…", gợi ý AI (mức ưu tiên, lý do) và cảnh báo trùng (không có) | "Gemini đọc mô tả, gợi ý mức ưu tiên kèm lý do. Đây chỉ là gợi ý; nếu dữ liệu thay đổi, gợi ý bị đánh dấu cũ." |
| **Bắt đầu xác minh** | "Bấm xác minh thì hồ sơ được giữ cho em 15 phút, điều phối khác không xử lý chồng." |
| **Xác minh và chọn mức ưu tiên** → mức đã chọn sẵn theo gợi ý (giữ nguyên) → Căn cứ dữ kiện **Đã đủ thông tin** → **Loại hỗ trợ** để **Cả hai (tách thành 2 SOS)** → dán lý do (mục 5.2) → **Xác minh, chọn P… và tiếp tục** | "Bắt buộc ghi căn cứ, vì đây là quyết định của người, được lưu vào lịch sử. Điều phối viên cũng sửa được loại hỗ trợ nếu người dân tick nhầm." |
| Phần thông tin hồ sơ: chỉ dòng **Đã tách ra: `<mã mới>` · Cứu trợ nhu yếu phẩm** → bấm mã → SOS cứu trợ **Đã xác minh**, chỉ cần hàng, có mã tra cứu riêng → quay lại SOS cứu hộ (dòng **Tách từ** dẫn ngược lại) | "Phần hàng đã thành một SOS cứu trợ riêng, giữ nguyên vị trí, số người và người báo. SOS cứu hộ này chỉ còn việc cứu người, nên tuyến cứu hộ không phải ghé kho. SOS cứu trợ sẽ được xếp mức và giao đội có ghé kho riêng." |
| Tab **Điều phối** → danh sách đội và giờ làm | "Hệ thống lọc đội đang rảnh, đủ kỹ năng, có vị trí trong 30 phút gần nhất và trong 10 km. P1 ưu tiên đội gần nhất. P2–P4 ưu tiên đội làm ít giờ hơn trong nhóm gần. Đội đã làm từ 16 giờ trong 24 giờ qua không được đề xuất." |
| Chọn **Đội Đà Nẵng 1** → nếu khác gợi ý, ghi “Đội đã xác nhận sẵn sàng qua ứng dụng” rồi bấm **Giao nhiệm vụ** | "Em chọn đội dùng app để thầy cô thấy phía điện thoại. Đội ngoài như quân đội thì điều phối báo tiến độ thay." |

### D3. Đội trưởng nhận việc, người dân thấy tiến độ (9:10–10:50) · 📱B, 📱A, 💻

| Thao tác | Lời nói |
|---|---|
| 📱B: **Danh Sách Nhiệm Vụ** → tab **Mới nhận** → **Xem chi tiết** | "Đội trưởng thấy ngay mức khẩn cấp, số người, có người già và trẻ em." |
| Chỉ nút **Mở Bản Đồ Google Maps Chỉ Đường** và **Gọi điện** (không bấm) | "Chỉ đường một chạm. Số điện thoại người báo chỉ đội được giao mới thấy." |
| **Tiếp Nhận Nhiệm Vụ** → **Bắt đầu di chuyển đến điểm nhiệm vụ** | |
| 📱A: kéo làm mới màn theo dõi → thấy **Đội đã nhận nhiệm vụ**, tiến độ đội và khung **SOS liên quan** (mã SOS cứu trợ vừa tách) | "Phía người dân tự cập nhật qua kênh đẩy sự kiện từ máy chủ, không cần gọi lại tổng đài. Người dân thấy luôn mã SOS cứu trợ để theo dõi phần hàng." |
| 📱B: **Xác nhận đã tiếp cận điểm nhiệm vụ** → **Báo cáo hoàn thành nhiệm vụ** → dán kết quả (mục 5.3) → (tùy) thêm ảnh → **Gửi Báo Cáo** / **Xác Nhận Hoàn Thành** | "Ảnh minh chứng lên S3 riêng tư, ảnh lớn được thu nhỏ còn 2048 px." |
| 💻: để hồ sơ mở → SOS cứu hộ **tự đóng sau khoảng 4 giây** | "Khi mọi nhiệm vụ xong, hệ thống tự chạy khâu kết thúc rồi mới đóng. SOS cứu trợ con vẫn mở, vì phần hàng chưa giao. Toàn bộ là các bước có thể làm lại an toàn khi mạng lỗi." |
| 📱A: làm mới → SOS cứu hộ đã hoàn tất, SOS cứu trợ vẫn đang xử lý | "Vòng đời trọn vẹn: gửi, xác minh, tách, giao, ứng cứu, đóng." |

### D4. Gộp nhiều SOS cứu hộ thành một tuyến (10:50–12:40) · 💻

Đăng nhập Web bằng `dieuphoi1` → Xử lý SOS → `GHEPDN0002` (Đà Nẵng, cứu hộ P2) → Điều phối. Xem gợi ý **trước khi gộp tuyến**. Ba đội xuồng là lực lượng ngoài, tự lo vật tư, không ghé kho.

| Đội | Cách SOS | Giờ làm trong 24 giờ | Điều phối viên thấy gì? |
|---|---:|---:|---|
| Đội xuồng 01 | 20 m | 16,5 | Cần nghỉ từ 16 giờ, vẫn hiện nhưng không được gợi ý |
| Đội xuồng 02 | 60 m | 4 | Gần nhất còn đủ điều kiện, sẽ được gợi ý nếu là P1 |
| Đội xuồng 03 | 120 m | 0 | Được gợi ý cho P2 vì nằm trong 60 + 500 = 560 m và làm ít giờ hơn |

Nói “P1 ưu tiên đội 02 để đến sớm. Với P2 này, đi thêm 60 mét thì có thể giao cho đội 03 chưa làm giờ nào. Đội 01 gần nhất nhưng đã cần nghỉ.”

Chọn thử **01** để chỉ ô **Lý do chọn đội (bắt buộc)**. Ví dụ giả định “Trực ban xác nhận đã thay toàn bộ kíp trực.” Quay lại, **không giao**. Bấm chọn đội được gợi ý có thể giao ngay.

Cứ 5 phút hệ thống kiểm tra tuổi vị trí. Khi đọc danh sách, hệ thống dịch mốc giờ của hai nhiệm vụ mẫu theo giờ hiện tại, giữ nguyên nhật ký chỉ được ghi thêm. Tắt bằng `C48_DEMO_KEEP_TEAM_POSITIONS=off` ngoài demo.

| Thao tác | Lời nói |
|---|---|
| Mở `GHEPDN0002` → tab Điều phối → **Gộp SOS vào một tuyến** → **Chọn thêm SOS gần đây** → chọn `GHEPDN0003`, `GHEPDN0004` (3 SOS) | "Khi nhiều hộ ở gần nhau, gửi một đội đi một vòng thay vì ba đội." |
| Chọn **Đội dự phòng GA2** → nếu khác gợi ý, ghi “GA2 đã khảo sát cả ba điểm” → **Tính tuyến và giao** (chờ 6–11 giây) | Nói trong lúc chờ: "Nhóm SOS chỉ được gộp nếu cùng chiến dịch, cùng loại sự cố, cùng nhu cầu (toàn cứu hộ hoặc toàn cứu trợ), tối đa 5 SOS và một ca P1. Không giới hạn khoảng cách giữa các SOS; danh sách xếp từ gần đến xa, điều phối viên tự chọn. Với 5 điểm, hệ thống thử hết 120 thứ tự, lấy khoảng cách đường bộ từ OSRM, rồi chọn thứ tự cứu ca khẩn cấp sớm nhất trước, sau đó mới tính tổng thời gian." |
| Màn theo dõi tuyến: chỉ bản đồ và thứ tự điểm | "Đây là tuyến cứu hộ nên không có điểm ghé kho; đội ngoài cũng tự mang vật tư. Hệ thống không cho gộp SOS cứu trợ vào tuyến này: muốn chở hàng thì lập tuyến cứu trợ riêng, có điểm lấy hàng ở kho." |
| Điểm 1: bấm lần lượt các nút tiến độ đến **Hoàn thành điểm 1** | "Điều phối báo thay cho đội ngoài. Điểm nào xong thì SOS đó tự đóng; các điểm còn lại làm giống vậy." Nếu còn dưới 1 phút: dừng ở đây |

### D5. Dự phòng thời gian (12:40–13:30) · 💻

Chỉ làm nếu còn thời gian, chọn một trong hai:
- **Tuyến cứu trợ** *(chưa chạy thử trên prod)*: mở SOS cứu trợ vừa tách ở D2 → **Xác định ưu tiên** P3 → tab Điều phối → giao **Đội Đà Nẵng 2** (đội dùng app) → màn tuyến có **điểm lấy hàng tại Kho demo Đà Nẵng** trước điểm SOS. "Tuyến cứu trợ ghé kho, kho giữ hàng và cấp mã 6 số để đội nhận." Nếu không tính được tuyến thì dừng. Kho gần Đà Nẵng đủ hàng; nếu đội xin quá gấp 3 định mức, hệ thống báo còn xin thêm được bao nhiêu.
- **Bản đồ điểm nóng** → bật lớp radar mưa → "Điều phối thấy SOS, đội và thời tiết trên cùng một bản đồ."

Hết giờ thì quay lại slide 24.

## 5. Văn bản soạn sẵn (chép vào ghi chú để dán)

**5.1 Mô tả SOS (📱A, D1)**
> Nước ngập ngang ngực ở tầng trệt và vẫn đang lên. Nhà có 4 người, gồm 1 cụ ông 78 tuổi đi lại khó và 1 bé 5 tuổi, đang trú trên gác. Điện đã cắt, điện thoại sắp hết pin. Cần xuồng đưa cả nhà ra điểm sơ tán. Nhà đã hết nước uống và sữa cho bé.

**5.1b Nhu yếu phẩm (📱A, D1)**
> Nước uống, sữa cho bé

**5.2 Căn cứ xác minh (💻, D2)**
> Đã gọi lại người báo: xác nhận 4 người (1 cao tuổi, 1 trẻ em) đang trú trên gác, nước ngập tầng trệt và còn lên. Vị trí ghim khớp mô tả, không trùng SOS nào gần đó. Giữ mức gợi ý: cần xuồng sơ tán sớm, chưa có người bị thương. Phần nước uống và sữa tách sang SOS cứu trợ.

**5.3 Kết quả hoàn thành (📱B, D3)**
> Đã dùng xuồng đưa 4 người (1 cụ ông, 1 bé) ra điểm sơ tán an toàn. Sức khỏe ổn định, không ai bị thương. Đã bàn giao cho cán bộ tại điểm sơ tán.

**5.4 Lý do từ chối (dự phòng, nếu hội đồng muốn xem đội từ chối)**
> Xuồng của đội đang hỏng máy, không thể tiếp cận hiện trường trong 30 phút tới.

## 6. Khi có sự cố

| Sự cố | Xử lý trong lúc nói |
|---|---|
| AI chưa có gợi ý sau 15 giây | "AI là tùy chọn, điều phối vẫn tự chọn mức." Chọn P2 tay rồi đi tiếp |
| Ghim báo không tới được đường | Ghim lại gần trục đường chính trong chợ Hàn |
| SOS mới bị cảnh báo có thể trùng | "Đây là cơ chế chống trùng: cùng loại, dưới 1 km, trong 24 giờ." Xác minh bình thường, giải thích là do buổi tập |
| Đội Đà Nẵng 1 không có trong danh sách | Đội đang bận nhiệm vụ khác nên bị ẩn. Chọn Đội Đà Nẵng 2, đăng nhập `doitruongdn2` trên 📱B (nên đăng nhập sẵn trên máy thứ ba nếu có) |
| 📱A không thấy tiến độ | Mở lại "Yêu cầu cứu trợ của tôi" hoặc kéo làm mới |
| Không thấy dòng "Đã tách ra" sau khi xác minh | Kiểm tra SOS có tick cả hai và ô **Loại hỗ trợ** đang là "Cả hai". Nếu SOS gửi trực tiếp lỗi: xác minh `TACHDN0001` (đã gửi sẵn, cần cả hai) |
| SOS cứu trợ không gộp được vào tuyến cứu hộ | Đúng quy tắc (`ROUTE_NEEDS_MIXED`): "Tuyến cứu hộ và tuyến cứu trợ luôn tách riêng." |
| Tính tuyến lỗi hoặc quá 20 giây | "Dịch vụ OSRM công cộng có giới hạn tốc độ." Chuyển sang nhóm `GHEPDP0001` |
| Mạng hội trường hỏng | Phát hotspot từ điện thoại B. Bản cuối cùng: mở ảnh chụp dự phòng của buổi tập |

## 7. Slide 24–25

**Slide 24 (60 giây).** "Nhóm đã làm xong luồng SOS khép kín trên Web và Mobile như vừa demo, với cứu hộ và cứu trợ tách thành hai luồng riêng. Có thêm quản lý chiến dịch, kho, quyên góp và cấp phát bằng mã 6 số. AI chỉ gợi ý, con người quyết định. Hệ thống đã chạy thật trên AWS, có sao lưu và giám sát. Hướng tiếp theo: kiểm thử tải đầy đủ (lần chạy k6 trước bị lỗi ở khâu chuẩn bị nên nhóm chưa coi là đạt), hỗ trợ gửi SOS khi mạng yếu, thử Gemini trích xuất dữ kiện kết hợp bảng theo tầng và mời chuyên gia chấm, và kết nối với lực lượng cứu hộ địa phương."

**Slide 25 (20 giây).** "Nhóm em xin cảm ơn thầy cô đã lắng nghe, và xin nhận câu hỏi."
