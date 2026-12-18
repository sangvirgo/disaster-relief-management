import type { RequestTrackingDetail } from '../../types/api';

// The public status can follow relief, but the update endpoints lock the root.
export function reportActions(report: RequestTrackingDetail) {
  const root = report.branch_progress?.rescue.status ?? report.status;
  const unverified = root === 'SUBMITTED' || root === 'VERIFYING';
  const canUpdate = report.can_supplement && (unverified ||
    ['VERIFIED', 'TRIAGED', 'DISPATCHED', 'IN_PROGRESS'].includes(root));
  return {
    canUpdate,
    canChangeNeeds: canUpdate && !report.branch_progress,
    kind: unverified ? 'REPORT_UPDATE' as const : 'SUPPLEMENT' as const,
    safeWarning: report.branch_progress
      ? 'Bạn đã an toàn và không cần hỗ trợ thêm? Hệ thống sẽ hủy các nhiệm vụ cứu hộ và cứu trợ còn hoạt động dưới mã này.'
      : 'SOS này sẽ đóng ngay và các nhiệm vụ của SOS này sẽ bị hủy. Các SOS khác vẫn giữ nguyên trạng thái.',
  };
}
