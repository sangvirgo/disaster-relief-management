import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig, create } from 'axios';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { StorageService, generateUUID } from '../utils/secureStore';
import { ApiErrorEnvelope } from '../types/api';

function resolveApiBaseUrl(): string {
  if (__DEV__ && Platform.OS === 'web') return '/reliva-api';
  const configured = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/+$/, '');
  if (configured) {
    return configured;
  }

  // Tự động nhận diện IP của máy tính host khi chạy Expo Go trên thiết bị thật (cùng mạng Wi-Fi LAN)
  if (__DEV__) {
    const hostUri = Constants.expoConfig?.hostUri
      ?? (Constants as { expoGoConfig?: { debuggerHost?: string } }).expoGoConfig?.debuggerHost
      ?? (Constants as { manifest2?: { extra?: { expoClient?: { hostUri?: string } } } }).manifest2?.extra?.expoClient?.hostUri;

    if (hostUri) {
      const host = hostUri.split(':')[0];
      if (host && host !== 'localhost' && host !== '127.0.0.1') {
        return `http://${host}:8080/api/v1`;
      }
    }
  }

  return Platform.select({
    android: 'http://10.0.2.2:8080/api/v1',
    default: 'http://127.0.0.1:8080/api/v1',
  }) as string;
}

export const API_BASE_URL = resolveApiBaseUrl();

if (__DEV__) {
  console.log('[Reliva Mobile API] API_BASE_URL:', API_BASE_URL);
}

if (!__DEV__ && !API_BASE_URL.startsWith('https://')) {
  throw new Error('EXPO_PUBLIC_API_BASE_URL phải dùng HTTPS khi phát hành ứng dụng.');
}

export class MobileApiError extends Error {
  readonly code?: string;
  readonly status?: number;
  readonly correlationId?: string;
  readonly fieldErrors?: Record<string, string | string[]>;

  constructor(message: string, details: {
    code?: string;
    status?: number;
    correlationId?: string;
    fieldErrors?: Record<string, string | string[]>;
  } = {}) {
    super(message);
    this.name = 'MobileApiError';
    this.code = details.code;
    this.status = details.status;
    this.correlationId = details.correlationId;
    this.fieldErrors = details.fieldErrors;
  }
}

const codeMessages: Record<string, string> = {
  GOOGLE_ACCOUNT_LINK_REQUIRED: 'Email này đã được dùng cho một tài khoản Reliva. Hãy đăng nhập bằng tên đăng nhập và mật khẩu của tài khoản đó hoặc chọn tài khoản Google khác.',
  GOOGLE_LOGIN_UNAVAILABLE: 'Đăng nhập Google chưa được cấu hình. Vui lòng thử bằng tài khoản và mật khẩu.',
  GOOGLE_TOKEN_INVALID: 'Phiên xác thực Google không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.',
  USERNAME_TAKEN: 'Tên đăng nhập này đã có người sử dụng. Vui lòng chọn tên khác.',
  EMAIL_TAKEN: 'Email này đã được sử dụng. Vui lòng đăng nhập hoặc dùng địa chỉ email khác.',
  PASSWORD_WEAK: 'Mật khẩu chưa đủ mạnh. Vui lòng chọn mật khẩu khác theo yêu cầu.',
  EMAIL_OTP_INVALID: 'Mã xác minh không đúng, đã hết hạn hoặc đã được sử dụng. Hãy kiểm tra mã mới nhất trong email.',
  EMAIL_OTP_UNAVAILABLE: 'Dịch vụ gửi mã email tạm thời chưa sẵn sàng. Vui lòng thử lại sau.',
  PASSWORD_RESET_CODE_INVALID: 'Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Hãy kiểm tra email rồi thử lại.',
  PASSWORD_RESET_GOOGLE_ONLY: 'Email này đang đăng nhập bằng Google. Hãy tiếp tục bằng Google.',
  REGISTRATION_EXPIRED: 'Yêu cầu đăng ký đã hết hạn. Vui lòng đăng ký lại để nhận mã mới.',
  INVALID_CREDENTIALS: 'Tên đăng nhập hoặc mật khẩu không chính xác.',
  RATE_LIMITED: 'Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.',
  SOS_RATE_CEILING: 'Thiết bị gửi quá nhiều yêu cầu. Nếu đang nguy hiểm, hãy gọi 112, 113, 114 hoặc 115.',
  UNAUTHENTICATED: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  SESSION_EXPIRED: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  REFRESH_RACE: 'Phiên đăng nhập vừa được làm mới. Vui lòng thử lại thao tác.',
  REFRESH_REUSED: 'Phiên đăng nhập đã bị thu hồi để bảo vệ tài khoản. Vui lòng đăng nhập lại.',
  FORBIDDEN: 'Tài khoản không có quyền thực hiện thao tác này.',
  VALIDATION_FAILED: 'Thông tin gửi lên chưa hợp lệ. Vui lòng kiểm tra lại.',
  IDEMPOTENCY_KEY_INVALID: 'Không thể xác nhận yêu cầu an toàn. Vui lòng thử lại.',
  IDEMPOTENCY_KEY_REUSED: 'Yêu cầu đang chờ được xác nhận với nội dung khác. Hãy tải lại và thử lại.',
  VERSION_CONFLICT: 'Dữ liệu đã thay đổi. Vui lòng tải lại trước khi tiếp tục.',
  STATE_TRANSITION_INVALID: 'Trạng thái hiện tại không cho phép thực hiện thao tác này.',
  SELF_HANDOFF_FORBIDDEN: 'Bạn không thể ghi nhận bàn giao cho phiếu phân phối do chính mình xuất kho. Hãy nhờ nhân viên vận hành khác thực hiện.',
  TRACKING_SECRET_INVALID: 'Mã tra cứu hoặc khóa bí mật không chính xác.',
  TRACKING_SECRET_IN_USE: 'Không thể sử dụng mã bảo mật này. Vui lòng tạo mã khác.',
  ALREADY_CLAIMED: 'Yêu cầu này đã được gắn với một tài khoản.',
  REQUEST_ALREADY_CLAIMED: 'Yêu cầu này đã được gắn với một tài khoản.',
  RELATIONSHIP_REQUIRED: 'Vui lòng cho biết mối quan hệ với người cần hỗ trợ.',
  DONATION_SECRET_INVALID: 'Mã quyên góp hoặc khóa bí mật không chính xác.',
  DONATION_SECRET_IN_USE: 'Không thể sử dụng mã bảo mật này. Vui lòng tạo mã khác.',
  TOO_MANY_LINES: 'Số dòng vượt quá giới hạn cho phép trong một thao tác (tối đa 50).',
  LENGTH_REQUIRED: 'Yêu cầu tải tệp thiếu thông tin kích thước.',
  IDENTITY_UNAVAILABLE: 'Dịch vụ tài khoản tạm thời không khả dụng. Vui lòng thử lại.',
  RESPONSE_UNAVAILABLE: 'Dịch vụ tiếp nhận và điều phối tạm thời không khả dụng. Vui lòng thử lại.',
  LOGISTICS_UNAVAILABLE: 'Dịch vụ vật tư tạm thời không khả dụng. Vui lòng thử lại.',
  INTERNAL_ERROR: 'Hệ thống gặp sự cố tạm thời. Vui lòng thử lại sau.',
  CSRF_INVALID: 'Phiên thao tác đã hết hiệu lực. Vui lòng tải lại và thử lại.',
  WAREHOUSE_NOT_ELIGIBLE: 'Kho đã chọn không phù hợp với chiến dịch hoặc tuyến nhiệm vụ này.',
  LOCK_TIMEOUT: 'Hệ thống đang bận xử lý dữ liệu này. Vui lòng thử lại.',
  DRIVE_NOT_OPEN: 'Đợt tiếp nhận này hiện không nhận bàn giao hàng hóa.',
  CAMPAIGN_NOT_ACTIVE: 'Chiến dịch liên kết hiện không hoạt động.',
  ITEM_NOT_ON_DRIVE: 'Mặt hàng này không thuộc đợt tiếp nhận đã chọn.',
  QUANTITY_SCALE_INVALID: 'Số lượng có quá nhiều chữ số thập phân theo đơn vị tiếp nhận.',
  EVIDENCE_LIMIT_REACHED: 'Đã đạt giới hạn tệp minh chứng cho hồ sơ này.',
  PAYLOAD_TOO_LARGE: 'Tệp vượt quá dung lượng cho phép.',
  UNSUPPORTED_MEDIA: 'Định dạng tệp này chưa được hỗ trợ.',
  STORAGE_UNAVAILABLE: 'Dịch vụ lưu trữ tạm thời không khả dụng. Hồ sơ vẫn được giữ nguyên.',
  CURSOR_INVALID: 'Danh sách đã thay đổi. Vui lòng tải lại từ đầu.',
  NOT_FOUND: 'Không tìm thấy dữ liệu hoặc thông tin tra cứu chưa chính xác.',
  USER_IN_OTHER_TEAM: 'Người dùng này hiện đã tham gia một đội cứu hộ khác.',
  LEADER_REQUIRED: 'Đội cứu hộ bắt buộc phải có đội trưởng.',
  TEAM_BUSY: 'Đội cứu hộ đang bận xử lý một nhiệm vụ khác.',
  TEAM_HAS_ACTIVE_MISSION: 'Đội đang thực hiện nhiệm vụ nên chưa thể chuyển sang không sẵn sàng.',
  TEAM_NOT_ELIGIBLE: 'Đội cứu hộ chưa đủ điều kiện hoặc thiếu kỹ năng cần thiết cho nhiệm vụ này.',
  MISSION_NOT_LEADER: 'Chỉ đội trưởng đang hoạt động mới có quyền thực hiện thao tác này.',
  RECOVERY_CODE_INVALID: 'Mã khôi phục không chính xác hoặc đã hết hạn.',
  DRIVE_WINDOW_CLOSED: 'Đợt tiếp nhận hiện chưa mở hoặc đã kết thúc thời gian nhận hàng.',
  DECLARATION_LOCKED: 'Bản khai đã được chuyển sang kiểm đếm và không thể chỉnh sửa.',
  SUPPLY_REQUEST_EXISTS: 'Nhiệm vụ này đã có yêu cầu hàng cứu trợ đang chờ nhận.',
  SUPPLY_REQUEST_EXPIRED: 'Yêu cầu hàng cứu trợ đã quá hạn nhận.',
  SUPPLY_NO_STOCK: 'Hiện chưa có kho phù hợp còn đủ hàng để giữ cho nhiệm vụ này.',
  SUPPLY_MISSION_NOT_ACTIVE: 'Chỉ nhiệm vụ đang hoạt động mới có thể yêu cầu hoặc hủy hàng cứu trợ.',
  SUPPLY_DUPLICATE_ITEM: 'Danh sách có mặt hàng bị trùng lặp. Vui lòng gộp thành một dòng.',
  ITEM_NOT_ACTIVE: 'Một mặt hàng trong danh sách hiện đã ngừng sử dụng.',
  INSUFFICIENT_STOCK: 'Tồn kho không đủ số lượng để giữ hàng cho yêu cầu này.',
  STOCK_INSUFFICIENT: 'Tồn kho hiện không đủ số lượng cho thao tác này.',
  CYCLE_FROZEN: 'Chu kỳ cứu trợ hiện đang tạm khóa thay đổi hàng hóa.',
  CYCLE_NOT_SETTLED: 'Chu kỳ cứu trợ vẫn còn hàng chưa bàn giao hoặc chưa trả về kho.',
  CYCLE_SEALED: 'Chu kỳ cứu trợ đã chốt, không thể thay đổi hàng hóa.',
  SELF_REVIEW_FORBIDDEN: 'Bạn đã tham gia kiểm đếm biên nhận này nên không thể tự xác nhận, duyệt hoặc ghi sổ độc lập. Vui lòng nhờ người duyệt khác thực hiện.',
  COUNT_SPLIT_MISMATCH: 'Tổng số lượng tiếp nhận, tạm giữ và từ chối phải bằng đúng số lượng kiểm đếm.',
  DISPUTE_LIMIT_REACHED: 'Mỗi lần quyên góp chỉ được gửi tối đa 2 khiếu nại.',
  DISPUTE_CONFLICT_OF_INTEREST: 'Bạn có liên quan đến lần giao hàng quyên góp ban đầu nên không thể xử lý khiếu nại hoặc đếm lại.',
  STALE_REVISION: 'Biên nhận hoặc bản khai đã có phiên bản mới. Vui lòng tải lại trước khi thực hiện.',
  RECEIPT_NOT_APPROVED: 'Biên nhận chưa được duyệt độc lập ở phiên bản kiểm đếm hiện tại.',
  ALREADY_POSTED: 'Biên nhận này đã được ghi nhận vào tồn kho.',
  CAMPAIGN_PAUSED: 'Chiến dịch liên kết hiện đang tạm dừng.',
  RECORDED_BASIS_REQUIRED: 'Vui lòng chọn hình thức liên lạc khi ghi nhận thay.',
  ROUTE_GROUP_INVALID: 'Các SOS trong nhóm phải cùng loại, cùng chiến dịch và không quá 5 điểm.',
  ROUTE_CAMPAIGN_REQUIRED: 'SOS chưa thuộc chiến dịch nên chưa tính tuyến được. Hãy giao ngay cho đội.',
  ROUTE_GROUP_P1_LIMIT: 'Mỗi nhiệm vụ chỉ được có một SOS mức P1.',
  SUPPLY_MISSION_NOT_FOUND: 'Không tìm thấy nhiệm vụ này. Vui lòng kiểm tra lại.',
  ROUTE_REQUEST_NOT_READY: 'Có SOS chưa sẵn sàng hoặc đã được giao nhiệm vụ. Vui lòng làm mới.',
  ROUTE_LOCATION_REQUIRED: 'SOS chưa có vị trí đã xác minh.',
  ROUTE_GROUP_TOO_WIDE: 'Khoảng cách xa nhất giữa các SOS vượt giới hạn nhóm.',
  ROUTE_NEEDS_MIXED: 'Không gộp SOS cứu hộ với SOS cứu trợ nhu yếu phẩm trong cùng một tuyến.',
  ROUTE_ORIGIN_REQUIRED: 'Đội cần cập nhật vị trí trước khi tính tuyến.',
  ROUTE_NOT_READY: 'Chờ tuyến đường sẵn sàng trước khi tiếp tục.',
  ROUTE_STALE: 'Thông tin hoặc vị trí đã thay đổi. Vui lòng làm mới hoặc liên hệ điều phối viên.',
  ROUTE_NOTE_REQUIRED: 'Vui lòng ghi kết quả hoặc lý do thực hiện thao tác.',
  ROUTE_STOP_ORDER: 'Vui lòng xử lý điểm hiện tại trước khi chuyển điểm.',
  ROUTE_PICKUP_REQUIRED: 'Cần hoàn tất bàn giao hàng tại kho trước khi chuyển điểm.',
  ROUTE_DELIVERY_REQUIRED: 'Vui lòng xác nhận giao hàng tại SOS này trước khi hoàn thành điểm.',
  ROUTE_STOP_ACTION_REQUIRED: 'Nhiệm vụ này có nhiều điểm. Vui lòng cập nhật tại điểm hiện tại trong tuyến nhiệm vụ.',
  ROUTE_PICKUP_NOT_CURRENT: 'Chỉ yêu cầu hàng khi kho là điểm tiếp theo và tuyến đã sẵn sàng.',
  SUPPLY_PLAN_UNAVAILABLE: 'Chưa kiểm tra được phương án hàng cứu trợ. Vui lòng thử lại.',
  SUPPLY_TARGET_REQUIRED: 'Vui lòng chọn đúng điểm SOS và kho trong lịch trình.',
  SUPPLY_NEEDS_UNCONFIRMED: 'Cần xác nhận danh sách hàng cần hỗ trợ trước khi lập tuyến lấy hàng.',
  NEED_ESTIMATE_NOT_CONFIRMED: 'Danh sách nhu yếu phẩm đề xuất chưa được xác nhận.',
  NEED_RELIEF_NOT_REQUESTED: 'Yêu cầu cứu hộ này chưa đánh dấu cần hàng cứu trợ.',
  SUPPLY_CODE_MISMATCH: 'Mã nhận hàng không chính xác.',
  SUPPLY_NOTHING_TO_HAND_OVER: 'Không còn mặt hàng nào để bàn giao cho phiếu này.',
  SUPPLY_CODE_BUSY: 'Hệ thống đang cấp mã nhận hàng. Vui lòng thử lại sau giây lát.',
  UNSETTLED_ISSUED_GOODS: 'Đội đang giữ hàng chưa giao. Cần xử lý hàng trước khi dừng nhiệm vụ.',
  ROUTING_UNAVAILABLE: 'Dịch vụ tính tuyến tạm thời chưa sẵn sàng. Vui lòng thử lại sau.',
  PASSWORD_CHANGE_REQUIRED: 'Bạn cần đổi mật khẩu trước khi tiếp tục sử dụng ứng dụng.',
  QUANTITY_OVER_LIMIT: 'Số lượng vượt quá giới hạn cho phép.',
  POSITION_IMPLAUSIBLE: 'Vị trí báo cáo cách vị trí trước đó quá xa so với thời gian di chuyển. Vui lòng kiểm tra lại tọa độ.',
  TEAM_NAME_TAKEN: 'Tên đội cứu hộ này đã được sử dụng. Vui lòng chọn tên khác.',
  EXTERNAL_TEAM_SELF_SUPPLIED: 'Đội cứu hộ bên ngoài tự quản lý vật tư, không tạo phiếu lấy hàng qua kho.',
  REASON_REQUIRED: 'Vui lòng nhập lý do thực hiện thao tác.',
};

const fieldErrorCodeMessages: Record<string, string> = {
  COORDINATES_OUT_OF_RANGE: 'Vị trí ghim nằm ngoài phạm vi hợp lệ. Hãy kiểm tra lại vị trí trên bản đồ.',
  PHONE_INVALID: 'Số điện thoại phải có từ 8 đến 15 chữ số.',
  PHONE_REQUIRED_FOR_GUEST: 'Số điện thoại là bắt buộc khi gửi SOS ẩn danh.',
  PEOPLE_AFFECTED_OUT_OF_RANGE: 'Số người bị ảnh hưởng phải là số nguyên từ 1 đến 10.000.',
  VULNERABLE_COUNT_OUT_OF_RANGE: 'Số lượng trẻ em hoặc người cao tuổi chưa hợp lệ.',
  VULNERABLE_COUNT_EXCEEDS_TOTAL: 'Tổng số trẻ em và người cao tuổi không được lớn hơn tổng số người bị ảnh hưởng.',
  AT_LEAST_ONE_NEED_REQUIRED: 'Hãy chọn cần cứu hộ, cần hàng cứu trợ hoặc cả hai.',
  ACCURACY_REQUIRED: 'Vị trí GPS cần có độ chính xác và thời điểm ghi nhận.',
  CATEGORY_UNKNOWN: 'Loại sự cố không còn hợp lệ. Hãy chọn lại loại sự cố.',
};

function localizeFieldError(value: string): string {
  if (value === 'VALIDATION_FAILED') return 'Thông tin tại mục này chưa hợp lệ. Vui lòng kiểm tra lại.';
  if (fieldErrorCodeMessages[value]) return fieldErrorCodeMessages[value];
  if (codeMessages[value]) return codeMessages[value];
  // Error codes are stable machine values. Never show an unmapped code in the UI.
  if (/^[A-Z][A-Z0-9_]*$/.test(value)) return 'Thông tin tại mục này chưa hợp lệ. Vui lòng kiểm tra lại.';
  // The API contract requires human-readable field errors to be Vietnamese.
  return value;
}

export function getApiFieldErrors(
  error: unknown,
  fieldAliases: Record<string, string>,
): Record<string, string> {
  if (!(error instanceof MobileApiError) || !error.fieldErrors) return {};

  const mapped: Record<string, string[]> = {};
  for (const [field, rawMessages] of Object.entries(error.fieldErrors)) {
    const parentField = field.split('.')[0];
    const target = fieldAliases[field] || fieldAliases[parentField];
    if (!target) continue;

    const messages = Array.isArray(rawMessages) ? rawMessages : [rawMessages];
    const localized = messages.map(localizeFieldError).filter(Boolean);
    if (localized.length > 0) {
      mapped[target] = [...(mapped[target] || []), ...localized];
    }
  }

  return Object.fromEntries(
    Object.entries(mapped).map(([field, messages]) => [field, [...new Set(messages)].join(' ')]),
  );
}

const statusMessages: Record<number, string> = {
  400: 'Thông tin gửi lên chưa hợp lệ. Vui lòng kiểm tra lại.',
  401: 'Phiên đăng nhập đã hết hạn hoặc thông tin xác thực chưa chính xác.',
  403: 'Tài khoản không có quyền thực hiện thao tác này.',
  404: 'Không tìm thấy dữ liệu hoặc thông tin tra cứu chưa chính xác.',
  409: 'Dữ liệu hoặc trạng thái đã thay đổi. Vui lòng tải lại rồi thử lại.',
  413: 'Tệp hoặc dữ liệu gửi lên vượt quá giới hạn cho phép.',
  429: 'Hệ thống đang nhận nhiều yêu cầu. Vui lòng thử lại sau.',
  500: 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau.',
  502: 'Không thể kết nối tới dịch vụ xử lý. Vui lòng thử lại sau.',
  503: 'Dịch vụ tạm thời không khả dụng. Vui lòng thử lại sau.',
};

function messageForStatus(status?: number): string {
  return (status && statusMessages[status]) || 'Đã xảy ra lỗi. Vui lòng thử lại.';
}

export function formatApiError(error: unknown): MobileApiError {
  if (error instanceof MobileApiError) return error;

  const axiosError = error as AxiosError<ApiErrorEnvelope>;
  const envelope = axiosError?.response?.data;
  const code = typeof envelope?.code === 'string' ? envelope.code : undefined;
  const status = axiosError?.response?.status;
  const envelopeMessage = typeof envelope?.message === 'string' && envelope.message.trim()
    ? envelope.message.trim()
    : undefined;
  const preferEnvelopeCodes = new Set([
    'VALIDATION_FAILED',
    'STATE_TRANSITION_INVALID',
    'FORBIDDEN',
    'CONFLICT',
    // The server states the allowed or available quantity for these.
    'QUANTITY_OVER_LIMIT',
    'INSUFFICIENT_STOCK',
  ]);
  const message =
    (code && preferEnvelopeCodes.has(code) && envelopeMessage) ||
    (code ? codeMessages[code] : undefined) ||
    envelopeMessage ||
    messageForStatus(status);
  const fallback = axiosError?.code === 'ECONNABORTED' || axiosError?.message?.toLowerCase().includes('timeout')
    ? 'Kết nối máy chủ quá thời gian. Vui lòng kiểm tra mạng rồi thử lại.'
    : !axiosError?.response
      ? 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và địa chỉ dịch vụ.'
      : message;

  return new MobileApiError(fallback, {
    code,
    status,
    correlationId: envelope?.correlation_id,
    fieldErrors: envelope?.field_errors,
  });
}

export function getApiErrorMessage(error: unknown, fallback = 'Đã xảy ra lỗi. Vui lòng thử lại.'): string {
  if (error instanceof MobileApiError) return error.message;
  if (error instanceof Error && error.name === 'MobileApiError') return error.message;
  return typeof error === 'string' ? error : fallback;
}

export function isApiErrorCode(error: unknown, ...codes: string[]): boolean {
  return error instanceof MobileApiError && !!error.code && codes.includes(error.code);
}

export const apiClient: AxiosInstance = create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: { Accept: 'application/json' },
});

type NativeRequestConfig = InternalAxiosRequestConfig & { _retry?: boolean; sessionEpoch?: number };

let sessionEpoch = 0;
let nativeSessionSuspended = false;
let refreshInFlight: Promise<string> | undefined;
let onSessionExpired: (() => void) | undefined;
let sessionWrite: Promise<void> = Promise.resolve();

export function setSessionExpiredHandler(handler: () => void): void {
  onSessionExpired = handler;
}

function invalidatePendingRefresh(): number {
  sessionEpoch += 1;
  refreshInFlight = undefined;
  return sessionEpoch;
}

function assertCurrentSession(epoch: number): void {
  if (epoch !== sessionEpoch) {
    throw new MobileApiError('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.', { code: 'SESSION_EXPIRED', status: 401 });
  }
}

function writeSession(epoch: number, write: () => Promise<void>): Promise<void> {
  const next = sessionWrite.then(() => {
    assertCurrentSession(epoch);
    return write();
  });
  sessionWrite = next.catch(() => undefined);
  return next;
}

export function saveNativeSession(accessToken: string, refreshToken: string): Promise<void> {
  nativeSessionSuspended = false;
  return writeSession(invalidatePendingRefresh(), () => StorageService.saveTokens(accessToken, refreshToken));
}

export function clearNativeSession(): Promise<void> {
  nativeSessionSuspended = false;
  return writeSession(invalidatePendingRefresh(), () => StorageService.clearTokens());
}

export function setNativeSessionSuspended(suspended: boolean): void {
  if (nativeSessionSuspended === suspended) return;
  nativeSessionSuspended = suspended;
  invalidatePendingRefresh();
}

export async function getNativeStreamToken(): Promise<string | null> {
  const epoch = sessionEpoch;
  await sessionWrite;
  if (epoch !== sessionEpoch || nativeSessionSuspended) return null;
  const token = await StorageService.getAccessToken();
  return epoch === sessionEpoch && !nativeSessionSuspended ? token : null;
}

async function rotateNativeSession(refreshToken: string, epoch: number): Promise<string> {
  const response = await axios.post(`${API_BASE_URL}/identity/auth/refresh`, {
    refresh_token: refreshToken,
  }, { timeout: 15000, headers: { Accept: 'application/json' } });

  const accessToken = response.data?.access_token;
  const nextRefreshToken = response.data?.refresh_token;
  if (typeof accessToken !== 'string' || typeof nextRefreshToken !== 'string') {
    throw new MobileApiError('Không thể làm mới phiên đăng nhập. Vui lòng thử lại.', { status: 502 });
  }
  await writeSession(epoch, () => StorageService.saveTokens(accessToken, nextRefreshToken));
  assertCurrentSession(epoch);
  return accessToken;
}

function isRetryableRefreshFailure(error: MobileApiError): boolean {
  return error.code === 'REFRESH_RACE' || error.status === undefined || error.status >= 500 || error.status === 429;
}

async function refreshNativeSession(epoch: number): Promise<string> {
  try {
    const refreshToken = await StorageService.getRefreshToken();
    assertCurrentSession(epoch);
    if (!refreshToken) throw new MobileApiError(codeMessages.SESSION_EXPIRED, { code: 'SESSION_EXPIRED', status: 401 });

    try {
      return await rotateNativeSession(refreshToken, epoch);
    } catch (error) {
      const formatted = formatApiError(error);
      if (formatted.code !== 'REFRESH_RACE') throw formatted;
      const latest = await StorageService.getRefreshToken();
      assertCurrentSession(epoch);
      if (!latest || latest === refreshToken) throw formatted;
      return await rotateNativeSession(latest, epoch);
    }
  } catch (error) {
    const formatted = formatApiError(error);
    if (epoch === sessionEpoch && !isRetryableRefreshFailure(formatted)) {
      const cleanup = clearNativeSession();
      onSessionExpired?.();
      await cleanup.catch(() => undefined);
    }
    throw formatted;
  }
}

function currentRefresh(epoch: number): Promise<string> {
  if (refreshInFlight) return refreshInFlight;
  const attempt = refreshNativeSession(epoch);
  refreshInFlight = attempt;
  const clear = () => {
    if (refreshInFlight === attempt) refreshInFlight = undefined;
  };
  void attempt.then(clear, clear);
  return attempt;
}

apiClient.interceptors.request.use(
  async (config: NativeRequestConfig) => {
    const epoch = config.sessionEpoch ?? sessionEpoch;
    config.sessionEpoch = epoch;
    await sessionWrite;
    const token = nativeSessionSuspended ? null : await StorageService.getAccessToken();
    assertCurrentSession(epoch);
    if (token && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    const method = config.method?.toLowerCase();
    const exemptPost = config.url?.includes('/auth/login') || config.url?.includes('/auth/google') ||
      config.url?.includes('/auth/refresh') ||
      config.url?.includes('/auth/logout') || config.url?.endsWith('/notices/') || config.url?.includes('/notices/') && config.url.endsWith('/read');
    if (['post', 'put', 'patch', 'delete'].includes(method || '') && !exemptPost && !config.headers['Idempotency-Key']) {
      config.headers['Idempotency-Key'] = generateUUID();
    }
    return config;
  },
  (error) => Promise.reject(error)
);

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiErrorEnvelope>) => {
    const originalRequest = error.config as NativeRequestConfig | undefined;
    const isAuthEndpoint = originalRequest?.url?.includes('/auth/login') ||
      originalRequest?.url?.endsWith('/auth/google') ||
      originalRequest?.url?.includes('/auth/refresh');
    const expiredSessionCode = error.response?.data?.code === 'SESSION_EXPIRED' ||
      error.response?.data?.code === 'UNAUTHENTICATED';

    if (error.response?.status !== 401 || !expiredSessionCode || !originalRequest || originalRequest._retry || isAuthEndpoint) {
      return Promise.reject(formatApiError(error));
    }

    const epoch = originalRequest.sessionEpoch ?? sessionEpoch;
    originalRequest._retry = true;
    try {
      assertCurrentSession(epoch);
      await sessionWrite;
      if (nativeSessionSuspended) throw formatApiError(error);
      const currentToken = await StorageService.getAccessToken();
      assertCurrentSession(epoch);
      if (!originalRequest.headers.Authorization && !currentToken) throw formatApiError(error);
      const token = currentToken && originalRequest.headers.Authorization !== `Bearer ${currentToken}`
        ? currentToken
        : await currentRefresh(epoch);
      assertCurrentSession(epoch);
      originalRequest.headers.Authorization = `Bearer ${token}`;
      return apiClient(originalRequest);
    } catch (refreshError) {
      return Promise.reject(formatApiError(refreshError));
    }
  }
);
