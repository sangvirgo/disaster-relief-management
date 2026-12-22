# Báo cáo đánh giá gợi ý mức ưu tiên SOS theo ba phiếu chấm (22/12/2026)

## 1. Kết luận chính

- Trên 80 ca kiểm tra, **chưa phương pháp nào đạt** đồng thời hai ngưỡng ghi trong quy trình: kappa ≥ 0,60 và bỏ sót P1 ≤ 10%.
- **M3 (Gemini + bảng luật, luồng ứng dụng đang dùng) có số cao nhất**: kappa 0,88, trả lời 90% số ca, nhưng vẫn bỏ sót 3/20 ca P1 (15%). Số này có thể lạc quan, xem mục 5.
- M1 (bảng từ khoá theo tầng) tốt nhất trong ba phương pháp không dùng AI: kappa 0,82, bỏ sót 7/20 ca P1 (35%).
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
  - **M3**: đúng luồng ứng dụng đang chạy. Câu trả lời của Gemini thu ở commit `2765fbd`, sau đó chấm lại bằng bảng luật hiện tại (xem mục 5). Gemini trích dữ kiện kèm trích dẫn, bảng `tiered-v2` xếp mức, luật từ khoá và mức sàn P2 của cờ nguy hiểm làm lớp bảo vệ. Gemini không tự chọn mức. Đo bổ sung sau ba phương pháp trên.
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
| **M3** | **0,879** [0,79; 0,94] | **3/20 = 15%** [0%; 35%] | 90,0% | 70,0% | 10,0% | Không (trượt P1) |

Số ca tương ứng:

| Phương pháp | Có trả lời | Đúng mức | Xếp cao hơn | Xếp thấp hơn | Không trả lời | Tổng |
|---|---:|---:|---:|---:|---:|---:|
| M0 | 24 | 16 | 3 | 5 | 56 | 80 |
| M0-FT | 70 | 25 | 12 | 33 | 10 | 80 |
| M1 | 58 | 46 | 6 | 6 | 22 | 80 |
| M3 | 72 | 56 | 8 | 8 | 8 | 80 |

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

### Gemini kết hợp bảng luật (M3)

**Cách đo.** `eval-gemini.ts` gọi chính `AiAdvisoryService` của ứng dụng, nên lời nhắc, khuôn dữ liệu, bước kiểm tra và bảng luật là bản đang chạy. Mô hình `gemini-3.5-flash-lite`, nhiệt độ 0, mỗi ca một lượt có trả lời. Chỉ gọi lại khi nhà cung cấp lỗi (429, 503); câu trả lời sai định dạng tính là không đề xuất, nhưng không có ca nào như vậy trong 120 ca. Script này không đọc nhãn. Câu trả lời gốc lưu ở `2026-12-22-gemini-answers.json`.

**Chấm lại sau khi sửa luật (cùng ngày).** Bảng luật được sửa hai việc: một người an toàn không còn làm mất nguy hiểm của người khác, và lời kể sai chính tả được đọc thêm một lần. Lời nhắc và nội dung gửi Gemini của cả 120 ca không đổi, nên câu trả lời đã lưu được chấm lại bằng `eval-gemini.ts --rescore`, không gọi lại mô hình. Chỉ một ca đổi: C-062 từ P4 (đúng) thành không có gợi ý. Trước khi sửa, M3 có κ 0,884, đúng 57/80, trả lời 73/80. Số ca P1 bị sót không đổi. Phần chính tả không làm đổi ca nào.

M3 trên tập kiểm tra (hàng là tham chiếu, cột là gợi ý của M3):

| | P1 | P2 | P3 | P4 | Không trả lời |
|---|---:|---:|---:|---:|---:|
| **P1** | 17 | 3 | 0 | 0 | 0 |
| **P2** | 5 | 16 | 2 | 0 | 0 |
| **P3** | 1 | 1 | 14 | 3 | 3 |
| **P4** | 0 | 0 | 1 | 9 | 5 |

- **So với M1**: 13 ca chỉ M3 đúng, 3 ca chỉ M1 đúng (p ≈ 0,02). Riêng P1, M3 nhận thêm 4 ca và không mất ca nào, nhưng 4 ca là quá ít để kết luận (p = 0,125).
- **3 ca P1 bị sót đều được xếp P2**: C-003 (đột quỵ), C-009 (lật thuyền, bám cây), C-011 (tiếng trẻ khóc trong đống đổ nát). Với C-003, bảng luật không có dữ kiện về đột quỵ. Với C-009 và C-011, Gemini nhận ra có người mắc kẹt nhưng thiếu dữ kiện để luật xếp P1.
- **6 ca bị xếp nhầm lên P1** (C-022, C-023, C-038, C-048, C-077, C-079) đều do lớp luật từ khoá, không phải do dữ kiện của Gemini.
- 27/80 ca có cờ "thiếu thông tin": 8 ca không có gợi ý và 19 ca vẫn có gợi ý kèm câu hỏi cần xác minh.

**Gemini đóng góp bao nhiêu?** Chạy cùng luồng khi bỏ phần Gemini:

| Tập kiểm tra | Có trả lời | Khớp đúng mức | Bỏ sót P1 | Kappa |
|---|---:|---:|---:|---:|
| Luồng đầy đủ (M3) | 72/80 | 56/80 | 3/20 | 0,879 |
| Bỏ Gemini, chỉ còn luật và cờ nguy hiểm | 58/80 | 44/80 | 5/20 | 0,834 |
| Chỉ dữ kiện của Gemini, bỏ lớp bảo vệ | 45/80 | 35/80 | 5/20 | 0,918 |

Hai phần bù cho nhau: Gemini giúp đúng thêm 12 ca và bớt sót 2 ca P1; lớp bảo vệ cũng bớt sót 2 ca P1 mà Gemini bỏ qua.

**Vì sao số của M3 có thể lạc quan.** Bảng `tiered-v2` được viết sau khi đã xem lỗi của M1 trên tập kiểm tra, và có thêm một số từ từng bị sót như "bất động", "gọi không tỉnh". Vì vậy tập này không còn là dữ liệu mới đối với M3, và chênh lệch so với M1 không phải so sánh công bằng hoàn toàn. Muốn có số khách quan phải đo trên bộ ca mới.

### Kiểm tra nhanh lời kể sai chính tả

Thử riêng 20 câu viết sai nặng, 10 câu có mức đúng là P1. Câu và mức đúng do trợ lý AI của nhóm soạn, không phải nhãn của ba thành viên, và chỉ chạy một lượt. **Không gộp vào 80 ca kiểm tra.** Dữ liệu ở `2026-12-22-misspelling-check.json`.

| | Trước khi có lớp chính tả | Sau |
|---|---:|---:|
| Gemini + bảng luật: đúng mức | 15/20 | 16/20 |
| Gemini + bảng luật: nhận ra P1 | 8/10 | 9/10 |
| Chỉ luật từ khóa: nhận ra P1 | 1/10 | 6/10 |

Vẫn sai 4 câu. Đáng chú ý nhất là "ngừi bị đất đá dùi lắp còn xống cíu gấp" (vùi lấp), chỉ được P2.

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
- M3 đo trên tập kiểm tra đã được xem khi viết bảng `tiered-v2`, nên có thể lạc quan.
- M3 mới đo một lượt với một mô hình. Gemini có thể trả lời hơi khác ở lượt sau, kể cả khi nhiệt độ bằng 0.
- M3 gửi từng ca riêng, không có dữ liệu thời tiết và để loại sự cố là chưa rõ. Khi nhiều SOS đến cùng lúc, ứng dụng gộp tối đa 5 SOS mỗi lượt gọi; cách gộp và mô hình dự phòng Ollama chưa được đo.

## 8. Việc tiếp theo

1. Đo lại M3 trên bộ ca mới chưa ai dùng để sửa luật.
2. Mời chuyên gia cấp cứu hoặc cứu hộ gán nhãn để đối chiếu.

## Phụ lục: cách tính

Từ `backend`, chạy `npx tsx apps/response/scripts/eval-priority.ts --split all --human`, thêm `--m2` để xem M2. M3 được chấm từ câu trả lời đã lưu nên không gọi lại Gemini; muốn thu lại câu trả lời thì xoá tệp đó và chạy `npx tsx --env-file=.env apps/response/scripts/eval-gemini.ts` (khoảng 120 lượt gọi). Kết quả máy đọc nằm ở `2026-12-22-results.json`. Dùng `eval-gemini.ts --rescore` để áp luật hiện tại lên câu trả lời đã lưu. Script chỉ chấm khi `triage-policy.ts` đúng bản M1 đã khoá ở commit `50923dc` (sha256 `e4ff1a47…4f9a`); các bản sau chỉ đổi phần trích dẫn nguồn, không đổi luật. Grafana hàng ⑥ hiển thị cùng số liệu qua `docs/backend/seed/seed-priority-evaluation-response.sql`.
