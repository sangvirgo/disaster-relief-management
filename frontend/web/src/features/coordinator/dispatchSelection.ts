export function compareTeamFit(
  a: { fit_score?: number; distance_m: number | null },
  b: { fit_score?: number; distance_m: number | null },
): number {
  return (b.fit_score ?? -1) - (a.fit_score ?? -1) ||
    (a.distance_m ?? Infinity) - (b.distance_m ?? Infinity) || 0;
}

// Older clients supplied these fixed sentences in the same field as the coordinator's own text.
export function missionSelectionReason(value?: string | null): string | undefined {
  const reason = value?.trim();
  if (!reason ||
      reason === 'Điều phối viên chọn đội cho nhiệm vụ nhiều điểm.' ||
      reason === 'Điều phối viên đã liên hệ đầu mối; đội ở gần khu vực và nhận hỗ trợ.' ||
      /^Điều phối viên chủ động chọn đội .+ thay cho đội được gợi ý\.$/us.test(reason) ||
      /^(?:Hệ thống tự giao|Điều phối viên giao) đội phù hợp nhì \((?:\d+|—) điểm\) sau khi đội trước từ chối hoặc không hoàn thành\.$/u.test(reason)) return undefined;
  return reason;
}
