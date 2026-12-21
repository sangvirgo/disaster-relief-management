import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateTeamDto, UpdateTeamDto } from '../src/teams/teams.dto';
import { describe, expect, it, jest } from '@jest/globals';
import type { DataSource, EntityManager } from 'typeorm';
import type { IdempotencyService } from '@c48/technical/idempotency/idempotency';
import type { ReporterSession, ReporterSessionService } from '../src/requests/reporter-session';
import type { TeamRow } from '../src/teams/teams.helpers';
import type { TeamsQueriesService } from '../src/teams/teams-queries.service';
import { TeamsProfileService } from '../src/teams/teams-profile.service';

const teamId = '00000000-0000-4000-8000-000000000002';
const userId = '00000000-0000-4000-8000-000000000003';
const idempotencyKey = '00000000-0000-4000-8000-000000000004';
const request = {} as never;

const team: TeamRow = {
  id: teamId,
  name: 'Đội cứu hộ',
  team_kind: 'VOLUNTEER',
  reporting_mode: 'APP',
  availability: 'UNAVAILABLE',
  status: 'ACTIVE',
  version: 4,
  created_at: new Date('2026-01-01T00:00:00.000Z'),
  skills: [],
  position_age_s: null,
  position_accuracy_m: null,
  position_source: null,
  longitude: null,
  latitude: null,
};

function fixture(activeMissions: unknown[] = [], currentTeam: TeamRow = team, role: 'ADMIN' | 'COORDINATOR' = 'ADMIN') {
  const dataSource = { query: jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([]) } as unknown as DataSource;
  const managerQuery = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockImplementation(async (...args) => {
    if (String(args[0]).includes('pg_advisory_xact_lock') || String(args[0]).includes('lower(regexp_replace')) return [];
    if (String(args[0]).includes('FROM mission WHERE team_id=$1')) return activeMissions;
    return [[], 0];
  });
  const manager = { query: managerQuery } as unknown as EntityManager;
  const queries = {
    findTeam: jest.fn<(...args: unknown[]) => Promise<TeamRow | undefined>>()
      .mockResolvedValueOnce(currentTeam)
      .mockResolvedValueOnce(currentTeam)
      .mockResolvedValue(currentTeam),
  } as unknown as TeamsQueriesService;
  const sessions = {
    require: jest.fn<(...args: unknown[]) => Promise<ReporterSession>>().mockResolvedValue({
      userId,
      grants: [{ role_code: role, scope_type: 'SYSTEM',}],
    }),
  } as unknown as ReporterSessionService;
  const idempotency = {
    execute: jest.fn(async (_source: DataSource, command: Parameters<IdempotencyService['execute']>[1]) => {
      const result = await command.execute(manager);
      return { status: result.status, value: result.value, replay: false };
    }),
  } as unknown as IdempotencyService;

  return {
    service: new TeamsProfileService(dataSource, idempotency, sessions, queries),
    managerQuery,
  };
}

describe('TeamsProfileService', () => {
  it('normalizes plates on creation and rejects invalid profile edits', async () => {
    const dto = plainToInstance(CreateTeamDto, {
      name: 'Đội cứu hộ', reporting_mode: 'APP', team_kind: 'VOLUNTEER', vehicle_plate: ' 43a-123.45 ',
    });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.vehicle_plate).toBe('43A-123.45');
    for (const vehicle_plate of ['---', 'ABC', '1'.repeat(21), '12/34']) {
      expect(await validate(plainToInstance(UpdateTeamDto, { expected_version: 4, vehicle_plate })))
        .toMatchObject([{ property: 'vehicle_plate' }]);
    }
  });

  it('supports multiple vehicles and rejects duplicates with different punctuation', async () => {
    const patch = (vehicle_plates: string[]) => plainToInstance(UpdateTeamDto, { expected_version: 4, vehicle_plates });
    expect(await validate(patch(['43A-123.45', '43a12345']))).toMatchObject([{ property: 'vehicle_plates' }]);
    const dto = patch(['43a-123.45', '43b-678.90']);
    expect(await validate(dto)).toHaveLength(0);
    const { service, managerQuery } = fixture();
    managerQuery.mockImplementation(async (...args) => String(args[0]).includes('UPDATE rescue_team') ? [[{ id: teamId }], 1] : []);
    await service.update(teamId, dto, idempotencyKey, request);
    const update = managerQuery.mock.calls.find(([sql]) => String(sql).includes('UPDATE rescue_team'));
    expect((update?.[1] as unknown[]).slice(-4)).toEqual([true, ['43B-678.90'], true, '43A-123.45']);
  });

  it.each(['43A-123.45', null])('accepts a plate-only patch (%s) and audits it', async (vehicle_plate) => {
    const { service, managerQuery } = fixture();
    managerQuery.mockImplementation(async (...args) => String(args[0]).includes('UPDATE rescue_team') ? [[{ id: teamId }], 1] : []);
    await service.update(teamId, { expected_version: 4, vehicle_plate }, idempotencyKey, request);
    const update = managerQuery.mock.calls.find(([sql]) => String(sql).includes('UPDATE rescue_team'));
    expect((update?.[1] as unknown[]).slice(-2)).toEqual([true, vehicle_plate]);
    expect(managerQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO audit_log'))).toBe(true);
  });

  it('refuses coordinator creation of an APP team or an external team with a leader account', async () => {
    const { service, managerQuery } = fixture([], team, 'COORDINATOR');
    for (const dto of [
      { name: 'Đội ứng dụng', team_kind: 'OTHER' as const, reporting_mode: 'APP' as const, leader_user_id: userId },
      { name: 'Đội bên ngoài', team_kind: 'OTHER' as const, reporting_mode: 'COORDINATOR' as const, leader_user_id: userId, external_contact_note: 'Điện thoại' },
    ]) await expect(service.create(dto, idempotencyKey, request)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    expect(managerQuery).not.toHaveBeenCalled();
  });

  it('refuses coordinator updates to an APP team', async () => {
    const { service, managerQuery } = fixture([], team, 'COORDINATOR');
    await expect(service.update(teamId, { expected_version: 4, name: 'Đổi tên' }, idempotencyKey, request))
      .rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    expect(managerQuery).not.toHaveBeenCalled();
  });

  it('allows coordinator edits to external contact and archives with audit, preserving the team row', async () => {
    const external = { ...team, reporting_mode: 'COORDINATOR' as const, external_contact_note: 'Bộ đàm' };
    const { service, managerQuery } = fixture([], external, 'COORDINATOR');
    managerQuery.mockImplementation(async (...args) => String(args[0]).includes('UPDATE rescue_team') ? [[{ id: teamId }], 1] : []);
    await expect(service.update(teamId, { expected_version: 4, status: 'INACTIVE', external_contact_note: 'Điện thoại mới' }, idempotencyKey, request)).resolves.toMatchObject({ status: 200 });
    expect(managerQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO audit_log'))).toBe(true);
    expect(managerQuery.mock.calls.some(([sql]) => String(sql).includes('DELETE FROM rescue_team'))).toBe(false);
  });

  it('blocks archiving an external team with any active mission', async () => {
    const { service } = fixture([{ status: 'ON_SCENE' }], { ...team, reporting_mode: 'COORDINATOR' }, 'COORDINATOR');
    await expect(service.update(teamId, { expected_version: 4, status: 'INACTIVE' }, idempotencyKey, request))
      .rejects.toMatchObject({ code: 'TEAM_BUSY', status: 409 });
  });
  it('returns a version conflict when UPDATE RETURNING affects no team rows', async () => {
    const { service, managerQuery } = fixture();

    await expect(service.update(teamId, { expected_version: 4, name: 'Đội phản ứng nhanh' }, idempotencyKey, request))
      .rejects.toMatchObject({ code: 'VERSION_CONFLICT', status: 409, details: { current_version: 4 } });

    expect(managerQuery.mock.calls.filter(([sql]) => String(sql).includes('UPDATE rescue_team'))).toHaveLength(1);
  });

  it('does not mark a team unavailable while it has an offered mission', async () => {
    const { service, managerQuery } = fixture([{ status: 'OFFERED' }], { ...team, availability: 'AVAILABLE' });

    await expect(service.update(
      teamId, { expected_version: 4, availability: 'UNAVAILABLE' }, idempotencyKey, request,
    )).rejects.toMatchObject({ code: 'TEAM_BUSY', status: 409 });

    expect(managerQuery).toHaveBeenCalledTimes(1);
  expect(String(managerQuery.mock.calls[0]?.[0] ?? '')).toContain("FROM mission WHERE team_id=$1 AND status='OFFERED'");
  });

  it('keeps an active team with an offered mission busy during update', async () => {
    const { service, managerQuery } = fixture([{ status: 'OFFERED' }]);
    await expect(service.update(teamId, { expected_version: 4, availability: 'UNAVAILABLE' }, idempotencyKey, request))
      .rejects.toMatchObject({ code: 'TEAM_BUSY', status: 409 });
    expect(managerQuery).toHaveBeenCalledTimes(1);
    expect(String(managerQuery.mock.calls[0]?.[0] ?? '')).toContain("status='OFFERED'");
  });

  it('rejects a team update while a mission is active', async () => {
    const { service, managerQuery } = fixture([{ status: 'OFFERED' }]);
    await expect(service.update(teamId, { expected_version: 4, availability: 'UNAVAILABLE' }, idempotencyKey, request))
      .rejects.toMatchObject({ code: 'TEAM_BUSY', status: 409 });
    expect(String(managerQuery.mock.calls[0]?.[0] ?? '')).toContain("status='OFFERED'");
  });
});
