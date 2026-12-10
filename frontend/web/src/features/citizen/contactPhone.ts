export function normalizePhone(value: string): string {
  return value.trim().replace(/[ ()-]/g, '');
}

export function getPhoneFormatError(value: string): string | undefined {
  const normalized = normalizePhone(value);
  if (!/^\+?[0-9]{8,15}$/u.test(normalized)) return 'Số điện thoại cần có 8–15 chữ số và có thể bắt đầu bằng dấu +.';
  if (/^\+?([0-9])\1{7,14}$/u.test(normalized)) return 'Số điện thoại không được chỉ gồm một chữ số lặp lại.';
}
