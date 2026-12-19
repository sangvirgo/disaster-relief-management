export function hasCompletedMissionInCycle(
  missions: { status: string; work_cycle?: number }[], workCycle: number | undefined, serverHasCompletion = false,
): boolean {
  return serverHasCompletion || missions.some((mission) => mission.status === 'COMPLETED' &&
    (workCycle === undefined || mission.work_cycle === undefined || mission.work_cycle === workCycle));
}

export const dispatchRefreshCodes = ['TEAM_BUSY', 'TEAM_NOT_ELIGIBLE', 'ROUTE_STALE', 'VERSION_CONFLICT', 'LEADER_REQUIRED',
  'ROUTE_GROUP_P1_LIMIT', 'OVERRIDE_REASON_REQUIRED', 'ROUTE_REQUEST_NOT_READY', 'PENDING_SUPPLEMENT_REVIEW', 'CAMPAIGN_PAUSED'];

// Single and grouped SOS use the same planner. The routing API requires a campaign.
export function usesRoute(anchor: { campaign_id?: string | null }): boolean {
  return Boolean(anchor.campaign_id);
}

type Prioritized = { priority?: string | null };

export function blockedBySecondP1(group: Prioritized[], candidate: Prioritized) {
  return candidate.priority === 'P1' && group.some(stop => stop.priority === 'P1');
}
