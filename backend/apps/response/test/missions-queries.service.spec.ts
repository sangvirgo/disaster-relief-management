import { jest } from '@jest/globals';
import type { DataSource } from 'typeorm';
import type { Request } from 'express';
import { MissionsQueriesService } from '../src/missions/missions-queries.service';
import { ReporterSessionService } from '../src/requests/reporter-session';

const userId = '00000000-0000-4000-8000-000000000002';
const ledTeamId = '00000000-0000-4000-8000-000000000003';
const memberTeamId = '00000000-0000-4000-8000-000000000004';
const missionId = '00000000-0000-4000-8000-000000000005';

const missionRow = (id: string, teamId: string, teamStatus = 'ACTIVE', teamReportingMode = 'APP') => ({
  id, request_id: '00000000-0000-4000-8000-000000000006', team_id: teamId, team_name: 'Đội A', work_cycle: 1,
  team_status: teamStatus, team_reporting_mode: teamReportingMode,
  status: 'ACCEPTED', mission_kind: 'RESCUE', version: '3', created_at: '2026-10-01T00:00:00.000Z',
  cursor_created_at: '2026-10-01T00:00:00.000000Z', campaign_id: null,
  approved_facts: { reporter_contact_phone: '0912345678', reporter_declared_danger: false },
});

function build(options: { grants?: unknown[]; memberRole?: 'LEADER' | 'MEMBER' | null; teams?: unknown[]; rows?: unknown[]; requestEvidence?: unknown[]; queryLog?: Array<[string, unknown[]]> }) {
  const query = jest.fn(async (sql: string, values?: unknown[]) => {
    options.queryLog?.push([sql, values ?? []]);
    if (sql.includes('FROM evidence_metadata WHERE request_id')) return options.requestEvidence ?? [];
    if (sql.includes('FROM team_member WHERE user_id')) return options.teams ?? [];
    if (sql.includes('SELECT member_role FROM team_member')) return options.memberRole ? [{ member_role: options.memberRole }] : [];
    if (sql.includes('FROM mission_event') || sql.includes('FROM evidence_metadata')) return [];
    return options.rows ?? [];
  });
  const sessions = {
    require: jest.fn(async () => ({ userId, grants: options.grants ?? [] })),
  } as unknown as ReporterSessionService;
  const service = new MissionsQueriesService({ query } as unknown as DataSource, sessions, { offerOverdueMinutes: 10 } as never);
  return service;
}
const request = {} as Request;
const coordinatorGrant = {
  role_code: 'COORDINATOR', scope_type: 'SYSTEM', campaign_id: null,
};

describe('MissionsQueriesService can_manage_mission', () => {
  it('orders all missions newest first before pagination and uses stop priorities', async () => {
    const queryLog: Array<[string, unknown[]]> = [];
    await build({ queryLog, teams: [{ team_id: ledTeamId }] }).mine({ limit: 10 }, request);
    const sql = queryLog.find(([text]) => text.includes('FROM mission m'))?.[0];
    expect(sql).toContain('ORDER BY m.created_at DESC,m.id DESC LIMIT');
    expect(sql).toContain('(m.created_at,m.id)<');
    expect(sql).toContain('SELECT st.priority FROM mission_stop');
  });
  it('returns mission-scoped external-team contact to engaged sub-coordinators without global TEAM_READ', async () => {
    const row = { ...missionRow(missionId, ledTeamId, 'ACTIVE', 'COORDINATOR'), campaign_id: 'campaign-a', external_contact_note: 'Liên hệ qua bộ đàm' };
    const grant = { role_code: 'COORDINATOR', scope_type: 'CAMPAIGN', campaign_id: 'campaign-a', engaged: true };
    const detail = await build({ grants: [grant], rows: [row] }).detail(missionId, request);
    expect(detail.can_record_on_behalf).toBe(true);
    expect(detail.team).toMatchObject({ reporting_mode: 'COORDINATOR', external_contact_note: 'Liên hệ qua bộ đàm' });
    await expect(build({ grants: [{ ...grant, campaign_id: 'campaign-b' }], rows: [row] }).detail(missionId, request))
      .rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    const member = await build({ memberRole: 'MEMBER', rows: [row] }).detail(missionId, request);
    expect(member.can_record_on_behalf).toBe(false);
    expect(member.team).not.toHaveProperty('external_contact_note');
  });
  it('keeps assignment history and separately allowlists latest approved facts without leaking contacts', async () => {
    const row = { ...missionRow(missionId, memberTeamId), approved_facts: { people_affected: 12, description: 'Tình huống cũ' },
      current_approved_facts: { people_affected: 14, description: 'Đi vào phía sau nhà', reporter_contact_phone: 'private', reporter_name: 'private', reporter_declared_danger: true },
      situation_approved_at: '2026-11-28T03:00:00Z', situation_changed: true };
    const detail = await build({ memberRole: 'MEMBER', rows: [row] }).detail(missionId, request);
    expect(detail.people_affected).toBe(12);
    expect(detail.current_situation).toEqual({ people_affected: 14, children_count: null, elderly_count: null, description: 'Đi vào phía sau nhà', declared_danger: true,
      location: null, approved_at: '2026-11-28T03:00:00.000Z', changed_since_assignment: true });
    expect(JSON.stringify(detail)).not.toContain('private');
    await expect(build({ memberRole: null, rows: [row] }).detail(missionId, request)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('marks missions of led teams true and of member-only teams false, with contacts only for led teams', async () => {
    const service = build({
      teams: [{ team_id: ledTeamId, member_role: 'LEADER' }, { team_id: memberTeamId, member_role: 'MEMBER' }],
      rows: [missionRow('a', ledTeamId), missionRow('b', memberTeamId)],
    });

    const page = await service.mine({}, request) as { items: Array<Record<string, unknown>> };

    expect(page.items.map((item) => item.can_manage_mission)).toEqual([true, false]);
    expect(page.items[0]).toHaveProperty('reporter_contact_phone', '0912345678');
    expect(page.items[1]).not.toHaveProperty('reporter_contact_phone');
  });

  it('returns true in detail only for an active team leader', async () => {
    const detail = await build({ memberRole: 'LEADER', rows: [missionRow(missionId, ledTeamId)] }).detail(missionId, request);
    expect(detail.can_manage_mission).toBe(true);
    expect(detail).toHaveProperty('reporter_contact_phone');
  });

  it('returns false in detail for a plain member and hides contacts', async () => {
    const detail = await build({ memberRole: 'MEMBER', rows: [missionRow(missionId, memberTeamId)] }).detail(missionId, request);
    expect(detail.can_manage_mission).toBe(false);
    expect(detail).not.toHaveProperty('reporter_contact_phone');
  });

  it('returns false for scoped staff who see contacts but are not on the team', async () => {
    const detail = await build({ memberRole: null, grants: [coordinatorGrant], rows: [missionRow(missionId, ledTeamId)] })
      .detail(missionId, request);
    expect(detail.can_manage_mission).toBe(false);
    expect(detail).toHaveProperty('reporter_contact_phone', '0912345678');
  });

  it('offers leader commands to the leader account of a coordinator-reported team', async () => {
    const detail = await build({ memberRole: 'LEADER', rows: [missionRow('b', ledTeamId, 'ACTIVE', 'COORDINATOR')] }).detail('b', request);
    expect(detail.can_manage_mission).toBe(true);
  });

  it('does not offer leader commands when the team is inactive', async () => {
    const teams = [{ team_id: ledTeamId, member_role: 'LEADER' }];
    for (const row of [missionRow('a', ledTeamId, 'INACTIVE')]) {
      const page = await build({ teams, rows: [row] }).mine({}, request) as { items: Array<Record<string, unknown>> };
      const detail = await build({ memberRole: 'LEADER', rows: [row] }).detail(row.id, request);
      expect(page.items[0].can_manage_mission).toBe(false);
      expect(detail.can_manage_mission).toBe(false);
      expect(detail).toHaveProperty('reporter_contact_phone');
    }
  });
});

describe('mission SOS evidence projection', () => {
  const volunteerGrant = { role_code: 'VOLUNTEER', scope_type: 'SYSTEM', campaign_id: null };
  const media = { id: 'sos-photo', state: 'READY', size_bytes: '1024', detected_mime: 'image/png', checksum: 'sha', created_at: '2026-11-29T01:00:00Z', object_key: 'private-key' };
  it('shows assigned SOS media to the volunteer leader after mission completion without object storage keys', async () => {
    const log: Array<[string, unknown[]]> = [];
    const row = { ...missionRow(missionId, ledTeamId), status: 'COMPLETED' };
    const detail = await build({ memberRole: 'LEADER', grants: [volunteerGrant], rows: [row], requestEvidence: [media], queryLog: log }).detail(missionId, request);
    expect(detail.request_evidence).toEqual({ items: [{ id: 'sos-photo', state: 'READY', size_bytes: 1024, detected_mime: 'image/png', checksum: 'sha', created_at: '2026-11-29T01:00:00.000Z' }] });
    expect(JSON.stringify(detail)).not.toContain('private-key');
    const sourceQuery = log.find(([sql]) => sql.includes('FROM evidence_metadata WHERE request_id'))!;
    expect(sourceQuery[0]).toContain("state='READY'"); expect(sourceQuery[1]).toEqual([row.request_id]);
  });
  it('does not query or reveal SOS media to ordinary members or a leader without a volunteer grant', async () => {
    for (const options of [{ memberRole: 'MEMBER' as const, grants: [volunteerGrant] }, { memberRole: 'LEADER' as const, grants: [] }]) {
      const log: Array<[string, unknown[]]> = [];
      const detail = await build({ ...options, rows: [missionRow(missionId, ledTeamId)], requestEvidence: [media], queryLog: log }).detail(missionId, request);
      expect(detail).not.toHaveProperty('request_evidence');
      expect(log.some(([sql]) => sql.includes('FROM evidence_metadata WHERE request_id'))).toBe(false);
    }
  });
  it('rejects unrelated team users before looking up the SOS media', async () => {
    const log: Array<[string, unknown[]]> = [];
    await expect(build({ grants: [volunteerGrant], rows: [missionRow(missionId, ledTeamId)], requestEvidence: [media], queryLog: log }).detail(missionId, request)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    expect(log.some(([sql]) => sql.includes('FROM evidence_metadata WHERE request_id'))).toBe(false);
  });
});
