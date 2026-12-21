import { createHash } from 'node:crypto';
import { jest } from '@jest/globals';
import type { DataSource } from 'typeorm';
import { rankTeamCandidates } from '../src/operations/request-operations.team-candidates.helpers';
import { DemoPositionKeeperService } from '../src/teams/demo-position-keeper.service';
import { demoWorkloadOffset } from '../src/teams/demo-workload';

describe('demo workload clock', () => {
  const original = process.env.C48_DEMO_KEEP_TEAM_POSITIONS;
  afterEach(() => {
    if (original === undefined) delete process.env.C48_DEMO_KEEP_TEAM_POSITIONS;
    else process.env.C48_DEMO_KEEP_TEAM_POSITIONS = original;
  });

  it('uses real time outside demos', () => {
    process.env.C48_DEMO_KEEP_TEAM_POSITIONS = 'off';
    expect(demoWorkloadOffset()).toBe("interval '0'");
  });

  it('shifts only the two seeded missions and preserves their durations', () => {
    process.env.C48_DEMO_KEEP_TEAM_POSITIONS = 'on';
    const sql = demoWorkloadOffset();
    expect(sql.match(/WHEN/g)).toHaveLength(2);
    expect(sql).toContain("ELSE interval '0'");
    for (const [slug, minutes] of [['tired', 990], ['busy', 240]] as const) {
      const hash = createHash('md5').update('c48-workload-mission-' + slug).digest('hex').split('');
      hash[12] = '4';
      hash[16] = '8';
      const id = hash.join('').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
      expect(sql).toContain(`WHEN '${id}' THEN q.query_time - m.created_at - interval '${minutes + 35} minutes'`);
    }
  });

  it('selects the rested team for P2 and the nearer available team for P1', () => {
    const teams = [
      { id: 'tired', distance_m: 20, worked_hours_24h: 16.5 },
      { id: 'busy', distance_m: 60, worked_hours_24h: 4 },
      { id: 'fresh', distance_m: 120, worked_hours_24h: 0 },
    ];
    for (const [band, expected] of [[0, 'busy'], [500, 'fresh']] as const) {
      const ranked = rankTeamCandidates(teams, band, false);
      expect(ranked.filter(team => team.suggested).map(team => team.id)).toEqual([expected]);
      expect(ranked.find(team => team.id === 'tired')).toMatchObject({ needs_rest: true, suggested: false });
    }
  });

  it('refreshes positions at startup and every five minutes only in demo mode', () => {
    jest.useFakeTimers();
    const query = jest.fn(async () => []);
    const keeper = new DemoPositionKeeperService({ query } as unknown as DataSource);
    try {
      process.env.C48_DEMO_KEEP_TEAM_POSITIONS = 'off';
      keeper.onModuleInit();
      jest.advanceTimersByTime(300_000);
      expect(query).not.toHaveBeenCalled();
      process.env.C48_DEMO_KEEP_TEAM_POSITIONS = 'on';
      keeper.onModuleInit();
      jest.advanceTimersByTime(300_000);
      keeper.onModuleDestroy();
      jest.advanceTimersByTime(300_000);
      expect(query).toHaveBeenCalledTimes(2);
      expect(query).toHaveBeenCalledWith(expect.stringMatching(/^UPDATE team_position SET captured_at=/));
    } finally {
      keeper.onModuleDestroy();
      jest.useRealTimers();
    }
  });
});
