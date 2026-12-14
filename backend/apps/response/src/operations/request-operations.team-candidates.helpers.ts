type RankableTeamCandidate = {
  id: string; distance_m: number; recent_missions_24h: number; recent_missions_7d?: number;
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

/**
 * Fit score 0-100 for eligible teams: 60 for closeness and 40 for recent workload.
 * Position freshness is an eligibility check, not a score that decays while dispatch is open.
 */
export function fitScore(candidate: RankableTeamCandidate): number {
  const closeness = 60 * 2000 / (2000 + Math.max(0, candidate.distance_m));
  const capacity = 40 / (1 + recentLoad(candidate) / 4);
  return Math.round(closeness + capacity);
}

const recentLoad = (candidate: RankableTeamCandidate) => candidate.recent_missions_24h * 4 + (candidate.recent_missions_7d ?? 0);

export function rankTeamCandidates<T extends RankableTeamCandidate>(candidates: T[], toleranceM: number, preferApp = false): Array<T & { in_band: boolean; suggested: boolean }> {
  const boundary = Math.min(...candidates.filter(row => !row.declined_for_request).map(row => row.distance_m)) + toleranceM;
  const inBand = (candidate: T) => !candidate.declined_for_request && candidate.distance_m <= boundary;
  const compareId = (a: T, b: T) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  const ranked = [...candidates].sort((a, b) => {
    const byDecline = Number(Boolean(a.declined_for_request)) - Number(Boolean(b.declined_for_request));
    const byMode = preferApp ? Number(b.reporting_mode === 'APP') - Number(a.reporting_mode === 'APP') : 0;
    if (byDecline || byMode) return byDecline || byMode;
    if (toleranceM === 0) return a.distance_m - b.distance_m || recentLoad(a) - recentLoad(b) || compareId(a, b);
    return Number(inBand(b)) - Number(inBand(a)) ||
      (inBand(a) && inBand(b) ? fitScore(b) - fitScore(a) || recentLoad(a) - recentLoad(b) : 0) ||
      a.distance_m - b.distance_m || compareId(a, b);
  });
  return ranked.map((candidate, index) => ({
    ...candidate,
    in_band: inBand(candidate),
    suggested: index === 0 && !candidate.declined_for_request,
  }));
}
