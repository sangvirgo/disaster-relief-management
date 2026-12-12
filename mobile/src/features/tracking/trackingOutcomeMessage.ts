import type { ReporterOutcome, RequestStatus } from '../../types/api';

const finalStatusMessages: Partial<Record<RequestStatus, string>> = {
  RESOLVED: 'SOS đã được giải quyết.',
  CLOSED: 'Hồ sơ SOS đã kết thúc.',
  CANCELLED: 'SOS đã được hủy.',
  REJECTED: 'SOS đã bị từ chối.',
  DUPLICATE: 'SOS đã được xác định là trùng lặp.',
};

export function trackingOutcomeMessage(status: RequestStatus, outcome: ReporterOutcome): string {
  const label = outcome === 'SAFE' ? 'Đã an toàn' : 'Tôi đã gửi nhầm';
  const progress = finalStatusMessages[status] ?? (outcome === 'SAFE'
    ? 'Đang xử lý việc hủy SOS.'
    : 'Điều phối viên sẽ kiểm tra và xử lý hồ sơ.');
  return `Bạn đã báo: ${label}. ${progress}`;
}
