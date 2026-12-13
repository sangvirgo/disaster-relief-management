type Needs = { campaign_id?: string | null; needs_rescue?: boolean | null; needs_relief_supplies?: boolean };
type Point = { latitude: number; longitude: number };

export function hasCompletedMissionInCycle(
  missions: { status: string; work_cycle?: number }[], workCycle: number | undefined, serverHasCompletion = false,
): boolean {
  return serverHasCompletion || missions.some((mission) => mission.status === 'COMPLETED' &&
    (workCycle === undefined || mission.work_cycle === undefined || mission.work_cycle === workCycle));
}

export const dispatchRefreshCodes = ['TEAM_BUSY', 'TEAM_NOT_ELIGIBLE', 'ROUTE_STALE', 'VERSION_CONFLICT', 'LEADER_REQUIRED',
  'OVERRIDE_REASON_REQUIRED', 'ROUTE_REQUEST_NOT_READY', 'PENDING_SUPPLEMENT_REVIEW', 'CAMPAIGN_PAUSED'];

/**
 * One SOS and a group follow the same flow: pick a team, calculate the route and offer it. A single SOS may still be offered
 * without a route when routing is not possible. Routes require a campaign.
 */
export function usesRoute(anchor: Needs, selectedCount: number, forceDirect: boolean): boolean {
  if (!anchor.campaign_id) return false;
  return selectedCount > 1 || !forceDirect;
}

export function rankDispatchCandidates<T extends { team: { reporting_mode: string } }>(teams: T[]): T[] {
  return [...teams].sort((a, b) => Number(b.team.reporting_mode === 'APP') - Number(a.team.reporting_mode === 'APP'));
}

/** One mission carries at most one P1 SOS. */
export function blockedBySecondP1(selected: { priority?: string | null }[], candidate: { priority?: string | null }): boolean {
  return candidate.priority === 'P1' && selected.some((s) => s.priority === 'P1');
}

// Suggestion coordinates are rounded to three decimals, so allow for that error; the server remains authoritative.
const MAX_APPROX_PAIR_M = 2_000 + 160;

export function tooFarToGroup(selected: { approx_location?: Point }[], candidate: { approx_location?: Point }): boolean {
  const to = candidate.approx_location;
  if (!to) return false;
  const rad = Math.PI / 180;
  return selected.some(({ approx_location: from }) => {
    if (!from) return false;
    const h =
      Math.sin(((to.latitude - from.latitude) * rad) / 2) ** 2 +
      Math.cos(from.latitude * rad) * Math.cos(to.latitude * rad) * Math.sin(((to.longitude - from.longitude) * rad) / 2) ** 2;
    return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(h))) > MAX_APPROX_PAIR_M;
  });
}
