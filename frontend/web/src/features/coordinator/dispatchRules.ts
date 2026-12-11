type Needs = { campaign_id?: string | null; needs_rescue?: boolean | null; needs_relief_supplies?: boolean };
type Point = { latitude: number; longitude: number };

export function hasCompletedMissionInCycle(
  missions: { status: string; work_cycle?: number }[], workCycle: number | undefined, serverHasCompletion = false,
): boolean {
  return serverHasCompletion || missions.some((mission) => mission.status === 'COMPLETED' &&
    (workCycle === undefined || mission.work_cycle === undefined || mission.work_cycle === workCycle));
}

/**
 * One SOS and a group follow the same flow: pick a team, compute the route, offer it. A single SOS may still be offered
 * without a route when routing is not possible. Routes require a campaign.
 */
export function usesRoute(anchor: Needs, selectedCount: number, forceDirect: boolean): boolean {
  if (!anchor.campaign_id) return false;
  return selectedCount > 1 || !forceDirect;
}

/** One mission carries at most one P1 SOS. */
export function blockedBySecondP1(selected: { priority?: string | null }[], candidate: { priority?: string | null }): boolean {
  return candidate.priority === 'P1' && selected.some((s) => s.priority === 'P1');
}

type ExternalTeamCandidate = {
  id: string;
  status: 'ACTIVE' | 'INACTIVE';
  availability: 'AVAILABLE' | 'UNAVAILABLE';
  busy?: boolean;
  distance_m?: number;
  skill_eligible?: boolean;
  external_contact_note?: string | null;
  position: { age_s: number } | null;
};

const EXTERNAL_TEAM_POSITION_FRESH_S = 30 * 60;
const EXTERNAL_TEAM_ASSIGNMENT_RADIUS_M = 10_000;

export function canAssignExternalTeam(team: ExternalTeamCandidate, missionAssigned = false): boolean {
  const fresh = team.position !== null && team.position.age_s <= EXTERNAL_TEAM_POSITION_FRESH_S;
  const nearby = typeof team.distance_m === 'number' && team.distance_m <= EXTERNAL_TEAM_ASSIGNMENT_RADIUS_M;
  const hasContact = team.external_contact_note === undefined || Boolean(team.external_contact_note?.trim());
  return !missionAssigned && !team.busy && team.status === 'ACTIVE' && team.availability === 'AVAILABLE'
    && team.skill_eligible !== false && fresh && nearby && hasContact;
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
