export function getPasswordConfirmationError(password: string, confirmation: string): string | undefined {
  if (!confirmation) return 'Vui lòng nhập lại mật khẩu.';
  if (confirmation !== password) return 'Mật khẩu xác nhận chưa khớp.';
}
