import type { RequestTrackingDetail } from '../../types/api';

// The public status can follow relief, but the update endpoints lock the root.
export function reportActions(report: RequestTrackingDetail) {
  const root = report.branch_progress?.rescue.status ?? report.status;
  const unverified = root === 'SUBMITTED' || root === 'VERIFYING';
  const isUpdateWindowOpen = unverified || ['VERIFIED', 'TRIAGED', 'DISPATCHED', 'IN_PROGRESS'].includes(root);
  const canUpdate = report.can_supplement && isUpdateWindowOpen;
  const missing = report.current_needs_rescue && report.current_needs_relief_supplies === false ? 'RELIEF'
    : report.current_needs_relief_supplies && report.current_needs_rescue === false ? 'RESCUE' : null;
  const alreadyLinked = missing && [report.split_from, ...(report.split_requests ?? [])].some(link =>
    link?.need === missing && !['CLOSED', 'CANCELLED', 'REJECTED'].includes(link.status));
  const addableNeed = canUpdate && !report.branch_progress && !alreadyLinked ? missing : null;
  return {
    canUpdate,
    isUpdateWindowOpen,
    addableNeed,
    kind: unverified ? 'REPORT_UPDATE' as const : 'SUPPLEMENT' as const,
    safeWarning: report.branch_progress
      ? 'Bạn đã an toàn và không cần hỗ trợ thêm? Hệ thống sẽ hủy các nhiệm vụ cứu hộ và cứu trợ còn hoạt động dưới mã này.'
      : 'SOS này sẽ đóng ngay và các nhiệm vụ của SOS này sẽ bị hủy. Các SOS khác vẫn giữ nguyên trạng thái.',
  };
}
