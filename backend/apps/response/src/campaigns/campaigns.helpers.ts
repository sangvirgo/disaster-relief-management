import { AppError } from '@c48/technical/errors/errors';
import { hasPermission, Permission, Grant } from '@c48/identity-contracts/permissions';

export type CampaignStatus = 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'CLOSED';
export type CampaignAction = 'activate' | 'pause' | 'resume' | 'close';

export interface CampaignRow extends Record<string, unknown> {
  id: string;
  name: string;
  objective: string | null;
  status: CampaignStatus;
  starts_at: Date | string | null;
  ends_at: Date | string | null;
  version: number | string;
  created_at: Date | string;
  center_latitude?: number | string | null;
  center_longitude?: number | string | null;
  radius_m?: number | null;
  cursor_created_at?: string;
  distance_m?: number;
}

export function campaignView(row: CampaignRow): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    objective: row.objective,
    status: row.status,
    starts_at: iso(row.starts_at),
    ends_at: iso(row.ends_at),
    center: row.center_latitude == null || row.center_longitude == null
      ? null
      : { lat: Number(row.center_latitude), lng: Number(row.center_longitude) },
    radius_m: row.radius_m == null ? null : Number(row.radius_m),
    version: Number(row.version),
    created_at: iso(row.created_at),
  };
}

export function publicCampaignView(row: CampaignRow): Record<string, unknown> {
  return {
    id: row.id,
    title: row.name,
    objective: row.objective,
    starts_at: iso(row.starts_at),
    ends_at: iso(row.ends_at),
    status: row.status,
  };
}

export function campaignNextStatus(status: CampaignStatus, action: CampaignAction): CampaignStatus {
  const transitions: Record<CampaignAction, Partial<Record<CampaignStatus, CampaignStatus>>> = {
    activate: { DRAFT: 'ACTIVE' },
    pause: { ACTIVE: 'PAUSED' },
    resume: { PAUSED: 'ACTIVE' },
    close: { DRAFT: 'CLOSED', ACTIVE: 'CLOSED', PAUSED: 'CLOSED' },
  };
  const target = transitions[action][status];
  if (!target) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
  return target;
}

export function campaignScopePredicate(grants: readonly Grant[], permission: Permission, values: unknown[]): string {
  const branches = new Set<string>();
  for (const grant of grants) {
    if (grant.scope_type === 'SYSTEM' && hasPermission([grant], permission, { campaignId: null })) branches.add('TRUE');
    else if (grant.scope_type === 'CAMPAIGN' && grant.campaign_id &&
      hasPermission([grant], permission, { campaignId: grant.campaign_id })) {
      values.push(grant.campaign_id);
      branches.add(`id = $${values.length}`);
    }
  }
  return branches.size ? `(${[...branches].join(' OR ')})` : 'FALSE';
}

export function cleanCampaignName(value: string): string {
  if (!value.trim() || value !== value.normalize('NFC')) {
    throw new AppError('VALIDATION_FAILED', { status: 400, fieldErrors: { name: ['VALIDATION_FAILED'] } });
  }
  return value;
}

export function validateCampaignDates(startsAt: Date | string | null | undefined, endsAt: Date | string | null | undefined): void {
  if (endsAt && (new Date(endsAt).getTime() <= Date.now() ||
      startsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime())) {
    throw new AppError('VALIDATION_FAILED', { status: 400, fieldErrors: { ends_at: ['VALIDATION_FAILED'] } });
  }
}

export function validateCampaignSpatial(
  center: { lat: number; lng: number } | null | undefined,
  radius: number | null | undefined,
): void {
  if ((center == null) !== (radius == null)) {
    throw new AppError('VALIDATION_FAILED', { status: 400, userMessage: 'Vui lòng nhập đồng thời tâm chiến dịch và bán kính, hoặc để trống cả hai.',
      fieldErrors: { center: ['CAMPAIGN_SPATIAL_PAIR_REQUIRED'], radius_m: ['CAMPAIGN_SPATIAL_PAIR_REQUIRED'] } });
  }
  if (center && (!Number.isFinite(center.lat) || center.lat < -90 || center.lat > 90 ||
      !Number.isFinite(center.lng) || center.lng < -180 || center.lng > 180)) {
    throw new AppError('VALIDATION_FAILED', { status: 400, userMessage: 'Tọa độ tâm chiến dịch nằm ngoài phạm vi hợp lệ.',
      fieldErrors: { center: ['COORDINATES_OUT_OF_RANGE'] } });
  }
  if (radius != null && (!Number.isInteger(radius) || radius < 500 || radius > 300_000)) {
    throw new AppError('VALIDATION_FAILED', { status: 400, userMessage: 'Bán kính chiến dịch phải từ 500 đến 300.000 mét.',
      fieldErrors: { radius_m: ['CAMPAIGN_RADIUS_OUT_OF_RANGE'] } });
  }
}

export function validCampaignCursor(sort: unknown[], id: string): sort is [string] {
  return sort.length === 1 && typeof sort[0] === 'string' && Number.isFinite(Date.parse(sort[0])) &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
}

function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}
