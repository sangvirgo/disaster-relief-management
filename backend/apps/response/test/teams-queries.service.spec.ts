import 'reflect-metadata';
import { describe, expect, it, jest } from '@jest/globals';
import type { DataSource } from 'typeorm';
import type { ReporterSession, ReporterSessionService } from '../src/requests/reporter-session';
import { TeamsQueriesService } from '../src/teams/teams-queries.service';

const actorId = '00000000-0000-4000-8000-000000000101';
const memberId = '00000000-0000-4000-8000-00000000010e';
const teamId = '00000000-0000-4000-8000-000000000201';
const campaignId = '00000000-0000-4000-8000-000000000301';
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
  campaign?: string,
) {
  const query = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([teamRow]);
  const dataSource = { query } as unknown as DataSource;
  const searchActiveUsers = jest.fn<ReporterSessionService['searchActiveUsers']>().mockImplementation(
    searchImpl ?? (async () => ({ items: [{ id: memberId, username: 'vol_member1', display_name: 'Tình nguyện viên 1' }], more: false })),
  );
  const lookupUsers = jest.fn<ReporterSessionService['lookupUsers']>().mockResolvedValue([{ id: memberId, display_name: 'Nguyễn An' }]);
  const sessions = {
    lookupUsers,
    require: jest.fn<(...args: unknown[]) => Promise<ReporterSession>>().mockResolvedValue({
      userId: actorId,
      grants: campaign ? [
        { role_code: role, scope_type: 'CAMPAIGN', campaign_id: null },
        { role_code: role, scope_type: 'CAMPAIGN', campaign_id: campaign, engaged: true },
      ] : [{ role_code: role, scope_type: 'SYSTEM', campaign_id: null }],
    }),
    searchActiveUsers,
  } as unknown as ReporterSessionService;

  return {
    service: new TeamsQueriesService(dataSource, sessions),
    query,
    lookupUsers,
    searchActiveUsers,
  };
}

describe('TeamsQueriesService', () => {
  it('shows the current leader without exposing the identity key and preserves phone access on lookup failure', async () => {
    const { service, query, lookupUsers } = fixture('COORDINATOR');
    query.mockResolvedValue([{ ...teamRow, leader_id: memberId, contact_phone: '0901234567' }]);
    const result = await service.list({}, request);
    expect(result.items).toEqual([expect.objectContaining({ leader_name: 'Nguyễn An', contact_phone: '0901234567' })]);
    expect(JSON.stringify(result.items)).not.toContain(memberId);
    lookupUsers.mockRejectedValueOnce(new Error('Identity unavailable'));
    expect((await service.list({}, request)).items).toEqual([expect.objectContaining({ leader_name: null, contact_phone: '0901234567' })]);
  });

  it('returns the configured contact to existing team managers without exposing it on an ordinary roster or dispatch list', async () => {
    const row = { ...teamRow, contact_phone: '+84912345678' };
    const admin = fixture('ADMIN');
    admin.query.mockResolvedValue([row]);
    const managed = await admin.service.list({}, request);
    expect(managed.items).toEqual([expect.objectContaining({ contact_phone: '+84912345678' })]);
    const dispatch = await admin.service.list({ eligible_for_request_id: campaignId }, request);
    expect(JSON.stringify(dispatch.items)).not.toContain('contact_phone');

    const member = fixture('VOLUNTEER');
    member.query.mockResolvedValue([row]);
    const ownTeam = await member.service.list({}, request);
    expect(JSON.stringify(ownTeam.items)).not.toContain('contact_phone');
    const subCoordinator = fixture('COORDINATOR', undefined, campaignId);
    subCoordinator.query.mockResolvedValue([{ ...row, reporting_mode: 'COORDINATOR' }]);
    const scoped = await subCoordinator.service.list({}, request);
    expect(JSON.stringify(scoped.items)).not.toContain('contact_phone');
  });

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

  it('falls back to team name, plate and contact search when Identity user search fails', async () => {
    const { service, query, searchActiveUsers } = fixture('ADMIN', async () => {
      throw new Error('identity unavailable');
    });

    await service.list({ q: 'Lệ Thủy' }, request);

    expect(searchActiveUsers).toHaveBeenCalledWith('Lệ Thủy', undefined, 100);
    const [sql] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("t.name ILIKE $2 ESCAPE '!' OR concat_ws(', ', t.vehicle_plate, array_to_string(t.extra_plates, ', ')) ILIKE $2 ESCAPE '!' OR t.external_contact_note ILIKE $2 ESCAPE '!'");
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

  it('orders external teams before paging and uses distance plus team ID in the cursor', async () => {
    const { service, query } = fixture('COORDINATOR');
    query.mockResolvedValueOnce([
      { ...teamRow, distance_m: 900 },
      { ...teamRow, id: memberId, distance_m: 1200 },
    ]);
    const filters = { reporting_mode: 'COORDINATOR', eligible_for_request_id: actorId, limit: 1 } as const;

    const first = await service.list(filters, request);
    expect(first.items).toEqual([expect.objectContaining({ id: teamId, distance_m: 900 })]);
    const [sql] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('ORDER BY coalesce(distance.distance_m,2147483647),t.id LIMIT');
    await service.list({ ...filters, cursor: first.cursor as string }, request);
    const [, values] = query.mock.calls[1] as [string, unknown[]];
    expect(values.slice(-3)).toEqual([900, teamId, 2]);
  });

  it('filters known distant teams and teams busy on another SOS before pagination', async () => {
    const { service, query } = fixture('COORDINATOR');

    await service.list({ reporting_mode: 'COORDINATOR', eligible_for_request_id: actorId, nearby_only: 'true' }, request);

    const [sql] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('distance.distance_m IS NULL OR distance.distance_m <= 10000 OR');
    expect(sql).toContain('NOT EXISTS (SELECT 1 FROM mission busy');
    expect(sql).toContain('FROM mission_request_projection own');
    expect(sql).toContain('own.request_id=ar.id AND own.work_cycle=ar.work_cycle');
  });

  it('does not expose the contextual distance list to callers without a matching request scope', async () => {
    const { service, query } = fixture('VOLUNTEER');
    query.mockResolvedValueOnce([]);

    const result = await service.list({ reporting_mode: 'COORDINATOR', eligible_for_request_id: actorId }, request);

    expect(result.items).toEqual([]);
    const [sql] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('AND FALSE');
  });

  it('lets a sub-coordinator see external teams for a request within the existing campaign scope', async () => {
    const { service, query } = fixture('COORDINATOR', undefined, campaignId);
    query.mockResolvedValueOnce([{ ...teamRow, reporting_mode: 'COORDINATOR', distance_m: 8_000 }]);

    const result = await service.list({ reporting_mode: 'COORDINATOR', eligible_for_request_id: actorId }, request);

    const [sql, values] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("t.reporting_mode='COORDINATOR'");
    const campaignParam = sql.match(/ar\.campaign_id=\$(\d+)/u)?.[1];
    expect(campaignParam).toBeDefined();
    expect(values[Number(campaignParam) - 1]).toBe(campaignId);
    expect(result.items).toEqual([expect.objectContaining({ distance_m: 8_000 })]);
  });
});
