import { AppError } from '@c48/technical/errors/errors';
import { hasPermission, type Grant } from '@c48/identity-contracts/permissions';
import type { ReporterSessionService } from '../requests/reporter-session';

export const teamLeaderIdSql = (alias = 't') => `(SELECT tm.user_id FROM team_member tm
  WHERE tm.team_id=${alias}.id AND tm.member_role='LEADER' AND tm.left_at IS NULL)`;

/** Identity is optional for display. Tracking and dispatch must still work during an outage. */
export async function lookupDisplayNames(sessions: ReporterSessionService, ids: readonly (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const names = new Map<string, string>();
  for (let offset = 0; offset < unique.length; offset += 100) {
    try {
      for (const profile of await sessions.lookupUsers(unique.slice(offset, offset + 100))) {
        names.set(profile.id, profile.display_name);
      }
    } catch { /* Keep the team name and contact number available. */ }
  }
  return names;
}

export interface TeamRow extends Record<string, unknown> {
  id: string;
  name: string;
  team_kind: 'VOLUNTEER' | 'MILITARY' | 'GOVERNMENT' | 'OTHER';
  reporting_mode: 'APP' | 'COORDINATOR';
  availability: 'AVAILABLE' | 'UNAVAILABLE';
  status: 'ACTIVE' | 'INACTIVE';
  version: number;
  created_at: Date | string;
  cursor_id?: string;
  external_contact_note?: string | null;
  extra_plates?: string[];
  vehicle_plate?: string | null;
  contact_phone?: string | null;
  leader_id?: string | null;
  leader_phone?: string | null;
  has_leader?: boolean;
  skills: string[] | null;
  position_age_s: number | null;
  position_accuracy_m: string | number | null;
  position_source: 'GPS' | 'MANUAL_PIN' | 'COORDINATOR_REPORTED' | null;
  longitude: number | null;
  latitude: number | null;
  busy?: boolean;
}

export function canPublishTeamContact(team: Pick<TeamRow, 'reporting_mode'>, grants: readonly Grant[]): boolean {
  return hasPermission(grants, 'TEAM_MANAGE_ANY', { campaignId: null }) ||
    (team.reporting_mode === 'COORDINATOR' && hasPermission(grants, 'TEAM_MANAGE_EXTERNAL', { campaignId: null }));
}

/** Internal contact notes and the tracker-facing line have separate access checks. */
export function teamView(
  row: TeamRow, includeCoordinates = false, includeContact = false, includeTeamPhone = false, includeLeaderPhone = includeTeamPhone,
): Record<string, unknown> {
  const position = row.position_source === null ? null : {
    age_s: Number(row.position_age_s),
    accuracy_m: row.position_accuracy_m === null ? null : Number(row.position_accuracy_m),
    source: row.position_source,
    ...(includeCoordinates && row.longitude !== null && row.latitude !== null
      ? { location: { type: 'Point', coordinates: [Number(row.longitude), Number(row.latitude)] } }
      : {}),
  };
  return {
    id: row.id,
    name: row.name,
    kind: row.team_kind,
    vehicle_plates: row.vehicle_plate ? [row.vehicle_plate, ...(row.extra_plates ?? [])] : [],
    vehicle_plate: row.vehicle_plate ?? null,
    reporting_mode: row.reporting_mode,
    availability: row.availability,
    status: row.status,
    skills: row.skills ?? [],
    ...(includeContact && row.reporting_mode === 'COORDINATOR' ? { external_contact_note: row.external_contact_note ?? null } : {}),
    ...(includeTeamPhone ? { contact_phone: row.contact_phone ?? null } : {}),
    ...(includeLeaderPhone ? {
      leader_phone: row.leader_phone ?? null,
      has_leader: row.has_leader ?? Boolean(row.leader_id),
    } : {}),
    position,
    version: Number(row.version),
    ...(row.busy === undefined ? {} : { busy: row.busy }),
  };
}

export function validateExpectedVersion(actual: number, expected: number): void {
  if (actual !== expected) {
    throw new AppError('VERSION_CONFLICT', { status: 409, details: { current_version: actual } });
  }
}

/** The number to call a team on: the leader's phone for a team with an account in the system, else the team's own. */
export const teamPhoneSql = (alias = 't') => `CASE WHEN ${alias}.reporting_mode='APP' THEN COALESCE((SELECT lp.leader_phone FROM team_member lp
  WHERE lp.team_id=${alias}.id AND lp.member_role='LEADER' AND lp.left_at IS NULL),${alias}.contact_phone) ELSE ${alias}.contact_phone END`;
