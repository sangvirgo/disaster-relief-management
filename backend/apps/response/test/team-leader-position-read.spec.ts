import 'reflect-metadata';
import { describe, expect, it, jest } from '@jest/globals';
import type { DataSource } from 'typeorm';
import type { ReporterSessionService } from '../src/requests/reporter-session';
import { TeamsQueriesService } from '../src/teams/teams-queries.service';

const teamId = '00000000-0000-4000-8000-000000000002';
const userId = '00000000-0000-4000-8000-000000000003';
const row = { id: teamId, name: 'Đội cứu hộ', team_kind: 'VOLUNTEER', reporting_mode: 'APP', availability: 'AVAILABLE',
  status: 'ACTIVE', version: 1, skills: [], position_age_s: 60, position_accuracy_m: 10, position_source: 'GPS', longitude: 106.66, latitude: 10.77 };

function fixture(memberRole?: string) {
  const query = jest.fn(async (sql: string) => sql.startsWith('SELECT member_role') ? memberRole ? [{ member_role: memberRole }] : [] : [row]);
  const service = new TeamsQueriesService({ query } as unknown as DataSource,
    { require: async () => ({ userId, grants: [{ role_code: 'VOLUNTEER', scope_type: 'SYSTEM' }] }) } as unknown as ReporterSessionService);
  return { service, query };
}

describe('own-team leader position read', () => {
  it('returns the existing position to its active leader for the address summary', async () => {
    const { service, query } = fixture('LEADER');
    expect(await service.detail(teamId, {} as never)).toMatchObject({ position: { location: { coordinates: [106.66, 10.77] } } });
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('left_at IS NULL'), [teamId, userId]);
  });
  it('keeps exact coordinates hidden from an ordinary member', async () => {
    const { service } = fixture('MEMBER');
    const detail = await service.detail(teamId, {} as never);
    expect(detail.position).toMatchObject({ age_s: 60, source: 'GPS' });
    expect(detail.position).not.toHaveProperty('location');
  });
  it('continues to reject someone without active membership', async () => {
    const { service } = fixture();
    await expect(service.detail(teamId, {} as never)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
