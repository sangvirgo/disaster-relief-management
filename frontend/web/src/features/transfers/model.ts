export const states: Record<string, string> = {
  REQUESTED: 'Chờ chọn kho',
  SELECTED: 'Chờ kho nguồn phản hồi',
  RESERVED: 'Chờ phân công',
  ASSIGNED: 'Chờ đội tiếp nhận',
  ACCEPTED: 'Chờ nhận hàng',
  PICKED_UP: 'Chờ kho xuất hàng',
  IN_TRANSIT: 'Đang vận chuyển',
  ARRIVED: 'Đã đến kho nhận',
  RECEIVED: 'Đã nhập kho',
  DISCREPANCY: 'Có chênh lệch',
  RECONCILED: 'Đã đối soát',
  CANCELLED: 'Đã hủy',
};
export const verbs: Record<string, string> = {
  source: 'Phân bổ theo kho',
  decline: 'Từ chối hỗ trợ',
  issue: 'Lập phiếu điều chuyển',
  assign: 'Phân công vận chuyển',
  accept: 'Nhận nhiệm vụ',
  reject: 'Từ chối nhiệm vụ',
  pickup: 'Xác nhận kiểm đếm',
  dispatch: 'Xuất kho',
  arrive: 'Đã đến kho nhận',
  receive: 'Nhập kho',
  resolve: 'Hoàn tất đối soát',
  cancel: 'Hủy yêu cầu',
};
export type Team = {
  id: string;
  name: string;
  leader_name?: string;
  phone?: string;
  vehicle_plate?: string;
};
export type Source = {
  lines: { item_id: string; available: string; suggested: string }[];
  id: string;
  name: string;
  distance_km: number | null;
  approximate: boolean;
  eligible: boolean;
  reason?: string;
};
export type Line = {
  item_id: string;
  item_name: string;
  unit_code: string;
  unit_name?: string;
  unit_scale: number;
  quantity: string;
  issued_quantity: string | null;
  team_quantity: string | null;
  received_quantity: string | null;
  damaged_quantity: string | null;
  lost_quantity: string | null;
};
export function initialCount(
  line: Pick<Line, 'quantity' | 'issued_quantity' | 'team_quantity'>,
  pickup: boolean
) {
  // A recount starts at the last observed value, including zero.
  const observed = pickup ? line.team_quantity : null;
  return String(Number(observed ?? line.issued_quantity ?? line.quantity));
}
export type TransferEvent = {
  action: string;
  status: string | null;
  reason: string | null;
  created_at: string;
};
export const TRANSFER_UPDATED_STORAGE_KEY = 'c48:transfer-updated';
export function announceTransferUpdate() {
  window.dispatchEvent(new Event('transfer-updated'));
  try {
    localStorage.setItem(TRANSFER_UPDATED_STORAGE_KEY, `${Date.now()}:${Math.random()}`);
  } catch {
    /* Regular server polling remains active. */
  }
}
export function eventLabel(event: TransferEvent): string {
  switch (event.action) {
    case 'TRANSFER_CREATE':
      return 'Tạo phiếu điều chuyển';
    case 'TRANSFER_SOURCE':
      return 'Chọn kho nguồn hỗ trợ';
    case 'TRANSFER_SPLIT':
      return 'Tách phiếu theo nhiều kho nguồn';
    case 'TRANSFER_DECLINE':
      return 'Kho nguồn từ chối hỗ trợ';
    case 'TRANSFER_ISSUE':
      return 'Kho nguồn lập phiếu & giữ hàng';
    case 'TRANSFER_ASSIGN':
      return 'Phân công đơn vị vận chuyển';
    case 'TRANSFER_ACCEPT':
      return 'Đội vận chuyển nhận nhiệm vụ';
    case 'TRANSFER_REJECT':
      return 'Đội vận chuyển từ chối nhiệm vụ';
    case 'TRANSFER_PICKUP':
      return event.status === 'ACCEPTED'
        ? 'Đội báo chênh lệch kiểm đếm tại kho xuất'
        : 'Đội đã kiểm đếm nhận hàng tại kho xuất';
    case 'TRANSFER_DISPATCH':
      return 'Xuất kho';
    case 'TRANSFER_ARRIVE':
      return 'Đội đã đến kho nhận';
    case 'TRANSFER_RECEIVE':
      return event.status === 'DISCREPANCY'
        ? 'Nhập kho (ghi nhận chênh lệch)'
        : 'Nhập kho';
    case 'TRANSFER_RESOLVE':
      return 'Hoàn tất đối soát chênh lệch';
    case 'TRANSFER_CANCEL':
      return 'Hủy phiếu điều chuyển';
    default:
      return event.status && states[event.status] ? states[event.status] : 'Cập nhật phiếu';
  }
}
export type Transfer = {
  group_code?: string;
  split_count?: number;
  unread?: boolean;
  id: string;
  code: string;
  can_reveal: 'PICKUP' | 'RECEIPT' | null;
  version: number;
  supply_gap_id?: string | null;
  status: string;
  source_name?: string;
  destination_name: string;
  team?: Team;
  carrier_name?: string;
  contact?: string;
  note?: string;
  reason?: string;
  reference?: string;
  created_at?: string;
  updated_at: string;
  dispatched_at?: string | null;
  received_at?: string | null;
  events?: TransferEvent[];
  actions: string[];
  lines: Line[];
};
export function quantityDraft(previous: string, next: string) {
  return /^\d*(?:[.,]\d*)?$/.test(next) ? next : previous;
}

export function requestQuantityError(raw: string, scale: number) {
  if (!raw) return 'Vui lòng nhập số lượng.';
  if (amount(raw, scale)) return '';
  const value = Number(raw.replace(',', '.'));
  if (value > 9999) return 'Số lượng không được vượt quá 9.999.';
  if (value === 0) return 'Số lượng phải lớn hơn 0.';
  if (!scale) return 'Số lượng phải là số nguyên, ví dụ 1 hoặc 2.';
  if (!/^\d{1,15}[.,]\d+$/.test(raw)) return 'Vui lòng nhập số lượng hợp lệ, ví dụ 1 hoặc 1,5.';
  return `Số lượng chỉ được có tối đa ${scale} chữ số thập phân.`;
}

export function amount(raw: string, scale: number, allowZero = false, proposal = false) {
  const value = raw.trim().replace(',', '.');
  if (!/^\d{1,15}(?:\.\d+)?$/.test(value)) return null;
  const [whole, fractional = ''] = value.split('.');
  const fraction = fractional.replace(/0+$/, '');
  const integer = BigInt(whole);
  if (fraction.length > scale || (!allowZero && integer === 0n && !fraction)
    || (!proposal && (integer > 9999n || (integer === 9999n && fraction)))) return null;
  return fraction ? `${integer}.${fraction}` : String(integer);
}
export const format = (value: string | null | undefined) =>
  value == null ? '—' : Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 6 });

export const isHandoverCode = (code: unknown): code is string =>
  typeof code === 'string' && /^\d{6}$/.test(code);
