import { jest } from '@jest/globals';
import { dispatchReference, rankTeamCandidates } from '../src/operations/request-operations.team-candidates.helpers';
import { RequestOperationsTeamCandidatesService } from '../src/operations/request-operations.team-candidates.service';

function candidate(id: string, distance_m: number, worked_hours_24h: number) {
  return { id, distance_m, worked_hours_24h, recent_missions_24h: 0 };
}

describe('rankTeamCandidates', () => {
  it.each(['P3', 'P4'])('%s suggests the least-worked team in the band', () => {
    const result = rankTeamCandidates([
      candidate('near', 1_000, 5),
      candidate('lighter', 1_500, 1),
    ], 2_000);

    expect(result.map(({ id, suggested, in_band }) => ({ id, suggested, in_band }))).toEqual([
      { id: 'lighter', suggested: true, in_band: true },
      { id: 'near', suggested: false, in_band: true },
    ]);
  });

  it('keeps the nearest eligible team first for P1 even with more hours', () => {
    const result = rankTeamCandidates([
      candidate('near', 1_000, 5),
      candidate('lighter', 1_001, 0),
    ], 0);

    expect(result.map(({ id, suggested, in_band }) => ({ id, suggested, in_band }))).toEqual([
      { id: 'near', suggested: true, in_band: true },
      { id: 'lighter', suggested: false, in_band: false },
    ]);
    expect(result[0]!.suggested).toBe(true);
  });

  it('balances P2 by hours within 500 m', () => {
    const result = rankTeamCandidates([
      candidate('overloaded', 467, 3),
      candidate('idle', 958, 0),
    ], 500);

    expect(result.map(({ id }) => id)).toEqual(['idle', 'overloaded']);
    expect(result[0]).toMatchObject({ id: 'idle', suggested: true, in_band: true });
  });

  it('uses raw distance when both displayed distances round to the same tenth', () => {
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

  it('breaks P1 distance ties by hours but ignores hours outside the P2 band', () => {
    const rows = [candidate('a', 700, 4), candidate('b', 700, 2)];
    expect(rankTeamCandidates(rows, 0).map(row => row.id)).toEqual(['b', 'a']);
    expect(rankTeamCandidates([...rows, candidate('near', 150, 5)], 500).map(row => row.id))
      .toEqual(['near', 'a', 'b']);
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

  it('recalculates the P2 band without the declining team and puts it last', () => {
    const declined = { ...candidate('declined', 200, 0), declined_for_request: true };
    const result = rankTeamCandidates([declined, candidate('busy', 1_000, 5), candidate('ready', 1_400, 0)], 500);
    expect(result.map(row => [row.id, row.suggested, row.in_band])).toEqual([
      ['ready', true, true], ['busy', false, true], ['declined', false, false],
    ]);
    expect(rankTeamCandidates([declined], 500)[0]?.suggested).toBe(false);
  });
});

describe('team rest', () => {
  it('excludes resting teams from the band even with APP preference', () => {
    const result = rankTeamCandidates([
      { ...candidate('rest', 10, 16), reporting_mode: 'APP' },
      candidate('near', 800, 15.9), candidate('edge', 1300, 1),
    ], 500, true);
    expect(result.map(row => [row.id, row.suggested, row.needs_rest, row.in_band])).toEqual([
      ['edge', true, false, true], ['near', false, false, true], ['rest', false, true, false],
    ]);
  });

  it('keeps declined teams last and suggests nobody when all need rest or declined', () => {
    const rows = rankTeamCandidates([{ ...candidate('declined', 5, 0), declined_for_request: true },
      candidate('rest', 10, 17)], 0);
    expect(rows.map(row => [row.id, row.suggested])).toEqual([['rest', false], ['declined', false]]);
  });
});

describe('GPS freshness', () => {
  it('keeps ranks over five repeated reads as valid GPS positions age', () => {
    const teams = [candidate('nearest', 1000, 0), candidate('second', 1500, 0)];
    const before = rankTeamCandidates(teams, 0).map(row => [row.id, row.suggested]);
    for (let read = 1; read <= 5; read++) {
      const older = teams.map(row => ({ ...row, position_age_s: 300 + read * 75 }));
      expect(rankTeamCandidates(older, 0).map(row => [row.id, row.suggested])).toEqual(before);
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
  const rows = [{ id: 'team', name: 'Đội ngoài', reporting_mode: 'COORDINATOR', distance_m: 900, worked_hours_24h: 3.5,
    contact_phone: '0912345678', leader_id: 'leader', leader_phone: '0987654321', recent_missions_24h: 0,
    recent_missions_7d: 0, recent_history: [], position_age_s: 5, position_source: 'COORDINATOR_REPORTED' }];
  const data = { query: async () => [...rows, { ...rows[0], id: 'unknown', distance_m: null, worked_hours_24h: 16 }] };
  const sessions = { require: async () => ({}), lookupUsers: async () => [{ id: 'leader', display_name: 'Đội trưởng' }] };
  const persistence = { staffRequest: async () => ({ id: 'sos', priority: 'P2', needs_rescue: true }) };
  const service = new RequestOperationsTeamCandidatesService(data as never, sessions as never, persistence as never);
  const staff = await service.list('sos', {}, {} as never, true);
  expect(staff.parameters).toMatchObject({ shift_cap_hours: 16 });
  expect(staff.unknown_position).toEqual([expect.objectContaining({
    worked_hours_24h: 16, needs_rest: true, suggested: false, in_band: false,
  })]);
  expect(staff.items).toEqual([expect.objectContaining({
    worked_hours_24h: 3.5, needs_rest: false, team: expect.objectContaining({ contact_phone: '0912345678' }), leader_name: 'Đội trưởng', leader_phone: '0987654321',
  })]);
  const internal = await service.list('sos', {}, {} as never);
  expect((internal.items as { team: object }[])[0].team).not.toHaveProperty('contact_phone');
});

it.each([
  { rescue: true, supply: false, stock: false, declaredDecline: false, expected: 'outside' },
  { rescue: true, supply: false, stock: false, declaredDecline: true, expected: 'app' },
  { rescue: false, supply: true, stock: true, declaredDecline: false, expected: 'app' },
  { rescue: false, supply: true, stock: false, declaredDecline: false, expected: 'outside' },
])('uses the scope of the selected SOS and the supply exception for $expected', async ({ rescue, supply, stock, declaredDecline, expected }) => {
  const rows = [
    { ...candidate('outside', 500, 2), reporting_mode: 'COORDINATOR', declined_for_request: declaredDecline },
    { ...candidate('app', 4_000, 0), reporting_mode: 'APP', declined_for_request: false },
  ];
  const query = jest.fn(async (_sql: string, _params: unknown[]) => rows);
  const staffRequest = async (_db: unknown, id: string) => ({ id, priority: id === 'urgent' ? 'P1' : 'P3', campaign_id: 'campaign',
    incident_category_code: 'FLOOD', needs_rescue: rescue, needs_relief_supplies: supply });
  const service = new RequestOperationsTeamCandidatesService({ query } as never, { serviceToken: async () => 'token' } as never, { staffRequest } as never);
  const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ available: stock }) } as Response);
  try {
    const result = await service.listForSession('anchor', { group_ids: ['urgent'] }, {} as never);
    expect(result.items).toEqual([expect.objectContaining({ team: expect.objectContaining({ id: expected }), suggested: true }),
      expect.objectContaining({ suggested: false })]);
    expect(result.items).toContainEqual(expect.objectContaining({ team: expect.objectContaining({ id: 'outside' }), declined_for_request: declaredDecline }));
    expect(query).toHaveBeenCalledWith(expect.stringContaining("m.parent_status='DECLINED'"), ['urgent', 10_000, ['anchor', 'urgent']]);
    expect(query.mock.calls[0]?.[0]).toContain('m.work_cycle=r.work_cycle');
    expect(fetch).toHaveBeenCalledTimes(supply ? 1 : 0);
  } finally {
    fetch.mockRestore();
  }
});
