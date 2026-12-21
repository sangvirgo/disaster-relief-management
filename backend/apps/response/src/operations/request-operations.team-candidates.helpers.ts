type RankableTeamCandidate = {
  id: string; distance_m: number; worked_hours_24h: number;
  declined_for_request?: boolean; reporting_mode?: string;
};

export function dispatchReference<T extends { id: string; priority?: string | null }>(anchor: T, requests: T[]): T {
  return requests.reduce((best, row) => {
    const priority = row.priority ?? 'P5';
    const bestPriority = best.priority ?? 'P5';
    if (priority < bestPriority || (priority === bestPriority && best.id !== anchor.id && row.id < best.id)) return row;
    return best;
  }, anchor);
}

// NWCG Standards for Interagency Incident Business Management ch. 10 / NIFC Red Book ch. 7:
// 2:1 work/rest allows 16 h of work in 24 h. Longer shifts require documented justification.
export const TEAM_SHIFT_CAP_HOURS = 16;

export function teamWorkload(worked_hours_24h: number) {
  return { worked_hours_24h, needs_rest: worked_hours_24h >= TEAM_SHIFT_CAP_HOURS };
}

export function rankTeamCandidates<T extends RankableTeamCandidate>(candidates: T[], toleranceM: number, preferApp = false) {
  const teams = candidates.map(row => ({ ...row, ...teamWorkload(row.worked_hours_24h) }));
  const available = (row: typeof teams[number]) => !row.declined_for_request && !row.needs_rest;
  const boundary = Math.min(...teams.filter(available).map(row => row.distance_m)) + toleranceM;
  const inBand = (row: typeof teams[number]) => available(row) && row.distance_m <= boundary;
  const compareId = (a: T, b: T) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  const ranked = teams.sort((a, b) => {
    const byDecline = Number(Boolean(a.declined_for_request)) - Number(Boolean(b.declined_for_request));
    const byRest = Number(a.needs_rest) - Number(b.needs_rest);
    const byMode = preferApp ? Number(b.reporting_mode === 'APP') - Number(a.reporting_mode === 'APP') : 0;
    if (byDecline || byRest || byMode) return byDecline || byRest || byMode;
    if (toleranceM === 0) return a.distance_m - b.distance_m || a.worked_hours_24h - b.worked_hours_24h || compareId(a, b);
    return Number(inBand(b)) - Number(inBand(a)) ||
      (inBand(a) && inBand(b) ? a.worked_hours_24h - b.worked_hours_24h : 0) ||
      a.distance_m - b.distance_m || compareId(a, b);
  });
  return ranked.map((candidate, index) => ({
    ...candidate,
    in_band: inBand(candidate),
    suggested: index === 0 && available(candidate),
  }));
}
