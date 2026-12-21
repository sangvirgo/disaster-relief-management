import type { ReceiptCountLinePayload } from '../../types/api';

export function countResult(status: string, wasPosted: boolean, lines: ReceiptCountLinePayload[]) {
  if (status === 'REJECTED') return {
    title: 'Đã từ chối tiếp nhận',
    message: 'Toàn bộ hàng quyên góp không đạt điều kiện tiếp nhận.',
  };
  if (status !== 'POSTED') return {
    title: 'Đã ghi nhận kiểm đếm',
    message: 'Vui lòng xem trạng thái mới nhất trên biên nhận.',
  };
  if (wasPosted) return {
    title: 'Đã nhập bổ sung hàng tạm giữ',
    message: 'Kho đã ghi nhận phần hàng tạm giữ vừa chuyển sang tiếp nhận.',
  };
  const accepted = lines.some(line => Number(line.accepted_quantity) > 0);
  const held = lines.some(line => Number(line.held_quantity) > 0);
  return {
    title: accepted ? 'Đã kiểm đếm và nhập kho' : 'Đã ghi nhận kiểm đếm',
    message: [
      accepted ? 'Kho đã ghi nhận số hàng tiếp nhận.' : 'Không có hàng nhập kho trong lần kiểm đếm này.',
      held ? 'Hàng tạm giữ chưa được cộng vào tồn kho.' : '',
    ].filter(Boolean).join(' '),
  };
}
