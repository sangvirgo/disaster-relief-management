import { label } from '../../i18n/labels.ts';

const noticeNames: Record<string, string> = {
  MISSION_FAILED: 'Nhiệm vụ gặp trở ngại, cần điều phối viên rà soát',
  MISSION_ROUTE_READY: 'Tuyến nhiệm vụ đã sẵn sàng',
  MISSION_ROUTE_FAILED: 'Chưa tính được tuyến nhiệm vụ',
  MISSION_OFFERED: 'Có nhiệm vụ mới',
  MISSION_OFFER_PENDING: 'Nhiệm vụ đang chờ đội tiếp nhận',
  MISSION_OFFER_OVERDUE: 'Nhiệm vụ chờ nhận quá lâu',
  MISSION_OVERDUE: 'Nhiệm vụ cần chú ý',
  MISSION_ACCEPTED: 'Nhiệm vụ đã được nhận',
  REQUEST_UPDATED: 'Yêu cầu đã cập nhật',
  REQUEST_STATUS_CHANGED: 'Trạng thái SOS đã thay đổi',
  REQUEST_OVERDUE: 'SOS cần được xử lý sớm',
  CLAIM_TAKEN_OVER: 'Hồ sơ SOS đã được điều phối viên khác tiếp nhận',
  CAMPAIGN_MATCH_CONFLICT: 'Hồ sơ SOS cần xác nhận chiến dịch phù hợp',
  DUPLICATE_ORPHANED: 'Hồ sơ SOS trùng đã được xử lý riêng',
  DONATION_COUNTED: 'Vật phẩm đã kiểm đếm',
  DONATION_REVIEWED: 'Đóng góp đã được duyệt',
};

export function noticeTitle(noticeType: string, textCode?: string): string {
  if (noticeType === 'REQUEST_STATUS_CHANGED' && textCode) return label(textCode);
  return noticeNames[noticeType] ?? (textCode ? label(textCode) : label(noticeType));
}

export function noticeSubtitle(
  payload: Record<string, unknown>,
  missionLabel: (missionId: string) => string,
): string {
  const missionId = typeof payload.mission_id === 'string' ? payload.mission_id : '';
  const mission = missionId ? missionLabel(missionId) : '';
  if (typeof payload.tracking_code === 'string') {
    return `Mã SOS: ${payload.tracking_code}${mission ? ` · ${mission}` : ''}`;
  }
  if (mission) return mission;
  return typeof payload.request_id === 'string' ? 'Hồ sơ SOS' : '';
}
