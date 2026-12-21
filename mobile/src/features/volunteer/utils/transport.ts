import type { TransferSlip } from '../../../api/logisticsApi';
import type { Mission, RescueTeam } from '../../../types/api';

export const isHandoverCode=(code:unknown):code is string=>typeof code==='string'&&/^\d{6}$/.test(code);

export function canCarryTransfers(team: RescueTeam, isLeader: boolean, isVolunteer: boolean) {
  return isLeader && isVolunteer && team.status === 'ACTIVE' && team.reporting_mode === 'APP';
}

export function availabilityBlock(team: RescueTeam | null, missions: Mission[], available: boolean) {
  const active = missions.filter(m => m.team.id === team?.id &&
    ['OFFERED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(m.status));
  // Response includes transfer duty in busy, but excludes it from the SOS mission list.
  if (team?.busy && !active.length) return team.reporting_mode === 'COORDINATOR'
    ? 'Hãy làm mới thông tin đội để kiểm tra nhiệm vụ hiện tại.'
    : 'Hãy kiểm tra chuyến liên kho hoặc làm mới thông tin đội.';
  if (!available && active.length) return 'Chờ nhiệm vụ hiện tại kết thúc để bật lại trạng thái sẵn sàng.';
  if (available && active.some(m => m.status === 'OFFERED')) {
    return 'Hãy xử lý lời mời đang chờ trước khi tạm dừng nhận nhiệm vụ mới.';
  }
  return null;
}

export function pickupQuantity(raw: string, scale: number, proposal = false) {
  const value = raw.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const integer = whole.replace(/^0+(?=\d)/, '');
  const digits = fraction.replace(/0+$/, '');
  if (integer.length > 15 || digits.length > Math.min(scale, 3)) return null;
  if (!proposal && (integer.length > 4 || (integer === '9999' && digits))) return null;
  return integer + (digits ? '.' + digits : '');
}

export function pickupLines(slip: TransferSlip, counts: string[]) {
  const lines: { item_id: string; quantity: string }[] = [];
  for (const [i, line] of slip.lines.entries()) {
    const proposal = Boolean(slip.supply_gap_id);
    const quantity = pickupQuantity(counts[i] ?? '', line.unit_scale, proposal);
    if (quantity === null) return { error: 'Kiểm tra số lượng ' + line.item_name +
      (proposal ? ' (không âm, tối đa 15 chữ số phần nguyên' : ' (từ 0 đến 9.999') +
      ', tối đa ' + line.unit_scale + ' chữ số thập phân).' };
    lines.push({ item_id: line.item_id, quantity });
  }
  return { lines };
}

export function transferFeedback(slip: TransferSlip) {
  switch (slip.status) {
    case 'RESERVED': return 'Đã từ chối chuyến vận chuyển. Phiếu đã được trả về điều phối viên.';
    case 'ACCEPTED': return slip.lines.some(l => l.team_quantity != null)
      ? 'Đã ghi nhận chênh lệch. Hãy kiểm đếm lại trước khi nhận hàng.'
      : 'Đã nhận nhiệm vụ. Hãy kiểm đếm hàng tại kho xuất.';
    case 'PICKED_UP': return 'Số lượng đã khớp. Hãy chờ kho xác nhận xuất hàng.';
    case 'ARRIVED': return 'Đã báo đến kho. Hãy đưa mã QR cho nhân viên kho nhận.';
    default: return 'Đã cập nhật phiếu vận chuyển.';
  }
}
