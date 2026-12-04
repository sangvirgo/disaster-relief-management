import 'reflect-metadata';
import { describe, expect, it, jest } from '@jest/globals';
import type { DataSource } from 'typeorm';
import type { ReporterSession, ReporterSessionService } from '../src/requests/reporter-session';
import { TeamsQueriesService } from '../src/teams/teams-queries.service';

const actorId = '00000000-0000-4000-8000-000000000101';
const memberId = '00000000-0000-4000-8000-00000000010e';
const teamId = '00000000-0000-4000-8000-000000000201';
const request = {} as never;

const teamRow = {
  id: teamId,
  name: 'Đội xuồng cứu hộ Lệ Thủy',
  team_kind: 'VOLUNTEER',
  reporting_mode: 'APP',
  external_contact_note: null,
  availability: 'AVAILABLE',
  status: 'ACTIVE',
  version: 2,
  created_at: new Date('2026-01-01T00:00:00.000Z'),
  skills: ['BOAT_HANDLING'],
  position_age_s: null,
  position_accuracy_m: null,
  position_source: null,
  longitude: null,
  latitude: null,
};

function fixture(
  role: 'ADMIN' | 'COORDINATOR' | 'VOLUNTEER' = 'ADMIN',
  searchImpl?: () => Promise<{ items: Array<{ id: string; username: string; display_name: string }>; more: boolean }>,
) {
  const query = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([teamRow]);
  const dataSource = { query } as unknown as DataSource;
  const searchActiveUsers = jest.fn<ReporterSessionService['searchActiveUsers']>().mockImplementation(
    searchImpl ?? (async () => ({ items: [{ id: memberId, username: 'vol_member1', display_name: 'Tình nguyện viên 1' }], more: false })),
  );
  const sessions = {
    require: jest.fn<(...args: unknown[]) => Promise<ReporterSession>>().mockResolvedValue({
      userId: actorId,
      grants: [{ role_code: role, scope_type: 'SYSTEM', campaign_id: null }],
    }),
    searchActiveUsers,
  } as unknown as ReporterSessionService;

  return {
    service: new TeamsQueriesService(dataSource, sessions),
    query,
    searchActiveUsers,
  };
}

describe('TeamsQueriesService', () => {
  it('filters teams by active member_user_id', async () => {
    const { service, query } = fixture('ADMIN');

    const result = await service.list({ member_user_id: memberId, limit: 1 }, request);

    expect(result.items).toHaveLength(1);
    const [sql, values] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('EXISTS (SELECT 1 FROM team_member tm WHERE tm.team_id=t.id AND tm.user_id=$2::uuid AND tm.left_at IS NULL)');
    expect(values).toContain(memberId);
  });

  it('matches active team members via Identity search when q is provided by a TEAM_READ caller', async () => {
    const { service, query, searchActiveUsers } = fixture('COORDINATOR');

    await service.list({ q: 'vol_member1' }, request);

    expect(searchActiveUsers).toHaveBeenCalledWith('vol_member1', undefined, 100);
    const [sql, values] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('tm.user_id=ANY($3::uuid[]) AND tm.left_at IS NULL');
    expect(values).toContainEqual([memberId]);
  });

  it('falls back to team name and contact search when Identity user search fails', async () => {
    const { service, query, searchActiveUsers } = fixture('ADMIN', async () => {
      throw new Error('identity unavailable');
    });

    await service.list({ q: 'Lệ Thủy' }, request);

    expect(searchActiveUsers).toHaveBeenCalledWith('Lệ Thủy', undefined, 100);
    const [sql] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("t.name ILIKE $2 ESCAPE '!' OR t.external_contact_note ILIKE $2 ESCAPE '!'");
    expect(sql).not.toContain('ANY(');
  });

  it('skips Identity member search for callers without TEAM_READ or 1-character queries', async () => {
    const vol = fixture('VOLUNTEER');
    await vol.service.list({ q: 'vol_member1' }, request);
    expect(vol.searchActiveUsers).not.toHaveBeenCalled();

    const admin = fixture('ADMIN');
    await admin.service.list({ q: 'a' }, request);
    expect(admin.searchActiveUsers).not.toHaveBeenCalled();
  });
});
