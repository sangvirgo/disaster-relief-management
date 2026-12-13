# Reliva: tài khoản test, kịch bản demo và phương án dự phòng (file duy nhất)

Mọi thứ cho buổi demo 12 phút nằm trong file này: 1 Tài khoản · 2 Chuẩn bị trước giờ demo · 3 Mã SOS và đội dự phòng · 4 Kịch bản 12 phút · 5 Phương án dự phòng · 6 Lỗi đã biết · 7 Vai trò, quyền và đội.

# 1. Tài khoản

- Địa chỉ: tên miền demo đã triển khai; chạy tại máy thì http://127.0.0.1:8080
- Đăng nhập bằng **username** (không phải email).
- Mật khẩu chung: giá trị `SEED_PASSWORD` bạn đặt trong `backend/.env` khi seed (hoặc mật khẩu gõ ở lệnh `reset-demo-data --reset` trên máy chủ). **Không ghi mật khẩu vào repository này** (repository công khai).
- Tài khoản seed **không** bị bắt đổi mật khẩu lần đầu (`must_change_password = false`).
- Cập nhật: 2026-12-13: thêm đội dùng app, bớt đội ngoài hệ thống (mục 1, 3, 7). **Chưa chạy lại seed để kiểm**: các tài khoản `doitruong<khu>4`, `doitruong<khu>5` và `doitruonggb1`, `doitruonggh1`, `doitruonggh2`, `doitruonghn1`, `doitruonghn2` chỉ có sau `reset-demo`. Trước đó: 2026-12-10 (đổi tên đăng nhập và mã SOS cho dễ nhớ; tên mới **chưa kiểm trên prod**, các bước đã kiểm là của ngày 2026-12-09), theo bộ seed demo (SOS và đội tập trung ở miền Bắc, miền Trung). Muốn dữ liệu khớp thì chạy `reset-demo`.

| Role | Username | Tên hiển thị | Scope |
|---|---|---|---|
| ADMIN | `admin` | Quản trị hệ thống | SYSTEM |
| COORDINATOR (chính) | `dieuphoi1` | Điều phối viên 1 | SYSTEM |
| COORDINATOR (phụ) | `dieuphoiphu1` | Điều phối viên phụ 1 | CAMPAIGN, không gắn chiến dịch |
| COORDINATOR (chính) | `dieuphoi2` | Điều phối viên 2 | SYSTEM |
| COORDINATOR (phụ) | `dieuphoiphu2` | Điều phối viên phụ 2 | CAMPAIGN, không gắn chiến dịch |
| COORDINATOR (phụ) | `dieuphoiphu3` | Điều phối viên phụ 3 | CAMPAIGN, không gắn chiến dịch |
| OPERATIONS_MANAGER | `vanhanh1` | Quản lý vận hành | SYSTEM |
| OPERATIONS_MANAGER | `vanhanh2` | Quản lý vận hành 2 | SYSTEM |
| OPERATIONS_MANAGER | `vanhanh_hcm` | Quản lý vận hành chiến dịch TP. Hồ Chí Minh | CAMPAIGN: `c3` (Hỗ trợ khẩn cấp TP. Hồ Chí Minh) |
| REVIEWER | `kiemduyet1` | Người xác minh 1 | SYSTEM |
| REVIEWER | `kiemduyet2` | Người xác minh 2 | SYSTEM |
| REVIEWER | `kiemduyet3` | Người xác minh 3 | SYSTEM |
| CITIZEN | `nguoidan1` | Người dân 1 | SYSTEM |
| CITIZEN | `nguoidan2` | Người dân 2 | SYSTEM |
| CITIZEN + REVIEWER | `nguoidan3` | Người dân 3 | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruong1` | Đội trưởng 1 | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruong2` | Đội trưởng 2 | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruong3` | Đội trưởng 3 | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruong4` | Đội trưởng 4 | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruong5` | Đội trưởng 5 · Cơ động Bắc | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruong6` | Đội trưởng 6 · Địa hình Bắc 1 | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruong7` | Đội trưởng 7 · Địa hình Bắc 2 | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruong8` | Đội trưởng 8 · Đa năng Bắc | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruongdn1` … `doitruongdn5` | Đội Đà Nẵng 1–5 | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruongqb1` … `doitruongqb5` | Đội Quảng Bình 1–5 | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruonght1` … `doitruonght5` | Đội Hà Tĩnh 1–5 | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruongqng1` … `doitruongqng5` | Đội Quảng Ngãi 1–5 | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruongqnh1` … `doitruongqnh5` | Đội Quy Nhơn 1–5 | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruonghue1` … `doitruonghue5` | Đội Huế 1–5 | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruonggb1`, `doitruonggh1`, `doitruonggh2`, `doitruonghn1`, `doitruonghn2` | Đội trưởng Đội dự phòng GB1 (Đà Nẵng), GH1, GH2, HN1, HN2 (Hà Nội), quanh SOS của `nguoidan1` | SYSTEM |
| VOLUNTEER (đội trưởng) | `doitruonghue` | Đội trưởng Huế | SYSTEM |
| VOLUNTEER (thành viên) | `thanhvienhue` | Thành viên Huế | SYSTEM |
| VOLUNTEER (thành viên) | `thanhvien1` | Thành viên đội 1 | SYSTEM |
| VOLUNTEER (thành viên) | `thanhvien3` | Thành viên đội 3 | SYSTEM |
| VOLUNTEER (thành viên) | `thanhvien4` | Thành viên đội 4 | SYSTEM |
| VOLUNTEER (chưa vào đội) | `tinhnguyen1` | Tình nguyện viên chưa vào đội 1 | SYSTEM |
| VOLUNTEER (chưa vào đội) | `tinhnguyen2` | Tình nguyện viên chưa vào đội 2 | SYSTEM |

Đã bỏ khỏi bộ tài khoản demo: `campaign_mgr` (`CAMPAIGN_MANAGER`, chức năng đã gộp vào `COORDINATOR`), `dist1`, `dist2` (`DISTRIBUTION_STAFF`) và `intake1`, `intake2` (`INTAKE_STAFF`); chức năng của các vai trò này đã gộp vào `OPERATIONS_MANAGER` (`vanhanh1`, `vanhanh2`).

- `nguoidan3` là CITIZEN kèm REVIEWER: khi làm người duyệt thì phiếu phải do người quyên góp khác tạo. `kiemduyet2` và `kiemduyet3` phải khác nhau và chưa từng đếm, duyệt hay ghi sổ phiếu đó.
- Người dân đã đăng nhập gắn SOS chưa có chủ bằng `POST /requests/claim` với mã theo dõi; mã mất thì không có cách tra cứu qua số điện thoại.
- Đừng reset dữ liệu chỉ để một tài khoản đăng nhập được: kiểm tra mật khẩu `SEED_PASSWORD` trước.

# 2. Chuẩn bị trước giờ demo

1. **Reset dữ liệu sáng ngày demo** (thời gian tiếp nhận của SOS tính từ lúc seed; mỗi mã SOS chỉ dùng được một lần): trên máy chủ `bash backend/scripts/deploy/reset-demo-data --reset`.
2. Mở sẵn 3 tab đã đăng nhập, mỗi tab một profile trình duyệt: `nguoidan1`, `dieuphoi1`, `doitruong3` (đăng nhập mất 2–4 giây, nginx giới hạn số lần đăng nhập mỗi phút).
3. Đăng nhập bằng **tên đăng nhập**, không bấm nút Google (origin `reliva.tansang.dpdns.org` chưa được thêm trong Google Cloud nên nút báo lỗi).
4. `dieuphoi1` → Thông báo → "Đánh dấu tất cả đã đọc" để thông báo cũ không hiện lên giữa buổi.
5. Dùng **một** tài khoản điều phối (`dieuphoi1`) cả buổi, để SOS không bị giữ 15 phút.
6. Vị trí của mọi đội (đội ngoài lẫn đội dùng app) tự được giữ tươi khi `C48_DEMO_KEEP_TEAM_POSITIONS=on` (mặc định trong Compose). Nếu báo thiếu vị trí: Đội cứu hộ → cập nhật vị trí (đội dùng app: đội trưởng ghim lại vị trí).
7. Cỡ màn hình demo: 1920×1080 (ở 1366×768 bảng "Xử lý SOS" đã được chỉnh khít nhưng chưa chụp lại để xem).

# 3. Mã SOS của `nguoidan1` và đội dự phòng

Seed `docs/backend/seed/seed-citizen1-demo-response.sql`. **Phần chữ đầu mã cho biết SOS dùng làm gì**: `GHEP` = gộp tuyến, `TRNG` = trùng, `STEP` = mẫu trạng thái, `APPHN` = đội app Hà Nội, `HSCV` = hồ sơ cũ; `DN`/`DP`/`HN` = Đà Nẵng, dự phòng Đà Nẵng, Hà Nội; tất cả SOS này đều của `nguoidan1` (đăng nhập `nguoidan1` thấy hết trong "Theo dõi SOS"). Mã phải có ít nhất 10 ký tự trong bộ ký tự hệ thống (không có I, L, O, U).

| Mã | Khu vực / chiến dịch | Trạng thái | Dùng để |
|---|---|---|---|
| `GHEPDN0001`–`00004` | Đà Nẵng · Tiếp tế vùng duyên hải Đà Nẵng | Đã xác định ưu tiên (`00001` là P1 duy nhất, `00004` dự phòng thêm) | **Gộp tuyến** nhiều SOS (E) |
| `GHEPDP0001`–`00003` | Đà Nẵng, khu Hải Châu (đất liền, có đường) | Đã xác định ưu tiên (P2, P3, P3) | **Dự phòng gộp tuyến** nếu nhóm `GHEPDN` lỗi |
| `GHEPHN0001`–`00003` | Hà Nội · Chiến dịch cứu trợ khẩn cấp mùa mưa lũ | Đã xác định ưu tiên (P2, P3, P3) | Gộp tuyến cho **đội dùng app**; chưa chạy thử trọn vẹn |
| `TRNGDN0001`–`00003` | Đà Nẵng | Đã tiếp nhận | **Gộp SOS trùng** (D): 3 báo cáo của một sự việc |
| `TRNGHN0001`–`00003` | Hà Nội | Đã tiếp nhận | **Dự phòng gộp SOS trùng** |
| `HSCV000001`–`00012` | Đà Nẵng và Hà Nội | Đã đóng (1–5 ngày trước) | **Lịch sử hoạt động của đội**: 12 SOS đã xong. Có 4 nhiệm vụ thất bại (Đội Đà Nẵng 1, Đội dự phòng GA2, Đội dự phòng GA1, Đội cứu hộ đa năng Bắc) và đều được đội khác hoàn thành sau đó. Thành công nhiều nhất: Đội Đà Nẵng 1, Quân đội ĐN, Đội Đà Nẵng 3, Đội xuồng cứu hộ Bắc. Xem ở trang "Đội cứu hộ" và báo cáo |
| `STEP000001` … `00008` | Hà Nội / Đà Nẵng | Lần lượt: Đã tiếp nhận, Đang xác minh, Đã xác minh, P2, P3 cần hàng, Hoàn thành, Từ chối, Trùng (gốc `00006`) | Mẫu từng trạng thái; `00004` dùng để giao đội ngoài nhanh (B) |
| `APPHN00001`, `00002` | Hà Nội | Đã xác định ưu tiên P2 | Giao **đội dùng app** `doitruong3` (C) |
| `APPHN00003` | Hà Nội | Đã tiếp nhận | Xác minh và giao đội **ngay trong lúc demo** |
| `DANANG0019`–`0021` | Đà Nẵng (khu khác đổi phần chữ: `QBNH` Quảng Bình, `HATNH` Hà Tĩnh, `QNGA` Quảng Ngãi, `QNHN` Quy Nhơn, `HVE` Huế) | Đã tiếp nhận | Nhóm trùng "kẹt trên mái nhà cạnh chợ" của bộ seed miền Trung |
| `C48SEED0011` | | Đang xác minh | Đánh dấu trùng với `HATNH00010` (dự phòng D) |
| `GD7K2M02` (phiếu quyên góp) | | Khiếu nại **Chờ đếm lại** | Dự phòng H: `kiemduyet3` đếm lại với số bất kỳ |

Không seed sẵn "Đã giao nhiệm vụ" / "Đang thực hiện" (cần nhiệm vụ và đội); tạo trực tiếp khi demo chỉ mất vài thao tác.

**Đội quanh từng cụm (cập nhật 2026-12-13).** Đội ngoài hệ thống chỉ còn: `Đội dự phòng GA1`, `GA2`, `ST1` (đội dự phòng của `nguoidan1`; `GA1`, `GA2` còn vì lịch sử `HSCV…` dùng), `Quân đội <khu>` mỗi khu miền Trung và vài đội ngoài của seed gốc ở Hà Nội. Các đội dự phòng còn lại (`GB1`, `GH1`, `GH2`, `HN1`, `HN2`) là **đội dùng app**, đội trưởng ở mục 1, vị trí do đội trưởng ghim. Mỗi khu miền Trung có 5 đội dùng app (`Đội <khu> 1`–`5`), nằm cách cụm SOS của khu khoảng 300–500 m. **Mọi đội trong seed đều có đủ 5 kỹ năng** (xuồng, sơ cứu, leo trèo, lái xe tải, vô tuyến) nên không đội nào bị ẩn khỏi danh sách giao; vị trí vừa lưu:

| Cụm | Đội gần nhất (khoảng 1 km) | Đội khác cùng khu vực |
|---|---|---|
| `GHEPDN…` | Đội dự phòng GA1, GA2 (đội ngoài) | Đà Nẵng: Quân đội Đà Nẵng, Đội dự phòng ST1 (ngoài); Đội dự phòng GB1 và `Đội Đà Nẵng 1`–`5` (dùng app, cách khoảng 5 km) |
| `GHEPDP…` | Đội dự phòng GB1 (đội dùng app, `doitruonggb1`) | như trên |
| `STEP000004`, `00005` | Đội dự phòng ST1 (đội ngoài) | như trên |
| `GHEPHN…` | Đội dự phòng GH1, GH2 (đội dùng app, `doitruonggh1`, `doitruonggh2`) | Đội dùng app **Đội xuồng cứu hộ Bắc** (`doitruong3`), Cơ động Bắc, Đa năng Bắc, địa hình Bắc 1–2; đội ngoài gần: Y tế cộng đồng Bắc (khoảng 2–3 km); các đội ngoài ở xa hơn 10 km (Đại đội cơ động, Đội cơ động B/C/D…) chỉ hiện khi bật xem cả đội xa |
| `APPHN…`, `STEP000001` | Đội dự phòng HN1, HN2 (đội dùng app, `doitruonghn1`, `doitruonghn2`) | như trên |

Khi giao cho đội dùng app, đội trưởng đăng nhập (ví dụ `doitruonggb1`) để nhận và báo tiến độ; không còn đội ngoài sát cụm `GHEPDP…` và `GHEPHN…`, nên giao cho đội ngoài ở các cụm này thì phải chọn đội xa hơn.

Đội đang làm nhiệm vụ khác không hiện trong danh sách giao: chọn đội kế tiếp.

# 4. Kịch bản demo 12 phút

Thời gian là số đo trên prod (máy chờ, chưa tính phần bạn nói). Mỗi bước đã rút về số thao tác tối thiểu.

| Phút | Việc | Thao tác | Máy chờ |
|---|---|---|---|
| 0–2 | **A. Người dân gửi SOS.** `nguoidan1` → Gửi yêu cầu SOS → gõ địa chỉ, chọn gợi ý (vị trí xác nhận ngay) → loại sự cố → số người → Gửi. Nói: người dân chỉ cần vài chạm lúc khẩn cấp | khoảng 5 | gửi khoảng 1,3 giây; AI đánh giá xong sau khoảng 8 giây |
| 2–4 | **B. Điều phối thấy và phân loại.** `dieuphoi1` → Chiến dịch và điều phối → Xử lý SOS. Chỉ cột **Nhu cầu** (Cứu hộ / Cứu trợ / Cả hai) và bấm lọc **Cứu hộ**, rồi **Cứu trợ**. Mở `STEP000004` → tab Điều phối: chỉ cột **Điểm phù hợp** (gần 50, còn sức 30, vị trí mới 20) → "Giao nhiệm vụ" cho đội đề xuất (đội ngoài, giao 1 bấm) | 4–5 | khoảng 2 giây mỗi bước |
| 4–6 | **C. Đội dùng app + tự đóng SOS.** `APPHN00001` → "Giao nhiệm vụ" cho **Đội xuồng cứu hộ Bắc**. `doitruong3` (danh sách tự làm mới sau khoảng 6 giây): Tiếp nhận → Bắt đầu di chuyển → Đã tới hiện trường → Xác nhận hoàn thành (ghi chú điền sẵn). `dieuphoi1` để hồ sơ mở: SOS **tự đóng sau khoảng 4 giây** | 5 | 1–4 giây mỗi bước |
| 6–7.5 | **C2. Đội từ chối → giao đội nhì.** `APPHN00002` → giao **Đội xuồng cứu hộ Bắc**. `doitruong3` → "Từ chối nhiệm vụ" → gõ lý do (bắt buộc, giữ vì là quyết định quan trọng) → Xác nhận. `dieuphoi1` thấy dòng "Đội phù hợp nhì: … (điểm)" sau khoảng 2 giây → **"Giao đội nhì"** (1 bấm). Muốn tự động: bật công tắc "Tự giao đội phù hợp nhì khi đội trước từ chối" trước khi đội từ chối | 5 | khoảng 2 giây |
| 7.5–9.5 | **E. Gộp tuyến.** `GHEPDN0002` → tab Điều phối → mở "Gộp thêm SOS gần đây" → **"Chọn nhanh SOS gần nhất"** (3/5) → **"Chọn đội" ở Đội dự phòng GA2: một bấm là xong**, hệ thống tự tính tuyến (khoảng 6–11 giây, nói trong lúc chờ) rồi tự giao và mở màn theo dõi tuyến → mỗi điểm: Nhận → Đi đến điểm → Đã đến điểm → "Hoàn thành SOS này" (không cần gõ kết quả). Cả 3 SOS **tự đóng** | khoảng 3 + 10 | tính tuyến khoảng 6–11 giây; "Đi đến điểm" khoảng 6 giây |
| 9.5–10.5 | **D. Gộp SOS trùng.** Mở `TRNGDN0002` → "Bắt đầu xác minh" → mở "Kiểm tra … yêu cầu có thể trùng" → "Đánh dấu trùng yêu cầu này" (chọn `TRNGDN0001`) → căn cứ đã điền sẵn → Xác nhận (hộp xác nhận duy nhất, giữ vì khó hoàn tác) | khoảng 5 | khoảng 2 giây mỗi bước |
| 10.5–11.5 | **F. Lịch sử đội và kho.** Trang "Đội cứu hộ": các nhiệm vụ đã xong của một số đội, có cả nhiệm vụ thất bại do đội khác hoàn thành thay (mã `HSCV…`; hiển thị trên giao diện **chưa kiểm**). `vanhanh1` → Tổng quan: tồn kho đã chủ ý để ít: **Kho demo Đà Nẵng sắp hết nhiều mặt hàng**, Kho demo Huế không có bộ sơ cứu và băng gạc, Kho demo Quảng Bình không có nước can và màn | 2–3 | tức thì |
| 11.5–12 | **H. Quyên góp** (tùy chọn, chỉ nói nếu còn thời gian): khai → đếm (`kiemduyet1`) → duyệt (`nguoidan3`) → ghi sổ; khiếu nại: `kiemduyet3` đếm lại phiếu `GD7K2M02` | nhiều | 1–3 giây mỗi bước |

**Ghi chú nói khi demo:** AI chỉ gợi ý, con người quyết định ưu tiên và giao đội. Điểm phù hợp chỉ để tham khảo. Tự đóng SOS và tự giao đội nhì là tiện ích cho điều phối viên đang mở hồ sơ, không phải hệ thống tự điều động.

**Đã kiểm trên prod trong đợt test:** A, B, C (kể cả tự làm mới danh sách), D (nút "Bắt đầu xác minh" và đánh dấu trùng), E với đội ngoài, F, G, H (khai, đếm, duyệt, ghi sổ, khiếu nại; đếm lại với **số khác** trả 200 và điều chỉnh tồn sau bản sửa), I, J, K (mọi menu và tab ở 1920×1080 và 1366×768).
**Đã kiểm trên prod ngày 2026-12-09 (sau khi reset-demo):** SOS đơn giao đội app (`APPHN00001`, 1 bấm giao, đội báo xong, SOS tự đóng sau ~4 giây); giao đội ngoài (`GHEPDN0001`, 4 bước tiến độ, tự đóng ngay); gộp tuyến 3 SOS (`GHEPDN0002`–`00004`, tính tuyến ~11 giây, ghi 3 điểm, cả 3 SOS tự đóng); gộp trùng (`TRNGDN0002` → `TRNGDN0001`, căn cứ điền sẵn); người dân gửi SOS (~1,3 giây). Bảng hàng đợi đã vừa màn 1366px.

**Chưa kiểm:** gộp tuyến cho đội dùng app (`GHEPHN…`), `dieuphoiphu2` nhận điều phối vào thẳng hàng đợi, trang "Đội cứu hộ" với lịch sử `HSCV…`. Nhóm đã dùng khi thử (`GHEPDN`, `GHEPDP0001`, `APPHN00001`, `TRNGDN0002`) chỉ trở lại sau reset-demo; dùng nhóm dự phòng `GHEPDP0002`–`00003`, `TRNGHN`, `GHEPHN` cho buổi thật.

# 5. Phương án dự phòng

| Nếu lỗi ở | Chuyển sang |
|---|---|
| Gộp trùng `TRNGDN…` (không thấy nút, danh sách trống) | `TRNGHN0001`–`00003`; hoặc `C48SEED0011` (lọc "Đang xác minh", gốc `HATNH00010`); hoặc `DANANG0019`–`0021` |
| Gộp tuyến `GHEPDN…` (không có đội, tính tuyến lỗi) | `GHEPDP0001`–`00003`; đội khác: Đội Đà Nẵng 1–5, Quân đội Đà Nẵng, Đội dự phòng GA1–2; hoặc gộp `GHEPHN…` bằng `doitruong3` |
| Tính tuyến thất bại nhiều lần | Giao từng SOS riêng (bỏ "Gộp thêm SOS"). Thông báo "Chưa tính được tuyến nhiệm vụ" chỉ là cảnh báo, không chặn giao |
| Đội app không nhận được nhiệm vụ | F5 trang `doitruong3`; đổi `APPHN00002`; hoặc giao **đội ngoài** cho `STEP000004` |
| AI chậm hoặc không có | SOS seed không cần AI; "Xác nhận P… và chọn đội" dùng gợi ý theo quy tắc |
| Gửi SOS mới lỗi (GPS, địa chỉ) | Dùng `APPHN00003` (đã có sẵn), tiếp từ bước xác minh; hoặc gõ địa chỉ khác |
| Đếm lại khiếu nại | Dùng phiếu `GD7K2M02`; hoặc đếm lại cùng số / "Đã giải quyết xong"; hoặc chỉ demo tới "ghi sổ" |
| Đăng nhập bị giới hạn | Dùng các tab đã đăng nhập sẵn; chờ 1 phút |
| Đội trưởng không thấy đội | Dùng `doitruong1` (Đội xuồng cứu hộ 1) hoặc `doitruong5` (Cơ động Bắc) |

Gộp nhóm SOS phải cùng loại sự cố, cách nhau tối đa 2 km, mỗi nhiệm vụ tối đa 5 SOS và chỉ một SOS P1 (`GHEPDN0001` là P1; đừng gộp thêm P1).

# 6. Lỗi đã biết và cách né

- **Tính tuyến lỗi `ROUTE_POINT_UNREACHABLE`** (cũng xảy ra khi vị trí của ĐỘI cách đường trên 300 m, ví dụ Cơ động Đà Nẵng cũ cách 370 m, đã dời sau reset-demo; tạm thời chọn đội khác) ("Chưa tính được tuyến"): điểm SOS không có đường cho bộ định tuyến (ví dụ sát biển). Nhóm `GHEPDP` cũ nằm sát bãi biển nên lỗi; đã dời vào khu Hải Châu, có hiệu lực sau reset-demo. Nếu gặp lại, chọn nhóm khác (`GHEPDN`, `GHEPHN`) hoặc bỏ bớt SOS nằm xa đường.

- **Hàng trong kho demo (cập nhật 2026-12-13, chưa chạy lại seed để kiểm):** tồn đầu kỳ cố ý để ít để demo được thiếu hàng và thiếu danh mục. Thứ tự: gạo / mì gói / nước chai / chăn / nước can / bộ sơ cứu / băng gạc / màn.
  - **Kho demo Đà Nẵng (ít nhất, nhiều SOS):** 30 / 40 / 24 / 10 / 30 / 12 / 8 / 10. Hai ba SOS cần hàng là hết gạo hoặc nước.
  - **Kho demo Quảng Bình, Hà Tĩnh, Quảng Ngãi, Quy Nhơn, Huế:** 120 / 100 / 80 / 40 / 100 / 40 / 20 / 30. Riêng **Huế không có bộ sơ cứu và băng gạc**; **Quảng Bình không có nước can và màn** (thiếu cả danh mục hàng).
  - **Các kho vùng nguy cơ (Hà Giang, Điện Biên, Quảng Ninh…):** 200 / 200 / 150 / 80 / 100 / 40 / 20 / 30.
  - Kho A, kho B và kho TP. Hồ Chí Minh (seed gốc) giữ nguyên.

- **Cứu hộ / cứu trợ:** hàng đợi `Xử lý SOS` có cột "Nhu cầu" (Cứu hộ, Cứu trợ, Cả hai) và ba nút lọc cùng tên. Danh sách đội ở tab Điều phối có cột "Điểm phù hợp" (0–100). Đội đề xuất luôn là đội có điểm cao nhất, nên dòng đầu tiên là đề xuất; khoảng cách gần chỉ đánh dấu "Trong nhóm gần". *(Chưa kiểm trên prod.)*
- **Đội từ chối:** hiện dòng "Đội phù hợp nhì: … (điểm)" kèm nút "Giao đội nhì" (1 bấm). Công tắc "Tự giao đội phù hợp nhì khi đội trước từ chối" (mặc định tắt, lưu theo trình duyệt) sẽ tự giao khi điều phối viên đang mở hồ sơ SOS. Đã kiểm trên prod ngày 2026-12-09 (đội app từ chối → nút; đội ngoài từ chối với công tắc bật → tự giao đội kế). Lý do từ chối của đội app vẫn bắt buộc gõ.

- Ghi chú đã điền sẵn (sửa được, bấm là chạy): xác minh, đánh dấu trùng, hủy nhiệm vụ, đội ngoài báo hoàn thành (kết quả điền sẵn, sửa được), kết thúc SOS, xử lý khiếu nại. **Đội trưởng báo hoàn thành không điền sẵn**: phải tự gõ kết quả. Vẫn bắt buộc tự gõ ở các quyết định quan trọng: từ chối SOS, chọn mức ưu tiên khác gợi ý, chọn đội khác đội đề xuất (kèm "Lý do chọn đội"), mở lại SOS, báo thất bại, từ chối nhiệm vụ. *(Chưa kiểm trên prod.)*
- **Tự đóng SOS** chạy ngay trên máy chủ khi đội hoàn thành nhiệm vụ, không cần ai mở hồ sơ; quét nền 30 giây chỉ để bù khi lần đầu lỗi. Với SOS gộp tuyến, hồ sơ đóng ngay khi điểm SOS của nó hoàn thành, không chờ cả tuyến. Trên giao diện điều phối, hồ sơ đang mở tự làm mới khoảng 5 giây; nếu SOS bị hệ thống đóng lúc form "Kết thúc xử lý SOS" đang mở, form đóng kèm thông báo. *(Chưa kiểm trên prod, cần chờ CI deploy.)*
- **Gộp tuyến:** mỗi điểm SOS cần ghi kết quả khi hoàn thành (điểm kho không bắt buộc). Sau mỗi điểm, tuyến còn lại được tính lại; đội chỉ chuyển sang điểm tiếp theo khi tuyến ở trạng thái sẵn sàng. *(Chưa kiểm trên prod.)*
- **Phản hồi của người báo** ("Đã an toàn" hoặc "Tôi đã gửi nhầm"): mỗi hồ sơ chỉ nhận một phản hồi trong một đợt xử lý. Sau khi đã báo, nút còn lại bị ẩn; gửi loại khác bị từ chối với thông báo tiếng Việt. Đội trưởng đội app đang nhận nhiệm vụ được thông báo, và phản hồi hiện trên trang nhiệm vụ. *(Chưa kiểm trên prod.)*
- **Số điện thoại đội (demo):** các đội seed được gán số giả dạng 09000xxxxx. Đội app chỉ quản trị viên sửa số; điều phối viên sửa số của đội ngoài hệ thống. *(Chưa kiểm trên prod.)*
- **Từ chối SOS:** nút "Từ chối yêu cầu" hiện cho hồ sơ mới gửi (Chờ xác minh) và hồ sơ đang xác minh. *(Chưa kiểm trên prod.)*

- Nút đăng nhập Google báo lỗi (origin chưa được thêm trong Google Cloud). Đăng nhập bằng tên đăng nhập.
- Nhiệm vụ seed `NV-000000B1` của `doitruong1` thiếu loại sự cố và vị trí (dữ liệu seed). Dùng `doitruong3` cho đội dùng app.
- Gợi ý AI của một số SOS seed khá chung chung (ví dụ P3 42/100 cho "kẹt trên mái nhà"): đó là nội dung mẫu, không phải AI thật; SOS gửi mới thì AI đánh giá đúng.
- Thông báo "Chưa tính được tuyến nhiệm vụ" có thể hiện ở `dieuphoi1` nếu một lượt tính tuyến từng thất bại; chưa rõ nguyên nhân.
- Console có 401 khi chưa đăng nhập hoặc token hết hạn: bình thường, chỉ thấy trong DevTools.
- Màn hình thành công của khách chưa có nút "Theo dõi tiến độ" (người dân đã đăng nhập thì có): khách phải lưu mã.

# 7. Vai trò, quyền và đội

### Điều phối viên chính / phụ
- Cả hai đều là role `COORDINATOR`, không có role riêng (quyết định 26/11/2026).
- **Chính** = `COORDINATOR` + scope `SYSTEM` (`dieuphoi1`, `dieuphoi2`): thấy toàn bộ SOS, xử lý SOS chưa thuộc chiến dịch hoặc trùng nhiều vùng (tab Phân vùng SOS), gắn chiến dịch, tạm dừng/tiếp tục/kết thúc chiến dịch, xem báo cáo và đội cứu hộ.
- **Phụ** = `COORDINATOR` + scope `CAMPAIGN` không gắn chiến dịch (`dieuphoiphu1`, `dieuphoiphu2`, `dieuphoiphu3`): mở **Bản đồ điểm nóng**, tự chọn chiến dịch đang hoạt động (tối đa 3, phiên hết hạn sau 60 phút không hoạt động), rồi xác minh, đặt ưu tiên, giao đội và theo dõi SOS trong chiến dịch đó. Không thấy SOS chưa thuộc chiến dịch, không tạo hay quản lý chiến dịch, không xem báo cáo/đội, không có quyền Logistics. Chưa chọn chiến dịch thì danh sách SOS rỗng và thao tác trên SOS trả 403.
- Lịch sử: phụ chỉ xem lịch sử các chiến dịch mình đã từng điều phối và lịch sử điều phối của mình.
- Database cũ cần `reset-demo --reset` (hoặc chạy migration + seed) để có `dieuphoiphu2`, `dieuphoiphu3`.

### Quản lý vận hành: scope chiến dịch và scope hệ thống
- `OPERATIONS_MANAGER` có quyền tiếp nhận hiện vật, chuẩn bị/xuất/ghi nhận bàn giao phân phối, và yêu cầu điều chỉnh tồn kho. Quyền này được cấp theo một trong hai scope:
  - **CAMPAIGN** (mặc định, mỗi grant gắn một chiến dịch): chỉ thao tác trên đợt quyên góp, chu kỳ cứu trợ và phân phối thuộc đúng chiến dịch đó. `vanhanh_hcm` là tài khoản demo scope chiến dịch (chỉ thấy chiến dịch `c3`).
  - **SYSTEM** (ngoại lệ, do ADMIN cấp và được ghi audit): áp dụng cho mọi chiến dịch. `vanhanh1` và `vanhanh2` dùng scope này (hai tài khoản riêng để tách người điều xuất và người ghi nhận bàn giao).
- Quyền danh mục và tài sản (`CATALOG_MANAGE`, `ASSET_MANAGE`: kho, điểm cứu trợ, phương tiện, mặt hàng) chỉ dùng được với scope `SYSTEM`.
- Phân tách nhiệm vụ: người lập phiếu phân phối không được tự duyệt (`SELF_APPROVAL_FORBIDDEN`); người đã điều xuất một phân phối không được ghi nhận bàn giao của chính phân phối đó (`SELF_HANDOFF_FORBIDDEN`). Kiểm đếm tiếp nhận và duyệt tiếp nhận do hai người khác nhau (`REVIEWER`).

Ghi chú: "đội trưởng/thành viên" là quan hệ trong đội (Response), không phải role; phân nhóm theo tên hiển thị.

### Đội dùng ứng dụng (đăng nhập được)

| Đội | Đội trưởng | Thành viên | Khu vực |
|---|---|---|---|
| Đội xuồng cứu hộ 1 | `doitruong1` | Đội trưởng 1 | Thành viên đội 1 |
| Đội y tế lưu động | `doitruong2` | | Hà Nội |
| Đội xuồng cứu hộ Bắc | `doitruong3` | Đội trưởng 3 | Thành viên đội 3 |
| Đội cứu hộ cơ động Bắc | `doitruong5` | | Hà Nội |
| Đội cứu hộ địa hình Bắc 1 | `doitruong6` | | Hà Nội |
| Đội cứu hộ địa hình Bắc 2 | `doitruong7` | | Hà Nội |
| Đội cứu hộ đa năng Bắc | `doitruong8` | | Hà Nội |
| Đội cứu hộ đa năng Huế | `doitruonghue` | Đội trưởng Huế | Huế |
| Đội sơ cứu lưu động Nam | `doitruong4` | Đội trưởng 4 | Thành viên đội 4 |
| Đội Đà Nẵng 1–5 | `doitruongdn1` … `doitruongdn5` | | Đà Nẵng (quanh cụm SOS `DANANG…`) |
| Đội Quảng Bình 1–5 | `doitruongqb1` … `doitruongqb5` | | Quảng Bình (`QBNH…`) |
| Đội Hà Tĩnh 1–5 | `doitruonght1` … `doitruonght5` | | Hà Tĩnh (`HATNH…`) |
| Đội Quảng Ngãi 1–5 | `doitruongqng1` … `doitruongqng5` | | Quảng Ngãi (`QNGA…`) |
| Đội Quy Nhơn 1–5 | `doitruongqnh1` … `doitruongqnh5` | | Quy Nhơn (`QNHN…`) |
| Đội Huế 1–5 | `doitruonghue1` … `doitruonghue5` | | Huế (`HVE…`) |
| Đội dự phòng GB1 | `doitruonggb1` | | Đà Nẵng (cụm `GHEPDP…`) |
| Đội dự phòng GH1, GH2 | `doitruonggh1`, `doitruonggh2` | | Hà Nội (cụm `GHEPHN…`) |
| Đội dự phòng HN1, HN2 | `doitruonghn1`, `doitruonghn2` | | Hà Nội (`APPHN…`, `TRNGHN…`) |

### Đội ngoài hệ thống (không đăng nhập, điều phối viên ghi tiến độ)

Miền Trung: mỗi khu **Đà Nẵng, Quảng Bình, Hà Tĩnh, Quảng Ngãi, Quy Nhơn, Huế** chỉ còn 1 đội ngoài, "Quân đội <khu>" (đủ kỹ năng); các đội Xuồng, Cơ động, Vận tải, Dân quân, Y tế cũ đã bỏ. Đà Nẵng và Hà Nội còn thêm `Đội dự phòng GA1`, `GA2`, `ST1` (đội ngoài của `nguoidan1`). Các đội ngoài của seed gốc vẫn giữ nguyên: Đại đội cơ động, Đội cứu hỏa - cứu nạn, Đội cơ động B/C/D (Hà Nội, cách trung tâm trên 10 km), Đội y tế cộng đồng Bắc (Hà Nội), Đội hỗ trợ cơ động Trung (Huế), Đội xuồng cứu hộ Nam (TP. Hồ Chí Minh).

**Cập nhật tiến độ bằng một bấm** (điều phối viên, *chưa kiểm trên prod*): mỗi mốc có nút riêng theo thứ tự Đội đã nhận → Đội đang di chuyển → Đội đã đến nơi. Nút dùng lại người báo và kênh lần trước, ghi chú mặc định. Mốc hoàn thành mở form có sẵn kết quả (sửa được). Nút "Đổi người báo, kênh hoặc báo thất bại" mở form đầy đủ; báo thất bại bắt buộc lý do.
