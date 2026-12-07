type Needs = { campaign_id?: string | null; needs_rescue?: boolean | null; needs_relief_supplies?: boolean };
type Point = { latitude: number; longitude: number };

/**
 * A rescue goes straight to the team. A route is only computed when there is an order to decide: two or more SOS, or one
 * delivery-only SOS (warehouse, then SOS). Routes require a campaign.
 */
export function usesRoute(anchor: Needs, selectedCount: number, forceDirect: boolean): boolean {
  if (!anchor.campaign_id) return false;
  if (selectedCount > 1) return true;
  return !forceDirect && Boolean(anchor.needs_relief_supplies) && anchor.needs_rescue === false;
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

export function sortExternalTeams<T extends ExternalTeamCandidate>(teams: T[], missionTeamIds: ReadonlySet<string> = new Set()): T[] {
  const rank = (team: T) => {
    if (canAssignExternalTeam(team, missionTeamIds.has(team.id))) return 0;
    const hasContact = team.external_contact_note === undefined || Boolean(team.external_contact_note?.trim());
    const availableForPosition = !missionTeamIds.has(team.id) && !team.busy && team.status === 'ACTIVE'
      && team.availability === 'AVAILABLE' && team.skill_eligible !== false && hasContact;
    const fresh = team.position !== null && team.position.age_s <= EXTERNAL_TEAM_POSITION_FRESH_S;
    const nearby = typeof team.distance_m === 'number' && team.distance_m <= EXTERNAL_TEAM_ASSIGNMENT_RADIUS_M;
    if (availableForPosition && (!fresh || !nearby)) return 1;
    if (team.skill_eligible === false) return 2;
    return 3;
  };
  return teams.map((team, index) => ({ team, index, rank: rank(team) }))
    .sort((left, right) => left.rank - right.rank
      || (left.rank === 1 ? (left.team.distance_m ?? Number.POSITIVE_INFINITY) - (right.team.distance_m ?? Number.POSITIVE_INFINITY) : 0)
      || left.index - right.index)
    .map(({ team }) => team);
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
