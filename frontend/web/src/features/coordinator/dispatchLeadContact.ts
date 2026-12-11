export interface DispatchLeadContact {
  label: string;
  leaderPhone: string | null;
  teamPhone: string | null;
  showMissingLeaderPhone: boolean;
  showTeamPhone: boolean;
}

export function dispatchLeadContact(
  reportingMode: 'APP' | 'COORDINATOR', leaderName: string | null | undefined,
  leaderPhone: string | null | undefined, teamPhone: string | null | undefined,
): DispatchLeadContact {
  const externalFallback = reportingMode === 'COORDINATOR' && !leaderName && !leaderPhone;
  return {
    label: externalFallback ? 'Đầu mối đội ngoài hệ thống' : leaderName ?? 'Chưa có thông tin',
    leaderPhone: externalFallback ? null : leaderPhone ?? null,
    teamPhone: reportingMode === 'COORDINATOR' ? teamPhone ?? null : null,
    showMissingLeaderPhone: !externalFallback && !leaderPhone && !teamPhone,
    showTeamPhone: reportingMode === 'COORDINATOR',
  };
}
