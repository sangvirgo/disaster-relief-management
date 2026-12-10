import { fitScore, rankTeamCandidates } from '../src/operations/request-operations.team-candidates.helpers';

function candidate(id: string, distance_m: number, recent_missions_24h: number) {
  return { id, distance_m, recent_missions_24h };
}

describe('rankTeamCandidates', () => {
  it.each(['P3', 'P4'])('%s suggests the best fit score, which balances distance and workload', () => {
    const result = rankTeamCandidates([
      candidate('near', 1_000, 5),
      candidate('lighter', 1_500, 1),
    ], 2_000);

    expect(result.map(({ id, suggested, in_band }) => ({ id, suggested, in_band }))).toEqual([
      { id: 'lighter', suggested: true, in_band: true },
      { id: 'near', suggested: false, in_band: true },
    ]);
  });

  it('suggests the highest fit score even when a nearer team is heavily loaded', () => {
    const result = rankTeamCandidates([
      candidate('near', 1_000, 5),
      candidate('lighter', 1_001, 0),
    ], 0);

    expect(result.map(({ id, suggested, in_band }) => ({ id, suggested, in_band }))).toEqual([
      { id: 'lighter', suggested: true, in_band: false },
      { id: 'near', suggested: false, in_band: true },
    ]);
    expect(result[0]!.suggested).toBe(true);
    expect(fitScore(result[0]!)).toBeGreaterThan(fitScore(result[1]!));
  });

  it('never suggests a team with a lower displayed fit score than another eligible team', () => {
    const result = rankTeamCandidates([
      candidate('overloaded', 467, 3),
      candidate('idle', 958, 0),
    ], 500);

    expect(result.map(({ id }) => id)).toEqual(['idle', 'overloaded']);
    expect(result[0]).toMatchObject({ id: 'idle', suggested: true, in_band: true });
    expect(fitScore(result[0]!)).toBeGreaterThanOrEqual(fitScore(result[1]!));
  });

  it('breaks an equal fit score by raw distance when both displayed distances round to the same tenth', () => {
    const nearestDistance = 100.03;
    const fartherDistance = 100.04;
    expect(Math.round(nearestDistance * 10) / 10).toBe(Math.round(fartherDistance * 10) / 10);

    const result = rankTeamCandidates([
      candidate('farther', fartherDistance, 0),
      candidate('nearest', nearestDistance, 0),
    ], 0);

    expect(result.map(({ id, in_band, suggested }) => ({ id, in_band, suggested }))).toEqual([
      { id: 'nearest', in_band: true, suggested: true },
      { id: 'farther', in_band: false, suggested: false },
    ]);
  });

  it('uses the inclusive 500 m P2 band and keeps farther radius rows outside it', () => {
    const result = rankTeamCandidates([
      candidate('nearest', 1_000, 3),
      candidate('edge', 1_500, 1),
      candidate('farther', 9_000, 0),
    ], 500);

    expect(result.map(({ id, in_band, suggested }) => ({ id, in_band, suggested }))).toEqual([
      { id: 'edge', in_band: true, suggested: true },
      { id: 'nearest', in_band: true, suggested: false },
      { id: 'farther', in_band: false, suggested: false },
    ]);
  });

  it('breaks workload and distance ties by team id, including outside the band', () => {
    const result = rankTeamCandidates([
      candidate('b', 1_000, 1),
      candidate('a', 1_000, 1),
      candidate('outside-b', 5_000, 0),
      candidate('outside-a', 5_000, 3),
    ], 0);

    expect(result.map(({ id }) => id)).toEqual(['a', 'b', 'outside-b', 'outside-a']);
    expect(result.filter(({ suggested }) => suggested)).toHaveLength(1);
  });

  it('suggests nobody when there are no fresh in-radius candidates', () => {
    expect(rankTeamCandidates([], 2_000)).toEqual([]);
  });
});

describe('fitScore', () => {
  it('is 100 for a free team on the spot with a fresh position', () => {
    expect(fitScore({ id: 'a', distance_m: 0, recent_missions_24h: 0, position_age_s: 60 })).toBe(100);
  });
  it('falls with distance, recent work and an old position, and stays within 0-100', () => {
    const near = fitScore({ id: 'a', distance_m: 500, recent_missions_24h: 0, position_age_s: 60 });
    const far = fitScore({ id: 'b', distance_m: 5_000, recent_missions_24h: 0, position_age_s: 60 });
    const busy = fitScore({ id: 'c', distance_m: 500, recent_missions_24h: 3, recent_missions_7d: 8, position_age_s: 60 });
    const stale = fitScore({ id: 'd', distance_m: 500, recent_missions_24h: 0, position_age_s: 1_700 });
    expect(near).toBeGreaterThan(far);
    expect(near).toBeGreaterThan(busy);
    expect(near).toBeGreaterThan(stale);
    expect(fitScore({ id: 'e', distance_m: 1_000_000, recent_missions_24h: 50, position_age_s: null })).toBeGreaterThanOrEqual(0);
  });
});
