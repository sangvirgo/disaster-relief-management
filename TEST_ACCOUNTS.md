# Reliva: tài khoản test, kịch bản demo và phương án dự phòng (file duy nhất)

Mọi thứ cho buổi demo 12 phút nằm trong file này: 1 Tài khoản · 2 Chuẩn bị trước giờ demo · 3 Mã SOS và đội dự phòng · 4 Kịch bản 12 phút · 5 Phương án dự phòng · 6 Lỗi đã biết · 7 Vai trò, quyền và đội · 8 Lý thuyết cho phần hỏi đáp khi bảo vệ.

# 1. Tài khoản

- Địa chỉ: tên miền demo đã triển khai; chạy tại máy thì http://127.0.0.1:8080
- Đăng nhập bằng **username** (không phải email).
- Mật khẩu chung: giá trị `SEED_PASSWORD` bạn đặt trong `backend/.env` khi seed (hoặc mật khẩu gõ ở lệnh `reset-demo-data --reset` trên máy chủ). **Không ghi mật khẩu vào repository này** (repository công khai).
- Tài khoản seed **không** bị bắt đổi mật khẩu lần đầu (`must_change_password = false`).
- Cập nhật: 2026-12-15: tách cứu hộ / cứu trợ, thêm nhóm `TACH…` (mục 3, 4, 6, 8.4). 2026-12-13: thêm đội dùng app, bớt đội ngoài hệ thống (mục 1, 3, 7). **Chưa chạy lại seed để kiểm**: các tài khoản `doitruong<khu>4`, `doitruong<khu>5` và `doitruonggb1`, `doitruonggh1`, `doitruonggh2`, `doitruonghn1`, `doitruonghn2` chỉ có sau `reset-demo`. Trước đó: 2026-12-10 (đổi tên đăng nhập và mã SOS cho dễ nhớ; tên mới **chưa kiểm trên prod**, các bước đã kiểm là của ngày 2026-12-09), theo bộ seed demo (SOS và đội tập trung ở miền Bắc, miền Trung). Muốn dữ liệu khớp thì chạy `reset-demo`.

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

## 1.1. Tài khoản thủ kho theo danh sách 27 kho demo

Mỗi tài khoản chỉ nhận quyền `WAREHOUSE_STAFF` tại kho ở cùng dòng. Mật khẩu lấy từ `SEED_PASSWORD` của môi trường demo. Không ghi mật khẩu vào repo.

**Đã kiểm tra ngày 21/12/2026 trên [Reliva](https://reliva.tansang.dpdns.org).** [Workflow nạp bổ sung](https://github.com/sangvirgo/disaster-relief-management/actions/runs/50758520335) đã thành công. Đối chiếu API quản trị và đăng nhập Web bằng cả 27 tài khoản. Mỗi tài khoản có đúng một quyền tại đúng kho, thấy bốn mục chức năng, tên kho khớp khi tải xong và mở được biểu mẫu yêu cầu bổ sung với đúng kho nhận. Không gửi phiếu hay thay đổi tồn trong lần kiểm tra trên máy chủ này. Mục 1.3 là bài thực hành có ghi dữ liệu.

| Tài khoản | Kho phụ trách |
| --- | --- |
| `khohcm1` | Kho trung tâm A |
| `khodanang1` | Kho B |
| `khohcm` | Kho phân phối TP. Hồ Chí Minh |
| `khohn` | Kho vùng Đồng bằng sông Hồng |
| `khotb` | Kho vùng Tây Bắc |
| `khotnt` | Kho vùng Thanh – Nghệ – Tĩnh |
| `khoqbh` | Kho vùng Quảng Bình – Huế |
| `khodanang2` | Kho vùng Đà Nẵng – Quảng Ngãi |
| `khoquynhon1` | Kho vùng Quy Nhơn |
| `khohcm2` | Kho vùng Đông Nam Bộ |
| `khoct` | Kho vùng Đồng bằng sông Cửu Long |
| `khodanang` | Kho demo Đà Nẵng |
| `khoqb` | Kho demo Quảng Bình |
| `khoht` | Kho demo Hà Tĩnh |
| `khoqng` | Kho demo Quảng Ngãi |
| `khoquynhon` | Kho demo Quy Nhơn |
| `khohue` | Kho demo Huế |
| `khohg` | Kho demo Hà Giang |
| `khodb` | Kho demo Điện Biên |
| `khoqn` | Kho demo Quảng Ninh |
| `khohp` | Kho demo Hải Phòng |
| `khoth` | Kho demo Thanh Hóa |
| `khopy` | Kho demo Phú Yên |
| `khokh` | Kho demo Khánh Hòa |
| `khogl` | Kho demo Gia Lai |
| `khold` | Kho demo Lâm Đồng |
| `khoag` | Kho demo An Giang |

Kho trung tâm A và Kho B được đặt tên tài khoản theo tọa độ tại TP.HCM và Đà Nẵng. Kho vùng Đồng bằng sông Hồng đặt tại Hà Nội. Kho vùng Đông Nam Bộ dùng địa điểm mẫu TP.HCM. Chưa có kho riêng cho Đồng Nai hay Quảng Trị.

## 1.2. Kiểm tra tài khoản thủ kho

**Kiểm tra chỉ đọc trên [Web Reliva](https://reliva.tansang.dpdns.org).** Đăng nhập bằng tên ở mục 1.1. Nếu thử nhiều vai trò đồng thời, dùng các hồ sơ trình duyệt riêng để tránh dùng chung phiên.

| Mở trên Web | Kết quả cần thấy |
| --- | --- |
| Thanh bên | Đúng bốn mục **Giao hàng cho đội**, **Điều chuyển kho**, **Đợt quyên góp**, **Tồn kho**. Không có bản đồ toàn bộ kho, quản lý tài khoản hay tab duyệt hàng quyên góp. |
| Tồn kho | Đợi tải xong, đối chiếu tên kho với bảng trên. Chỉ được xem tồn của kho phụ trách. Khi tải chậm có thể hiện tạm mã kho rút gọn rồi mới hiện tên đầy đủ. |
| Tồn kho → Cảnh báo thiếu hàng | Chọn **Chi tiết** để xem số liệu và phương án của kho mình. Danh sách ứng viên và nút duyệt chỉ hiện cho quản lý vận hành. |
| Điều chuyển kho → Yêu cầu bổ sung | Đúng kho nhận và có danh mục vật phẩm. Có thể tạo thủ công dù chưa có cảnh báo. |
| Đợt quyên góp | Có thể mở biểu mẫu tạo đợt cho kho mình. Người kiểm duyệt như `kiemduyet1` kiểm đếm hàng quyên góp. Thủ kho kiểm đếm **hàng chuyển đến** ngay trong phiếu điều chuyển. |
| Giao hàng cho đội | Chỉ thấy hàng thuộc kho được giao. Mã nhận hàng cứu trợ do đội cung cấp khác với mã phiếu chuyển kho. |

## 1.3. Thử điều chuyển từ đầu đến cuối trên dữ liệu demo

Các bước gửi phiếu và xác nhận dưới đây ghi dữ liệu thật vào môi trường đang mở. Chỉ chạy trong buổi thử có chủ đích. Ghi lại số tồn và số đã giữ trước khi thao tác. Ví dụ dùng 3 chai nước, không cần tạo SOS.

| Bước | Tài khoản và thao tác | Kết quả mong đợi |
| --- | --- | --- |
| 1 | `khohue` → Điều chuyển kho → Yêu cầu bổ sung. Chọn nước đóng chai, nhập 3 rồi gửi. | Một phiếu **Chờ chọn kho**, ghi lại mã DC. Hai kho chưa đổi tồn. |
| 2 | `vanhanh1` hoặc `vanhanh2` mở phiếu và chọn kho nguồn đủ hàng. | Ưu tiên kho gần ngoài vùng chiến dịch. Khoảng cách có ≈ là ước tính. Chọn kho khác nếu kho dự kiến không đủ điều kiện. |
| 3 | Đăng nhập đúng tài khoản của kho vừa chọn. Ví dụ `khodanang2` cho Kho vùng Đà Nẵng – Quảng Ngãi. Kiểm tra và lập phiếu. | Giữ 3 tại kho nguồn. Kho nhận thấy số đỏ và phiếu **Chờ phân công**. Chưa cộng hàng vào kho nhận. |
| 4 | `dieuphoi1` hoặc `dieuphoi2` chọn đội nội bộ rảnh. Ghi lại đội trưởng thực tế, ví dụ `doitruong2` nếu được chọn. | Hai kho thấy cùng đội, người phụ trách và biển số nếu có. Đội đang bận không được nhận thêm chuyến. |
| 5 | Đội trưởng nhận nhiệm vụ. Khi thủ kho nguồn mở phiếu, mã nhận hàng và QR tự hiện. Đội kiểm đếm, nhập 6 số hoặc quét QR đó và xác nhận 3. Thủ kho nguồn chọn **Xuất kho**. | Sau khi khớp số lượng, mã đầu hết hiệu lực. Khi xuất, kho nguồn giảm tồn 3 và giải phóng phần đã giữ. |
| 6 | Đội trưởng nhấn **Đã đến kho nhận**, mở phiếu và đưa mã giao hàng tự hiện cho kho nhận. Thủ kho `khohue` đếm hàng, nhập mã mới hoặc quét QR của đội, rồi chọn **Nhập kho**. | Số đỏ báo lại khi đội đến. Nhận đủ thì kho đích tăng 3 đúng một lần. Mã thứ hai hết hiệu lực và đội được giải phóng. |

### Các tình huống nhiễu cần thử

- **500 chai nước, kiểm tra tồn tối thiểu.** Với ba kho theo thứ tự gần nhất còn 246, 508 và 280 chai khả dụng, không có nhu cầu tại chỗ và mức tối thiểu 100 chai mỗi kho, kiểm tra đề xuất 146 + 354. Thử nhập 147 tại kho đầu, hệ thống phải chặn. Khi phiếu khác đã giữ 146 chai ở kho đầu, mở lại phiếu 500 chai và kiểm tra đề xuất 408 + 92. Hủy phiếu giữ hàng rồi mở lại để kiểm tra 146 + 354.
- **500 áo mưa ở Huế.** Đăng nhập `khohue`, yêu cầu 500 áo mưa. Mở phiếu bằng `vanhanh1`. Nếu bảy kho gần nhất ngoài vùng chiến dịch đều còn 110 cái khả dụng, không có nhu cầu nội bộ và mỗi kho giữ lại 30 cái, bảng tự hiện 7 dòng, sáu dòng 80 và một dòng 20. Danh sách thực tế thay đổi theo tồn và vùng chiến dịch.
- Bấm tên kho trên từng dòng để đổi kho. Chọn kho chưa có trên các dòng khác của cùng vật phẩm. Thử đổi 80 thành 70 và 20 thành 30. Giữ tổng đúng 500, không vượt tồn từng kho. **Dùng lại đề xuất** khôi phục cả tên kho và số lượng. Với nhiều vật phẩm, chuyển qua lại để kiểm tra từng bảng.
- **Xác nhận phân bổ** tạo một phiếu riêng cho mỗi kho, cùng mã nhóm. Mỗi kho tiếp tục từ bước 3 với đúng phần mình nhận. **Hủy yêu cầu** có hiệu lực ngay trên phiếu đang mở, không hiện hộp xác nhận thứ hai và không hủy các phiếu khác trong nhóm.

- Nhập 0, số âm, 10.000, số lẻ cho đơn vị chai hoặc chọn trùng vật phẩm. Không gửi được phiếu sai. Mỗi dòng cho phép tối đa 9.999 đơn vị.
- Mở hai phiếu mới cùng lúc. Số đỏ tính từng phiếu chưa xem. Mở một phiếu chỉ giảm một đơn vị. Khi trang đang hiển thị, chờ khoảng 15 giây để nhận cập nhật từ tài khoản khác.
- Cho đội từ chối rồi phân công lại. Đội cũ mất quyền nhận hàng. Chọn cùng đội cho hai chuyến đồng thời thì chỉ một chuyến thành công.
- Nhập nhầm mã hoặc báo nhận 2 trong 3. Kho nguồn chưa được xuất. Mở lại phải còn số 2. Chỉ xác nhận đủ sau khi kiểm đếm lại thực tế.
- Dùng hai tab cùng mở một phiếu, xác nhận ở tab đầu rồi thử lại ở tab cũ. Kiểm tra tồn chỉ biến động một lần. Hủy trước khi xuất phải trả phần giữ, sau xuất không được hủy trực tiếp.
- Khi nhận 1 đạt, 1 hỏng, 1 thiếu, nhập 1 ở cột nhận đạt và 1 ở cột hỏng, ghi lý do. Kho chỉ tăng 1. Quản lý vận hành đối soát phần chênh lệch, không cộng thêm lần nữa.
- Mã `DC-…` chỉ để tìm phiếu. Thử dùng mã nhận hàng ở kho đích, hệ thống phải từ chối. Mã tự ẩn sau 45 giây. Khi cần, bấm **Xem lại mã**. Nhập sai 5 lần thì phải đợi 5 phút. Không ghi mã thật vào tài liệu hay chụp lại QR đang dùng.
- Với đơn vị bên ngoài, kho xuất ghi đơn vị, người liên hệ và số chứng từ. Kho nhận nhập số trên chứng từ được bàn giao. Hệ thống không hiện sẵn số này trước khi nhập kho.

[Xem kết quả E2E local và đối chiếu sổ kho](docs/backend/warehouse-transfer-e2e-2026-12-21.md). Mã DC trong báo cáo thuộc máy local, không dùng lại trên máy chủ.

## 1.4. Max-min replenishment walkthrough

Use the refreshed proposals on the central demo fixture, before dispatching a new request or changing the replenishment policy. The calculations below assume no incoming supply yet and the straight-line routing fallback. An enabled road router may change the source order.

| Warehouse and season | A | I (pledges + transfer) | D | 30-day AMC total | Min | Max | Q | Expected plan |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Kho demo Đà Nẵng, outside flood season | 150 | 0 + 0 | 240 | 600 | 140 | 280 | 370 | RED. Transfer 119 from Kho vùng Đà Nẵng – Quảng Ngãi and a draft drive for 251. |
| Kho demo Đà Nẵng, flood season active or approaching | 150 | 0 + 0 | 240 | 600 | 210 | 420 | 510 | RED. Transfer 119 from the regional source and a draft drive for 391. |
| Kho demo Huế, outside flood season | 80 | 0 + 0 | 0 | 400 | 93.334 | 186.667 | 106.667 | YELLOW from consumption alone. With a fully stocked eligible source, the entire quantity is a transfer. |
| Kho demo Huế, flood season active or approaching | 80 | 0 + 0 | 0 | 400 | 140 | 280 | 200 | YELLOW from consumption alone. With straight-line ranking and 119 spare at the regional source, transfer 119 and seek 81 by donation. |

Numbers are litres of **Nước sạch đóng can**. The Đà Nẵng demand is the confirmed line on `DANANG0022`. The regional source starts with 120 available, a one-litre reserve floor, zero known demand and zero consumption for that item. **Kho B** is inside the active Đà Nẵng area. An outside unstocked warehouse for this item should show **Không có hàng dư**. The YELLOW row for Huế uses an independent fulfilled history entry. Each history entry is backdated ten days when seeded and contributes until it leaves the 30-day window.

1. As `vanhanh1`, open **Hậu cần → Cảnh báo thiếu hàng**, choose **Cập nhật cảnh báo**, and open the water proposal at Kho demo Đà Nẵng. Check **Bảng 3 bên**, **Cách tính**, and the paginated **Kho ứng viên** table. Compare the Huế row against the same policy. The policy editor is next to **Định mức**.
2. As `khodanang`, open **Tồn kho → Cảnh báo thiếu hàng**. Verify the destination totals and proposal quantities and the absence of candidate warehouse details or approval controls.
3. As `vanhanh1`, choose **Duyệt đề xuất** with the defaults. Record the `DC-` slip code and draft drive. The slip starts at **Chờ kho nguồn phản hồi**. The draft drive is linked in the proposal detail.
4. As `khodanang2` for Kho vùng Đà Nẵng – Quảng Ngãi, open the slip and issue the proposed 119 litres. Continue from step 4 in §1.3 with the coordinator and carrier. At **Nhập kho**, `khodanang` enters the same code and receives 119 usable litres. The credited stock is eligible to fill the oldest READY, unexpired pickup requests at that warehouse.
5. Inspect **Đối soát** for the participating warehouses. The seeded ISSUE amounts match commitment issued and delivered counters. A completed transfer creates one outgoing and one incoming movement.

# 2. Chuẩn bị trước giờ demo

1. Trước buổi bảo vệ, triển khai bản mới theo quy trình thường, kiểm tra `C48_DEMO_KEEP_TEAM_POSITIONS=on` trên Response, mở Grafana → bảng AI → hàng ⑥ (tập test có 80 ca), rồi mở `GHEPDN0002` và kiểm tra ba đội còn rảnh. Chỉ khi đã dùng hết cả nhóm SOS dự phòng và được phép xóa dữ liệu demo mới đặt lại, muộn nhất vào tối hôm trước để còn kiểm tra lại. Không có hạn 24 giờ cho phần giờ làm.
2. Mở sẵn 3 tab đã đăng nhập, mỗi tab một profile trình duyệt: `nguoidan1`, `dieuphoi1`, `doitruong3` (đăng nhập mất 2–4 giây, nginx giới hạn số lần đăng nhập mỗi phút).
3. Đăng nhập bằng **tên đăng nhập**, không bấm nút Google (origin `reliva.tansang.dpdns.org` chưa được thêm trong Google Cloud nên nút báo lỗi).
4. `dieuphoi1` → Thông báo → "Đánh dấu tất cả đã đọc" để thông báo cũ không hiện lên giữa buổi.
5. Dùng **một** tài khoản điều phối (`dieuphoi1`) cả buổi, để SOS không bị giữ 15 phút.
6. Vị trí của mọi đội (đội ngoài lẫn đội dùng app) tự được giữ tươi khi `C48_DEMO_KEEP_TEAM_POSITIONS=on` (mặc định trong Compose). Nếu báo thiếu vị trí: Đội cứu hộ → cập nhật vị trí (đội dùng app: đội trưởng ghim lại vị trí).
7. Cỡ màn hình demo: 1920×1080 (ở 1366×768 bảng "Xử lý SOS" đã được chỉnh khít nhưng chưa chụp lại để xem).

# 3. Mã SOS của `nguoidan1` và đội dự phòng

Seed `docs/backend/seed/seed-citizen1-demo-response.sql`. **Phần chữ đầu mã cho biết SOS dùng làm gì**: `GHEP` = gộp tuyến, `TACH` = tách cứu hộ/cứu trợ, `TRNG` = trùng, `STEP` = mẫu trạng thái, `APPHN` = đội app Hà Nội, `HSCV` = hồ sơ cũ; `DN`/`DP`/`HN` = Đà Nẵng, dự phòng Đà Nẵng, Hà Nội; tất cả SOS này đều của `nguoidan1` (đăng nhập `nguoidan1` thấy hết trong "Theo dõi SOS"). Mã phải có ít nhất 10 ký tự trong bộ ký tự hệ thống (không có I, L, O, U).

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
| `NHAPDN0001` | Đà Nẵng | Đã tiếp nhận | Người dân nhập “Cây đổ chắn lối ra”. Thử chỉnh thành “Người bị mắc kẹt” trước xác minh. Tên tự nhập chỉ thuộc SOS này. |
| `APPHN00003` | Hà Nội | Đã tiếp nhận | Xác minh và giao đội **ngay trong lúc demo** |
| `TACHDN0001`, `00002` | Đà Nẵng · Tiếp tế vùng duyên hải Đà Nẵng | Đã tiếp nhận, cần **cả cứu hộ và hàng** | **Tách cứu hộ / cứu trợ** (B2): xác minh → SOS giữ phần cứu hộ, phần hàng thành một SOS cứu trợ con đã xác minh có mã mới |
| `TACHHN0001` | Hà Nội | Đã tách sẵn khi tiếp nhận (seed 2026-12-19): `TACHHN0001-1` cứu hộ, `TACHHN0001-2` cứu trợ (mã con `TACHHN0001CT`) | Mẫu SOS đã tách lúc gửi; cụm miền Trung `DANANG0008`, `QBNH000008`, `HATNH00008`, `QNGA000008`, `QNHN000008`, `HVE0000008` cũng tách như vậy |
| `C48DEM0006` → `C48DEM0016` | seed gốc (Hà Nội) | `0006` đang thực hiện (cứu hộ), `0016` đã xác minh (cứu trợ) | Mẫu SOS **đã tách sẵn**: xem dòng "Tách từ" / "Đã tách ra" |
| `DANANG0019`–`0021` | Đà Nẵng (khu khác đổi phần chữ: `QBNH` Quảng Bình, `HATNH` Hà Tĩnh, `QNGA` Quảng Ngãi, `QNHN` Quy Nhơn, `HVE` Huế) | Đã tiếp nhận | Nhóm trùng "kẹt trên mái nhà cạnh chợ" của bộ seed miền Trung |
| `C48SEED0011` | | Đang xác minh | Đánh dấu trùng với `HATNH00010` (dự phòng D) |
| `GD7K2M02` (phiếu quyên góp) | | Khiếu nại **Chờ đếm lại** | Dự phòng H: `kiemduyet3` đếm lại với số bất kỳ |

Không seed sẵn "Đã giao nhiệm vụ" / "Đang thực hiện" (cần nhiệm vụ và đội); tạo trực tiếp khi demo chỉ mất vài thao tác.

**Đội quanh từng cụm (cập nhật 2026-12-13).** Đội ngoài hệ thống chỉ còn: `Đội dự phòng GA1`, `GA2`, `ST1` (đội dự phòng của `nguoidan1`; `GA1`, `GA2` còn vì lịch sử `HSCV…` dùng), `Quân đội <khu>` mỗi khu miền Trung và vài đội ngoài của seed gốc ở Hà Nội. Các đội dự phòng còn lại (`GB1`, `GH1`, `GH2`, `HN1`, `HN2`) là **đội dùng app**, đội trưởng ở mục 1, vị trí do đội trưởng ghim. Mỗi khu miền Trung có 5 đội dùng app (`Đội <khu> 1`–`5`), nằm cách cụm SOS của khu khoảng 300–500 m. **Mọi đội trong seed đều có đủ 5 kỹ năng** (xuồng, sơ cứu, leo trèo, lái xe tải, vô tuyến) nên không đội nào bị ẩn khỏi danh sách giao; vị trí vừa lưu:

| Cụm | Đội gần nhất (khoảng 1 km) | Đội khác cùng khu vực |
|---|---|---|
| `GHEPDN…` | Đội xuồng 01–03, Đội dự phòng GA1, GA2 (đội ngoài) | Đà Nẵng: Quân đội Đà Nẵng, Đội dự phòng ST1 (ngoài); Đội dự phòng GB1 và `Đội Đà Nẵng 1`–`5` (dùng app, cách khoảng 5 km) |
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
| 2–4 | **B. Điều phối thấy và phân loại.** `dieuphoi1` → Chiến dịch và điều phối → Xử lý SOS. Chỉ cột **Nhu cầu** (Cứu hộ / Cứu trợ; "Cả hai" chỉ còn ở SOS chưa xác minh) và bấm lọc **Cứu hộ**, rồi **Cứu trợ**. Mở `STEP000004` → tab Điều phối: chỉ cột **Giờ làm 24h** và nhãn **Cần nghỉ** nếu có → "Giao nhiệm vụ" cho đội đề xuất (đội ngoài, giao 1 bấm) | 4–5 | khoảng 2 giây mỗi bước |
| (trong B) | **B2. Tách cứu hộ / cứu trợ.** Mở `TACHDN0001` (cột Nhu cầu: Cả hai) → "Bắt đầu xác minh" → "Xác minh và chọn mức ưu tiên": giữ mức gợi ý, **Loại hỗ trợ** = "Cả hai (tách thành 2 SOS)", ghi căn cứ → Xác minh. Hồ sơ hiện dòng **Đã tách ra: `<mã mới>` · Cứu trợ nhu yếu phẩm**; bấm mã để mở SOS cứu trợ (Đã xác minh, chỉ cần hàng). Nói: cứu hộ là cứu người, cứu trợ là chở hàng; hai SOS đi hai tuyến riêng, tuyến cứu hộ không ghé kho. *(Chưa kiểm trên prod.)* | khoảng 4 | khoảng 2 giây mỗi bước |
| 4–6 | **C. Đội dùng app + tự đóng SOS.** `APPHN00001` → "Giao nhiệm vụ" cho **Đội xuồng cứu hộ Bắc**. `doitruong3` (danh sách tự làm mới sau khoảng 6 giây): Tiếp nhận → Bắt đầu di chuyển → Đã tới hiện trường → Xác nhận hoàn thành (ghi chú điền sẵn). `dieuphoi1` để hồ sơ mở: SOS **tự đóng sau khoảng 4 giây** | 5 | 1–4 giây mỗi bước |
| 6–7.5 | **C2. Đội từ chối → giao đội nhì.** `APPHN00002` → giao **Đội xuồng cứu hộ Bắc**. `doitruong3` → "Từ chối nhiệm vụ" → gõ lý do (bắt buộc, giữ vì là quyết định quan trọng) → Xác nhận. `dieuphoi1` chọn "Giao nhiệm vụ" cho đội đề xuất tiếp theo nếu có. Nếu tất cả đội đều cần nghỉ hoặc đã từ chối, chọn thủ công và ghi lý do | 5 | khoảng 2 giây |
| 7.5–9.5 | **E. Gộp tuyến.** `GHEPDN0002` → tab Điều phối → mở "Gộp thêm SOS gần đây" → **"Chọn nhanh SOS gần nhất"** (3/5) → chọn GA2, nếu khác gợi ý thì ghi “GA2 đã khảo sát cả ba điểm”, bấm Tính tuyến và giao, hệ thống tự tính tuyến (khoảng 6–11 giây, nói trong lúc chờ) rồi tự giao và mở màn theo dõi tuyến → mỗi điểm: Nhận → Đi đến điểm → Đã đến điểm → "Hoàn thành SOS này" (không cần gõ kết quả). Cả 3 SOS **tự đóng** | khoảng 3 + 10 | tính tuyến khoảng 6–11 giây; "Đi đến điểm" khoảng 6 giây |
| 9.5–10.5 | **D. Gộp SOS trùng.** Mở `TRNGDN0002` → "Bắt đầu xác minh" → mở "Kiểm tra … yêu cầu có thể trùng" → "Đánh dấu trùng yêu cầu này" (chọn `TRNGDN0001`) → căn cứ đã điền sẵn → Xác nhận (hộp xác nhận duy nhất, giữ vì khó hoàn tác) | khoảng 5 | khoảng 2 giây mỗi bước |
| 10.5–11.5 | **F. Lịch sử đội và kho.** Trang "Đội cứu hộ": các nhiệm vụ đã xong của một số đội, có cả nhiệm vụ thất bại do đội khác hoàn thành thay (mã `HSCV…`; hiển thị trên giao diện **chưa kiểm**). `vanhanh1` → Tổng quan: các kho miền Trung đủ hàng cho SOS thường; chỉ một SOS thiếu hàng là `DANANG0022` (cần 240 can nước và 160 gói mì, kho chỉ có 150) để demo "thiếu hụt hàng" | 2–3 | tức thì |
| 11.5–12 | **H. Quyên góp** (tùy chọn, chỉ nói nếu còn thời gian): khai → đếm (`kiemduyet1`) → duyệt (`nguoidan3`) → ghi sổ; khiếu nại: `kiemduyet3` đếm lại phiếu `GD7K2M02` | nhiều | 1–3 giây mỗi bước |

**Ghi chú nói khi demo:** AI chỉ gợi ý, con người quyết định ưu tiên và giao đội. Cứu hộ (đưa đội đến cứu người) và cứu trợ (hàng) là hai luồng riêng: SOS đã xác minh chỉ có một nhu cầu, tuyến không bao giờ trộn hai loại. Điều phối viên ghi lý do khi chọn đội không được đề xuất. Hệ thống không tự giao đội thay thế.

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

Gộp nhóm SOS phải cùng chiến dịch, loại sự cố và **cùng nhu cầu** (toàn cứu hộ hoặc toàn cứu trợ; trộn trả `409 ROUTE_NEEDS_MIXED`), không giới hạn khoảng cách giữa các SOS (bỏ từ 2026-12-15), mỗi nhiệm vụ tối đa 5 SOS và chỉ một SOS P1 (`GHEPDN0001` là P1; đừng gộp thêm P1).

# 6. Lỗi đã biết và cách né

- **Tính tuyến lỗi `ROUTE_POINT_UNREACHABLE`** (cũng xảy ra khi vị trí của ĐỘI hoặc SOS cách đường ô tô trên 1,5 km, `MAX_OFF_ROAD_M` trong `road-router.ts`; tạm thời chọn đội khác) ("Chưa tính được tuyến"): điểm SOS không có đường cho bộ định tuyến (ví dụ sát biển). Nhóm `GHEPDP` cũ nằm sát bãi biển nên lỗi; đã dời vào khu Hải Châu, có hiệu lực sau reset-demo. Nếu gặp lại, chọn nhóm khác (`GHEPDN`, `GHEPHN`) hoặc bỏ bớt SOS nằm xa đường.

- **Hàng trong kho demo (cập nhật 2026-12-15, chưa chạy lại seed để kiểm):** các kho gần Đà Nẵng đủ hàng để demo cấp hàng chạy trơn; chỉ **một SOS thiếu hàng là `DANANG0022`** (cần 240 can nước và 160 gói mì). Thứ tự: gạo / mì gói / nước chai / chăn / nước can / bộ sơ cứu / băng gạc / màn.
  - **Kho demo Đà Nẵng, Quảng Bình, Hà Tĩnh, Quảng Ngãi, Quy Nhơn, Huế:** 300 / 150 / 300 / 120 / 150 / 80 / 80 / 80. Mọi kho có đủ 8 mặt hàng (đã bỏ phần thiếu danh mục).
  - **Các kho vùng nguy cơ (Hà Giang, Điện Biên, Quảng Ninh…):** 200 / 200 / 150 / 80 / 150 / 40 / 20 / 30.
  - **Đội xin vượt mức:** mỗi SOS chỉ xin tối đa gấp 3 lần định mức theo số người; vượt thì báo rõ tối đa bao nhiêu, đã cấp bao nhiêu, còn xin thêm được bao nhiêu. Kho không đủ thì báo kho còn bao nhiêu.
  - Kho A, kho B và kho TP. Hồ Chí Minh (seed gốc) giữ nguyên.

- **Cứu hộ / cứu trợ (quy tắc 2026-12-15):** cứu hộ là đưa đội đến cứu người, cứu trợ là hàng; cờ nguy hiểm tính mạng là ô riêng, không bắt buộc. Người dân tick được cả hai; khi xác minh (kể cả xác nhận nhanh) SOS giữ phần cứu hộ và phần hàng thành SOS cứu trợ con đã xác minh có mã riêng. Bổ sung thêm nhu cầu kia sau khi xác minh cũng mở SOS con. Điều phối viên sửa được nhu cầu khi xác minh (ô "Loại hỗ trợ"). Nhiệm vụ mới chỉ là `RESCUE` hoặc `DELIVERY`, không còn `COMBINED`. Hàng đợi `Xử lý SOS` có cột "Nhu cầu" (Cứu hộ, Cứu trợ; "Cả hai" chỉ ở SOS chưa xác minh) và ba nút lọc. Danh sách đội ở tab Điều phối có cột “Giờ làm 24h”. Đội cần nghỉ vẫn hiện trong bảng.
- **Đội từ chối:** nếu còn đội phù hợp, hệ thống hiển thị “Đội đề xuất tiếp theo” để điều phối viên chọn. Lý do từ chối của đội app vẫn bắt buộc gõ.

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

### Thủ kho theo phạm vi WAREHOUSE

Mỗi tài khoản trong bảng 1.1 chỉ phụ trách một kho. Thủ kho lập phiếu khi được giao hỗ trợ, xác nhận xuất hoặc nhập ở đúng đầu kho của mình. Quản lý vận hành cấp hệ thống chọn kho và xử lý chênh lệch. Điều phối viên chính phân công vận chuyển. Xem các bước kiểm tra ở mục 1.2 và 1.3.

### Điều phối viên chính / phụ
- Cả hai đều là role `COORDINATOR`, không có role riêng (quyết định 26/11/2026).
- **Chính** = `COORDINATOR` + scope `SYSTEM` (`dieuphoi1`, `dieuphoi2`): thấy toàn bộ SOS, xử lý SOS chưa thuộc chiến dịch hoặc trùng nhiều vùng (tab Phân vùng SOS), gắn chiến dịch, tạm dừng/tiếp tục/kết thúc chiến dịch, xem báo cáo và đội cứu hộ.
- **Phụ** = `COORDINATOR` + scope `CAMPAIGN` không gắn chiến dịch (`dieuphoiphu1`, `dieuphoiphu2`, `dieuphoiphu3`): mở **Bản đồ điểm nóng**, tự chọn chiến dịch đang hoạt động (tối đa 3, phiên hết hạn sau 60 phút không hoạt động), rồi xác minh, đặt ưu tiên, giao đội và theo dõi SOS trong chiến dịch đó. Không thấy SOS chưa thuộc chiến dịch, không tạo hay quản lý chiến dịch, không xem báo cáo/đội, không có quyền Logistics. Chưa chọn chiến dịch thì danh sách SOS rỗng và thao tác trên SOS trả 403.
- Lịch sử: phụ chỉ xem lịch sử các chiến dịch mình đã từng điều phối và lịch sử điều phối của mình.
- Database cũ cần `reset-demo --reset` (hoặc chạy migration + seed) để có `dieuphoiphu2`, `dieuphoiphu3`.

### Quản lý vận hành: scope chiến dịch và scope hệ thống
- **CAMPAIGN**. `vanhanh_hcm` phụ trách chiến dịch `c3`. Không dùng tài khoản này để chọn kho hỗ trợ liên kho.
- **SYSTEM**. `vanhanh1` và `vanhanh2` có thể xem các kho, chọn kho nguồn và xử lý chênh lệch. Đăng nhập thủ kho tương ứng ở từng đầu để xuất và nhập. Người đã xuất không được tự xác nhận nhập. Người xử lý chênh lệch phải khác người xuất và người nhận.
- **Quyên góp**. Trên Web, một kiểm duyệt viên kiểm đếm và ghi nhận phần hàng đạt vào tồn. Không cần người thứ hai duyệt lại mỗi lần nhập. Khi có tranh chấp, người tham gia lần tiếp nhận ban đầu không được xử lý tranh chấp hoặc kiểm đếm lại.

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

Miền Trung: mỗi khu **Đà Nẵng, Quảng Bình, Hà Tĩnh, Quảng Ngãi, Quy Nhơn, Huế** có một đội ngoài thuộc nhóm miền Trung, "Quân đội <khu>" (đủ kỹ năng); các đội Xuồng, Cơ động, Vận tải, Dân quân, Y tế cũ đã bỏ. Đà Nẵng có thêm Đội xuồng 01–03 (không cần tài khoản đội trưởng). Nhóm dự phòng còn có `Đội dự phòng GA1`, `GA2`, `ST1` (đội ngoài của `nguoidan1`). Các đội ngoài của seed gốc vẫn giữ nguyên: Đại đội cơ động, Đội cứu hỏa - cứu nạn, Đội cơ động B/C/D (Hà Nội, cách trung tâm trên 10 km), Đội y tế cộng đồng Bắc (Hà Nội), Đội hỗ trợ cơ động Trung (Huế), Đội xuồng cứu hộ Nam (TP. Hồ Chí Minh).

**Cập nhật tiến độ bằng một bấm** (điều phối viên, *chưa kiểm trên prod*): mỗi mốc có nút riêng theo thứ tự Đội đã nhận → Đội đang di chuyển → Đội đã đến nơi. Nút dùng lại người báo và kênh lần trước, ghi chú mặc định. Mốc hoàn thành mở form có sẵn kết quả (sửa được). Nút "Đổi người báo, kênh hoặc báo thất bại" mở form đầy đủ; báo thất bại bắt buộc lý do.

# 8. Lý thuyết cho phần hỏi đáp khi bảo vệ

Bộ câu hỏi phản biện chi tiết theo từng luồng, kèm câu trả lời và chỗ code, nằm ở [BAO_VE_HOI_DAP.md](BAO_VE_HOI_DAP.md).

Phần này tóm tắt những chỗ dễ bị hỏi sâu, kèm file code để mở khi hội đồng muốn xem. Số liệu lấy từ code ngày 2026-12-15 (commit `096c57e`). Luật tính tuyến đầy đủ (tiếng Anh) nằm ở `docs/rule-routing.md`.

**Câu trả lời gốc cho mọi câu hỏi "hệ thống có tự quyết không?":** không. Con người xác minh, chọn mức ưu tiên, chọn đội và chọn nhóm SOS. AI và các công thức chỉ đưa ra gợi ý hoặc sắp xếp thứ tự trong phạm vi người điều phối đã chọn.

## 8.1 Kiến trúc và ai gọi ai

Ba API NestJS (TypeScript, TypeORM), mỗi API một database PostgreSQL/PostGIS riêng, đứng sau nginx (`/api/v1/<service>/…`):

| Service | Database | Giữ dữ liệu gì | Thư mục |
|---|---|---|---|
| Identity (cổng 3001) | `c48_identity` | Người dùng, mật khẩu, phiên, role và scope, OTP email | `backend/apps/identity/src` |
| Response (cổng 3002) | `c48_response` | SOS, chiến dịch, đội, vị trí đội, nhiệm vụ, tuyến, AI, thời tiết | `backend/apps/response/src` |
| Logistics (cổng 3003) | `c48_logistics` | Kho, mặt hàng, tồn kho, nhu cầu hàng, yêu cầu cấp hàng, quyên góp | `backend/apps/logistics/src` |

Không service nào đọc database của service khác. Khi cần, chúng gọi API nội bộ `/internal/...` bằng **token dịch vụ**: service gửi `client_id` và secret lên Identity `POST /internal/token`, nhận một JWT RS256 có `aud` là service đích (`backend/packages/technical/src/security/service-token.ts`). Nginx không mở các đường `/internal` ra ngoài.

| Bên gọi → bên nhận | Để làm gì | Code bên gọi |
|---|---|---|
| Response → Identity | Kiểm tra tài khoản còn hoạt động, tra tên, tìm người, cấp role VOLUNTEER, tìm điều phối viên của chiến dịch, kiểm tra quyền đội trưởng | `response/src/requests/reporter-session.ts` |
| Response → Logistics | Xem trước kho và hàng cho tuyến (`mission-routing/preview`), kiểm tra đã lấy hàng chưa (`pickup-state`), tồn kho cho danh sách đội | `response/src/missions/mission-routing.service.ts:563`, `mission-supply-state.ts`, `operations/request-operations.team-candidates.service.ts:174` |
| Response → Logistics | Hỏi SOS đã đủ điều kiện tự đóng chưa (hàng đã giao đủ chưa), niêm phong hay mở lại chu kỳ cấp hàng | `response/src/integrations/logistics/logistics-cycle.client.ts` |
| Response → Logistics | Đồng bộ kho phục vụ chiến dịch | `response/src/integrations/logistics/logistics-campaign-warehouse.client.ts` |
| Logistics → Response | Đọc thông tin chiến dịch, nhiệm vụ (chỉ các trường được phép, không có số điện thoại hay nội dung SOS), danh sách SOS cần hàng, nhận SOS vào chu kỳ cấp hàng (`admit`) | `logistics/src/integrations/response/*.ts`, `logistics/src/needs/response-admission.client.ts` |
| Identity → Response | Kiểm tra chiến dịch tồn tại khi cấp scope CAMPAIGN | `identity/src/grants/campaign-scope.service.ts` |

**Đăng nhập:** Identity ký access token (JWT RS256) bằng private key. Response và Logistics chỉ cần public key (`JWT_PUBLIC_KEY`) để kiểm tra, không phải gọi Identity mỗi request. Web lưu token trong cookie và gửi kèm CSRF token khi ghi dữ liệu. Mobile gửi Bearer token.

**Cập nhật màn hình:** có hai cơ chế, không dùng WebSocket.
- Màn theo dõi SOS của người dân (Web và Mobile) mở một kết nối **SSE** (`text/event-stream`). Khi dữ liệu SOS đổi, trigger gọi `pg_notify('reliva_tracking', …)`; mỗi tiến trình API giữ một kết nối `LISTEN` và chỉ báo cho trình duyệt "changed" để trình duyệt tải lại. Code: `response/src/tracking/tracking-stream.ts`, migration `NotifyTrackingChanges1797100000000.ts`, `frontend/web/src/features/citizen/watchTracking.ts`.
- Màn của nhân viên tự hỏi lại server: hàng đợi SOS đang hiển thị khoảng 3 giây một lần, hồ sơ đang mở khoảng 5 giây, danh sách nhiệm vụ của đội trưởng khoảng 6 giây.

Thông báo trong app (`notices`) là bản ghi trong database.

## 8.2 Vòng đời SOS và nhiệm vụ

- **SOS (`assistance_request.status`, DOMAIN `request_status`):** `SUBMITTED` (đã tiếp nhận) → `VERIFYING` → `VERIFIED` → `TRIAGED` (đã có P1–P4) → `DISPATCHED` (có nhiệm vụ `OFFERED`) → `IN_PROGRESS` (đội đã nhận / đang đi / đã tới) → `RESOLVING` → `RESOLVED` → `CLOSED`. Các nhánh khác: `REJECTED`, `DUPLICATE` (trỏ về SOS gốc qua `canonical_request_id`), `CANCELLED`. Trạng thái SOS từ `TRIAGED` đến `IN_PROGRESS` được **suy ra từ các nhiệm vụ đang mở**: hàm `missionProgressStatus` trong `response/src/missions/missions.helpers.ts`. Nếu đội từ chối và không còn nhiệm vụ nào thì SOS quay về `TRIAGED`.
- **Nhiệm vụ (`mission.status`):** `OFFERED` → `ACCEPTED` → `EN_ROUTE` → `ON_SCENE` → `COMPLETED`; hoặc `DECLINED` (đội từ chối), `FAILED`, `CANCELLED`.
- **Kết thúc SOS là bất đồng bộ:** `POST /requests/{id}/resolve` trả `202` kèm `operation_id`. Response phải hỏi Logistics xem hàng đã giao đủ hoặc đã trả về kho chưa, sau đó mới đóng. Đó là lý do có trạng thái `RESOLVING`.
- **Tự đóng SOS:** khi đội báo hoàn thành, server chạy ngay câu truy vấn `automaticCandidatesSql` (`response/src/resolution/request-resolution.candidates.ts`). Điều kiện: SOS đang `TRIAGED`, có nhiệm vụ `COMPLETED` trong cùng chu kỳ (`work_cycle`), không còn hàng chưa giao. Một vòng quét nền chạy lại mỗi 30 giây để bù nếu lần đầu lỗi.
- **Chu kỳ (`work_cycle`):** mỗi lần SOS được mở lại thì số chu kỳ tăng. Nhiệm vụ, hàng và quyết định đóng đều gắn với một chu kỳ, nên dữ liệu của đợt cũ không làm đóng nhầm đợt mới.
- **Giữ hồ sơ 15 phút (`CLAIM_TTL_MINUTES = 15`, `operations/request-claims.helpers.ts`):** điều phối viên đang xử lý SOS sẽ giữ nó để hai người không cùng xác minh hay giao đội. Điều phối viên chính có thể nhận thay hoặc nhả hồ sơ; việc này được ghi vào `request_event`.

## 8.3 Chọn đội cứu hộ: lọc trước, xếp sau

Đăng nhập Web bằng `dieuphoi1` → Xử lý SOS → `GHEPDN0002` (Đà Nẵng, cứu hộ P2) → Điều phối. Xem gợi ý **trước khi gộp tuyến**. Ba đội xuồng là lực lượng ngoài, tự lo vật tư, không ghé kho.

| Đội | Cách SOS | Giờ làm trong 24 giờ | Điều phối viên thấy gì? |
|---|---:|---:|---|
| Đội xuồng 01 | 20 m | 16,5 | Cần nghỉ từ 16 giờ, vẫn hiện nhưng không được gợi ý |
| Đội xuồng 02 | 60 m | 4 | Gần nhất còn đủ điều kiện, sẽ được gợi ý nếu là P1 |
| Đội xuồng 03 | 120 m | 0 | Được gợi ý cho P2 vì nằm trong 60 + 500 = 560 m và làm ít giờ hơn |

Nói “P1 ưu tiên đội 02 để đến sớm. Với P2 này, đi thêm 60 mét thì có thể giao cho đội 03 chưa làm giờ nào. Đội 01 gần nhất nhưng đã cần nghỉ.”

Chọn thử **01** để chỉ ô **Lý do chọn đội (bắt buộc)**. Ví dụ giả định “Trực ban xác nhận đã thay toàn bộ kíp trực.” Quay lại, **không giao**. Bấm chọn đội được gợi ý có thể giao ngay.

Cứ 5 phút hệ thống kiểm tra tuổi vị trí. Khi đọc danh sách, hệ thống dịch mốc giờ của hai nhiệm vụ mẫu theo giờ hiện tại, giữ nguyên nhật ký chỉ được ghi thêm. Tắt bằng `C48_DEMO_KEEP_TEAM_POSITIONS=off` ngoài demo.


Code: `response/src/operations/request-operations.team-candidates.service.ts` (lọc bằng SQL) và `…team-candidates.helpers.ts` (tính điểm).

**Bước 1: lọc.** Một đội chỉ được liệt kê nếu thỏa tất cả các điều kiện sau:
- đội `ACTIVE` và `AVAILABLE`;
- không có nhiệm vụ đang mở (`OFFERED`, `ACCEPTED`, `EN_ROUTE`, `ON_SCENE`);
- đội dùng app phải có đội trưởng, đội ngoài hệ thống phải có ghi chú liên lạc;
- có đủ mọi kỹ năng mà loại sự cố yêu cầu (`incident_category_skill`);
- vị trí được báo trong vòng **30 phút** và cách SOS tối đa **10 km** (`ST_DWithin`, PostGIS).

**Bước 2. Tính giờ làm trong 24 giờ qua.** Tính từ lần nhận đầu tiên đến khi kết thúc nhiệm vụ, kể cả khi thất bại hoặc bị hủy. Nếu chưa kết thúc thì tính đến lúc truy vấn. Chỉ cộng phần nằm trong 24 giờ qua, làm tròn tổng đến một chữ số thập phân. Nhiệm vụ chưa nhận đóng góp 0 giờ. Từ 16 giờ, đội có nhãn “Cần nghỉ”. Số nhiệm vụ chỉ để tham khảo.

**Bước 3. Xếp đội.**
1. Đội đã từ chối xuống cuối. Trong mỗi nhóm, đội cần nghỉ đứng sau. Với SOS chỉ cần hàng và kho chiến dịch còn hàng, ưu tiên đội dùng ứng dụng trong từng nhóm.
2. P1 xét khoảng cách, rồi số giờ làm, rồi mã đội theo thứ tự tăng dần.
3. P2 cho phép xa hơn đội gần nhất chưa từ chối và chưa cần nghỉ tối đa 500 m. P3/P4 cho phép thêm 2 km. Trong nhóm gần, ưu tiên ít giờ làm, rồi khoảng cách, rồi mã đội. Ngoài nhóm gần, xét khoảng cách rồi mã đội.
4. Chỉ đề xuất đội đầu tiên chưa từ chối và chưa cần nghỉ. Nếu không có thì không đề xuất. Chọn đội không được đề xuất phải ghi lý do. [Nguồn và chính sách ở mục 26.3](docs/c48-technology-and-delivery-plan.md#263-nearby-eligible-teams-with-workload-balance).

Hỏi "vì sao không dùng thời gian đi đường để chọn đội?" → danh sách đội dùng khoảng cách đường chim bay (PostGIS), cho nhanh. Thời gian đường bộ thật (OSRM) chỉ được tính khi lập tuyến cho đội đã chọn.

## 8.4 Tính tuyến khi gộp nhiều SOS

Code: `response/src/missions/route-optimizer.ts` (`optimizeRoute`, `compareRoutes`), `route-supply-plan.ts` (`planVisits`, chọn kho), `route-priority.ts` (`assertSingleP1`), `road-router.ts` (gọi OSRM), `mission-routing.service.ts` (`create` tạo bản nháp, `tick` là worker tính tuyến nền, `offer` giao đội, `action` nhận các bước tiến độ theo điểm). Web: `frontend/web/src/features/coordinator/MissionPlanner.tsx` và `RoutedMissionPanel.tsx`.

**Giới hạn của một tuyến:**
- 1–5 SOS, cùng chiến dịch, cùng loại sự cố và **cùng nhu cầu**: tuyến cứu hộ không có điểm kho, tuyến cứu trợ có đúng 1 điểm kho. Trộn hai loại trả `409 ROUTE_NEEDS_MIXED`; danh sách "Gộp thêm SOS gần đây" chỉ đưa SOS cùng nhu cầu.
- Nhiều nhất **1 SOS P1**; vi phạm trả `409 ROUTE_GROUP_P1_LIMIT`.
- **Không** giới hạn khoảng cách giữa các SOS, cả đường chim bay lẫn đường bộ (giới hạn 8 km đường chim bay đã bỏ ngày 2026-12-15, khi mỗi tuyến chỉ còn một loại nhu cầu). Danh sách "Gộp thêm SOS gần đây" xếp từ gần đến xa so với SOS đang xem.
- Từng chặng được chọn phải đi được. Không giới hạn tổng quãng đường. Kho phải nằm trong bán kính **30 km** của yêu cầu hàng đầu tiên.
- Mỗi điểm phải cách đường ô tô tối đa **1,5 km**, nếu không sẽ báo `ROUTE_POINT_UNREACHABLE`. Đoạn cuối được coi là đi bộ hoặc đi xuồng.

**Dữ liệu đường đi:** OSRM `table` trả ma trận thời gian và quãng đường lái xe có hướng (đường một chiều không bị coi là hai chiều), bắt đầu từ **vị trí hiện tại của đội**. OSRM `route` vẽ đường theo thứ tự đã chọn. Mặc định gọi `https://router.project-osrm.org` (máy chủ công cộng, không cần khóa), đổi được bằng `C48_ROUTING_URL`. Code tự giãn cách khoảng 1,1 giây giữa hai lần gọi, thời gian chờ tối đa 20 giây.

**Thuật toán:** vét cạn có cắt nhánh (tối đa 5 SOS cộng 1 kho, tức 6! = 720 thứ tự), nên luôn ra **nghiệm tối ưu chính xác** theo tiêu chí của hệ thống, không dùng heuristic gần đúng. Các tiêu chí được so lần lượt:
1. **Ưu tiên cứu người:** khi còn SOS khẩn (P1 hoặc người báo đánh dấu nguy hiểm, và có cần cứu hộ), đội chỉ được đi tới SOS khẩn. (Nhánh "tới kho nếu chính SOS khẩn đó cần hàng" chỉ còn cho nhiệm vụ `COMBINED` cũ, vì tuyến cứu hộ mới không có kho.) Chọn thứ tự có **tổng thời gian tới các SOS khẩn** nhỏ nhất.
2. Nếu bằng nhau: ưu tiên kho cấp được **đủ cả giỏ hàng** cho SOS chỉ cần hàng, hơn là kho gần nhưng thiếu.
3. Tổng chi phí chờ có trọng số nhỏ nhất. Với `t` là số giây lái xe từ đội tới điểm:
   - chỉ cứu hộ: `3t`; chỉ cần hàng: `t + 900 × phần hàng thiếu`; kho: 0 (`4t + 900 × phần hàng thiếu` cho SOS cần cả hai chỉ còn ở nhiệm vụ `COMBINED` cũ);
   - nhân với trọng số ưu tiên (P1 = 8, P2 = 4, P3 = 2, P4 = 1) và với `√(số người)`;
   - 900 giây (15 phút) là mức phạt khi phải đi thêm chuyến giao hàng sau. Đó là tham số lập kế hoạch, không phải thời gian cam kết.
4. Hòa nữa thì xét lần lượt: ít hàng thiếu hơn, tổng thời gian ngắn hơn, quãng đường ngắn hơn, mã điểm (để kết quả luôn giống nhau).

**Đội ngoài hệ thống:** không có điểm kho và không có kế hoạch hàng, vì đội tự lo hàng (quy tắc ngày 2026-12-05).

**Trong lúc đội chạy tuyến:** sau mỗi điểm hoàn thành, phần tuyến còn lại được vẽ lại từ vị trí mới nhất của đội, giữ nguyên thứ tự. Mỗi SOS đóng ngay khi điểm của nó xong, không chờ cả tuyến. Nếu OSRM lỗi, điều phối viên vẫn có thể tích "Giao ngay, không tính tuyến" cho SOS đơn. Không bao giờ dùng đường thẳng thay cho đường bộ.

Ví dụ để nói khi bảo vệ (nay là lý do tách hai luồng): một P1 khẩn có thể tới thẳng trong 180 giây, hoặc ghé kho trước rồi tới trong 300 giây. Hệ thống chọn **đi thẳng**, dù điểm chưa nhân trọng số của cách này là 1.620 so với 1.200, vì tiêu chí 1 (tới SOS khẩn sớm nhất) được xét trước. Hàng của SOS đó chuyển thành "giao sau". Từ 2026-12-15 phần hàng đó tách sẵn thành SOS cứu trợ riêng khi xác minh, nên không còn hàng "giao sau" trên tuyến cứu hộ.

## 8.5 Tính hàng hóa

**a) Người dân không nhập số lượng.** Số lượng do công thức tính (`logistics/src/needs/need-estimate.ts`, thuần BigInt, không AI). Định mức nằm trong bảng `need_norm` (seed `docs/backend/seed/seed-logistics.sql`):

| Nhóm | Cách tính | Định mức |
|---|---|---|
| Nước uống (lít) | `BY_GROUP`: người lớn × a + trẻ em × b + người già × c | 3 / 1 / 2 |
| Lương thực (kg) | `BY_GROUP` | 2 / 1 / 1 |
| Chăn màn | `PER_N_PEOPLE`: làm tròn lên (số người / 2) | 1 cái cho 2 người |
| Y tế | `PER_REQUEST`: số cố định | 1 bộ cho mỗi SOS |

Ví dụ SOS 4 người, trong đó 1 trẻ em và 1 người già (còn 2 người lớn): nước 2×3 + 1×1 + 1×2 = **9 lít**, lương thực 2×2 + 1 + 1 = **6 kg**, chăn **2 cái**, y tế **1 bộ**. Kết quả làm tròn lên theo đơn vị của mặt hàng. Không ghi số người thì mặc định tính 4 người.

**b) AI chỉ chọn mặt hàng, không ghi số lượng.** Khi người dân viết tự do (ví dụ "còn nước nhưng hết gạo"), Gemini được gửi danh mục mặt hàng và chỉ được trả **mã mặt hàng có sẵn trong danh mục** (schema `enum`, không có trường số lượng). Câu lệnh nói rõ nội dung người dân viết là dữ liệu không tin cậy, chống chèn lệnh. Server kiểm lại, bỏ mã lạ. Lỗi AI thì dùng bảng từ đồng nghĩa (`catalog/item-aliases`). Code: `logistics/src/need-extraction/need-extraction.logic.ts`.

**c) Giới hạn số lượng (`need-quantity-cap.ts`):** không ai, kể cả AI hay đội trưởng, xin được quá trần. Trần = lớn nhất của (5 kg hoặc 10 đơn vị; **3 lần** số ước tính theo định mức; số ước tính đã lưu), nhưng không quá **1.000 đơn vị**. Vượt trần trả `400 QUANTITY_OVER_LIMIT`. Ví dụ: SOS 2 người xin 1.000 kg gạo sẽ bị chặn.

**d) Sổ kho không sửa được trực tiếp (`docs/backend/04-logistics-api.md`):**
- Tồn kho chỉ thay đổi bằng cách **thêm một dòng `stock_movement`** (chỉ được thêm, không sửa, không xóa). Trigger `apply_stock_movement()` (SECURITY DEFINER) cập nhật `stock_balance`. Role của ứng dụng **không có quyền UPDATE** trên `stock_balance`.
- Ràng buộc của database: `on_hand ≥ 0`, `reserved ≥ 0`, `reserved ≤ on_hand`. Còn dùng được = `on_hand − reserved`. Vi phạm sẽ thành lỗi thiếu hàng.
- Mỗi movement có `operation_ref` duy nhất, nên gửi lại cùng lệnh cũng không trừ kho hai lần.
- Các loại movement: nhập ban đầu (`OPENING`), nhận quyên góp (`RECEIPT`), giữ hàng / nhả hàng / xuất (`RESERVE`/`RELEASE`/`ISSUE`), trả về kho (`RETURN`), điều chỉnh (`ADJUSTMENT`, cần người khác duyệt).

**e) Vòng đời hàng cho đội dùng app:**
1. Giao tuyến → Logistics giữ hàng tại một kho (`supply_request` ở trạng thái `READY`) và tạo mã nhận 6 số.
2. Đội tới kho, quản lý vận hành nhập mã → `HANDED_OVER` (xuất kho).
3. Tới SOS → đội trưởng xác nhận "đã giao" (`/deliver`) khi điểm đang `ON_SCENE`.
4. Hàng giao không hết thì phải trả về kho, và một người **khác** người yêu cầu xác nhận (`supply-returns.service.ts`).

Yêu cầu giữ hàng quá hạn bị một job chạy 5 phút một lần (`supply-requests-expiry.service.ts`) nhả hàng. Nhiệm vụ không hoàn thành được khi còn hàng chưa giao (`ROUTE_DELIVERY_REQUIRED`) và không hủy được khi đội còn giữ hàng (`UNSETTLED_ISSUED_GOODS`).

**f) Chia hàng khi kho không đủ (`logistics/src/supply-requests/route-allocation.ts`, `allocateRouteStock`):** chia theo tỉ lệ nhu cầu, tính bằng số nguyên. Phần dư chia theo phương pháp **phần dư lớn nhất** (largest remainder). Ví dụ kho có 60, ba SOS cần 50/30/20 → nhận **30/18/12**. Phần còn thiếu vẫn ghi là nhu cầu mở, và quản lý vận hành thấy nó ở "thiếu hụt hàng" (`supply-gaps`) để mở đợt quyên góp.

**g) Chọn kho:** ứng viên là các kho trong bán kính 30 km có đủ mặt hàng. Kho được chọn **cùng lúc với thứ tự tuyến** trong `planVisits`: thử từng kho và từng tổ hợp SOS lấy hàng (tối đa 32 tổ hợp × 720 thứ tự), giữ phương án tốt nhất theo các tiêu chí ở mục 8.4.

## 8.6 AI

Grafana hàng ⑥ hiển thị kết quả thử với nhãn do ba thành viên nhóm chấm. Trên 80 ca, Gemini kết hợp bảng luật (M3) đạt κ 0,879 nhưng bỏ sót 15% P1; bảng từ khóa M1 đạt κ 0,823 và bỏ sót 35%. Chưa phương pháp nào đạt cả hai ngưỡng. Xem cách tính ở [bộ hỏi đáp](BAO_VE_HOI_DAP.md).


- **Vai trò.** Gemini trích dữ kiện kèm nguyên văn. Nếu Gemini lỗi, Ollama dùng cùng mẫu. Máy chủ bỏ trích dẫn không có trong lời báo và tra bảng theo tầng từ P1 đến P4. Hệ thống giữ mức gấp hơn khi đối chiếu với luật từ khóa. Lời kể sai chính tả được đọc thêm một lần và chỉ được nâng mức. Nếu cả hai mô hình lỗi, luật từ khóa vẫn hoạt động. Điều phối viên xác minh, chốt ưu tiên và giao đội.
- **Minh họa.** Mở SOS Đà Nẵng `NHAPDN0001`. Chỉ vào gợi ý **P2** và căn cứ “Có người mắc kẹt «không thể ra ngoài»”. Hỏi thêm người trong nhà còn trả lời được không, có khói, nước dâng hay nguy cơ sập không. Khi hồ sơ thay đổi và kết quả cũ hết hiệu lực, chọn **Yêu cầu AI đánh giá**. Nếu lần trước lỗi, chọn **Gửi lại cho AI đánh giá**.
- **Dữ liệu gửi ra ngoài:** loại sự cố, mô tả đã được che (tên, địa chỉ, số điện thoại, tọa độ, URL…), số người, cờ nguy hiểm. **Không gửi** số liên lạc, tọa độ chính xác, ảnh. Thời tiết lấy từ Open-Meteo theo ô lưới thô.
- **Chạy nền:** SOS mới vào hàng đợi AI, worker xử lý dần, nên gửi SOS không phải chờ AI (gửi khoảng 1,3 giây, AI xong sau khoảng 8 giây).
- **Dự phòng:** có nhiều khóa Gemini (`GEMINI_API_KEYS`), lỗi hoặc hết hạn mức thì chuyển khóa, rồi chuyển model phụ (`GEMINI_BACKUP_MODEL`). Cuối cùng là Ollama chạy tại chỗ (`qwen3.5:0.8b-q8_0`, bật bằng `C48_AI_FALLBACK=on`). Kết quả của Ollama qua cùng bước kiểm tra và được gắn nhãn là kết quả dự phòng. Có trần số lần gọi mỗi ngày (`GEMINI_DAILY_CALL_LIMIT`, mặc định 2000).
- **Dữ liệu thay đổi:** khi thông tin SOS thay đổi, gợi ý cũ chuyển `STALE` và bị ẩn.
- **Code:** `response/src/ai/ai-advisory.service.ts`, `tiered-v2.ts`, `safety-scope.ts`, `spelling.ts`, `ai-risk.ts`, `packages/technical/src/ai/gemini-json-client.ts`, `ollama-json-client.ts`.

## 8.7 Các nhà cung cấp bên ngoài

| Dịch vụ | Dùng để | Ai gọi | File |
|---|---|---|---|
| OSRM (`router.project-osrm.org`) | Ma trận thời gian / quãng đường và đường đi | Response (server) | `response/src/missions/road-router.ts` |
| Google Gemini | Trích dữ kiện SOS, chọn mặt hàng | Response, Logistics (server) | `response/src/ai/ai-advisory.service.ts`, `packages/technical/src/ai/gemini-json-client.ts` |
| Ollama (container nội bộ) | AI dự phòng | Response (server) | `packages/technical/src/ai/ollama-json-client.ts` |
| Open-Meteo | Dự báo thời tiết cho AI và lớp bản đồ | Response và Web | `response/src/weather/weather.service.ts`, `frontend/web/src/maps/WeatherLayers.tsx` |
| GDACS | Cảnh báo thiên tai toàn cầu | Response và Web | `weather.service.ts`, `WeatherLayers.tsx` |
| RainViewer, NASA GIBS | Lớp radar mưa và ảnh vệ tinh trên bản đồ | Web, Mobile | `WeatherLayers.tsx`, `HeatmapPanel.tsx` |
| OpenFreeMap / OpenStreetMap | Nền bản đồ | Web | `frontend/web/src/maps/*.tsx` |
| ArcGIS geocode, Photon, Nominatim | Gõ địa chỉ ra tọa độ và ngược lại | Web, Mobile (trực tiếp từ trình duyệt hoặc app) | `frontend/web/src/maps/LocationPicker.tsx`, `useApproximateAddress.ts`, `mobile/src/utils/locationGeocoding.ts` |
| SMTP | Email OTP, đặt lại mật khẩu | Identity | biến `IDENTITY_EMAIL_SMTP_*` |
| Google Sign-In | Đăng nhập Google (trên domain demo đang lỗi origin) | Web | `frontend/web/src/auth/GoogleLink.tsx` |
| AWS S3 (prod) / MinIO (local) | Ảnh bằng chứng; link ký sẵn sống 60 giây; ảnh lớn hơn 2048 px được thu nhỏ bằng `sharp` | Response, Logistics | `response/src/evidence`, `logistics/src/evidence` |

Nếu bị hỏi "nhà cung cấp chết thì sao?":
- OSRM lỗi → không tính được tuyến, nhưng vẫn giao từng SOS được.
- Gemini lỗi → chuyển sang Ollama hoặc gợi ý theo luật; nhận SOS không bị chặn.
- Thời tiết lỗi → AI coi thời tiết là "chưa rõ".
- Geocode lỗi → người dân vẫn ghim vị trí trên bản đồ hoặc dùng GPS.

## 8.8 Đúng dữ liệu khi nhiều người thao tác cùng lúc

- **Idempotency-Key:** mọi lệnh ghi gửi kèm một khóa ngẫu nhiên. Bấm hai lần hay mạng gửi lại thì server trả lại kết quả cũ (header `Idempotent-Replay`), không tạo bản ghi thứ hai.
- **Khóa lạc quan (`expected_version`):** lệnh ghi phải gửi số phiên bản của bản ghi mà người dùng đang xem. Nếu người khác vừa sửa, server trả `409 VERSION_CONFLICT` và Web tải lại dữ liệu.
- **Bảng chỉ được thêm:** `request_event`, `mission_event`, `stock_movement`, `audit_log` có trigger chặn UPDATE, DELETE và TRUNCATE. Lịch sử không thể bị xóa, kể cả dữ liệu thử nghiệm; muốn sạch thì phải `--reset`.
- **Tách trách nhiệm:** người đếm hàng quyên góp phải khác người duyệt. Người yêu cầu điều chỉnh kho phải khác người duyệt (`assertIndependentAdjustmentReviewer`). Người xác nhận hàng trả về phải khác người yêu cầu trả. Người đếm lại khiếu nại phải khác người cho phép đếm lại.
- **Mã theo dõi SOS:** sinh bằng CSPRNG, bộ ký tự không có I, L, O, U để khỏi đọc nhầm.
- **Chống spam SOS:** gửi quá 30 lần mỗi phút trên một IP, hoặc quá 5 lần mỗi phút trên một số điện thoại, thì SOS **vẫn được lưu** nhưng vào luồng xem xét riêng (`RATE_LIMITED_REVIEW`). Chỉ khi vượt trần cứng của nginx mới bị từ chối `429`. Lý do: trong thiên tai, lượng SOS tăng đột biến là thật, không được chặn.
- **Tự gắn chiến dịch:** SOS mới được PostGIS đối chiếu với vùng các chiến dịch đang hoạt động. Khớp một chiến dịch thì tự gắn; khớp nhiều thì chuyển "Phân vùng SOS" cho điều phối viên chính.

## 8.9 Phân quyền

- Quyền = role cộng scope: `SYSTEM` (toàn hệ thống) hoặc `CAMPAIGN` (một chiến dịch). Điều phối viên phụ là `COORDINATOR` với scope `CAMPAIGN`, tự chọn tối đa 3 chiến dịch, phiên hết hạn sau 60 phút không hoạt động. Chi tiết ở mục 7 và `docs/backend/05-permissions.md`.
- "Đội trưởng" không phải role mà là quan hệ trong bảng `team_member` (`member_role = 'LEADER'`) ở Response.
- Mã lỗi để máy đọc là tiếng Anh (`TEAM_NOT_ELIGIBLE`…); thông báo hiển thị cho người dùng là tiếng Việt. Web và Mobile xử lý theo mã, không theo câu chữ (`docs/backend/07-error-catalog.md`).

## 8.10 Câu hỏi hay gặp, trả lời ngắn

| Câu hỏi | Trả lời |
|---|---|
| Vì sao chọn NestJS, không chọn Spring Boot hay Django? | Bảng so sánh định tính trong `docs/c48-technology-and-delivery-plan.md` (Spring Boot, Django/DRF, FastAPI, Flask): cùng họ TypeScript với Web và Mobile, có sẵn module, guard, validation và OpenAPI, TypeORM hỗ trợ cột geometry/geography của PostGIS. Đây không phải benchmark hiệu năng, cũng không khẳng định NestJS nhanh hơn. |
| Vì sao tách 3 database? | Mỗi service sở hữu dữ liệu của mình (cứu hộ ≠ kho ≠ tài khoản). Lỗi hay tải ở kho không kéo theo SOS. Phân quyền database theo từng service. |
| Thuật toán tuyến có phải TSP không? | Là một biến thể nhỏ của TSP có ràng buộc thứ tự (kho trước SOS cần hàng, SOS khẩn trước). Vì tối đa 6 điểm nên vét cạn có cắt nhánh là đủ và cho nghiệm chính xác. |
| Vì sao giới hạn 5 SOS mỗi tuyến? | Giữ số thứ tự ≤ 720 để tính tức thì. Các SOS cuối tuyến không phải chờ quá lâu. |
| Vì sao chỉ 1 P1 mỗi tuyến? | Hai ca nguy hiểm tính mạng không được xếp nối đuôi nhau trên cùng một đội; ca thứ hai phải giao đội khác. |
| AI sai thì sao? | AI chỉ gợi ý; mức ưu tiên chính thức do người chọn và có lịch sử. Gợi ý cũ tự `STALE` khi dữ liệu SOS đổi. |
| Hai điều phối viên cùng giao đội cho một SOS? | Giữ hồ sơ 15 phút, `expected_version` và khóa dòng trong transaction: chỉ một người thắng, người kia nhận 409. |
| Đội đang bận có bị giao thêm không? | Không. SQL lọc loại mọi đội có nhiệm vụ `OFFERED`…`ON_SCENE`. |
| Vị trí đội lấy từ đâu? | Đội dùng app: đội trưởng ghim hoặc gửi GPS. Đội ngoài: điều phối viên báo hộ. Quá 30 phút thì đội không được liệt kê. Khi demo, `C48_DEMO_KEEP_TEAM_POSITIONS=on` giữ vị trí luôn mới. |
| Kho bị trừ âm được không? | Không. Ràng buộc CHECK trong database và trigger là lớp chặn cuối, kể cả khi code có lỗi. |
| Sao biết hàng đã tới tay người dân? | Đội trưởng xác nhận giao tại điểm `ON_SCENE`. Hàng chưa giao phải trả kho, và người khác xác nhận. SOS chỉ tự đóng khi Logistics trả lời đã đủ. |
| Làm sao giám sát hệ thống? | Prometheus, Alertmanager, Grafana (profile `observability`); `/metrics` chỉ dùng nội bộ. Có cảnh báo `SosIntakeSurge`. Xem `docs/c48-deployment-architecture.md`. |
| Triển khai ở đâu? | Một EC2 trên AWS chạy Docker Compose; ảnh lưu S3 riêng tư qua IAM role của máy (không để khóa trên máy); backup lên S3. Xem `docs/c48-deployment-runbook.md`. |

## 8.11 Giới hạn nên tự nói trước

- Trọng số (8/4/2/1, ×3 cho cứu hộ, phạt 900 giây) và định mức hàng là **tham số demo**, chưa được chuyên gia cứu hộ hay y tế kiểm chứng.
- Chưa có dữ liệu đường ngập. OSRM tính như đường bình thường, nên đoạn cuối tới SOS giả định đi bộ hoặc đi xuồng (tối đa 1,5 km).
- Không tối ưu toàn cục: mỗi lần chỉ tối ưu một đội và một nhóm SOS do người chọn, không phân bổ lại các đội khác. Tuyến không tự giữ đội thứ hai.
- Thời gian ước tính chỉ là thời gian lái xe, chưa tính thời gian cứu hay xếp hàng ở kho.
- OSRM công cộng có giới hạn tốc độ gọi và không cam kết luôn hoạt động; khi triển khai thật nên tự host OSRM với dữ liệu OSM Việt Nam.
