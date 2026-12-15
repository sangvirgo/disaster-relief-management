type Needs = { campaign_id?: string | null; needs_rescue?: boolean | null; needs_relief_supplies?: boolean };

export function hasCompletedMissionInCycle(
  missions: { status: string; work_cycle?: number }[], workCycle: number | undefined, serverHasCompletion = false,
): boolean {
  return serverHasCompletion || missions.some((mission) => mission.status === 'COMPLETED' &&
    (workCycle === undefined || mission.work_cycle === undefined || mission.work_cycle === workCycle));
}

export const dispatchRefreshCodes = ['TEAM_BUSY', 'TEAM_NOT_ELIGIBLE', 'ROUTE_STALE', 'VERSION_CONFLICT', 'LEADER_REQUIRED',
  'ROUTE_GROUP_P1_LIMIT', 'OVERRIDE_REASON_REQUIRED', 'ROUTE_REQUEST_NOT_READY', 'PENDING_SUPPLEMENT_REVIEW', 'CAMPAIGN_PAUSED'];

/**
 * One SOS and a group follow the same flow: pick a team, calculate the route and offer it. A single SOS may still be offered
 * without a route when routing is not possible. Routes require a campaign.
 */
export function usesRoute(anchor: Needs, selectedCount: number, forceDirect: boolean): boolean {
  if (!anchor.campaign_id) return false;
  return selectedCount > 1 || !forceDirect;
}

type Prioritized = { priority?: string | null };

export function blockedBySecondP1(group: Prioritized[], candidate: Prioritized) {
  return candidate.priority === 'P1' && group.some(stop => stop.priority === 'P1');
}
