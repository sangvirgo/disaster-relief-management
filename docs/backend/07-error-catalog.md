# 07 — Error code catalog (single source for the Vietnamese messages)

Every error the API can return has one row here. The implementation loads this table into each service's message catalog; **a CI test fails if a thrown `code` is missing from the catalog, or a catalog `message` is empty/English** (00 §5). `field_errors` codes (e.g. `PHONE_INVALID`) are listed with HTTP `400` and appear under `VALIDATION_FAILED`. Messages never contain PII, identifiers or internal terms. Owner = the service that raises the code (shared codes exist in all three).

| code | HTTP | Owner | Vietnamese message |
|---|---|---|---|
| `VALIDATION_FAILED` | 400 | shared | Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường được đánh dấu. |
| `CURSOR_INVALID` | 400 | shared | Dữ liệu phân trang không còn hợp lệ. Vui lòng tải lại danh sách. |
| `IDEMPOTENCY_KEY_INVALID` | 400 | shared | Mã yêu cầu không hợp lệ. |
| `TOO_MANY_LINES` | 400 | shared | Số dòng vượt quá giới hạn cho phép trong một thao tác (tối đa 50). |
| `UNAUTHENTICATED` | 401 | shared | Bạn cần đăng nhập để thực hiện thao tác này. |
| `SESSION_EXPIRED` | 401 | shared | Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại. |
| `PASSWORD_CHANGE_REQUIRED` | 403 | shared | Cần đổi mật khẩu tạm trước khi sử dụng tài khoản. |
| `FORBIDDEN` | 403 | shared | Bạn không có quyền thực hiện thao tác này. |
| `CSRF_INVALID` | 403 | shared | Yêu cầu không hợp lệ hoặc đã hết hạn. Vui lòng tải lại trang. |
| `NOT_FOUND` | 404 | shared | Không tìm thấy dữ liệu yêu cầu. |
| `VERSION_CONFLICT` | 409 | shared | Dữ liệu đã được cập nhật. Vui lòng tải lại trước khi tiếp tục. |
| `IDEMPOTENCY_KEY_REUSED` | 409 | shared | Mã yêu cầu đã được dùng cho nội dung khác. |
| `STATE_TRANSITION_INVALID` | 409 | shared | Trạng thái hiện tại không cho phép thao tác này. |
| `PAYLOAD_TOO_LARGE` | 413 | shared | Tệp hoặc nội dung vượt quá giới hạn cho phép. |
| `LENGTH_REQUIRED` | 411 | shared | Yêu cầu tải tệp thiếu thông tin kích thước. |
| `UNSUPPORTED_MEDIA` | 415 | shared | Định dạng tệp không được hỗ trợ. |
| `RATE_LIMITED` | 429 | shared | Bạn thao tác quá nhanh. Vui lòng thử lại sau. |
| `SOS_RATE_CEILING` | 429 | Response | Hệ thống đang quá tải yêu cầu từ địa chỉ của bạn. Nếu đang nguy hiểm, hãy gọi 113/114/115 rồi thử lại sau. |
| `INTERNAL_ERROR` | 500 | shared | Hệ thống gặp lỗi. Vui lòng thử lại sau. |
| `IDENTITY_UNAVAILABLE` | 503 | shared | Dịch vụ tài khoản tạm thời không khả dụng. Vui lòng thử lại. |
| `RESPONSE_UNAVAILABLE` | 503 | shared | Dịch vụ tiếp nhận và điều phối tạm thời không khả dụng. Vui lòng thử lại. |
| `LOGISTICS_UNAVAILABLE` | 503 | shared | Dịch vụ vật tư tạm thời không khả dụng. Vui lòng thử lại. |
| `STORAGE_UNAVAILABLE` | 503 | shared | Kho lưu trữ tệp tạm thời không khả dụng. Yêu cầu của bạn vẫn được giữ. |
| `LOCK_TIMEOUT` | 503 | shared | Hệ thống đang bận xử lý dữ liệu này. Vui lòng thử lại. |
| `AI_CONSOLE_UNAUTHORIZED` | 401 | Response | Thông tin xác thực bảng điều khiển AI không hợp lệ. |
| `AI_CONSOLE_FORBIDDEN` | 403 | Response | Tài khoản Grafana này không được phép điều khiển AI. |
| `AI_CONSOLE_INVALID_INPUT` | 400 | Response | Thao tác hoặc giá trị điều khiển AI không hợp lệ. |
| `AI_CONSOLE_UNAVAILABLE` | 503 | Response | Bảng điều khiển AI chưa sẵn sàng. |
| `AI_MODEL_NOT_ALLOWED` | 400 | Response | Mô hình Ollama không có trong danh sách cho phép. |
| `AI_MODEL_NOT_INSTALLED` | 409 | Response | Mô hình Ollama chưa được tải về máy chủ. |
| `AI_MODEL_TOO_LARGE` | 409 | Response | Mô hình Ollama vượt giới hạn dung lượng 1 GiB. |
| `AI_OLLAMA_UNAVAILABLE` | 409 | Response | Chưa thể kết nối với Ollama. |
| `AI_SHADOW_MODEL_UNAVAILABLE` | 409 | Response | Cần thêm một mô hình Ollama để chạy so sánh bóng. |
| `AI_GEMINI_UNAVAILABLE` | 409 | Response | Chưa cấu hình khóa truy cập Gemini hợp lệ. |
| `AI_COMPARISON_MODELS_INVALID` | 400 | Response | Hãy chọn hai mô hình khác nhau để so sánh. |
| `AI_COMPARISON_PROVIDER_UNAVAILABLE` | 409 | Response | Chưa cấu hình đủ hai mô hình để so sánh. |
| `AI_COMPARISON_BUSY` | 409 | Response | Đang có lượt so sánh khác. Vui lòng thử lại sau. |
| `AI_COMPARISON_SOS_NOT_FOUND` | 404 | Response | Không tìm thấy yêu cầu SOS. |
| `AI_COMPARISON_NOT_FOUND` | 404 | Response | Không tìm thấy kết quả của lượt so sánh. |
| **Identity** | | | |
| `INVALID_CREDENTIALS` | 401 | Identity | Tên đăng nhập hoặc mật khẩu không đúng. |
| `REFRESH_REUSED` | 401 | Identity | Phiên đăng nhập không còn an toàn. Vui lòng đăng nhập lại. |
| `REFRESH_RACE` | 409 | Identity | Phiên đang được làm mới ở nơi khác. Vui lòng thử lại. |
| `PASSWORD_WEAK` | 400 | Identity | Mật khẩu chưa đủ mạnh (tối thiểu 10 ký tự, không phổ biến). |
| `SCOPE_INVALID` | 400 | Identity | Phạm vi quyền không hợp lệ. |
| `USERNAME_TAKEN` | 409 | Identity | Tên đăng nhập đã được sử dụng. |
| `EMAIL_TAKEN` | 409 | Identity | Địa chỉ email đã được sử dụng. |
| `REGISTRATION_EXPIRED` | 410 | Identity | Phiên đăng ký đã hết hạn. Vui lòng đăng ký lại. |
| `EMAIL_OTP_INVALID` | 400 | Identity | Mã xác minh email không hợp lệ hoặc đã hết hạn. |
| `EMAIL_OTP_UNAVAILABLE` | 503 | Identity | Dịch vụ gửi mã email tạm thời chưa sẵn sàng. Vui lòng thử lại sau. |
| `PASSWORD_RESET_CODE_INVALID` | 400 | Identity | Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. |
| `PASSWORD_RESET_GOOGLE_ONLY` | 409 | Identity | Email này đang đăng nhập bằng Google. Hãy tiếp tục bằng Google. |
| `GOOGLE_LOGIN_UNAVAILABLE` | 503 | Identity | Đăng nhập Google chưa được cấu hình. Vui lòng thử bằng tài khoản và mật khẩu. |
| `GOOGLE_TOKEN_INVALID` | 401 | Identity | Phiên xác thực Google không hợp lệ hoặc đã hết hạn. Vui lòng thử lại. |
| `GOOGLE_ACCOUNT_LINK_REQUIRED` | 409 | Identity | Email này đã có tài khoản. Hãy đăng nhập bằng tài khoản hiện có rồi liên kết Google trong phần bảo mật. |
| `GOOGLE_IDENTITY_IN_USE` | 409 | Identity | Tài khoản Google này đã được liên kết với người dùng khác. |
| `GOOGLE_ALREADY_LINKED` | 409 | Identity | Tài khoản đã có một tài khoản Google được liên kết. |
| `SESSION_REAUTH_REQUIRED` | 403 | Identity | Vui lòng đăng nhập lại trước khi liên kết Google. |
| `LAST_ADMIN` | 409 | Identity | Không thể thực hiện vì đây là quản trị viên cuối cùng. |
| `GRANT_EXISTS` | 409 | Identity | Quyền này đã được cấp cho người dùng. |
| **Response — intake / tracking** | | | |
| `COORDINATES_OUT_OF_RANGE` | 400 | Response | Tọa độ không hợp lệ. |
| `ACCURACY_REQUIRED` | 400 | Response | Vị trí GPS cần có độ chính xác và thời điểm ghi nhận. |
| `PEOPLE_AFFECTED_OUT_OF_RANGE` | 400 | Response | Số người cần hỗ trợ không hợp lệ. |
| `AT_LEAST_ONE_NEED_REQUIRED` | 400 | Response | Hãy chọn cần cứu hộ, cần hàng cứu trợ hoặc cả hai. |
| `VULNERABLE_COUNT_EXCEEDS_TOTAL` | 400 | Response | Tổng số trẻ em và người cao tuổi không được lớn hơn tổng số người cần hỗ trợ. |
| `PHONE_INVALID` | 400 | Response | Số điện thoại không hợp lệ. |
| `PHONE_REQUIRED_FOR_GUEST` | 400 | Response | Số điện thoại là bắt buộc khi gửi SOS ẩn danh. |
| `CATEGORY_UNKNOWN` | 400 | Response | Loại sự cố không hợp lệ. |
| `RELATIONSHIP_REQUIRED` | 400 | Response | Vui lòng cho biết mối quan hệ với người cần hỗ trợ. |
| `TRACKING_SECRET_INVALID` | 400 | Response | Mã bảo mật theo dõi không hợp lệ. |
| `TRACKING_SECRET_IN_USE` | 409 | Response | Không thể sử dụng mã bảo mật này. Vui lòng tạo mã khác. |
| `REPORTER_OUTCOME_CONFLICT` | 409 | Response | Bạn đã báo kết quả khác cho hồ sơ này; không thể đổi. Điều phối viên sẽ kiểm tra thông tin. |
| `ALREADY_CLAIMED` | 409 | Response | Yêu cầu này đã được gắn với một tài khoản. |
| `EVIDENCE_LIMIT_REACHED` | 409 | Response + Logistics | Đã đạt giới hạn số lượng hoặc dung lượng tệp đính kèm. |
| **Response — verification / priority** | | | |
| `REASON_REQUIRED` | 400 | Response | Vui lòng nhập lý do. |
| `VERIFICATION_BASIS_REQUIRED` | 400 | Response | Vui lòng chọn cơ sở xác minh. |
| `NO_CONTACT_ATTEMPT` | 409 | Response | Cần một lần liên hệ người báo tin thành công do điều phối viên khác ghi nhận để cấp lại mã tra cứu. |
| `SECOND_COORDINATOR_REQUIRED` | 409 | Response | Cần một điều phối viên khác xác nhận đồng thuận. |
| `FAST_TRACK_NOT_ELIGIBLE` | 409 | Response | Yêu cầu này cần được rà soát đầy đủ, chưa thể xử lý nhanh theo gợi ý. |
| `REJECT_THRESHOLD_NOT_MET` | 409 | Response | Chưa đủ số lần liên hệ để từ chối vì không liên lạc được. |
| `REQUEST_NOT_VERIFIED` | 409 | Response | Yêu cầu chưa được xác minh. |
| `CANONICAL_INVALID` | 409 | Response | Yêu cầu gốc được chọn không hợp lệ. |
| `CANONICAL_HAS_DUPLICATES` | 409 | Response | Yêu cầu này đang là yêu cầu gốc của các yêu cầu trùng khác. |
| `DUPLICATE_SET_CHANGED` | 409 | Response | Danh sách yêu cầu trùng đã thay đổi. Vui lòng thử lại. |
| `RESOLUTION_BLOCKED` | 409 | Response | Chưa thể xác nhận hoàn tất. Vui lòng xử lý các mục còn tồn đọng. |
| **Response — teams / missions / campaigns** | | | |
| `TEAM_BUSY` | 409 | Response | Đội đang có nhiệm vụ khác. |
| `TEAM_NOT_ELIGIBLE` | 409 | Response | Đội không đủ điều kiện nhận nhiệm vụ này. |
| `TEAM_HAS_ACTIVE_MISSION` | 409 | Response | Đội đang thực hiện nhiệm vụ nên chưa thể chuyển sang không sẵn sàng. |
| `USER_IN_OTHER_TEAM` | 409 | Response | Người này đang thuộc một đội khác. |
| `LEADER_REQUIRED` | 409 | Response | Đội phải có một trưởng đội đang hoạt động. |
| `MISSION_NOT_LEADER` | 403 | Response | Chỉ trưởng đội đang hoạt động mới thực hiện được thao tác này. |
| `OVERRIDE_REASON_REQUIRED` | 400 | Response | Vui lòng nhập lý do khi chọn đội khác với gợi ý. |
| `RECORDED_BASIS_REQUIRED` | 400 | Response | Vui lòng ghi rõ nguồn thông tin khi ghi thay cho đội. |
| `CAMPAIGN_NOT_ACTIVE` | 409 | Response / Logistics | Chiến dịch hiện không hoạt động. |
| `CAMPAIGN_PAUSED` | 409 | Response / Logistics | Chiến dịch đang tạm dừng. |
| `CAMPAIGN_HAS_OPEN_REQUESTS` | 409 | Response | Còn yêu cầu chưa kết thúc thuộc chiến dịch này. |
| `ENGAGEMENT_LIMIT_REACHED` | 409 | Response | Bạn chỉ có thể điều phối tối đa 3 chiến dịch cùng lúc. |
| `TOO_MANY_CELLS` | 400 | Response | Vùng bản đồ hoặc khoảng thời gian quá lớn. Vui lòng thu hẹp bộ lọc. |
| **Logistics — catalog / stock** | | | |
| `ITEM_NAME_TAKEN` | 409 | Logistics | Tên mặt hàng đã tồn tại. |
| `ITEM_IN_USE` | 409 | Logistics | Vật phẩm đã được sử dụng nên không thể xóa; dữ liệu lịch sử được giữ nguyên. |
| `QUANTITY_SCALE_INVALID` | 400 | Logistics | Số lượng có quá nhiều chữ số thập phân so với đơn vị tính. |
| `INSUFFICIENT_STOCK` | 409 | Logistics | Không đủ hàng tồn kho khả dụng. Thông báo ghi rõ kho, mặt hàng và số lượng kho còn (`details.available`). |
| `ADJUSTMENT_VIOLATES_RESERVED` | 409 | Logistics | Điều chỉnh làm tồn kho thấp hơn lượng đã giữ chỗ. |
| **Logistics — donations** | | | |
| `DRIVE_NOT_OPEN` | 409 | Logistics | Đợt quyên góp hiện không nhận hàng. |
| `DRIVE_LOCATION_OUTSIDE_AREA` | 409 | Logistics | Vị trí điểm quyên góp phải nằm trong vùng phục vụ của kho. |
| `ITEM_NOT_ON_DRIVE` | 400 | Logistics | Mặt hàng không nằm trong danh sách của đợt quyên góp. |
| `DONATION_SECRET_INVALID` | 400 | Logistics | Mã bảo mật quyên góp không hợp lệ. |
| `DONATION_SECRET_IN_USE` | 409 | Logistics | Không thể sử dụng mã bảo mật này. Vui lòng tạo mã khác. |
| `DECLARATION_LOCKED` | 409 | Logistics | Phiếu khai báo đã được tiếp nhận kiểm đếm nên không thể sửa. |
| `COUNT_SPLIT_MISMATCH` | 400 | Logistics | Số đã đếm phải bằng tổng số nhận, giữ lại và từ chối. |
| `STALE_REVISION` | 409 | Logistics | Phiên bản khai báo hoặc kiểm đếm đã thay đổi. Vui lòng tải lại. |
| `SELF_REVIEW_FORBIDDEN` | 403 | Logistics | Người kiểm đếm không được tự duyệt phiếu của mình. |
| `DISPUTE_LIMIT_REACHED` | 409 | Logistics | Mỗi lần quyên góp chỉ được gửi tối đa 2 khiếu nại. |
| `DISPUTE_CONFLICT_OF_INTEREST` | 403 | Logistics | Bạn đã tham gia kiểm đếm, duyệt hoặc ghi sổ quyên góp này nên không thể xử lý khiếu nại của nó. |
| `RECEIPT_NOT_APPROVED` | 409 | Logistics | Phiếu nhận chưa được duyệt độc lập. |
| `ALREADY_POSTED` | 409 | Logistics | Phiếu nhận đã được ghi vào kho. |
| **Logistics — needs / fulfillment** | | | |
| `NEED_EXISTS` | 409 | Logistics | Nhu cầu cho mặt hàng này đã tồn tại. |
| `NEED_ESTIMATE_NOT_CONFIRMED` | 409 | Logistics | Nhu cầu ước tính cần được xác nhận trước khi giữ hàng, điều chỉnh số lượng hoặc phân bổ. |
| `NEED_NOT_ESTIMATED` | 409 | Logistics | Nhu cầu này không phải nhu cầu ước tính nên không thể xác nhận. |
| `NEED_ALREADY_DECLARED` | 409 | Logistics | Yêu cầu SOS này đã có nhu cầu khai báo hoặc đã xác nhận cho vật phẩm này, không thể tạo ước tính trùng. |
| `NEED_NORM_NOT_FOUND` | 400 | Logistics | Chưa có định mức đang hoạt động cho nhóm hàng đã chọn. |
| `NEED_ITEM_TYPE_MISMATCH` | 400 | Logistics | Vật phẩm đã chọn không thuộc nhóm hàng của định mức. |
| `NEED_ITEM_REQUIRED` | 400 | Logistics | Chưa chọn vật phẩm cho nhóm hàng này, và định mức chưa có vật phẩm mặc định. |
| `NEED_RELIEF_NOT_REQUESTED` | 409 | Logistics | Yêu cầu SOS này không cần hàng cứu trợ nên chưa thể tạo đề xuất nhu cầu. |
| `NEED_PEOPLE_MISSING` | 409 | Logistics | Yêu cầu SOS chưa có số người bị ảnh hưởng nên chưa thể ước tính nhu cầu. |
| `NEED_NORM_SHAPE_INVALID` | 400 | Logistics | Định mức không khớp với kiểu tính đã chọn. Vui lòng kiểm tra các trường theo kiểu tính. |
| `NEED_DEFAULT_ITEM_INVALID` | 400 | Logistics | Vật phẩm mặc định phải đang hoạt động và cùng nhóm hàng với định mức. |
| `NEED_OVER_COMMITTED` | 409 | Logistics | Tổng số lượng cam kết vượt quá nhu cầu. |
| `BELOW_PROTECTED_QUANTITY` | 409 | Logistics | Không thể giảm nhu cầu xuống thấp hơn lượng đã giữ chỗ hoặc đã giao. |
| `UNSETTLED_ISSUED_GOODS` | 409 | Logistics | Còn hàng đã xuất chưa được xác nhận giao. |
| `CYCLE_FROZEN` | 409 | Logistics | Yêu cầu đang bị khóa để hủy. Chỉ được hoàn tất các bước đã bắt đầu. |
| `CYCLE_SEALED` | 409 | Logistics | Chu kỳ xử lý đã được niêm phong. |
| `CYCLE_NOT_SETTLED` | 409 | Logistics | Còn nhu cầu hoặc hàng chưa hoàn tất nên chưa thể niêm phong. |
| **Logistics — campaign warehouse assignment** | | | |
| `WAREHOUSE_NOT_ELIGIBLE` | 409 | Logistics | Kho này không nằm trong vùng phục vụ đang hoạt động của chiến dịch. Vui lòng chọn kho khác. |
| `CAMPAIGN_AREA_MISSING` | 409 | Logistics | Chiến dịch chưa có vị trí và bán kính nên chưa thể phân công kho. |
| **Logistics — supply gap suggestions** | | | |
| `SUPPLY_GAP_NOT_OPEN` | 409 | Logistics | Đề xuất này không còn ở trạng thái chờ xử lý. Vui lòng tải lại danh sách. |
| `SUPPLY_GAP_STALE` | 409 | Logistics | Số liệu đã thay đổi, vui lòng xem lại đề xuất. |
| `SUPPLY_GAP_WARNING_ONLY` | 409 | Logistics | Cảnh báo này chưa có phương án bổ sung phù hợp để duyệt. |
| **Logistics — supply requests (2026-11-26)** | | | |
| `SUPPLY_MISSION_NOT_FOUND` | 404 | Logistics | Không tìm thấy nhiệm vụ này. Vui lòng kiểm tra lại. |
| `SUPPLY_MISSION_NOT_ACTIVE` | 409 | Logistics | Chỉ yêu cầu hàng khi đội đã nhận nhiệm vụ và nhiệm vụ đang thực hiện. |
| `SUPPLY_DUPLICATE_ITEM` | 400 | Logistics | Mỗi mặt hàng chỉ được chọn một lần trong một yêu cầu. |
| `SUPPLY_REQUEST_EXISTS` | 409 | Logistics | Nhiệm vụ này đang có một yêu cầu hàng chờ nhận. Hãy nhận hàng hoặc hủy yêu cầu đó trước. |
| `SUPPLY_NO_STOCK` | 409 | Logistics | Hiện không kho nào còn các mặt hàng này. Điều phối viên đã được ghi nhận nhu cầu còn thiếu. |
| `SUPPLY_CODE_BUSY` | 503 | Logistics | Hệ thống đang bận cấp mã nhận hàng. Vui lòng thử lại sau giây lát. |
| `SUPPLY_CODE_MISMATCH` | 409 | Logistics | Mã nhận hàng không đúng. Vui lòng kiểm tra lại mã đội đưa ra. |
| `SUPPLY_REQUEST_EXPIRED` | 409 | Logistics | Yêu cầu hàng đã hết hạn nhận. Đội cần gửi yêu cầu mới. |
| `SUPPLY_NOTHING_TO_HAND_OVER` | 409 | Logistics | Yêu cầu này không còn hàng nào để giao. |
| `ITEM_NOT_ACTIVE` | 409 | Logistics | Có mặt hàng đã ngừng sử dụng. Vui lòng chọn mặt hàng khác. |

Notes: `REQUEST_STATE_INVALID` and `IDEMPOTENCY_IN_PROGRESS` from earlier drafts are **removed** (use `STATE_TRANSITION_INVALID`; in-flight duplicates simply wait for the first command, see 00 §3). A revoked or expired session is `SESSION_EXPIRED`; a valid session awaiting mandatory password change is `PASSWORD_CHANGE_REQUIRED`; a missing credential is `UNAUTHENTICATED`.

## Focused logic-review code

| code | HTTP | Owner | Vietnamese message |
|---|---|---|---|
| `ATTRIBUTION_LOCKED` | 409 | Response | Phạm vi xử lý đã được cố định cho chu kỳ này. |
| `REQUEST_ALREADY_CLAIMED` | 409 | Response | Hồ sơ đang do người khác xử lý. Vui lòng chờ hết thời gian giữ hoặc liên hệ người đang xử lý. |

## Round-2 codes (plan §28)

| code | HTTP | Owner | Vietnamese message |
|---|---|---|---|
| `ATTRIBUTION_LOCK_IN_USE` | 409 | Response | Chưa thể gỡ khóa vì chu kỳ đã có nhiệm vụ hoặc nhu cầu vật tư. |
| `PENDING_SUPPLEMENT_REVIEW` | 409 | Response | Còn thông tin bổ sung chưa được xem xét. |
| `RESOLUTION_BASIS_INVALID` | 409 | Response | Cơ sở xác nhận hoàn tất không phù hợp với tình trạng hiện tại. |
| `DRIVE_WINDOW_CLOSED` | 409 | Logistics | Đợt quyên góp chưa mở hoặc đã hết thời gian nhận hàng. |

| `ROUTE_GROUP_INVALID` | 400 | Response | Các SOS trong nhóm phải cùng loại, cùng chiến dịch và không quá 5 điểm. |
| `ROUTE_REQUEST_NOT_READY` | 409 | Response | Có SOS chưa sẵn sàng hoặc đã được giao nhiệm vụ. Vui lòng làm mới nhóm. |
| `ROUTE_LOCATION_REQUIRED` | 409 | Response | SOS chưa có vị trí đã xác minh. |
| `ROUTE_GROUP_TOO_WIDE` | 409 | Response | Khoảng cách xa nhất giữa các SOS vượt giới hạn nhóm. (No longer raised since 2026-12-15; kept for drafts stored before then.) |
| `ROUTE_NEEDS_MIXED` | 409 | Response | Không gộp SOS cứu hộ với SOS cứu trợ nhu yếu phẩm trong cùng một tuyến. |
| `ROUTE_GROUP_P1_LIMIT` | 409 | Response | Mỗi tuyến chỉ được có một SOS mức P1. Hãy bỏ bớt một điểm P1 hoặc giao tuyến riêng. |
| `ROUTE_ORIGIN_REQUIRED` | 409 | Response | Đội cần cập nhật vị trí trước khi tính tuyến. |
| `ROUTE_NOT_READY` | 409 | Response | Tuyến đường chưa sẵn sàng để giao nhiệm vụ. |
| `ROUTE_STALE` | 409 | Response | Thông tin hoặc vị trí đã thay đổi. Vui lòng tính lại tuyến trước khi giao. |
| `ROUTE_NOTE_REQUIRED` | 400 | Response | Vui lòng ghi kết quả hoặc lý do thực hiện thao tác. |
| `ROUTE_STOP_ORDER` | 409 | Response | Vui lòng xử lý điểm hiện tại trước khi chuyển điểm. |
| `ROUTE_PICKUP_REQUIRED` | 409 | Response | Cần hoàn tất bàn giao hàng tại kho trước khi chuyển điểm. |
| `ROUTE_DELIVERY_REQUIRED` | 409 | Response | Vui lòng xác nhận giao hàng tại SOS này trước khi hoàn thành điểm. |
| `ROUTE_STOP_ACTION_REQUIRED` | 409 | Response | Nhiệm vụ này có nhiều điểm. Vui lòng cập nhật tại điểm hiện tại trong tuyến nhiệm vụ. |
| `SUPPLY_PLAN_UNAVAILABLE` | 503 | shared | Chưa kiểm tra được phương án hàng cứu trợ. Vui lòng thử lại. |
| `SUPPLY_TARGET_REQUIRED` | 409 | shared | Vui lòng chọn đúng điểm SOS và kho trong lịch trình. |
| `SUPPLY_NEEDS_UNCONFIRMED` | 409 | shared | Cần xác nhận danh sách hàng cần hỗ trợ trước khi lập tuyến lấy hàng. |

| `ROUTE_PICKUP_NOT_CURRENT` | 409 | Logistics | Chỉ yêu cầu hàng khi kho là điểm tiếp theo và tuyến đã sẵn sàng. |

## Evening flow validation (2026-12-06)

| Code | HTTP | Service | Message |
|---|---|---|---|
| `QUANTITY_OVER_LIMIT` | 400 | Logistics | Số lượng vượt giới hạn theo định mức của SOS. Vui lòng điều chỉnh. Thông báo ghi rõ mặt hàng, mức tối đa (gấp 3 định mức), số đã cấp hoặc đang giữ và số còn xin thêm được (`details.limit`, `details.remaining`). |
| `STOCK_INSUFFICIENT` | 409 | Logistics | Tồn kho khả dụng không đủ để điều chỉnh. Vui lòng kiểm tra số hàng đang giữ chỗ. |
| `POSITION_IMPLAUSIBLE` | 409 | Response | Vị trí mới cách quá xa so với thời gian di chuyển. Vui lòng kiểm tra vị trí và thời điểm ghi nhận. |
| `REQUEST_CLAIM_REQUIRED` | 409 | Response | Vui lòng nhận xử lý SOS trước khi đánh giá gợi ý AI. |
| `EXTERNAL_TEAM_SELF_SUPPLIED` | 409 | Logistics | Đội ngoài hệ thống tự lo vật tư nên không tạo yêu cầu hàng cho nhiệm vụ này. |
| `UNIT_CODE_TAKEN` | 409 | Logistics | Mã đơn vị tính đã tồn tại. Vui lòng chọn mã khác. |
| `WAREHOUSE_NAME_TAKEN` | 409 | Logistics | Tên kho đã tồn tại. Vui lòng chọn tên khác. |
| `WAREHOUSE_HAS_STOCK` | 409 | Logistics | Kho còn hàng tồn hoặc hàng đang giữ chỗ nên chưa thể ngừng hoạt động. |
| `TEAM_NAME_TAKEN` | 409 | Response | Tên đội đã tồn tại. Vui lòng chọn tên khác. |
