import { dispatchReference, fitScore, rankTeamCandidates } from '../src/operations/request-operations.team-candidates.helpers';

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

  it('keeps the nearest eligible team first for P1 even with a lower fit score', () => {
    const result = rankTeamCandidates([
      candidate('near', 1_000, 5),
      candidate('lighter', 1_001, 0),
    ], 0);

    expect(result.map(({ id, suggested, in_band }) => ({ id, suggested, in_band }))).toEqual([
      { id: 'near', suggested: true, in_band: true },
      { id: 'lighter', suggested: false, in_band: false },
    ]);
    expect(result[0]!.suggested).toBe(true);
    expect(fitScore(result[0]!)).toBeLessThan(fitScore(result[1]!));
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
  it('uses distance and workload within a 0–100 score', () => {
    const near = fitScore(candidate('near', 500, 0));
    expect(fitScore(candidate('on-spot', 0, 0))).toBe(100);
    expect(fitScore(candidate('far', 5000, 0))).toBeLessThan(near);
    expect(fitScore({ ...candidate('busy', 500, 3), recent_missions_7d: 8 })).toBeLessThan(near);
    expect(fitScore(candidate('furthest', 1000000, 50))).toBeGreaterThanOrEqual(0);
  });

  it('keeps scores and ranks over five repeated reads as valid GPS positions age', () => {
    const teams = [candidate('nearest', 1000, 0), candidate('second', 1500, 0)];
    const before = rankTeamCandidates(teams, 0).map(row => [row.id, row.suggested, fitScore(row)]);
    for (let read = 1; read <= 5; read++) {
      const older = teams.map(row => ({ ...row, position_age_s: 300 + read * 75 }));
      expect(rankTeamCandidates(older, 0).map(row => [row.id, row.suggested, fitScore(row)])).toEqual(before);
    }
  });
});

describe('dispatchReference', () => {
  it('uses the highest priority and prefers the anchor on an equal priority', () => {
    const anchor = { id: 'anchor', priority: 'P3' };
    const group = [{ id: 'z', priority: 'P2' }, { id: 'a', priority: 'P2' }];
    expect(dispatchReference(anchor, group).id).toBe('a');
    const urgent = { ...anchor, priority: 'P2' };
    expect(dispatchReference(urgent, group).id).toBe(anchor.id);
    expect(dispatchReference(urgent, [...group, { id: 'p1', priority: 'P1' }]).id).toBe('p1');
  });
});

it('returns the external team phone separately from the roster leader name and phone for staff dispatch', async () => {
  const { RequestOperationsTeamCandidatesService } = await import('../src/operations/request-operations.team-candidates.service');
  const rows = [{ id: 'team', name: 'Đội ngoài', reporting_mode: 'COORDINATOR', distance_m: 900,
    contact_phone: '0912345678', leader_id: 'leader', leader_phone: '0987654321', recent_missions_24h: 0,
    recent_missions_7d: 0, recent_history: [], position_age_s: 5, position_source: 'COORDINATOR_REPORTED' }];
  const data = { query: async () => rows };
  const sessions = { require: async () => ({}), lookupUsers: async () => [{ id: 'leader', display_name: 'Đội trưởng' }] };
  const persistence = { staffRequest: async () => ({ id: 'sos', priority: 'P2', needs_rescue: true }) };
  const service = new RequestOperationsTeamCandidatesService(data as never, sessions as never, persistence as never);
  const staff = await service.list('sos', {}, {} as never, true);
  expect(staff.items).toEqual([expect.objectContaining({
    team: expect.objectContaining({ contact_phone: '0912345678' }), leader_name: 'Đội trưởng', leader_phone: '0987654321',
  })]);
  const internal = await service.list('sos', {}, {} as never);
  expect((internal.items as { team: object }[])[0].team).not.toHaveProperty('contact_phone');
});
