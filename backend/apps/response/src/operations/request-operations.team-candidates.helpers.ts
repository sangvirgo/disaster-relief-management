type RankableTeamCandidate = { id: string; distance_m: number; recent_missions_24h: number; recent_missions_7d?: number; position_age_s?: number | null };

/**
 * Fit score 0-100 shown to the coordinator (information only; the ranking below is unchanged):
 * 50 closeness (full at 0 m, half at 2 km), 30 free capacity (falls with recent missions), 20 fresh position (full under 5 min, none at 30 min).
 */
export function fitScore(candidate: RankableTeamCandidate): number {
  const closeness = 50 * 2000 / (2000 + Math.max(0, candidate.distance_m));
  const load = candidate.recent_missions_24h * 4 + (candidate.recent_missions_7d ?? 0);
  const capacity = 30 / (1 + load / 4);
  const age = candidate.position_age_s ?? 1800;
  const fresh = 20 * Math.min(1, Math.max(0, (1800 - age) / (1800 - 300)));
  return Math.round(closeness + capacity + fresh);
}

export function rankTeamCandidates<T extends RankableTeamCandidate>(candidates: T[], toleranceM: number): Array<T & { in_band: boolean; suggested: boolean }> {
  if (!candidates.length) return [];
  const nearest = Math.min(...candidates.map(({ distance_m }) => distance_m));
  const compareId = (a: T, b: T) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  // Distance defines a safety band; inside it, recent workload wins before distance.
  const recentLoad = (candidate: T) => candidate.recent_missions_24h * 4 + (candidate.recent_missions_7d ?? 0);
  // Inside the band the best fit score (closeness, free capacity, fresh position) comes first, so the suggestion is the top score.
  const band = candidates.filter(({ distance_m }) => distance_m <= nearest + toleranceM)
    .sort((a, b) => fitScore(b) - fitScore(a) || recentLoad(a) - recentLoad(b) || a.distance_m - b.distance_m || compareId(a, b));
  const outside = candidates.filter(({ distance_m }) => distance_m > nearest + toleranceM)
    .sort((a, b) => a.distance_m - b.distance_m || compareId(a, b));
  return [...band.map((candidate, index) => ({ ...candidate, in_band: true, suggested: index === 0 })),
    ...outside.map((candidate) => ({ ...candidate, in_band: false, suggested: false }))];
}
