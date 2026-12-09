# SOS demo của `citizen1` (seed `seed-citizen1-demo-response.sql`)

Mã SOS chính là ghi chú: **hai chữ sau `C48` cho biết SOS dùng làm gì**. Tất cả SOS đều của `citizen1` (đăng nhập `citizen1` sẽ thấy hết trong "Theo dõi SOS").
Dữ liệu chỉ có sau khi bạn chạy reset-demo (`bash backend/scripts/deploy/reset-demo-data --reset` trên máy chủ). Chạy reset **sáng ngày demo**, vì thời gian tiếp nhận của SOS tính từ lúc seed.

## Bảng mã

| Mã | Khu vực / chiến dịch | Trạng thái | Dùng để |
|---|---|---|---|
| `C48GA0001`–`0004` | Đà Nẵng · Tiếp tế vùng duyên hải Đà Nẵng | Đã xác định ưu tiên (0001 là P1 duy nhất, 0002 P2, 0003 P3, 0004 P2) | **Gộp tuyến** nhiều SOS (flow E). 0004 là SOS dự phòng thêm |
| `C48GB0001`–`0003` | Đà Nẵng, phía đông | Đã xác định ưu tiên (P2, P3, P3) | **Dự phòng gộp tuyến** nếu nhóm GA lỗi |
| `C48GH0001`–`0003` | Hà Nội · Chiến dịch cứu trợ khẩn cấp mùa mưa lũ | Đã xác định ưu tiên (P2, P3, P3) | Gộp tuyến cho **đội dùng app** (`vol_leader3`). Chưa chạy thử trọn vẹn |
| `C48TA0001`–`0003` | Đà Nẵng | Đã tiếp nhận | **Gộp SOS trùng** (flow D): 3 báo cáo của cùng một sự việc |
| `C48TB0001`–`0003` | Hà Nội | Đã tiếp nhận | **Dự phòng gộp SOS trùng** nếu nhóm TA lỗi |
| `C48ST0001` | Hà Nội | Đã tiếp nhận | Mẫu trạng thái "Đã tiếp nhận" |
| `C48ST0002` | Đà Nẵng | Đang xác minh | Mẫu "Đang xác minh" |
| `C48ST0003` | Đà Nẵng | Đã xác minh | Mẫu "Đã xác minh", chờ chọn ưu tiên |
| `C48ST0004` | Đà Nẵng | Đã xác định ưu tiên P2 | **Giao đội ngoài** nhanh (flow B) |
| `C48ST0005` | Đà Nẵng | Đã xác định ưu tiên P3, cần hàng | SOS cần hàng cứu trợ (không cần cứu hộ) |
| `C48ST0006` | Đà Nẵng | Đã xử lý xong | Mẫu "Hoàn thành" |
| `C48ST0007` | Đà Nẵng | Bị từ chối | Mẫu "Từ chối" |
| `C48ST0008` | Đà Nẵng | Trùng yêu cầu (gốc là `C48ST0006`) | Mẫu "Trùng" |
| `C48HN0001`, `0002` | Hà Nội | Đã xác định ưu tiên P2 | **Giao đội dùng app** (`vol_leader3`, flow C) nhanh |
| `C48HN0003` | Hà Nội | Đã tiếp nhận | Gửi → xác minh → giao đội **trong lúc demo** |

Không seed sẵn các trạng thái "Đã giao nhiệm vụ", "Đang thực hiện": chúng cần nhiệm vụ và đội, tạo trực tiếp khi demo chỉ mất vài thao tác.

## Cách dùng trong 12 phút (tài khoản `coord1`, vào Chiến dịch và điều phối → Xử lý SOS, tìm theo mã)

1. **Giao đội dùng app (C):** `C48HN0001` → "Xác nhận…" không cần (đã có ưu tiên) → tab Điều phối → "Chọn đội này" cho **Đội xuồng cứu hộ Bắc** → `vol_leader3` tiếp nhận → bắt đầu di chuyển → đã tới → xác nhận hoàn thành → `coord1` đóng SOS.
2. **Gộp SOS trùng (D):** mở `C48TA0002` → "Bắt đầu xác minh" → "Kiểm tra … yêu cầu có thể trùng" → "Đánh dấu trùng yêu cầu này" (chọn `C48TA0001`) → ghi căn cứ → xác nhận.
3. **Gộp tuyến (E):** mở `C48GA0002` → tab Điều phối → "Gộp thêm SOS gần đây" chọn `C48GA0001` và `C48GA0003` → chọn đội ngoài **Quân đội Đà Nẵng** → tính tuyến (khoảng 6 giây) → ghi tiến độ từng điểm.
4. **Giao đội ngoài nhanh (B):** `C48ST0004` → chọn **Dân quân Đà Nẵng** → ghi tiến độ → đóng.

## Phương án dự phòng (một ca lỗi thì chuyển ngay)

| Nếu lỗi ở | Chuyển sang |
|---|---|
| Gộp trùng `C48TA…` (không thấy nút, danh sách trống) | `C48TB0001`–`0003` (Hà Nội). Hoặc `C48SEED0011` (lọc "Đang xác minh", gốc `C48TR000310`) |
| Gộp tuyến `C48GA…` (không có đội, tính tuyến lỗi) | `C48GB0001`–`0003`. Đội ngoài khác: Xuồng / Cơ động / Dân quân Đà Nẵng. Hoặc gộp `C48GH…` bằng `vol_leader3` |
| Đội app không nhận được nhiệm vụ | F5 trang `vol_leader3` (danh sách tự làm mới khoảng 8 giây). Đổi sang `C48HN0002`, hoặc giao **đội ngoài** cho `C48ST0004` |
| Tính tuyến thất bại nhiều lần | Giao từng SOS riêng (bỏ "Gộp thêm SOS"). Thông báo "Chưa tính được tuyến nhiệm vụ" chỉ là cảnh báo, không chặn giao |
| AI đánh giá chậm hoặc không có | Các SOS seed không cần AI. Nút "Xác nhận P… và chọn đội" vẫn dùng gợi ý theo quy tắc |
| Cả luồng gửi SOS mới lỗi | Dùng `C48HN0003` (đã có sẵn) rồi tiếp từ bước xác minh |
| Đếm lại khiếu nại quyên góp lỗi | Chỉ demo tới "ghi sổ", hoặc đếm lại **cùng số** / "Đã giải quyết xong" |

## Lưu ý
- Mỗi mã chỉ dùng được một lần cho đến khi reset lại. Đừng dùng thử trước buổi demo; muốn chạy thử thì reset lại sau đó.
- Vị trí đội ngoài được giữ tươi tự động khi `C48_DEMO_KEEP_TEAM_POSITIONS=on` (mặc định trong Compose). Nếu báo thiếu vị trí, bấm cập nhật vị trí đội trong "Đội cứu hộ".
- Các SOS gộp phải cùng loại sự cố (lũ), cách nhau tối đa 2 km, và mỗi nhiệm vụ chỉ một SOS P1 (nhóm GA có 0001 là P1, đừng gộp thêm P1 khác).
