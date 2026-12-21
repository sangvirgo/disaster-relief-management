export function incidentError(code: string, name: string): string | undefined {
  if (!code) return 'Hãy chọn loại sự cố.';
  if (code !== 'OTHER') return undefined;
  if (!/^[^\r\n]*[\p{L}\p{N}][^\r\n]*$/u.test(name.trim())) {
    return 'Nhập tên sự cố trên một dòng, có ít nhất một chữ cái hoặc chữ số.';
  }
  if ([...name.trim()].length > 60) return 'Tên sự cố không được vượt quá 60 ký tự.';
}

export function parseVehiclePlates(value: string): string[] {
  return value.split(/[,\n]/).map(part => part.trim().toUpperCase()).filter(Boolean);
}

export function vehiclePlateError(value: string): string | undefined {
  const plates = parseVehiclePlates(value);
  if (plates.length > 50) return 'Mỗi đội được nhập tối đa 50 biển số xe.';
  if (plates.some(plate => plate.length > 20 || !/^(?=.*[0-9])[A-Z0-9][A-Z0-9 .-]*[A-Z0-9]$/u.test(plate))) {
    return 'Biển số cần 2–20 ký tự, có ít nhất một chữ số. Chỉ dùng chữ A–Z, số và dấu cách, chấm hoặc gạch ngang ở giữa.';
  }
  if (new Set(plates.map(plate => plate.replace(/[ .-]/g, ''))).size !== plates.length) {
    return 'Có biển số xe bị trùng. Vui lòng kiểm tra lại.';
  }
}

export function isValidEmail(value: string): boolean {
  const email = value.trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function normalizePhone(value: string): string {
  return value.trim().replace(/[\s()-]/g, '');
}

export function isValidPhone(value: string): boolean {
  return !getPhoneFormatError(value);
}

export function getPhoneFormatError(value: string): string | undefined {
  const normalized = normalizePhone(value);
  if (!/^\+?[0-9]{8,15}$/u.test(normalized)) return 'Số điện thoại cần có 8–15 chữ số và có thể bắt đầu bằng dấu +.';
  if (/^\+?([0-9])\1{7,14}$/u.test(normalized)) return 'Số điện thoại không được chỉ gồm một chữ số lặp lại.';
}

export function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.trim());
}

export const TRACKING_CODE_MIN_LENGTH = 10;
export const TRACKING_CODE_MAX_LENGTH = 16;

export function isValidTrackingCode(value: string): boolean {
  return new RegExp(`^[0-9A-HJKMNP-TV-Z]{${TRACKING_CODE_MIN_LENGTH},${TRACKING_CODE_MAX_LENGTH}}$`, 'i').test(value.trim());
}

export function isValidTrackingSecret(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value.trim());
}

export function getTrackingCodeError(value: string, label = 'Mã tra cứu'): string | undefined {
  if (value.length > TRACKING_CODE_MAX_LENGTH) return `${label} không được vượt quá ${TRACKING_CODE_MAX_LENGTH} ký tự.`;
  const code = value.trim();
  if (!code) return undefined;
  if (code.length < TRACKING_CODE_MIN_LENGTH) return `${label} phải có ít nhất ${TRACKING_CODE_MIN_LENGTH} ký tự.`;
  return isValidTrackingCode(code) ? undefined : `${label} chứa ký tự không hợp lệ.`;
}

export function getTrackingSecretError(value: string, label = 'Khóa bí mật'): string | undefined {
  if (value.length > 43) return `${label} không được vượt quá 43 ký tự.`;
  const secret = value.trim();
  if (!secret) return undefined;
  if (secret.length < 43) return `${label} phải có ít nhất 43 ký tự.`;
  return isValidTrackingSecret(secret) ? undefined : `${label} chứa ký tự không hợp lệ.`;
}

const commonPasswords = new Set([
  'password123', 'password1', '1234567890', 'qwerty1234', 'qwertyuiop', 'letmein123', 'iloveyou', 'welcome123',
  'admin12345', 'abc1234567', '1111111111', '0000000000', 'changeme123', 'monkey12345', 'dragon12345', 'football1',
  'sunshine123', 'princess123', 'trustno123', 'password!', 'passw0rd123', 'p@ssword123',
]);

export function isCommonPassword(value: string): boolean {
  return commonPasswords.has(value.toLowerCase());
}

