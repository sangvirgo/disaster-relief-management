# Reliva: bộ câu hỏi phản biện khi bảo vệ

Người hỏi đóng vai hội đồng khó tính. Mỗi câu có bốn phần:
- **Hỏi:** câu hội đồng có thể đặt.
- **Trả lời:** ý chính để nói, kèm lý do.
- **Ở đâu:** file code hoặc tài liệu để mở khi bị yêu cầu chứng minh.
- **Bị dồn tiếp:** câu hỏi nối tiếp, hoặc điểm yếu nên tự nhận trước.

Đọc kèm mục 8 của [TEST_ACCOUNTS.md](TEST_ACCOUNTS.md) (công thức chọn đội, tính tuyến, tính hàng). Số liệu đối chiếu với code ngày 2026-12-15 (commit `096c57e`). Đường dẫn rút gọn `response/…`, `logistics/…`, `identity/…` nghĩa là `backend/apps/<service>/src/…`.

Nguyên tắc trả lời: **nói đúng điều đã kiểm**. Chỗ nào là tham số demo hoặc chưa chạy thì nói thẳng. Hội đồng thường đánh giá cao việc biết giới hạn của mình hơn là nói quá.

---

## A. Kiến trúc tổng

**A1. Hỏi:** Ba service mà chạy chung một máy EC2 thì có phải microservice thật không, hay chỉ là chia thư mục cho đẹp?
**Trả lời:** Ranh giới là thật ở tầng dữ liệu: ba database riêng (`c48_identity`, `c48_response`, `c48_logistics`), ba role PostgreSQL riêng, không service nào đọc bảng của service khác. Muốn lấy dữ liệu thì phải gọi `/internal/...` bằng token dịch vụ có `aud`. Chạy chung một máy là quyết định về triển khai (chi phí demo), không phải về kiến trúc: có thể tách máy mà không sửa code, chỉ đổi `*_BASE_URL`.
**Ở đâu:** `backend/infra/compose.yaml`, `docs/diagrams/c48-container-architecture.svg`, `docs/c48-deployment-architecture.md`.
**Bị dồn tiếp:** "Vậy một máy chết là chết hết?" → Đúng, hiện có một điểm lỗi duy nhất (single point of failure). Bù lại bằng backup lên S3 và lệnh `restore-s3`. Không có HA, và cần nói rõ đây là phạm vi đồ án.

**A2. Hỏi:** Vì sao lại chia đúng ba service này?
**Trả lời:** Chia theo vùng nghiệp vụ, mỗi vùng có vòng đời và quyền khác nhau:
- tài khoản và quyền (Identity);
- cứu hộ khẩn cấp (Response): SOS, đội, nhiệm vụ;
- hàng hóa và kho (Logistics).

Kho chậm hay lỗi thì luồng SOS vẫn chạy. Luồng quyên góp và kho là phần phụ theo phạm vi đã chốt ngày 2026-10-27.
**Bị dồn tiếp:** "Sao không tách AI hay bản đồ thành service riêng?" → AI chỉ là worker nền trong Response, đọc dữ liệu SOS của chính Response. Tách ra thì phải sao chép dữ liệu nhạy cảm sang chỗ khác mà không được lợi gì.

**A3. Hỏi:** Không có transaction phân tán, vậy khi đóng SOS mà Logistics đang lỗi thì sao? Dữ liệu hai bên có lệch không?
**Trả lời:** Dùng mô hình **saga có ghi ý định**:
1. Response ghi `resolution_intent` (`PENDING`) và chuyển SOS sang `RESOLVING`, trả `202` kèm `operation_id`.
2. Response hỏi Logistics xem chu kỳ hàng đã đủ điều kiện niêm phong chưa (`seal`/`freeze`).
3. Logistics đồng ý thì `COMPLETED` và SOS thành `RESOLVED`. Logistics từ chối hoặc lỗi thì `ABORTING` → `ABORTED`, SOS quay về trạng thái cũ (`previous_status`).

Mỗi SOS chỉ có một intent mở, nhờ unique index một phần `resolution_intent_one_open_uq`. Lệnh gọi lặp lại không gây tác dụng hai lần nhờ Idempotency-Key.
**Ở đâu:** `docs/backend/schema/response.sql` (bảng `resolution_intent`), `response/src/resolution/request-resolution*.ts`, `response/src/integrations/logistics/logistics-cycle.client.ts`, `logistics/src/fulfillment-cycles/`.
**Bị dồn tiếp:** "Không dùng message queue (Kafka, RabbitMQ)?" → Không, gọi HTTP đồng bộ kèm trạng thái lưu trong database và worker quét lại. Đơn giản hơn cho quy mô đồ án. Đánh đổi: khi Logistics chết lâu, SOS nằm ở `RESOLVING` cho đến khi gọi lại được.

**A4. Hỏi:** Service gọi nhau thì xác thực bằng gì? Lộ endpoint nội bộ thì sao?
**Trả lời:**
- Identity cấp JWT RS256 cho từng service qua `POST /internal/token` (gửi `client_id` và secret). Token có `aud` là service đích, `sub` là service gọi, kèm `exp` và `jti`. Bên nhận kiểm chữ ký, `alg`, `aud`.
- Nginx trả 404 cho mọi đường có `/internal` hoặc `/health` từ ngoài vào (`backend/infra/nginx/nginx.conf`, khối `location ~* /(?:internal|health)`).
- Logistics đọc nhiệm vụ của Response chỉ thấy các trường được phép (không số điện thoại, không nội dung SOS).
**Ở đâu:** `backend/packages/technical/src/security/service-token.ts`, `identity/src/internal/internal.controller.ts`, `logistics/src/integrations/response/response-mission.client.ts`.

**A5. Hỏi:** Có vòng gọi qua lại (A gọi B, B gọi lại A) gây treo không?
**Trả lời:** Hợp đồng cấm vòng gọi đồng bộ. Mỗi lệnh gọi có timeout, kèm single-flight và circuit breaker cho introspection (`docs/backend/01-schema-review.md` §6.3, `docs/backend/00-setup.md` §3.2). Transaction trong database không được chờ lời gọi ra ngoài.

---

## B. Người dân gửi SOS

**B1. Hỏi:** Khách không đăng nhập cũng gửi được SOS. Vậy chống spam thế nào? Kẻ xấu gửi 10.000 SOS thì sao?
**Trả lời:** Có hai lớp:
- **Lớp mềm:** quá 30 SOS mỗi phút trên một IP (đã băm thành `source_ip_hash`), hoặc quá 5 SOS mỗi phút trên một số điện thoại, thì SOS **vẫn được lưu** nhưng vào luồng `RATE_LIMITED_REVIEW`, tách khỏi hàng đợi chính.
- **Lớp cứng:** nginx giới hạn theo IP và trả `429 SOS_RATE_CEILING`.

Không có trần chung cho toàn hệ thống, vì khi bão thật thì SOS tăng vọt là chuyện thật; có cảnh báo `SosIntakeSurge` báo cho người vận hành. Khách bắt buộc nhập số điện thoại (`PHONE_REQUIRED_FOR_GUEST`).
**Ở đâu:** `docs/backend/03-response-api.md` (mục `POST /requests`), `response/src/requests/`.
**Bị dồn tiếp:** "Spam qua nhiều IP (botnet)?" → Chưa có CAPTCHA hay chấm điểm thiết bị. Lý do: người đang gặp nạn không được phải giải CAPTCHA. Phương án mở rộng: Cloudflare Turnstile chạy ẩn, hoặc ưu tiên SOS từ tài khoản đã xác minh.

**B2. Hỏi:** Mã theo dõi SOS ngắn thế, đoán mò được không?
**Trả lời:** Mã sinh bằng CSPRNG phía server, bộ ký tự bỏ I, L, O, U, ít nhất 10 ký tự. Khi trùng thì sinh lại bằng `ON CONFLICT`, không sinh trong transaction đã hỏng. Quyền xem chi tiết dùng **bí mật theo dõi**: database chỉ lưu `tracking_secret_hash`, có partial unique index. Mã gửi trong header (`X-Tracking-Code`), không nằm trên URL, nên không rơi vào log hay lịch sử trình duyệt.
**Bị dồn tiếp:** "Mất mã thì sao?" → Không tra lại bằng số điện thoại được, vì đó là vector lộ dữ liệu. Người dân đã đăng nhập thì gắn SOS vào tài khoản (`POST /requests/claim`). Có bảng `capability_recovery` cho việc cấp lại có nhân viên xác minh.

**B3. Hỏi:** GPS trên điện thoại sai vài trăm mét thì hệ thống xử lý sao?
**Trả lời:** Lưu `location.source` (`GPS` hoặc `MANUAL_PIN`) cùng `accuracy_m` và `captured_at`. GPS bắt buộc có độ chính xác, ghim tay thì không. Điều phối viên thấy độ chính xác khi xác minh. Khi tính tuyến, điểm SOS được phép cách đường ô tô tối đa 1,5 km.
**Ở đâu:** `response/src/requests/*.dto.ts`, `response/src/missions/road-router.ts` (`MAX_OFF_ROAD_M`).

**B4. Hỏi:** SOS vào chiến dịch nào là ai quyết định?
**Trả lời:** Ngay trong transaction tạo SOS, PostGIS đối chiếu vị trí với các chiến dịch đang hoạt động (tâm `center geography(Point,4326)` và `radius_m`):
- khớp đúng một chiến dịch → `AUTO_ATTACHED`;
- khớp nhiều chiến dịch → `CONFLICT`, thông báo cho điều phối viên chính;
- không khớp → `UNMATCHED`.

Chiến dịch tạo sau không tự kéo SOS cũ vào.
**Bị dồn tiếp:** "Vùng chiến dịch là hình tròn, trong khi lũ chạy theo sông?" → Đúng, hình tròn là đơn giản hóa. Nâng cấp lên polygon (`geography(Polygon)` với `ST_Covers`) không phải đổi luồng nghiệp vụ.

**B5. Hỏi:** Nội dung SOS có tên, số điện thoại, địa chỉ. Gửi cho Gemini có vi phạm quyền riêng tư không?
**Trả lời:**
- Chỉ gửi loại sự cố, mô tả **đã che** (tên, địa chỉ, tọa độ, số điện thoại, email, URL, mã theo dõi), số người và các cờ.
- Không gửi số liên lạc, tọa độ chính xác, ảnh. Thời tiết lấy theo ô lưới thô.
- Tài liệu tự nhận bộ lọc **có thể sót**, nên vẫn coi mô tả là dữ liệu nhạy cảm gửi cho bên thứ ba.
**Ở đâu:** `docs/backend/03-response-api.md` (đoạn về AI advisory), `response/src/ai/ai-advisory-input.ts`.
**Bị dồn tiếp:** "Đã có thỏa thuận xử lý dữ liệu với Google chưa?" → Chưa, đây là demo. Triển khai thật thì cần DPA, hoặc chạy hoàn toàn bằng mô hình nội bộ (`AI_PROVIDER=ollama`).

**B6. Hỏi:** Người dân bấm "Đã an toàn" mà thực ra bị ép bấm, hoặc bấm nhầm?
**Trả lời:** Đây là quyết định của người dùng (2026-12-11): "Đã an toàn" đóng SOS ngay sau **một lần xác nhận**, chạy như một lần hủy bình thường (hủy nhiệm vụ, nhả hàng đang giữ), ghi lịch sử. "Tôi đã gửi nhầm" thì phải chờ điều phối viên. SOS đóng rồi vẫn mở lại được (chu kỳ `work_cycle` mới).
**Bị dồn tiếp:** Tự nhận rủi ro: một người khác cầm điện thoại có thể đóng SOS. Đánh đổi này được chọn để không chiếm đội khi người dân đã an toàn.

---

## C. Xác minh, gộp trùng, đặt mức ưu tiên

**C1. Hỏi:** Hai điều phối viên cùng mở một SOS và cùng xác minh thì sao?
**Trả lời:** Có ba lớp:
1. **Giữ hồ sơ 15 phút** (`CLAIM_TTL_MINUTES`): ai đang xử lý thì người khác thấy và không thao tác được, trừ điều phối viên chính nhận thay (ghi `request_event`).
2. **`expected_version`**: lệnh ghi kèm phiên bản đang xem, lệch thì `409 VERSION_CONFLICT`.
3. Câu `UPDATE … WHERE version = $n` trong transaction.
**Ở đâu:** `response/src/operations/request-claims.helpers.ts`, `request-operations.controller.ts`.

**C2. Hỏi:** Gộp trùng: A trùng B, B trùng C, C trùng A thì có tạo vòng không?
**Trả lời:** Database có CHECK: `status = 'DUPLICATE'` khi và chỉ khi có `canonical_request_id`, và một SOS không trỏ vào chính nó. Chống vòng và chống chuỗi trùng thì database không diễn tả được (mục 4 trong `01-schema-review.md`), nên service khóa các dòng liên quan theo thứ tự đã sắp và kiểm tra. SOS gốc không được là bản trùng của SOS khác.
**Bị dồn tiếp:** "Gợi ý trùng tìm thế nào?" → Ứng viên phải thỏa cả ba: cùng loại sự cố, cách nhau tối đa **1.000 m** (`ST_DWithin`), nhận trong khoảng **±24 giờ**; loại các SOS đã `DUPLICATE`, `REJECTED` hoặc `CANCELLED` (`duplicateCandidates` trong `response/src/operations/request-operations.queries.service.ts`). Không dùng AI để quyết định trùng: người bấm "đánh dấu trùng" và ghi căn cứ. SOS có ứng viên trùng thì **không được xử lý nhanh** (cờ `POSSIBLE_DUPLICATE` trong `request-operations.fast-track.ts`).

**C3. Hỏi:** AI gợi ý P1 mà người chọn P3. Hệ thống có ghi lại ai chịu trách nhiệm không?
**Trả lời:** Có. Mức ưu tiên chính thức đi kèm `priority_basis`. Gợi ý AI có bước duyệt riêng: `ACCEPTED`, `ADJUSTED` (bắt buộc ghi chú) hoặc `REJECTED`, gắn với `input_hash` của dữ liệu lúc AI đánh giá. Chọn mức khác gợi ý thì phải tự ghi lý do. Mọi việc vào `request_event`, bảng chỉ được thêm.
**Ở đâu:** `response/src/ai/ai-priority-advisory.ts`, `response/src/operations/request-operations.ai-advisory.service.ts`.

**C4. Hỏi:** Ai quyết định mức ưu tiên nếu AI đọc sai lời báo?

Gemini trích dữ kiện kèm nguyên văn. Nếu Gemini lỗi, Ollama dùng cùng mẫu. Máy chủ bỏ trích dẫn không có trong lời báo và tra bảng theo tầng từ P1 đến P4. Hệ thống giữ mức gấp hơn khi đối chiếu với luật từ khóa. Nếu cả hai mô hình lỗi, luật từ khóa vẫn hoạt động. Điều phối viên xác minh, chốt ưu tiên và giao đội. Nếu người báo đánh dấu nguy hiểm, gợi ý ít nhất là P2. Mỗi luật chỉ hiển thị nguồn công bố thật (SALT/MUCC, CDC Field Triage, INSARAG, Sphere); luật không có nguồn công bố thì không hiển thị dòng nguồn, và hệ thống không dùng tài liệu nội bộ làm nguồn. Khi thiếu căn cứ và không có luật nào khớp, giao diện hiện câu hỏi xác minh. Số người và nhóm dễ tổn thương chỉ giúp xếp thứ tự trong cùng mức.

Mở SOS Đà Nẵng `NHAPDN0001`. Chỉ vào gợi ý **P2** và căn cứ “Có người mắc kẹt «không thể ra ngoài»”. Hỏi thêm người trong nhà còn trả lời được không, có khói, nước dâng hay nguy cơ sập không.

**C5. Hỏi:** Vì sao hàng đợi SOS xếp theo thời gian nhận (FIFO) mà không theo mức nguy hiểm?
**Trả lời:** Thứ tự mặc định cố định là `received_at ASC, id ASC`, để không ai bị "chìm" mãi vì mức gợi ý thấp. Có bộ lọc theo nhu cầu (Cứu hộ / Cứu trợ), theo trạng thái và cờ nguy hiểm để điều phối viên tự lọc. SOS có cờ nguy hiểm mà xác minh quá hạn thì được quét riêng (`request_verifying_idx` trên `verifying_since`).
**Bị dồn tiếp:** "Thế người P1 gửi sau phải chờ người P4 gửi trước?" → Không: sau khi xác minh, P1 có ưu tiên riêng ở bước chọn đội (dung sai 0 m, chọn đội gần nhất) và ở bước tính tuyến (cứu P1 trước). FIFO chỉ áp dụng cho việc **xác minh**.

---

### Đọc kết quả thử nghiệm ưu tiên

**Kappa đo gì?** Hai bên có thể trùng nhãn do ngẫu nhiên. Kappa so phần bất đồng thực tế O với phần dự kiến E nếu ghép độc lập hai dãy nhưng giữ tần suất từng nhãn. Với i, j từ 1 đến 4, sai một mức bị phạt 1/9, sai ba mức bị phạt 1.

**κ = 1 − (Σ w·O)/(Σ w·E), với w = (i−j)²/9.** Cộng trên 16 ô của bảng đối chiếu. κ bằng 1 khi khớp hoàn toàn, bằng 0 khi bất đồng ngang mức ngẫu nhiên.

- Tham chiếu gồm P1, P1, P2, P3, P4, P2, P1, P3.
- Hệ thống cho P1, P2, P2, P3, P4, P4, P1, P2.
- Khớp 5/8. Ca 2, 6, 8 lệch 1, 2, 1 mức. Bất đồng quan sát = (1 + 4 + 1)/(8 × 9) ≈ 0,083.
- Ghép mỗi nhãn tham chiếu với cả 8 dự đoán, tổng bình phương độ lệch của 64 cặp là 154. Bất đồng ngẫu nhiên = 154/(64 × 9) ≈ 0,267. Vậy κ ≈ 0,69. Đây là ví dụ tính tay, không phải kết quả 80 ca.

**Nhãn chuẩn lấy ở đâu?** Trong `backend/apps/response/scripts/eval-priority.ts`, `reference()` lấy đa số của ba người chấm, dùng quy tắc trung vị khi không có đa số. `weightedKappa()` tính κ có trọng số. `fleissKappa()` đo đồng thuận nhiều người không trọng số. `bootstrap()` lấy mẫu có hoàn lại 2.000 lần theo nhóm tình huống để các cách diễn đạt cùng một ca đi cùng nhau, từ đó tính khoảng tin cậy 95%.

**Các số trên Grafana lấy từ đâu?** 120 tình huống tự soạn, ba thành viên nhóm chấm nhãn P1–P4, nhãn đa số làm tham chiếu. M0, M0-FT, M1 và M3 xử lý cùng các ca đó rồi so với tham chiếu. Kết quả chính tính trên 80 ca kiểm tra, trong đó 20 ca là P1. M0, M0-FT và M1 không gọi AI. **M3 là Gemini kết hợp bảng luật, luồng đang chạy thật.**

| 80 ca kiểm tra | M0 | M0-FT | M1 | M3 (Gemini + luật) |
|---|---:|---:|---:|---:|
| Có trả lời (độ phủ) | 24 (30,0%) | 70 (87,5%) | 58 (72,5%) | 72 (90,0%) |
| Đúng mức / 80 | 16 (20,0%) | 25 (31,3%) | 46 (57,5%) | 56 (70,0%) |
| Bỏ sót P1 / 20 | 20 (100%) | 20 (100%) | 7 (35%) | 3 (15%) |
| κ trên ca có trả lời | 0,239 | 0,521 | 0,823 | 0,879 |
| KTC 95% của κ | −0,02 đến 0,66 | 0,43 đến 0,59 | 0,64 đến 0,93 | 0,79 đến 0,94 |

**Vì sao M1 có κ 0,823 mà vẫn không đạt?** κ chỉ tính trên 58 ca M1 có trả lời. Bỏ sót P1 tính trên cả 20 ca P1, kể cả ca không trả lời. M1 xếp nhầm 4 ca P1 xuống P2 hoặc P3 và không trả lời 3 ca, nên sót 7/20. κ cao không chứng minh an toàn.

**Tính tay κ của M1.** Tham chiếu của 58 ca là 17, 20, 14, 7 (P1 đến P4). M1 gợi ý 19, 15, 17, 7. Tổng bình phương độ lệch quan sát là 2×1 + 2×4 + 5×1 + 2×1 + 1×4 = 21. Giá trị dự kiến do ngẫu nhiên là 6.870/58 ≈ 118,45. κ = 1 − 21/118,45 ≈ 0,823. Hệ số 1/9 của trọng số có ở cả tử và mẫu nên triệt tiêu.

**Ngưỡng 0,60 và 10% từ đâu ra?** Nhóm tự đặt cho thử nghiệm và ghi trong `priority-protocol.md`, không phải tiêu chuẩn của ngành cứu hộ. Phải đạt cả hai. Không nói đây là "chuẩn quốc tế". Quy trình và kết quả lượt đầu nằm cùng một commit, nên nếu bị hỏi thì nói rõ git không tự chứng minh ngưỡng có trước.

**Khoảng tin cậy 95% đọc thế nào?** Đó là khoảng sai số do chỉ có 80 ca. Với M1, bỏ sót P1 là 35%, KTC từ 15% đến 60%. Cận dưới vẫn trên 10%, nên kết luận "chưa đạt" không phụ thuộc vào vài ca may rủi. KTC κ của M0 chứa 0, nên chưa đủ căn cứ để nói M0 tốt hơn ngẫu nhiên.

**McNemar trả lời gì?** Trên cùng các ca, đếm hai hướng chỉ một phương pháp đúng. M1 so với M0: 34 ca chỉ M1 đúng, 4 ca chỉ M0 đúng (p ≈ 6·10⁻⁷). M1 so với M0-FT: 29 và 8 ca (p ≈ 0,0008). M1 tốt hơn luật cũ trên bộ ca này nhưng vẫn trượt ngưỡng an toàn.

**Ai chấm nhãn, vì sao không phải chuyên gia?** Ba thành viên nhóm chấm đủ 120 ca theo tiêu chí P1–P4 trong `priority-protocol.md`. Trên cả 120 ca, κ có trọng số trung bình theo cặp là 0,973, ba phiếu giống nhau ở 108 ca. Riêng 80 ca kiểm tra là 0,967 và 71 ca. Đồng thuận cao chỉ cho thấy ba phiếu hiểu tiêu chí giống nhau, không thay cho nhãn của chuyên gia cấp cứu hoặc cứu hộ. Lượt 21/12 dùng ba AI chấm, được giữ lại để đối chiếu và cho cùng kết luận.

**Gemini kết hợp bảng luật (M3) đạt bao nhiêu?** κ 0,879, đúng 56/80 ca, bỏ sót 3/20 ca P1 (15%). Tốt hơn M1 nhưng **vẫn chưa đạt** ngưỡng 10%. KTC của tỉ lệ bỏ sót từ 0% đến 35% vì chỉ có 20 ca P1. Ba ca sót là đột quỵ (C-003), lật thuyền (C-009) và tiếng khóc trong đống đổ nát (C-011); cả ba đều được xếp P2, không bị bỏ trống. Vì vậy điều phối viên vẫn phải quyết định mức cuối cùng.

**Gemini làm gì trong M3?** Gemini chỉ trích dữ kiện kèm câu trích dẫn, bảng luật mới xếp mức. Bỏ Gemini thì luồng này đúng 44 ca và sót 5 ca P1. Có Gemini thì đúng 56 ca và sót 3 ca.

**Số của M3 có khách quan không?** Chưa hoàn toàn, nên tự nói trước khi bị hỏi. Bảng luật của M3 được sửa sau khi xem lỗi trên tập kiểm tra, nên số có thể lạc quan. Mới đo một lượt với `gemini-3.5-flash-lite`. Cần bộ ca mới để có số khách quan. Câu trả lời gốc của Gemini nằm ở `results/2026-12-22-gemini-answers.json`.

**Vì sao có chỗ từng ghi κ 0,884?** Đó là số trước khi sửa luật "một người an toàn không có nghĩa là tất cả an toàn". Chấm lại cùng câu trả lời của Gemini, một ca đúng P4 (C-062) chuyển thành cần hỏi thêm, nên κ còn 0,879. Nhóm chấp nhận giảm nhẹ để không hạ nhầm ca nguy hiểm. Số ca P1 sót vẫn là 3/20.

**Người dân viết không dấu hoặc sai chính tả vì quá gấp thì sao?** Ba lớp:

1. Luật từ khóa bỏ dấu trước khi so, nên "co nguoi bi chay mau nhieu" vẫn ra P1 (`foldVietnamese()` trong `triage-policy.ts`).
2. `correctSpelling()` trong `spelling.ts` nhận các lỗi thường gặp như "ng", "nhiu", "xập", "mắt kẹt", "nhiềuuuu". Lần đọc lại này chỉ được nâng mức, không được hạ mức và không kết luận an toàn.
3. Gemini hiểu theo ngữ cảnh. Nếu Gemini tự sửa chính tả khi trích, `locateQuote()` tìm lại đúng chữ người dân đã gõ; câu bịa, sai số hoặc sai phủ định vẫn bị loại.

Không nhận ra gì thì hệ thống báo thiếu dữ kiện và đưa câu hỏi, không tự xếp là ca nhẹ. Người báo cũng có thể đánh dấu nguy hiểm để được gợi ý ít nhất P2. Thử nhanh 20 câu viết sai nặng: Gemini kết hợp luật nhận ra 9/10 ca P1, chỉ luật từ khóa nhận ra 6/10 (trước đó 1/10). Đây là mẫu nhỏ do trợ lý AI soạn, không phải nhãn của nhóm, nên chỉ nói là kiểm tra ban đầu.

**Gemini lỗi thì SOS có bị bỏ quên không?** Không. SOS vào hàng đợi AI ngay khi gửi. Mỗi phút hệ thống quét các SOS đang mở. SOS chưa có đánh giá, có đánh giá đã cũ, bị bỏ qua hoặc bị lỗi được gửi lại, tối đa 10 SOS mỗi phút. Lượt lỗi được thử lại sau khoảng 1 phút, rồi giãn dần đến tối đa 1 giờ một lần, cho tới khi có kết quả hoặc SOS kết thúc. Trong lúc chờ, luật từ khóa vẫn đưa gợi ý và điều phối viên vẫn xác minh được. Khi hết hạn mức gọi trong ngày, SOS nằm chờ sang ngày sau.

**Kiểm tra ở đâu?** Grafana → bảng AI → hàng ⑥ → tập test. Trong `docs/evaluation/`, xem `priority-protocol.md`, `priority-cases.json`, `phieu-cham/`, `labels/human-1.csv`, `human-2.csv`, `human-3.csv`. Mở `results/2026-12-22-bao-cao-phieu-cham.md` và `results/2026-12-22-results.json`. Lượt AI chấm trước đó nằm ở các tệp `results/2026-12-21-*`.

**Chạy lại thế nào?** Từ `backend`, chạy `npx tsx apps/response/scripts/eval-priority.ts --split all --human` để tính lại từ nhãn của nhóm và ghi tệp JSON. Script chỉ chạy với đúng bản `triage-policy.ts` đã khóa (commit `50923dc`). Thêm `--publish` khi muốn ghi lượt mới vào C48 Response qua `C48_RESPONSE_DATABASE_URL`. Với bản mẫu đã khóa, chạy `node scripts/db/emit-priority-seed.mjs --check` để đối chiếu SQL với JSON gốc. Không dùng kết quả test để sửa luật rồi coi là đánh giá độc lập.

## D. Chọn đội và giao nhiệm vụ

Trước buổi bảo vệ, triển khai bản mới theo quy trình thường, kiểm tra `C48_DEMO_KEEP_TEAM_POSITIONS=on` trên Response, mở Grafana → bảng AI → hàng ⑥ (tập test có 80 ca), rồi mở `GHEPDN0002` và kiểm tra ba đội còn rảnh. Chỉ khi đã dùng hết cả nhóm SOS dự phòng và được phép xóa dữ liệu demo mới đặt lại, muộn nhất vào tối hôm trước để còn kiểm tra lại. Không có hạn 24 giờ cho phần giờ làm.

Đăng nhập Web bằng `dieuphoi1` → Xử lý SOS → `GHEPDN0002` (Đà Nẵng, cứu hộ P2) → Điều phối. Xem gợi ý **trước khi gộp tuyến**. Ba đội xuồng là lực lượng ngoài, tự lo vật tư, không ghé kho.

| Đội | Cách SOS | Giờ làm trong 24 giờ | Điều phối viên thấy gì? |
|---|---:|---:|---|
| Đội xuồng 01 | 20 m | 16,5 | Cần nghỉ từ 16 giờ, vẫn hiện nhưng không được gợi ý |
| Đội xuồng 02 | 60 m | 4 | Gần nhất còn đủ điều kiện, sẽ được gợi ý nếu là P1 |
| Đội xuồng 03 | 120 m | 0 | Được gợi ý cho P2 vì nằm trong 60 + 500 = 560 m và làm ít giờ hơn |

Nói “P1 ưu tiên đội 02 để đến sớm. Với P2 này, đi thêm 60 mét thì có thể giao cho đội 03 chưa làm giờ nào. Đội 01 gần nhất nhưng đã cần nghỉ.”

Chọn thử **01** để chỉ ô **Lý do chọn đội (bắt buộc)**. Ví dụ giả định “Trực ban xác nhận đã thay toàn bộ kíp trực.” Quay lại, **không giao**. Bấm chọn đội được gợi ý có thể giao ngay.

Cứ 5 phút hệ thống kiểm tra tuổi vị trí. Khi đọc danh sách, hệ thống dịch mốc giờ của hai nhiệm vụ mẫu theo giờ hiện tại, giữ nguyên nhật ký chỉ được ghi thêm. Tắt bằng `C48_DEMO_KEEP_TEAM_POSITIONS=off` ngoài demo.

**D1. Hỏi:** Hai điều phối viên giao **cùng một đội** cho hai SOS khác nhau trong cùng một giây thì sao?
**Trả lời:** Database chặn bằng partial unique index `mission_team_one_active_uq ON mission(team_id) WHERE status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE')`. Lệnh thứ hai vi phạm unique nên thất bại và được đổi thành lỗi tiếng Việt "đội vừa nhận nhiệm vụ khác". Ban đầu chỉ kiểm tra lại trong transaction và đã tái hiện được lỗi tranh chấp, nên mới thêm index (DB-02).
**Ở đâu:** `docs/backend/schema/response.sql` dòng định nghĩa `mission`, `docs/backend/01-schema-review.md` DB-02, `docs/backend/schema/race-tests-response.sh`.
**Bị dồn tiếp:** "Đội lớn làm được hai việc cùng lúc thì sao?" → Cột `capacity` đã bị bỏ có chủ ý. Khi cần thì thay index bằng một kiểm tra có đếm.

**D2. Hỏi:** Các con số dùng để đề xuất đội lấy từ đâu?
**Trả lời:** Giờ làm được tính từ lúc nhận đến lúc kết thúc nhiệm vụ, chỉ tính phần nằm trong 24 giờ qua. Theo NWCG chương 10 và [NIFC Red Book chương 7](https://www.nifc.gov/sites/default/files/redbook-files/Chapter07.pdf), cứ 2 giờ làm cần 1 giờ nghỉ, ca vượt 16 giờ cần có giải trình. Vì vậy Reliva lấy 24 × 2/3 = 16 giờ làm ngưỡng ngừng đề xuất đội. Đây là cách áp dụng cho cả đội, không đo được mức mệt của từng người.

P1 ưu tiên đội sẵn sàng gần nhất, phương án được nghiên cứu bởi Carter, Chaiken & Ignall (1972), Jarvis (MIT, 1975) và Jagtenberg, Bhulai & van der Mei (2017). Với P2–P4, hệ thống giới hạn quãng đường tăng thêm rồi chọn đội làm ít giờ nhất trong giới hạn đó (phương pháp ràng buộc ε của Haimes, Lasdon & Wismer, 1971). **500 m cho P2 và 2 km cho P3/P4 là chính sách vận hành của dự án**, cần kiểm chứng tại địa phương. [Tài liệu tham khảo ở mục 26.3](docs/c48-technology-and-delivery-plan.md#263-nearby-eligible-teams-with-workload-balance).
**Ở đâu:** `response/src/operations/request-operations.team-candidates.helpers.ts`.
**Bị dồn tiếp:** "Sao không tính kỹ năng, phương tiện, số người trong đội?" → Kỹ năng là **điều kiện lọc** (đội thiếu kỹ năng mà loại sự cố cần thì bị loại), không phải điểm. Số người và phương tiện chưa có trong mô hình. Hiện mọi đội seed đều có đủ 5 kỹ năng, nên khi demo việc lọc kỹ năng không thấy rõ.

**D3. Hỏi:** Nếu đội gần nhất đã làm 16 giờ thì P1 có đề xuất đội đó không?
**Trả lời:** Không. Đội vẫn hiện nhãn “Cần nghỉ”. Hệ thống xét đội gần nhất chưa từ chối và chưa đến ngưỡng nghỉ. Nếu bằng khoảng cách thì ưu tiên đội làm ít giờ hơn. Nếu tất cả đều cần nghỉ hoặc đã từ chối thì không đề xuất đội nào. Điều phối viên vẫn có thể chọn đội và ghi lý do.

**D4. Hỏi:** Khoảng cách đội–SOS là đường chim bay. Đội cách 1 km nhưng bên kia sông thì sao?
**Trả lời:** Đúng là có nhược điểm này. Danh sách đội dùng `ST_Distance` (PostGIS) cho nhanh, khi chưa cần gọi OSRM. Thời gian đường bộ thật được tính ở bước lập tuyến cho đội đã chọn. Cách cải tiến là gọi OSRM `table` cho khoảng 10 đội đứng đầu.

**D5. Hỏi:** Vị trí đội cũ hơn 30 phút thì bị loại. Vùng lũ mất sóng thì cả đội biến mất khỏi danh sách?
**Trả lời:** Đúng. Đây là lựa chọn an toàn: không điều đội theo vị trí đã cũ. Điều phối viên có thể báo vị trí hộ (`COORDINATOR_REPORTED`). Khi demo dùng `C48_DEMO_KEEP_TEAM_POSITIONS=on` để vị trí luôn mới; môi trường thật phải tắt.
**Bị dồn tiếp:** "Bảng `team_position` mỗi đội một dòng, ghi đè liên tục. Muốn biết đội đã ở đâu lúc 10 giờ thì sao?" → Không có lịch sử vị trí; đây là quyết định có chủ ý (DB-16: dòng cập nhật nóng, tách khỏi hồ sơ đội). Lịch sử tiến độ nằm ở `mission_event`. Nếu cần điều tra thì thêm bảng `team_position_history` chỉ được thêm.

**D6. Hỏi:** Đội ngoài hệ thống (quân đội, cứu hỏa) không dùng app. Ai chịu trách nhiệm dữ liệu tiến độ của họ?
**Trả lời:** Điều phối viên báo hộ. Mỗi sự kiện ghi `recorded_basis` và `reported_by` (người ghi thay đội), có kênh liên lạc. Đội ngoài **tự lo hàng**: không có điểm kho, không có `supply_plan`, không tạo yêu cầu cấp hàng (quy tắc 2026-12-05). Đội ngoài phải có ghi chú liên lạc mới được liệt kê.

**D7. Hỏi:** Đội từ chối thì hệ thống làm gì? Có tự giao đội khác không?
**Trả lời:** Nhiệm vụ chuyển `DECLINED` với lý do bắt buộc. SOS quay về `TRIAGED` (vì `missionProgressStatus` suy trạng thái từ các nhiệm vụ đang mở). Đội đã từ chối bị đẩy xuống cuối danh sách cho SOS đó. Web hiện "Đội đề xuất tiếp theo" để điều phối viên giao bằng một bấm. **Không tự điều động**, đúng nguyên tắc AI và máy không tự dispatch.

---

## E. Tính tuyến

**E1. Hỏi:** Bài toán này là TSP, mà TSP là NP-khó. Vì sao em dám nói ra nghiệm tối ưu?
**Trả lời:** Vì n rất nhỏ: tối đa 5 SOS cộng 1 kho, tức 6! = 720 thứ tự. Duyệt toàn bộ có cắt nhánh: bỏ nhánh vượt 50 km, bỏ nhánh đi SOS cần hàng trước khi qua kho, bỏ nhánh đi SOS thường khi còn SOS khẩn. Thêm vòng chọn kho và tổ hợp SOS lấy hàng (tối đa 32 tổ hợp), tổng vẫn chỉ cỡ vài chục nghìn trạng thái. Với n nhỏ, vét cạn **chính xác hơn và dễ chứng minh hơn** heuristic (nearest neighbour, 2-opt).
**Ở đâu:** `response/src/missions/route-optimizer.ts` (`optimizeRoute`, `walk`, `compareRoutes`), `route-supply-plan.ts` (`planVisits`), test `backend/apps/response/test/route-optimizer.spec.ts`, `route-supply-plan.spec.ts`.
**Bị dồn tiếp:** "Muốn 20 SOS thì sao?" → 20! không duyệt nổi; phải đổi sang quy hoạch động Held–Karp (O(n²·2ⁿ)) hoặc heuristic và chấp nhận nghiệm gần đúng. Giới hạn 5 cũng giữ cho SOS cuối tuyến không phải chờ quá lâu.

**E2. Hỏi:** Vì sao cứu hộ nhân 3, hàng nhân 1, phạt 900 giây? Số này ở đâu ra?
**Trả lời:** Là **tham số demo**, có ghi rõ trong `docs/rule-routing.md` V2.2 và V2.7:
- ×3: chờ cứu người tệ gấp ba chờ hàng;
- 900 giây: chi phí ước lượng của một chuyến giao bổ sung;
- 8/4/2/1: trọng số P1–P4;
- √(số người): tăng theo số người nhưng chậm dần, để một hộ đông người không lấn át mọi thứ.

Từ 2026-12-15 một tuyến chỉ chứa SOS cùng một nhu cầu, nên trọng số "cả hai" (`4t`) chỉ còn cho nhiệm vụ `COMBINED` cũ; tuyến mới dùng `3t` (cứu hộ) hoặc `t + 900 × phần hàng thiếu` (cứu trợ).

Quan trọng hơn trọng số là **thứ tự tiêu chí**: tổng thời gian tới các SOS khẩn được so **trước** mọi điểm số. Nên dù trọng số có chỉnh sai, hệ thống vẫn không bao giờ hy sinh ca khẩn để đi giao hàng.
**Bị dồn tiếp:** "Tổng thời gian tới SOS khẩn nhỏ nhất vẫn có thể làm một người chờ rất lâu?" → Đúng, không có giới hạn chờ tối đa cho từng người (V2.5 tự nhận). Đó là lý do mỗi tuyến chỉ có một P1; ca P1 thứ hai phải giao đội khác.

**E2b. Hỏi:** Vì sao tách cứu hộ và cứu trợ thành hai SOS, không để một đội vừa cứu người vừa chở hàng?
**Trả lời:** Hai việc có độ gấp khác nhau. Cứu hộ là đưa đội đến cứu người, phải đi thẳng; cứu trợ là chở hàng, phải ghé kho lấy hàng trước. Gộp chung thì hoặc ca nguy hiểm bị chậm vì ghé kho, hoặc hàng bị treo "giao sau". Nên người dân vẫn được tick cả hai, nhưng khi xác minh, SOS giữ phần cứu hộ và phần hàng thành một SOS cứu trợ con đã xác minh, có mã tra cứu riêng (`split_from_request_id`). Tuyến cứu hộ không có điểm kho; tuyến cứu trợ giữ điểm lấy hàng; gộp lẫn hai loại trả `409 ROUTE_NEEDS_MIXED`. Cờ nguy hiểm tính mạng vẫn là ô riêng do người báo khai; SOS cứu hộ không bắt buộc có cờ này.
**Ở đâu:** `response/src/operations/request-need-split.ts` (`splitRequestNeed`, `correctRequestNeeds`), `missions/route-priority.ts` (`assertSingleNeedGroup`), migration `AddRequestSplit1797200000000`.
**Bị dồn tiếp:** "Sao không tạo 2 SOS con và đóng SOS gốc?" → Giữ SOS gốc cho phần cứu hộ để không đổi mã người dân đang cầm, không mất lịch sử xác minh và nhiệm vụ đã giao; chỉ phần hàng sang SOS mới. Hai SOS liên kết hai chiều, người dân thấy cả hai.

**E3. Hỏi:** Ma trận OSRM có hướng. Vì sao không lấy trung bình hai chiều cho gọn?
**Trả lời:** Đường một chiều có thể làm A→B là 2 phút nhưng B→A là 10 phút. Lấy trung bình là sai thực tế, nên code ghi chú "Never symmetrize one-way roads". Chỉ cần mỗi chặng thật sự đi qua có đường; không có giới hạn khoảng cách giữa hai SOS (giới hạn 8 km đường chim bay đã bỏ ngày 2026-12-15).

**E4. Hỏi:** OSRM công cộng mà sập hoặc chặn thì sao? Có dùng đường thẳng thay thế không?
**Trả lời:** **Không bao giờ** dùng đường thẳng, vì đường thẳng qua sông hay qua núi sẽ cho kết quả sai mà trông vẫn hợp lý. OSRM lỗi thì báo "Chưa tính được tuyến". Điều phối viên vẫn giao từng SOS được ("Giao ngay, không tính tuyến"). Code giãn cách khoảng 1,1 giây giữa hai lần gọi OSRM và chờ tối đa 20 giây. Có thể đổi sang OSRM tự host bằng `C48_ROUTING_URL`.
**Ở đâu:** `response/src/missions/road-router.ts`.
**Bị dồn tiếp:** "OSRM có biết đường nào đang ngập không?" → Không. Đây là giới hạn lớn nhất của mô hình (V2.1 tự nhận). Hướng cải tiến: thêm lớp đường cấm từ báo cáo hiện trường, hoặc dùng profile OSRM riêng.

**E5. Hỏi:** Tính tuyến mất 6–11 giây, sao không làm ngay trong request?
**Trả lời:** Một bản nháp tuyến là bản ghi `mission_draft` (`QUEUED` → `COMPUTING` → `READY` / `FAILED` → `OFFERED`). Worker `tick()` xử lý nền. Worker dùng `claim_token` và `retry_at`, nên hai worker không làm trùng một bản nháp và bản nháp lỗi được thử lại. Request HTTP trả ngay; Web hỏi lại cho tới khi `READY`. Trước khi giao, hệ thống kiểm tra lại đội, hàng và phiên bản SOS (snapshot).
**Ở đâu:** `response/src/missions/mission-routing.service.ts` (`create`, `tick`, `offer`), migration `AddMissionRouting1796080000000.ts`.

**E6. Hỏi:** Đội đi được nửa tuyến thì một SOS trong tuyến báo "Đã an toàn". Chuyện gì xảy ra?
**Trả lời:**
- Điểm đó chuyển `CANCELLED`. Các điểm đã xong giữ nguyên kết quả.
- Phần tuyến còn lại được tính lại từ vị trí mới nhất của đội.
- Mỗi tuyến chỉ có tối đa một điểm đang `EN_ROUTE` hoặc `ON_SCENE`, nhờ unique index một phần `mission_stop_one_current_uq`.
- Nếu không còn điểm SOS nào thì nhiệm vụ cũng bị hủy.
**Ở đâu:** `response/src/resolution/request-resolution-finalizer.service.ts` (khoảng dòng 270–285).

**E7. Hỏi:** Giới hạn 5 SOS mỗi tuyến được kiểm ở đâu? Gọi thẳng API thì có lách được không?
**Trả lời:** Kiểm ở hai tầng. Code: `optimizeRoute` ném `ROUTE_GROUP_INVALID`. Database: trigger `enforce_mission_stop_limit` khóa dòng `mission` rồi đếm, quá 5 thì báo lỗi `23514`. Thêm CHECK `sequence BETWEEN 1 AND 6`. Gọi thẳng API cũng không vượt được.

---

## F. Tiến độ nhiệm vụ và đóng SOS

**F1. Hỏi:** Đội bấm "Hoàn thành" hai lần vì mạng chậm thì có tạo hai sự kiện không?
**Trả lời:** Không. Mỗi lệnh có `Idempotency-Key`. Bảng `idempotency_record` có khóa chính `(scope_key, command, idempotency_key)` và lưu `request_hash`: gửi lại cùng nội dung thì nhận lại kết quả cũ kèm header `Idempotent-Replay`; dùng cùng khóa cho nội dung khác thì bị từ chối. Ngoài ra, chuyển trạng thái chỉ hợp lệ theo bảng `transitions` (`missionTransitionAllowed`).
**Ở đâu:** `docs/backend/schema/response.sql` (`idempotency_record`), `response/src/missions/missions.helpers.ts`, `backend/scripts/smoke/test-idempotency.mjs`.
**Bị dồn tiếp:** "Bảng idempotency phình mãi?" → Có job dọn theo `created_at`, cùng `fillfactor 70` và autovacuum mạnh. Chỉ chia phân vùng (partition) khi khoảng 1 triệu dòng mỗi ngày (6.4 ghi là hoãn).

**F2. Hỏi:** Mobile mất mạng giữa chừng thì lệnh "Đã tới hiện trường" mất?
**Trả lời:** Mobile lưu lệnh đang chờ vào SecureStore (chia nhỏ vì giới hạn kích thước, tối đa 16 mảnh × 1.200 byte), kèm Idempotency-Key cố định, rồi gửi lại khi có mạng. Nhờ khóa cố định nên gửi lại không tạo bản ghi trùng.
**Ở đâu:** `mobile/src/utils/secureStore.ts` (`saveSecureJson`, `PENDING_MISSION_TRANSITION`).

**F3. Hỏi:** Tự đóng SOS: máy tự quyết định thì có trái nguyên tắc "con người quyết định" không?
**Trả lời:** Không, vì quyết định đã do con người đưa ra: đội báo hoàn thành và có kết quả. Hệ thống chỉ ghi nhận hệ quả khi đủ điều kiện:
- SOS đang `TRIAGED`, có nhiệm vụ `COMPLETED` trong **cùng chu kỳ**;
- Logistics xác nhận không còn hàng chưa giao;
- không có phần hàng giao sau.

Thiếu điều kiện nào thì SOS ở lại hàng đợi chờ người xem.
**Ở đâu:** `response/src/resolution/request-resolution.candidates.ts` (`automaticCandidatesSql`).

**F4. Hỏi:** Vì sao cần `work_cycle`? Chỉ dùng trạng thái SOS là đủ chứ?
**Trả lời:** SOS có thể được mở lại (ví dụ nước dâng lần hai). Nếu không có chu kỳ thì nhiệm vụ `COMPLETED` **của lần trước** sẽ làm SOS mới mở lại tự đóng ngay. Chu kỳ tách dữ liệu từng đợt: nhiệm vụ, điểm dừng (`UNIQUE(mission_id, request_id, work_cycle)`), nhu cầu hàng và quyết định đóng.

---

## G. Hàng hóa và kho

**G1. Hỏi:** Tồn kho là một con số. Vì sao không `UPDATE stock SET quantity = quantity - 5` cho đơn giản?
**Trả lời:** Vì cần **sổ cái**. Mọi thay đổi là một dòng `stock_movement` chỉ được thêm (có trigger chặn UPDATE, DELETE, TRUNCATE). Trigger `apply_stock_movement()` (SECURITY DEFINER) cộng phần thay đổi vào `stock_balance`. Role của ứng dụng **không có quyền UPDATE** trên `stock_balance`. Lợi ích:
- kiểm toán được từng đơn vị hàng đi đâu;
- `operation_ref` duy nhất chặn trừ kho hai lần;
- có thể đối soát `stock_balance` với tổng các movement bằng test.

Đầu tiên nhóm từng để sổ và số dư độc lập, và đã tái hiện được lỗi `OPENING +500` mà số dư không đổi; trigger là cách sửa (mục 6.1).
**Ở đâu:** `docs/backend/04-logistics-api.md` (Stock rule), `docs/backend/schema/logistics.sql`, `docs/backend/01-schema-review.md` DB-03 và §6.1.
**Bị dồn tiếp:** "Sao không dùng `SELECT … FOR UPDATE` trên số dư?" → PostgreSQL yêu cầu quyền UPDATE để khóa dòng kiểu đó, mà app cố ý không có quyền này. Trigger cập nhật dòng đã tự tuần tự hóa các thay đổi cạnh tranh. Các dòng số dư được tạo trước theo thứ tự `(warehouse_id, item_id)` để tránh deadlock.

**G2. Hỏi:** `on_hand`, `reserved`, `available` khác nhau thế nào? Có lúc nào âm không?
**Trả lời:** `on_hand` là số có trong kho, `reserved` là số đã giữ cho nhiệm vụ, `available = on_hand − reserved`. Database có CHECK `on_hand ≥ 0`, `reserved ≥ 0`, `reserved ≤ on_hand`; vi phạm thì thành lỗi `STOCK_INSUFFICIENT`. Kể cả code có lỗi, database vẫn chặn.

**G3. Hỏi:** Số lượng là `numeric(18,3)`. Sao không lưu số nguyên đơn vị nhỏ nhất (gram, ml) như tiền tệ?
**Trả lời:** Đã cân nhắc và bác bỏ (6.4). `numeric(18,3)` cộng `unit.scale` (kg có lẻ, cái thì không) dễ đọc trong báo cáo và API, tránh sai số float. API gửi số dạng **chuỗi thập phân**, code tính bằng BigInt (`quantityUnits`) nên không lệch số.
**Bị dồn tiếp:** "Scale nằm ở `unit` chứ không ở `item`?" → Đúng, vì scale do đơn vị quyết định. Để ở `item` thì vi phạm 3NF và có thể mâu thuẫn với đơn vị (DB-08).

**G4. Hỏi:** Mã nhận hàng 6 số lưu thế nào? Nhân viên kho nhìn thấy không?
**Trả lời:** Mã chỉ hiện cho đội (đội trưởng và thành viên). Hàng đợi của kho **không bao giờ** chứa mã, SOS, vị trí hay số người. Nhân viên kho phải nhập mã do đội đọc; sai thì `SUPPLY_CODE_MISMATCH`, quá hạn thì `SUPPLY_REQUEST_EXPIRED`.
**Bị dồn tiếp (điểm yếu):** Mã 6 số đang lưu dạng **chưa băm** trong cột `pickup_code` (khác với mã theo dõi SOS đã băm). Nên tự nhận và nêu hướng sửa: băm mã, giới hạn số lần nhập sai, hết hạn ngắn.

**G5. Hỏi:** Số lượng hàng cho một SOS ai quyết định? Đội trưởng xin 1.000 kg gạo thì sao?
**Trả lời:** Người dân không nhập số lượng. Số lượng do định mức tính (`need-estimate.ts`). AI chỉ chọn **mã mặt hàng**: schema JSON gửi Gemini là `enum` các mã có trong danh mục, không có trường số lượng. Mọi yêu cầu bị chặn bởi trần: lớn nhất của (5 kg hoặc 10 đơn vị; 3 lần ước tính; số ước tính đã lưu), không quá 1.000. Vượt trần thì `QUANTITY_OVER_LIMIT`. Test G19 kiểm đúng ca SOS 2 người xin 1.000 kg.
**Ở đâu:** `logistics/src/needs/need-estimate.ts`, `need-quantity-cap.ts`, `logistics/src/need-extraction/need-extraction.logic.ts`, `backend/scripts/dev/retest-evening-flows.mjs` (G19).
**Bị dồn tiếp:** "Định mức 3 lít nước mỗi người lớn là cho bao lâu?" → Định mức không gắn khoảng thời gian; đây là một lần cấp theo số liệu demo. Triển khai thật cần chuẩn của Sphere hoặc cơ quan phòng chống thiên tai, và thêm số ngày.

**G6. Hỏi:** Kho có 60, ba SOS cần 50/30/20. Chia thế nào cho công bằng?
**Trả lời:** Chia theo tỉ lệ, phần lẻ theo **phương pháp phần dư lớn nhất** (Hamilton), tính bằng số nguyên, hòa thì theo thứ tự điểm trên tuyến: 30/18/12. Phần thiếu vẫn là nhu cầu mở và hiện ở "thiếu hụt hàng" để quản lý vận hành mở đợt quyên góp.
**Ở đâu:** `logistics/src/supply-requests/route-allocation.ts`, test `backend/apps/logistics/test/route-allocation.spec.ts`.
**Bị dồn tiếp:** "Chia theo tỉ lệ thì P1 và P4 như nhau?" → Đúng, chia không xét mức ưu tiên. Ưu tiên đã thể hiện ở bước chọn SOS nào lấy hàng và thứ tự trên tuyến. Có thể đổi sang chia có trọng số nếu cần.

**G7. Hỏi:** Đội lấy hàng xong mà nhiệm vụ thất bại, hàng nằm đâu?
**Trả lời:** Hàng vẫn ở chỗ đội (đã xuất kho, chưa giao). Nhiệm vụ không thể `COMPLETED` khi còn hàng chưa giao (`ROUTE_DELIVERY_REQUIRED`) và không thể hủy (`UNSETTLED_ISSUED_GOODS`). Đội tạo yêu cầu trả; một quản lý vận hành **khác người yêu cầu** đếm và xác nhận; movement `RETURN` cộng lại vào kho. Database bắt buộc `delivered + returned ≤ issued`.
**Bị dồn tiếp:** "Mất hoặc hỏng một phần thì sao?" → Chưa có chính sách; phần chênh lệch được để chờ xử lý, không được duyệt như trả đủ (tự nhận trong 04 §333).

---

## H. Quyên góp (phần phụ)

**H1. Hỏi:** Người đếm cũng là người duyệt thì gian lận được. Chặn ở đâu?
**Trả lời:** Ở hai tầng: service và trigger trên `receipt_review` / `receipt_count`, kiểm cả hai chiều. Người duyệt phải khác mọi người đã đếm. Điều chỉnh kho cũng vậy (`assertIndependentAdjustmentReviewer`). Khiếu nại đếm lại: người đếm lại phải khác người cho phép đếm lại, và kết quả đếm lại là **cuối cùng** (quyết định 2026-12-11).
**Ở đâu:** `docs/backend/01-schema-review.md` §6.1, `logistics/src/receipts/`, `logistics/src/stock/stock.helpers.ts`.

**H2. Hỏi:** Vì sao số đếm lưu thành nhiều bản (revision) mà không sửa đè?
**Trả lời:** DB-01: số đếm phải bất biến để đếm lại mà vẫn giữ bản cũ. Dùng mẫu header cộng revision: `receipt_count(receipt_id, revision)`, khóa chính tự nhiên, trigger chặn sửa. Hàng đếm được khác với khai báo vẫn được ghi, không bị bỏ.

---

## I. Tài khoản và bảo mật

**I1. Hỏi:** Mật khẩu băm bằng gì? Vì sao không dùng bcrypt?
**Trả lời:** Argon2id, thuật toán thắng Password Hashing Competition và được OWASP khuyến nghị. Argon2id tốn bộ nhớ nên chống tấn công bằng GPU tốt hơn bcrypt.
**Ở đâu:** `identity/src/auth/`.

**I2. Hỏi:** Token bị lộ thì sao? Khóa tài khoản thì bao lâu sau mới hết hiệu lực?
**Trả lời:**
- Access token sống ngắn. Refresh token xoay vòng theo **họ** (`session_family`): dùng lại một refresh token cũ thì cả họ bị thu hồi (phát hiện bị đánh cắp).
- `app_user.authz_version` là rào chặn: khóa tài khoản hoặc đổi quyền thì tăng phiên bản, token cũ hết hiệu lực khi introspect.
- Nhóm đã tái hiện lỗi "người bị khóa vẫn dùng refresh token tới 7 ngày" và đã sửa (6.1).
**Ở đâu:** `docs/backend/02-identity-api.md`, `docs/backend/01-schema-review.md` DB-04 và §6.1.

**I3. Hỏi:** Web dùng cookie thì có bị CSRF không?
**Trả lời:** Mọi lệnh ghi dùng cookie đều cần CSRF token, kể cả `POST /requests` của người dân đã đăng nhập. Mobile dùng Bearer token nên không bị CSRF.

**I4. Hỏi:** Role đặt trong code chứ không có bảng `role` / `permission`. Muốn thêm role mới thì phải sửa code?
**Trả lời:** Đúng, có chủ ý (DB-07). Danh mục role cố định và gắn chặt với luồng nghiệp vụ, nên ba bảng role/permission/role_permission chỉ thêm join mà không thêm linh hoạt. `role_grant.role_code` có CHECK; scope có kiểu rõ (`SYSTEM` hoặc `CAMPAIGN` với `campaign_id`) và CHECK về hình dạng. Thu hồi quyền ghi `revoked_at/by` để giữ lịch sử.
**Ở đâu:** `docs/backend/05-permissions.md`.
**Bị dồn tiếp:** "Admin tạo role khác thì scope là gì?" → Role do admin cấp mặc định là `SYSTEM`; chỉ điều phối viên tách thành chính và phụ (quyết định của người dùng).

**I5. Hỏi:** Ảnh bằng chứng lưu ở đâu? Lấy được link thì xem mãi được không?
**Trả lời:** Trên AWS: bucket S3 riêng tư, truy cập bằng IAM role của EC2 (trên máy không có access key). Link ký sẵn chỉ sống **60 giây**. Ảnh lớn hơn 2048 px được `sharp` thu nhỏ. Local dùng MinIO Community. Metadata lưu ở `evidence_metadata`, có dọn bản ghi upload dở sau 15 phút.
**Ở đâu:** `response/src/evidence/evidence.service.ts`, `docs/c48-deployment-architecture.md`.

**I6. Hỏi:** Số điện thoại trong database lưu dạng gì?
**Trả lời (tự nhận):** Lưu **rõ** (plaintext); MinIO Community không mã hóa khi lưu. Tài liệu (§5 của `01-schema-review.md`) ghi phải mã hóa ở tầng ổ đĩa (EBS encryption). Danh sách chỉ hiện số đã che; log không ghi thông tin cá nhân; metric không có nhãn cá nhân. Chính sách lưu giữ và xóa dữ liệu (retention) chưa có.

---

## J. Thiết kế database: "tại sao lại đặt như vậy?"

| # | Câu hỏi của hội đồng | Lý do của nhóm | Chỗ có thể bị bắt lỗi |
|---|---|---|---|
| J1 | Khóa chính là UUID, sao không `serial`? | Ba database độc lập vẫn sinh id không đụng nhau; id lộ ra URL không đoán được số lượng; client sinh trước được cho idempotency. | Tài liệu (§2) nói **UUIDv7** sinh trong app, nhưng code đang dùng `gen_random_uuid()` và `crypto.randomUUID()`, tức **v4**. Nên tự nhận: v4 ngẫu nhiên làm B-tree phân mảnh hơn khi bảng rất lớn; quy mô demo chưa ảnh hưởng. Một số id seed sinh bằng `md5` rồi chỉnh bit version để có giá trị cố định. |
| J2 | Trạng thái dùng `text` + CHECK hoặc DOMAIN, sao không dùng `ENUM` của PostgreSQL? | Thêm giá trị vào ENUM là thao tác migration rủi ro và khó gỡ; CHECK hay DOMAIN chỉ cần `ALTER`. `request_status` và `mission_status` là DOMAIN để dùng chung cho nhiều cột. | DOMAIN `request_status` có 12 giá trị. Phải giải thích được cả `DISPATCHED`, `IN_PROGRESS`, `CLOSED`, `CANCELLED` (xem mục 8.2 của `TEST_ACCOUNTS.md`). |
| J3 | Bảng danh mục (loại sự cố, kỹ năng, đơn vị) dùng mã chữ làm khóa chính? | DB-10: bảng nhỏ, mã bất biến, nhãn tiếng Việt đổi được; bỏ được một cột uuid, một index và một join. | Mã không được đổi sau khi dùng. |
| J4 | Vì sao tách `request_subject` khỏi `assistance_request` (quan hệ 1:1)? | DB-16: cột `geography` và thông tin liên lạc tách khỏi dòng hàng đợi được đọc rất nhiều. Số điện thoại người báo vẫn ở bảng chính vì index chống spam cần nó. | 1:1 thì phải join; nhóm chấp nhận đánh đổi. |
| J5 | `geography(Point, 4326)` hay `geometry`? | `geography` tính khoảng cách bằng **mét trên mặt cầu**, đúng cho `ST_DWithin` và `ST_Distance` mà không cần đổi hệ chiếu. SRID 4326 là WGS84, giống GPS. | `geography` chậm hơn `geometry`. Heatmap dùng hệ chiếu UTM 48N (EPSG:32648), trong khi Đà Nẵng nằm ở vùng 49N, nên có sai lệch nhỏ (§5 tự ghi). |
| J6 | `team_position` không có index GiST? | Vài trăm đội thì quét toàn bảng nhanh hơn việc duy trì GiST trên một dòng bị ghi liên tục. Nhóm đã đo; ngưỡng thêm GiST là khoảng 10.000 vị trí. | Hội đồng có thể hỏi số đo cụ thể: xem §3 và §6.2. |
| J7 | Vì sao có `version` trên bảng? | Khóa lạc quan: hai người sửa cùng lúc thì một người nhận 409 thay vì ghi đè im lặng. Chỉ có trên aggregate thay đổi được, không có trên bảng chỉ thêm. | — |
| J8 | Bảng chỉ được thêm (`request_event`, `mission_event`, `audit_log`, `stock_movement`, `verification_decision`, `contact_attempt`) | Trigger chặn UPDATE, DELETE **và TRUNCATE** (TRUNCATE từng lách được trigger, đã tái hiện và sửa), đồng thời REVOKE quyền của role app. Hai lớp vì superuser vẫn vượt được trigger. | Không xóa được dữ liệu thử nghiệm, nên phải reset cả database (`--reset`). Đó là chủ ý. |
| J9 | `jsonb` dùng ở đâu? Có lạm dụng không? | Quy ước: chỉ cho dữ liệu chụp nhanh (snapshot) hoặc không truy vấn theo cột: payload thông báo, before/after của audit, `mission.route_plan`, `mission_draft.input`. | `mission_stop.location` là `jsonb`, không phải `geography`. Lý do: tọa độ ở đây là bản chụp để vẽ, không truy vấn không gian. Nếu sau này cần tìm điểm dừng gần thì phải đổi kiểu. |
| J10 | `mission_request_projection` là gì? | Một **VIEW** gộp nhiệm vụ đơn và tuyến nhiều điểm thành "mỗi SOS một dòng nhiệm vụ". Code đếm, tự đóng và lịch sử dùng chung một cách đọc, không phải viết hai nhánh. | View không lưu dữ liệu; nếu chậm thì phải xem kế hoạch truy vấn. |
| J11 | Index cho hàng đợi | Thứ tự `(campaign_id, received_at, id)` khớp với phân trang keyset. Đo trên 200.000 SOS: 15,7 ms xuống 0,05 ms (§3). Có index một phần cho "việc đang mở" để index nhỏ dù lịch sử tăng. Cố ý **không** tạo index chỉ trên `status` (độ chọn lọc thấp). | Số đo là dữ liệu đã nằm trong cache, chưa đo khi dữ liệu nguội (§3 tự ghi). |
| J12 | Phân trang keyset, sao không `OFFSET`? | `OFFSET` càng về sau càng chậm và lệch khi có dòng mới chen vào. Keyset `(received_at, id) > (…)` là điều kiện của index. Cursor chứa `filter_hash`, đổi bộ lọc thì cursor cũ bị từ chối (`CURSOR_INVALID`). | Danh sách đội ứng viên phân trang trong bộ nhớ (đã xếp hạng sẵn), không phải keyset. |
| J13 | Một số khóa ngoại không có index? | Không bao giờ xóa cứng dòng cha nên không có quét khi xóa; cột không dùng để join hay lọc. Có danh sách cụ thể ở §3. | — |
| J14 | Quan hệ "mỗi đội một đội trưởng", "mỗi người một đội" | Unique index một phần trên `team_member` (DB-06). | — |
| J15 | Composite FK như `(verification_revision, request_id) → request_event(id, request_id)` | Bảo đảm nhiệm vụ gắn với **bản xác minh của đúng SOS đó**, không thể trỏ sang bản xác minh của SOS khác. Database tự kiểm, không cần code. | — |
| J16 | Bằng chứng đã kiểm database? | 96 câu kiểm ràng buộc (`docs/backend/schema/test-*.sql`), test tranh chấp chạy song song (`race-tests-*.sh`), `EXPLAIN ANALYZE` (`explain-*.sql`). | Các file này kiểm schema gốc ngày 2026-10; các migration sau đó được kiểm bằng Jest và smoke test, không phải bằng bộ SQL này. |

**Câu hỏi bẫy về database:**
- "Thế có đạt 3NF không?" → Phần lớn đạt. Có những chỗ **cố ý trùng dữ liệu** và đã ghi lý do: `distribution_id` trên dòng hàng (DB-13, có FK kiểm); số đếm cộng dồn trên `commitment` song song với tổng settlement (DB-14, có test đối soát); `campaign_status` cache trên đợt quyên góp (DB-17, khi Response chết vẫn hiện được).
- "ERD trong báo cáo có khớp database thật không?" → Sơ đồ Mermaid trong plan chỉ thể hiện **nghĩa nghiệp vụ**. Hợp đồng vật lý là `docs/backend/schema/*.sql` cộng các migration. Sơ đồ ERD nằm ở `docs/diagrams/c48-conceptual-erd.svg` và `docs/diagrams/erd/`. Bị hỏi thì nói rõ cái nào là khái niệm, cái nào là vật lý.

---

## K. Chuẩn thiết kế và code nằm ở đâu

| Hỏi | Trả lời ngắn | Ở đâu |
|---|---|---|
| Hợp đồng API ở đâu? Frontend biết kiểu dữ liệu bằng cách nào? | OpenAPI JSON cho từng service; Web sinh kiểu TypeScript từ đó. | `contracts/openapi/*.json`, `frontend/web/src/api/generated/*.ts`, `backend/scripts/contracts/` |
| Danh mục mã lỗi? | Mỗi mã có HTTP status và câu tiếng Việt; client xử lý theo **mã**, không theo câu chữ. | `docs/backend/07-error-catalog.md`, `backend/packages/technical/src/errors/` |
| Chuẩn ngôn ngữ? | Toàn bộ nội dung hiển thị (Web, Mobile, thông báo backend) là tiếng Việt; mã máy, tên trường, tài liệu kỹ thuật là tiếng Anh. | `AGENTS.md` (Mandatory Vietnamese language policy) |
| Chuẩn giao diện Web? | Danh sách dạng **bảng dữ liệu**, một dòng một bản ghi, cột "Thao tác" ở cuối, phân trang chung `useCursorNav` + `Pager`, không cho chọn số dòng mỗi trang; token màu và khoảng cách thống nhất với Mobile. | `docs/frontend-web-ui-rules.md`, `docs/frontend-web-review-checklist.md`, `docs/mobile-review-checklist.md`, mẫu `frontend/web/src/features/coordinator/CampaignHotspots.tsx` |
| Ma trận phân quyền? | Role × quyền × scope, cột chứa thông tin cá nhân. | `docs/backend/05-permissions.md` |
| Truy vết yêu cầu (UR/FR/NFR/UC/TC)? | Bảng truy vết từ yêu cầu đến API và bằng chứng kiểm. | `docs/backend/T19-traceability.md` (bản chụp ngày 2026-10-16), `docs/c48-technology-and-delivery-plan.md` |
| So sánh công nghệ? | NestJS so với Spring Boot, Django/DRF, FastAPI, Flask; PostgreSQL/PostGIS so với các lựa chọn khác; TypeORM so với Prisma, Drizzle. | `docs/c48-technology-and-delivery-plan.md` (bản tiếng Việt `…-vi.md`) |
| Sơ đồ use case, kiến trúc, ERD? | draw.io kèm SVG. | `docs/diagrams/*.drawio` / `*.svg`, `docs/diagrams/deployment/`, `docs/diagrams/erd/` |
| Luật tính tuyến? | V2.1, có bảng ca kiểm T34–T45. | `docs/rule-routing.md` (giới hạn 2 km trong đó đã cũ, code dùng 10 km) |
| Test ở đâu? | Jest backend: khoảng 195 file trong `backend/apps/*/test` (lần chạy ngày 2026-12-13: 1.358 test đạt, 8 bỏ qua). Web: 51 file trong `frontend/web/tests` (204 test đạt). Smoke gọi API thật: `backend/scripts/smoke/`. Kiểm luồng: `backend/scripts/dev/check-*.mjs`. Tải: `backend/test/k6/`. | — |
| CI/CD? | GitHub Actions: `deploy.yml` (test → build image → deploy), `seed-check.yml`, `reset-demo.yml`, `build-ios-ipa.yml`. Image được build trên CI, không build trên máy cá nhân. | `.github/workflows/` |
| Vận hành? | Prometheus, Alertmanager, Grafana (profile `observability`, chỉ mở trên loopback); backup và khôi phục qua S3; runbook. | `docs/c48-deployment-architecture.md`, `docs/c48-deployment-runbook.md`, `backend/scripts/deploy/` |
| Cấu trúc code backend? | Mỗi module NestJS gồm `*.controller.ts` (HTTP, guard), `*.dto.ts` (class-validator), `*.service.ts` (nghiệp vụ, transaction), `*.helpers.ts` (hàm thuần, dễ test), migrations TypeORM viết SQL tay. Phần dùng chung nằm ở `backend/packages/technical`. | `backend/apps/<service>/src/<module>/` |

**K-bẫy. Hỏi:** "Migration viết SQL tay trong TypeORM, sao không dùng `synchronize` cho nhanh?" → `synchronize` có thể xóa cột trên production và không diễn tả được trigger, DOMAIN, index một phần hay GRANT. Plan bắt buộc dùng migration.

---

## L. Hiệu năng và kiểm thử tải

**L1. Hỏi:** Hệ thống chịu được bao nhiêu SOS mỗi giây?
**Trả lời (trung thực):** **Chưa có con số năng lực đã được chứng minh.** Lần chạy k6 ngày 2026-11-23 trên một EC2 `t3.medium` (20 người dùng ảo, khoảng 100 request/giây, p95 khoảng 271 ms) có **49,71% request lỗi**. Lỗi do cách dựng bài test: mọi request đi từ một IP loopback nên dính giới hạn của nginx (429); một token dùng cho cả lần chạy nên hết hạn (401). Lỗi không đến từ năng lực máy: CPU cao nhất 74,7%, pool kết nối database không có client phải chờ. Báo cáo tự ghi "not a pass".
**Ở đâu:** `docs/c48-k6-report-2026-11-23.md`.
**Bị dồn tiếp:** "Vậy sao em nói hệ thống đáp ứng?" → Chỉ nói được: với 100 request/giây, độ trễ dưới 300 ms và máy còn dư tài nguyên. Muốn kết luận thì phải chạy lại với nhiều IP và token được làm mới.

**L2. Hỏi:** Web hỏi lại server 3 giây một lần; 50 điều phối viên cùng mở thì sao?
**Trả lời:** 50 người / 3 giây ≈ 17 request/giây cho hàng đợi. Truy vấn hàng đợi đi theo index keyset (khoảng 0,05 ms ở mức database), có `LIMIT`. Người dân theo dõi SOS thì dùng SSE + `LISTEN/NOTIFY`, chỉ báo khi có thay đổi. Chưa đo tải riêng cho việc hỏi lại này.

---

## M. Câu hỏi bẫy tổng hợp

1. **"AI có quyết định gì không?"** → Không. Gợi ý ưu tiên phải được người duyệt; chọn mặt hàng chỉ trong danh mục và không có số lượng; không sắp xếp hàng đợi, không giao đội.
2. **"Nếu tắt hết AI thì hệ thống còn chạy không?"** → Còn. Gửi SOS, xác minh, giao đội, tính tuyến, tính hàng đều không cần AI. SOS seed có sẵn gợi ý mẫu, gắn nhãn `DEMO_FIXTURE`, không phải kết quả của Gemini.
3. **"Hệ thống tự động giao đội nhì khi đội từ chối?"** → Không còn: công tắc tự giao đã bị bỏ. Hiện chỉ có nút giao "đội đề xuất tiếp theo" bằng một bấm.
4. **"Điều phối viên phụ thấy được SOS ngoài chiến dịch của mình không?"** → Không. Chưa chọn chiến dịch thì danh sách rỗng, thao tác trả 403. Chọn tối đa 3 chiến dịch, phiên hết hạn sau 60 phút không hoạt động.
5. **"Báo hộ (SOS do người khác báo thay) có cần người thứ hai xác nhận không?"** → Không (quyết định 2026-12-10); đi cùng luồng xác minh như tự báo. Luồng hạn mức và cờ hoạt động chỉ để thông tin.
6. **"Đồng hồ máy chủ lệch thì sao?"** → Mọi mốc thời gian là `timestamptz` UTC lấy từ database (`now()`, `statement_timestamp()`). Thời gian thiết bị ghi ở cột riêng (`captured_at`, `occurred_at`). Kiểm tra vị trí 30 phút dùng giờ của database.
7. **"Repository công khai, có lộ mật khẩu không?"** → Không lưu mật khẩu hay khóa trong repo. Mật khẩu seed lấy từ `SEED_PASSWORD` trong `.env`. Trên AWS dùng IAM role.
8. **"Nếu demo hỏng giữa chừng?"** → Mục 5 của `TEST_ACCOUNTS.md` có phương án dự phòng cho từng bước.

---

## N. Những điểm yếu nên chủ động nói trước

| Điểm yếu | Câu nói gợi ý |
|---|---|
| Một máy EC2, không HA | "Phạm vi đồ án; có backup S3 và lệnh khôi phục; kiến trúc tách được máy." |
| OSRM công cộng, không biết đường ngập | "Không bao giờ dùng đường thẳng thay thế; triển khai thật cần tự host OSRM và lớp đường cấm." |
| Trọng số, định mức là số demo | "Thứ tự tiêu chí bảo vệ ca khẩn bất kể trọng số; tham số cần chuyên gia hiệu chỉnh." |
| Load test chưa đạt | "Lỗi do cách dựng bài test, đã phân tích nguyên nhân; chưa khẳng định năng lực." |
| Thông tin cá nhân lưu rõ, mã nhận hàng chưa băm | "Đã liệt kê cột nhạy cảm; hướng sửa: mã hóa ổ đĩa, băm mã, chính sách retention." |
| UUID v4 thay vì v7 như tài liệu | "Quy mô demo chưa ảnh hưởng; đổi sang v7 chỉ cần đổi hàm sinh id." |
| Vị trí đội không có lịch sử | "Lịch sử tiến độ có trong `mission_event`; thêm bảng lịch sử vị trí khi cần điều tra." |
| Vùng chiến dịch là hình tròn | "Đơn giản hóa; đổi sang polygon dùng `ST_Covers`, không đổi luồng." |
