# Đề xuất chấm điểm ưu tiên cứu trợ độc lập với cứu hộ

**Trạng thái** · Đề xuất cho bản demo Reliva, chưa triển khai. Các trọng số và tình huống bên dưới dùng để kiểm thử, chưa được thẩm định cho vận hành thực tế.

**Quyết định chính** · Giữ nguyên giao diện người dân và điều phối viên. Mỗi nhánh SOS có một lượt đánh giá riêng. AI đọc hoàn cảnh và nhu cầu hàng hóa, backend kiểm tra bằng chứng rồi tính điểm. Điều phối viên quyết định mức ưu tiên chính thức.

## 1. Nếu người dân chỉ nhập “mì tôm, nước uống” thì sao?

Hệ thống đọc cả danh sách vật phẩm lẫn mô tả tình huống. “Mì tôm” cho biết người dân cần thực phẩm. “Nước uống” cho biết họ cần nước. Hai tên hàng chưa cho biết hàng đã hết hay đường tiếp tế bị chặn.

Ba ví dụ sau cùng yêu cầu mì tôm và nước uống cho 4 người trưởng thành.

| Mô tả tình huống | Căn cứ cho mặt hàng cấp bách nhất | Kết quả trên giao diện |
|---|---|---|
| Nhà bị ngập. | Nước uống 30 điểm. Chưa rõ lượng còn lại và khả năng tiếp tế. | Chưa đủ dữ kiện chọn P |
| Cả nhà đã hết đồ ăn và nước uống, vẫn nhận hàng bình thường. | Nước uống 30 + đã hết 30 + tiếp tế bình thường 0 = 60 | Gợi ý P2 |
| Cả nhà đã hết đồ ăn và nước uống, bị cô lập hoàn toàn. | Nước uống 30 + đã hết 30 + cô lập 20 = 80 | Gợi ý P1 |

Từ khóa “sập nhà”, “mắc kẹt”, “ngạt khói” và mức P của cứu hộ không cộng điểm cứu trợ. Chỉ tính tác động đến nguồn hàng khi có thông tin cụ thể, chẳng hạn “cầu sập nên không thể nhận hàng”.

## 2. Cần gọi AI bao nhiêu lần?

| Tình huống | Lượt cứu hộ | Lượt cứu trợ | Tổng lượt dự kiến |
|---|---:|---:|---:|
| Chỉ cứu hộ | 1 | 0 | 1 |
| Chỉ cứu trợ, kể cả nhiều mặt hàng | 0 | 1 | 1 |
| Cả hai nhu cầu | 1 | 1 | 2 |
| Chỉ sửa danh sách hàng cứu trợ | 0 | 1 | 1 |
| Chỉ đổi mức P chính thức, dữ kiện giữ nguyên | 0 | 0 | 0 |

Đây là số lượt đánh giá khi AI được bật và lần gọi đầu thành công. Thử lại hoặc chuyển từ Gemini sang Ollama có thể phát sinh thêm yêu cầu tới mô hình. Không cần gọi AI lần nữa để cộng điểm hay viết giải thích.

Khi có cả hai nhu cầu, backend tách SOS trước rồi đưa từng nhánh vào hàng đợi. Hai lượt có thể chạy độc lập. Nếu cứu trợ lỗi, giữ kết quả cứu hộ hợp lệ. Khi bổ sung thông tin, chỉ đánh giá lại nhánh có dữ kiện đầu vào thay đổi. Nếu dữ kiện chung thay đổi ở cả hai nhánh thì đánh giá lại cả hai.

Một lượt chung có thể tiết kiệm phần mô tả bị lặp. Đề xuất giữ hai lượt vì mỗi SOS đã có mã, phiên bản dữ liệu, lịch sử và cơ chế thử lại riêng. Chưa có số đo so sánh chi phí hay độ trễ giữa hai phương án.

## 3. AI cứu trợ cần dữ liệu gì?

| Trường | Nguồn và cách sử dụng |
|---|---|
| `description` | Mô tả hiện hành của nhánh cứu trợ, ban đầu được sao chép từ báo cáo gốc. Tìm bằng chứng về thiếu hụt, thời gian và đường tiếp tế. |
| `relief_items_text` | Nội dung hàng hóa người dân nhập. Đây là trường đã lưu nhưng cần bổ sung vào đầu vào AI cứu trợ. Nếu trống, tìm nhu cầu được nêu rõ trong mô tả. |
| `incident_category_code` | Bối cảnh sự cố. Loại thiên tai tự nó không tạo điểm. |
| `people_affected`, `children_count`, `elderly_count` | Số liệu đã khai báo trên SOS. Backend dùng bản ghi hiện hành để tính điểm, giữ nguyên giá trị chưa biết. |
| `needs_rescue`, `needs_relief_supplies` | Chọn đúng bộ quy tắc và prompt sau khi tách nhánh. |

Lọc thông tin nhận dạng khỏi cả hai trường văn bản trước khi gửi. Không gửi số điện thoại, mã theo dõi, tọa độ chính xác, mức P hay kết quả AI cứu hộ. Không sử dụng cờ nguy hiểm của cứu hộ để nâng mức cứu trợ.

### Ví dụ đầu vào mô phỏng

```json
{
  "needs_rescue": false,
  "needs_relief_supplies": true,
  "incident_category_code": "FLOOD",
  "description": "Đã hết mì tôm. Nước uống còn đủ 2 ngày. Đường tiếp tế bình thường.",
  "relief_items_text": "Mì tôm, nước uống",
  "people_affected": 5,
  "children_count": 2,
  "elderly_count": 0
}
```

### Ví dụ kết quả trích xuất nội bộ đề xuất

```json
{
  "items": [
    {
      "name": "Mì tôm",
      "category": "FOOD",
      "shortage": "DEPLETED",
      "evidence": "Đã hết mì tôm."
    },
    {
      "name": "nước uống",
      "category": "DRINKING_WATER",
      "shortage": "LOW",
      "evidence": "Nước uống còn đủ 2 ngày."
    }
  ],
  "supply_access": "NORMAL",
  "access_evidence": "Đường tiếp tế bình thường."
}
```

AI phải phân biệt phủ định, thời điểm và mặt hàng. “Chưa hết nước” khác “đã hết nước”. “Hôm qua đã hết, hôm nay vừa được tiếp tế” cần dùng tình trạng hiện tại. Thiếu căn cứ thì trả `UNKNOWN` và bằng chứng rỗng. Không suy đoán lượng hàng còn lại từ số lượng xin cấp.

## 4. Thang điểm cứu trợ

Với mỗi mặt hàng i, tính **Sᵢ = min(100, Aᵢ + Bᵢ + C + D + E)**. Nếu khả năng tiếp tế chỉ áp dụng cho một mặt hàng thì chỉ cộng C cho mặt hàng đó. Điểm SOS bằng điểm cao nhất trong các mặt hàng, không cộng dồn số loại hàng.

| Yếu tố | Căn cứ | Điểm |
|---|---|---:|
| A · Nhóm hàng | Nước uống, thuốc thiết yếu | 30 |
| | Thực phẩm, sữa | 25 |
| | Chăn, đồ giữ ấm, vật dụng trú ẩn | 15 |
| | Vệ sinh cá nhân | 10 |
| | Vật dụng sinh hoạt thông thường | 5 |
| B · Thiếu hụt | Đã hết | 30 |
| | Sắp hết trong vòng 24 giờ | 20 |
| | Đang thiếu nhưng còn dùng được, chẳng hạn còn 2 ngày | 10 |
| | Xác nhận còn đủ và xin dự phòng | 0 |
| C · Tiếp tế | Bị cô lập hoàn toàn, không thể nhận hàng | 20 |
| | Tuyến tiếp tế bị gián đoạn nhưng chưa xác nhận cô lập hoàn toàn | 15 |
| | Khó tiếp tế nhưng vẫn nhận được hàng | 8 |
| | Tiếp tế bình thường | 0 |
| D · Người dễ bị tổn thương | Có trẻ em +5, có người cao tuổi +5 | 0–10 |
| E · Quy mô | 1–4 / 5–9 / 10–19 / từ 20 người | 0 / 3 / 6 / 10 |

Mỗi yếu tố A, B, C, E chỉ lấy một mức. D cộng một lần cho mỗi nhóm. Trường chưa biết đóng góp 0 **tạm thời** và phải giữ dấu hiệu thiếu dữ liệu. Không coi chưa rõ là đã đủ hàng hoặc đường thông suốt.

| Điểm | Mức gợi ý |
|---:|---|
| 76–100 | P1 |
| 45–75 | P2 |
| 20–44 | P3 |
| 0–19 | P4 |

**Ngoại lệ dự phòng.** Chỉ đề xuất P4 khi toàn bộ nhu cầu được xác nhận là dự phòng, hàng hiện có vẫn đủ và không có thông tin mâu thuẫn. Nếu chỉ nước uống là dự phòng còn gạo đã hết, đánh giá gạo độc lập. Không lấy mức thiếu hụt của gạo ghép với điểm nhóm nước uống.

**Vật phẩm mới trong kho.** AI phân loại theo công dụng của hàng người dân yêu cầu. Ví dụ nước đóng chai của nhiều nhãn hiệu cùng thuộc nhóm nước uống. Thêm mã hàng mới trong kho không làm đổi thang điểm. Mặt hàng lạ chưa xác định được công dụng cần xác minh, không tự xếp vào nhóm 5 điểm. Tồn kho và khoảng cách đến kho dùng cho khâu cung ứng, không quyết định mức thiếu hụt.

## 5. Kết hợp quy tắc backend và AI

1. Backend lấy dữ kiện hiện hành và nhận diện các dấu hiệu rõ ràng bằng quy tắc cứu trợ. Giữ nguyên bộ quy tắc cứu hộ cho nhánh cứu hộ.
2. AI trích xuất từng mặt hàng, tình trạng và bằng chứng. Backend kiểm tra cấu trúc, giá trị hợp lệ, trích dẫn trong văn bản đã lọc và phạm vi áp dụng của từng bằng chứng. Không sử dụng điểm hoặc mức P do mô hình tự đặt.
3. Hợp nhất theo từng dữ kiện. Quy tắc và AI cùng nhận ra “hết nước” chỉ tính một lần. AI có thể bổ sung dữ kiện còn thiếu nếu có căn cứ. Nếu hai nguồn mâu thuẫn chưa giải quyết được, đánh dấu cần xác minh. Không chọn mức cao hơn để giải quyết mâu thuẫn.
4. Backend tính điểm từng mặt hàng rồi chọn mức cấp bách nhất. Nếu AI lỗi, dùng dữ kiện quy tắc đã xác định được và áp dụng cùng điều kiện về độ tin cậy. Ollama phải qua cùng bước kiểm tra với Gemini.
5. Trả kết quả qua các trường gợi ý hiện có. Danh sách, chi tiết và thao tác xác minh nhanh phải dùng cùng kết quả. Không đưa điểm cứu hộ hoặc gợi ý AI cũ vào phép tính. Không tự ghi mức chính thức hay điều đội.

**Điều kiện cho bản demo.** Nếu chưa xác định được nhóm hàng hoặc tình trạng thiếu hụt, có mâu thuẫn, hoặc dữ kiện chưa biết có thể làm đổi mức P, đặt `suggestion_confidence = LOW` và yêu cầu điều phối viên đánh giá thủ công. Để kiểm tra, tính lại với giá trị nhỏ nhất và lớn nhất hợp lệ của phần còn thiếu. Ví dụ 60 điểm khi chưa rõ tiếp tế có thể thành 80, nên chưa đủ căn cứ chọn P. Nếu đã có mặt hàng đủ bằng chứng đạt P1, một mặt hàng khác chưa rõ không làm mất gợi ý P1 đó.

**Tính lại khi dữ kiện đổi.** Đưa `relief_items_text` vào dữ liệu kiểm tra độ mới của kết quả. Khi triển khai, bỏ qua kết quả cứu trợ từ bộ chấm điểm chung cũ, không ghi đè mức P do điều phối viên đã xác nhận.

## 6. Giữ nguyên giao diện

| Vị trí | Hành vi giữ nguyên |
|---|---|
| Người dân trên Web và Mobile | Dùng ô mô tả và ô vật phẩm hiện có. Không thêm câu hỏi hay bước xác nhận. |
| Danh sách điều phối | Đủ căn cứ thì hiện “Gợi ý P…” như hiện tại. Độ tin cậy thấp thì hiện “Chưa đủ dữ kiện chọn P”. |
| Chi tiết SOS | Dùng vị trí gợi ý và giải thích hiện tại. Khi thiếu dữ kiện, hiện “Chưa đủ căn cứ gợi ý mức ưu tiên”. |
| Xác minh và điều phối | Giữ thao tác chọn mức P, xác minh và điều đội. Không thêm bảng điểm, hộp thoại hoặc nút mới. |

Ví dụ ở mục 3, mì tôm đạt 25 + 30 + 0 + 5 + 3 = **63 điểm**, nước uống đạt 30 + 10 + 0 + 5 + 3 = **48 điểm**. Gợi ý chung là **P2**. Phần giải thích có thể ghi “Gia đình 5 người có trẻ nhỏ, đã hết mì tôm. Nước uống còn đủ 2 ngày.”

Với “nhà bị ngập, cần mì tôm và nước uống”, 30 điểm tạm nằm trong khoảng P3. Giao diện vẫn hiện trạng thái thiếu dữ kiện. Không chọn sẵn P3 khi xác minh.

## 7. Bộ tình huống kiểm thử trước khi triển khai

Dữ liệu mô phỏng. Mặc định có 4 người trưởng thành, tiếp tế bình thường, trừ khi dòng kiểm thử ghi khác. Các kết quả sau là kỳ vọng, chưa phải số đo thực nghiệm.

| Mã | Dữ kiện | A + B + C + D + E | Kỳ vọng |
|---|---|---|---|
| R01 | Hết nước, cô lập hoàn toàn | 30 + 30 + 20 + 0 + 0 = 80 | P1 |
| R02 | Hết mì, 5 người có trẻ em | 25 + 30 + 0 + 5 + 3 = 63 | P2 |
| R03 | Nước còn 2 ngày | 30 + 10 + 0 + 0 + 0 = 40 | P3 |
| R04 | Chăn dự phòng | 15 + 0 + 0 + 0 + 0 = 15 | P4 |
| R05 | Nước đủ một tuần, chỉ xin dự phòng | 30 + 0 + 0 + 0 + 0 = 30 | P4 theo ngoại lệ |
| R06 | Nhà ngập, chỉ ghi mì và nước, chưa rõ tiếp tế | 30 điểm tạm | Chưa đủ dữ kiện |
| R07 | Hết gạo, nước còn 2 ngày | Gạo 55, nước 40 | P2, lấy 55 |
| R08 | Như R03, thêm “sập nhà, mắc kẹt” | 30 + 10 + 0 + 0 + 0 = 40 | Vẫn P3 |
| R09 | Hết nước, chưa rõ tiếp tế | 60–80 | Chưa đủ dữ kiện |
| R10 | Hết nước, tuyến tiếp tế gián đoạn | 30 + 30 + 15 + 0 + 0 = 75 | P2 |
| R11 | Hết mì, tuyến tiếp tế gián đoạn, 10 người | 25 + 30 + 15 + 0 + 6 = 76 | P1 |

Kiểm tra thêm các cặp biên 19/20, 44/45 và 75/76. Đổi riêng mức P cứu hộ phải giữ nguyên kết quả cứu trợ. Sửa riêng vật phẩm phải làm mới kết quả cứu trợ. Kiểm tra cả trường hợp Gemini lỗi, Ollama trả sai cấu trúc và dữ kiện phủ định. Đối chiếu nhãn trên danh sách, chi tiết và mức được đề xuất khi xác minh.

## 8. Điểm đối chiếu trong mã nguồn hiện tại

- [Tiếp nhận SOS](../backend/apps/response/src/requests/request-intake.service.ts) và [tách nhánh](../backend/apps/response/src/requests/request-branch.ts) tạo hai tác vụ khi có cả hai nhu cầu.
- [Đầu vào và độ mới của gợi ý](../backend/apps/response/src/ai/ai-advisory-input.ts) và [bộ điểm hiện hành](../backend/apps/response/src/ai/ai-risk.ts) là nơi cần bổ sung dữ liệu vật phẩm và tách quy tắc.
- [Xác minh nhanh](../backend/apps/response/src/operations/request-operations.fast-track.ts) hiện tổng hợp mức từ quy tắc và AI. Phương án cứu trợ ở mục 5 cần hợp nhất dữ kiện trước khi tính điểm.
- [Giao diện điều phối](../frontend/web/src/features/coordinator/Coordinator.tsx) đã có trạng thái thiếu dữ kiện. [Ghi nhận ưu tiên](../backend/apps/response/src/operations/request-operations.triage.service.ts) lưu quyết định theo từng SOS.
