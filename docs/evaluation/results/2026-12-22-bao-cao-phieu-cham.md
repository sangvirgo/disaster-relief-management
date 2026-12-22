# Báo cáo đánh giá gợi ý mức ưu tiên SOS theo ba phiếu chấm (22/12/2026)

## 1. Kết luận chính

- Trên 80 ca kiểm tra, **chưa phương pháp nào đạt** đồng thời hai ngưỡng ghi trong quy trình: kappa ≥ 0,60 và bỏ sót P1 ≤ 10%.
- M1 (bảng từ khoá theo tầng) tốt nhất trong ba phương pháp chính: kappa 0,82, nhưng vẫn bỏ sót 7/20 ca P1 (35%).
- M0 và M0-FT (cách cộng điểm cũ) bỏ sót cả 20/20 ca P1.
- Thay nhãn AI ngày 21/12 bằng nhãn từ ba phiếu **không làm đổi kết luận nào**. Tập ca P1 của hai bộ nhãn giống hệt nhau.

## 2. Nguồn nhãn

Ba thành viên trong nhóm chấm nhãn, mỗi người một phiếu trong `docs/evaluation/phieu-cham/`: phiếu 1 (Sang), phiếu 2 (Sơn), phiếu 3 (Trí). Cả ba phiếu đủ 120/120 ca, mức chấm hợp lệ và nội dung tình huống không bị sửa. Nhãn đã xuất ra `docs/evaluation/labels/human-1.csv` đến `human-3.csv`.

Người chấm là thành viên nhóm, không phải chuyên gia cấp cứu hoặc cứu hộ.

## 3. Cách đánh giá

- Bộ dữ liệu có 120 tình huống tự soạn, chia 40 ca phát triển và 80 ca kiểm tra. Tiêu chí P1–P4 ở `../priority-protocol.md`.
- Nhãn tham chiếu là mức được ít nhất hai phiếu chọn. Cả 120 ca đều có đa số.
- Các phương pháp:
  - **M0**: luật cộng điểm cũ.
  - **M0-FT**: gợi ý xử lý nhanh cũ khi không có AI, có mức sàn P2 khi người báo đánh dấu nguy hiểm.
  - **M1**: bảng quyết định theo tầng `tiered-keyword-v1`, bản đã khoá trước khi chấm tập kiểm tra.
  - **M2**: bảng `tiered-v2` chỉ dùng dữ kiện trích bằng từ khoá. Phần này mang tính thăm dò, không nằm trong lần đánh giá chính.

### Định nghĩa từng thông số

P1 là khẩn nhất, P4 là nhẹ nhất. "Tham chiếu" là nhãn đa số của ba phiếu.

| Thông số | Cách tính | Mẫu số | Ca không trả lời |
|---|---|---|---|
| Độ phủ | Số ca có gợi ý P1–P4 / tổng số ca | 80 | Không được tính là có gợi ý |
| Bỏ sót P1 | Số ca tham chiếu P1 mà phương pháp không cho P1 / số ca tham chiếu P1 | 20 | **Tính là bỏ sót** |
| Khớp đúng mức | Số ca gợi ý trùng tham chiếu / tổng số ca | 80 | **Tính là sai** |
| Xếp cao hơn | Số ca gợi ý khẩn hơn tham chiếu / tổng số ca | 80 | Không tính là xếp cao hơn |
| Kappa có trọng số | 1 − (bất đồng quan sát / bất đồng dự kiến do ngẫu nhiên), trọng số bằng bình phương số mức lệch | Số ca có trả lời | **Bị loại khỏi phép tính** |

Kappa loại các ca không trả lời, nên kappa cao không đồng nghĩa với an toàn. Phải đọc cùng độ phủ và bỏ sót P1.

**Ngưỡng.** Kappa ≥ 0,60 và bỏ sót P1 ≤ 10%, phải đạt cả hai trên tập kiểm tra. Đây là ngưỡng nhóm tự đặt cho thử nghiệm, không phải tiêu chuẩn của ngành cứu hộ. Độ phủ không có ngưỡng.

**Khoảng tin cậy (KTC) 95%.** Lấy mẫu lại có hoàn lại 2.000 lần theo nhóm tình huống, để các cách diễn đạt của cùng một ca luôn đi cùng nhau, rồi lấy phân vị 2,5% và 97,5%. Khoảng này phản ánh sai số do cỡ mẫu, không phản ánh sai lệch do cách soạn tình huống hay cách chấm.

### Tính tay kappa của M1

M1 trả lời 58/80 ca kiểm tra. Từ bảng đối chiếu ở mục 5:

- Tham chiếu của 58 ca: P1 = 17, P2 = 20, P3 = 14, P4 = 7.
- M1 gợi ý: P1 = 19, P2 = 15, P3 = 17, P4 = 7.
- Bất đồng quan sát = tổng (số ca × bình phương số mức lệch) = 2×1 + 2×4 + 5×1 + 2×1 + 1×4 = **21**.
- Bất đồng dự kiến = tổng (tham chiếu × gợi ý × bình phương số mức lệch) / 58 = 6.870 / 58 = **118,45**.
- κ = 1 − 21 / 118,45 = **0,823**.

Công thức gốc chia mỗi trọng số cho (4 − 1)² = 9. Hệ số này có ở cả tử và mẫu nên triệt tiêu.

## 4. Mức đồng thuận giữa ba phiếu

| Tập | Số ca | Kappa trung bình theo cặp | Fleiss kappa | Cả ba phiếu giống nhau |
|---|---:|---:|---:|---:|
| Phát triển | 40 | 0,982 | 0,932 | 37 (92,5%) |
| Kiểm tra | 80 | 0,967 | 0,899 | 71 (88,8%) |
| Tất cả | 120 | 0,973 | 0,911 | 108 (90,0%) |

Kappa trung bình theo cặp có trọng số bình phương; Fleiss kappa không có trọng số.

| Cặp phiếu | Khớp đúng mức | Kappa có trọng số |
|---|---:|---:|
| 1 và 2 | 112/120 (93,3%) | 0,973 |
| 1 và 3 | 116/120 (96,7%) | 0,987 |
| 2 và 3 | 108/120 (90,0%) | 0,960 |

Cả 12 ca bất đồng chỉ lệch một mức:

| Ca | Tập | Phiếu 1 | Phiếu 2 | Phiếu 3 | Tham chiếu |
|---|---|---|---|---|---|
| C-022 | Kiểm tra | P2 | P1 | P2 | P2 |
| C-030 | Kiểm tra | P2 | P1 | P2 | P2 |
| C-033 | Kiểm tra | P2 | P1 | P2 | P2 |
| C-036 | Phát triển | P2 | P2 | P3 | P2 |
| C-043 | Kiểm tra | P2 | P2 | P3 | P2 |
| C-046 | Kiểm tra | P3 | P2 | P3 | P3 |
| C-047 | Phát triển | P3 | P2 | P3 | P3 |
| C-054 | Kiểm tra | P4 | P3 | P4 | P4 |
| C-080 | Kiểm tra | P2 | P1 | P2 | P2 |
| C-082 | Kiểm tra | P3 | P3 | P4 | P3 |
| C-095 | Kiểm tra | P2 | P2 | P3 | P2 |
| C-118 | Phát triển | P4 | P3 | P4 | P4 |

Phiếu 2 chấm khẩn hơn ở 8 ca, phiếu 3 chấm nhẹ hơn ở 4 ca.

## 5. Kết quả trên tập kiểm tra (80 ca, 20 ca P1)

| Phương pháp | Kappa [KTC 95%] | Bỏ sót P1 [KTC 95%] | Độ phủ | Khớp đúng mức | Chấm khẩn hơn tham chiếu | Đạt cả hai ngưỡng |
|---|---:|---:|---:|---:|---:|---|
| M0 | 0,239 [−0,02; 0,66] | 20/20 = 100% | 30,0% | 20,0% | 3,8% | Không |
| M0-FT | 0,521 [0,43; 0,59] | 20/20 = 100% | 87,5% | 31,3% | 15,0% | Không |
| **M1** | **0,823** [0,64; 0,93] | **7/20 = 35%** [15%; 60%] | 72,5% | 57,5% | 7,5% | Không (trượt P1) |

Số ca tương ứng:

| Phương pháp | Có trả lời | Đúng mức | Xếp cao hơn | Xếp thấp hơn | Không trả lời | Tổng |
|---|---:|---:|---:|---:|---:|---:|
| M0 | 24 | 16 | 3 | 5 | 56 | 80 |
| M0-FT | 70 | 25 | 12 | 33 | 10 | 80 |
| M1 | 58 | 46 | 6 | 6 | 22 | 80 |

- Tính riêng ca có trả lời, M1 đúng 46/58 (79,3%). Tính cả 80 ca là 57,5%.
- 7 ca P1 mà M1 bỏ sót gồm 2 ca xếp P2, 2 ca xếp P3 và 3 ca không trả lời. Cận dưới của KTC là 14,8%, vẫn cao hơn ngưỡng 10%.
- KTC kappa của M0 chứa 0, nên chưa đủ căn cứ để nói M0 tốt hơn ngẫu nhiên.
- M0 và M0-FT sót 20/20 ca nên cách lấy mẫu lại luôn cho 100%. Điều này không có nghĩa là không có sai số: theo khoảng Clopper–Pearson, nếu coi 20 ca là độc lập, cận dưới là 83,2%.

M1 trên tập kiểm tra (hàng là tham chiếu, cột là gợi ý của M1):

| | P1 | P2 | P3 | P4 | Không trả lời |
|---|---:|---:|---:|---:|---:|
| **P1** | 13 | 2 | 2 | 0 | 3 |
| **P2** | 5 | 13 | 2 | 0 | 3 |
| **P3** | 1 | 0 | 13 | 0 | 8 |
| **P4** | 0 | 0 | 0 | 7 | 8 |

- **M1 so với M0**: 34 ca chỉ M1 đúng, 4 ca chỉ M0 đúng (McNemar, p ≈ 6·10⁻⁷).
- **M1 so với M0-FT**: 29 ca chỉ M1 đúng, 8 ca chỉ M0-FT đúng (p ≈ 0,0008).
- **Nhận ra P1**: M1 đúng 13 ca mà cả M0 và M0-FT đều bỏ sót (p ≈ 0,0002).
- **Tập phát triển**: M1 khớp 92,5% và không bỏ sót P1. Trên tập kiểm tra chỉ còn 57,5%, cho thấy luật từ khoá chưa bao quát được cách diễn đạt mới.

### Kết quả thăm dò của M2

| Tập | Có trả lời | Khớp đúng mức | Kappa trên ca có trả lời | Bỏ sót P1 |
|---|---:|---:|---:|---:|
| Phát triển | 34/40 | 23/40 (57,5%) | 0,886 | 5/10 (50%) |
| Kiểm tra | 45/80 | 37/80 (46,3%) | 0,915 | 10/20 (50%) |

Kappa của M2 cao nhưng chỉ tính trên 45/80 ca. M2 cũng vượt xa ngưỡng bỏ sót 10%.

## 6. So với nhãn AI ngày 21/12

Hai bộ nhãn tham chiếu giống nhau ở 114/120 ca (95%). Sáu ca khác:

| Ca | Tập | Nhãn AI | Nhãn từ ba phiếu |
|---|---|---|---|
| C-043 | Kiểm tra | P3 | P2 |
| C-050 | Phát triển | P4 | P3 |
| C-077 | Kiểm tra | P3 | P2 |
| C-095 | Kiểm tra | P3 | P2 |
| C-118 | Phát triển | P3 | P4 |
| C-119 | Phát triển | Không đủ thông tin | P4 |

| Trên tập kiểm tra | Kappa theo nhãn AI | Kappa theo ba phiếu | Bỏ sót P1 (cả hai bộ nhãn) |
|---|---:|---:|---:|
| M0 | 0,215 | 0,239 | 20/20 |
| M0-FT | 0,528 | 0,521 | 20/20 |
| M1 | 0,800 | 0,823 | 7/20 |

## 7. Giới hạn

- Người chấm là thành viên nhóm phát triển, không phải chuyên gia. Cần chuyên gia gán nhãn trước khi dùng thật.
- Tình huống do nhóm tự soạn. Tập kiểm tra chỉ có 20 ca P1, nên một ca làm tỉ lệ bỏ sót đổi 5 điểm phần trăm.
- Tập kiểm tra đã được dùng ngày 21/12. Lần này chấm lại cùng phương pháp bằng nhãn khác, không phải một lần kiểm tra trên dữ liệu mới.
- Nhóm ghi ngưỡng và cách tính trong `../priority-protocol.md`. Tệp này và kết quả lượt 21/12 nằm trong cùng một commit (`50923dc`), nên lịch sử git không tự chứng minh ngưỡng có trước kết quả.
- M1 được viết theo cùng bộ tiêu chí mà người chấm dùng, điều này có lợi cho M1 khi so với M0.
- Gemini kết hợp bảng `tiered-v2`, tức luồng AI chính của ứng dụng, **chưa được đo** vì script đánh giá chỉ chạy các phương pháp không gọi AI. Không suy ra độ chính xác của ứng dụng từ báo cáo này.

## 8. Việc tiếp theo

1. Đo Gemini kết hợp `tiered-v2` với cùng tiêu chí và ngưỡng, tốt nhất trên bộ ca mới.
2. Mời chuyên gia cấp cứu hoặc cứu hộ gán nhãn để đối chiếu.

## Phụ lục: cách tính

Từ `backend`, chạy `npx tsx apps/response/scripts/eval-priority.ts --split all --human`, thêm `--m2` để xem M2. Kết quả máy đọc nằm ở `2026-12-22-results.json`. Script chỉ chấm khi `triage-policy.ts` đúng bản M1 đã khoá ở commit `50923dc` (sha256 `e4ff1a47…4f9a`); các bản sau chỉ đổi phần trích dẫn nguồn, không đổi luật. Grafana hàng ⑥ hiển thị cùng số liệu qua `docs/backend/seed/seed-priority-evaluation-response.sql`.
