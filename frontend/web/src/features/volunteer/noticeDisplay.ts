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
  MISSION_DECLINED: 'Đội đã từ chối nhiệm vụ',
  REQUEST_UPDATED: 'Yêu cầu đã cập nhật',
  REQUEST_STATUS_CHANGED: 'Trạng thái SOS đã thay đổi',
  REQUEST_OVERDUE: 'SOS cần được xử lý sớm',
  REQUEST_REPORTER_OUTCOME: 'Có thông báo mới từ người báo SOS',
  CLAIM_TAKEN_OVER: 'Hồ sơ SOS đã được điều phối viên khác tiếp nhận',
  CAMPAIGN_MATCH_CONFLICT: 'Hồ sơ SOS cần xác nhận chiến dịch phù hợp',
  DUPLICATE_ORPHANED: 'Hồ sơ SOS trùng đã được xử lý riêng',
  DONATION_COUNTED: 'Vật phẩm đã kiểm đếm',
  DONATION_REVIEWED: 'Đóng góp đã được duyệt',
  TEAM_INVITATION: 'Lời mời gia nhập đội cứu hộ',
};

export function noticeTitle(noticeType: string, textCode?: string): string {
  if ((noticeType === 'REQUEST_STATUS_CHANGED' || noticeType === 'REQUEST_REPORTER_OUTCOME') && textCode) return label(textCode);
  return noticeNames[noticeType] ?? (textCode ? label(textCode) : label(noticeType));
}

export function noticeSubtitle(
  payload: Record<string, unknown>,
  missionLabel: (missionId: string) => string,
): string {
  if (typeof payload.invitation_id === 'string') {
    const teamName = typeof payload.team_name === 'string' && payload.team_name.trim() ? payload.team_name : 'đội cứu hộ';
    const inviter = typeof payload.invited_by_name === 'string' && payload.invited_by_name.trim() ? payload.invited_by_name : 'Quản trị / Đội trưởng';
    const status = typeof payload.status === 'string' ? payload.status : 'PENDING';
    const base = `Bạn có muốn gia nhập đội cứu hộ ${teamName} này không? Bạn đã nhận lời mời từ ${inviter}.`;
    if (status === 'ACCEPTED') return `${base} (Đã đồng ý gia nhập · Đã cấp quyền Tình nguyện viên)`;
    if (status === 'DECLINED') return `${base} (Đã từ chối)`;
    return `${base} Khi đồng ý, bạn sẽ được cấp quyền Tình nguyện viên.`;
  }
  const missionId = typeof payload.mission_id === 'string' ? payload.mission_id : '';
  const mission = missionId ? missionLabel(missionId) : '';
  const category = typeof payload.incident_category_code === 'string' ? label(payload.incident_category_code) : '';
  if (typeof payload.tracking_code === 'string') {
    const parts = [`Mã SOS: ${payload.tracking_code}`];
    if (category) parts.push(category);
    if (mission) parts.push(mission);
    return parts.join(' · ');
  }
  if (mission) return mission;
  return typeof payload.request_id === 'string' ? 'Hồ sơ SOS' : '';
}
