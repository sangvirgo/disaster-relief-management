import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '@c48/technical/errors/errors';
import { LogisticsIdentityService } from '../../auth/logistics-identity.service';
import { LOGISTICS_RESPONSE_CLIENT } from './response-campaign.client';
import type { CircuitBreakerClient } from '@c48/technical/http/service-client';
import type { StatedSupplyCategory } from '@c48/technical/text/stated-supply-categories';

export const MISSION_STATUSES = ['OFFERED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE', 'COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'DECLINED', 'CANCELLED'] as const;

export interface MissionDestination {
  latitude: number;
  longitude: number;
}

/** Allowlisted projection returned by Response GET /internal/missions/:id. No contact data or free text. */
export interface ResponseMission {
  destination?: MissionDestination;
  blocked_pickup_request_ids?: string[];
  external_team?: boolean;
  is_routed?: boolean;
  route_state?: string | undefined;
  next_stop_kind?: string | undefined;
  route_warehouse_id?: string | undefined;
  stop_status?: string | undefined;
  supply_targets?: { request_id: string; work_cycle: number }[] | undefined;
  supply_categories?: StatedSupplyCategory[];
  id: string;
  status: (typeof MISSION_STATUSES)[number];
  request_id: string;
  campaign_id: string | null;
  team_id: string;
  team_name: string;
  work_cycle: number;
  member_user_ids: string[];
  leader_user_ids: string[];
  /** Users with an active engagement in the mission's campaign. */
  engaged_user_ids?: string[];
}

function unavailable(): AppError {
  return new AppError('RESPONSE_UNAVAILABLE', { status: 503, retryAfterSeconds: 1 });
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function parseDestination(value: unknown): MissionDestination | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { latitude, longitude } = value as Record<string, unknown>;
  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180) return undefined;
  return { latitude, longitude };
}

@Injectable()
export class LogisticsResponseMissionClient {
  constructor(
    @Inject(LOGISTICS_RESPONSE_CLIENT) private readonly client: CircuitBreakerClient,
    private readonly identity: LogisticsIdentityService,
  ) {}

  async getMission(id: string, targetRequestId?: string, forPickup = false, forSupplySuggestion = false): Promise<ResponseMission> {
    if (!uuidPattern.test(id)) throw new AppError('SUPPLY_MISSION_NOT_FOUND', { status: 404 });
    const query = new URLSearchParams();
    if (targetRequestId) query.set('request_id', targetRequestId);
    if (forPickup) query.set('for_pickup', 'true');
    if (forSupplySuggestion) query.set('for_supply_suggestion', 'true');
    let result;
    try {
      const token = await this.identity.serviceToken('response');
      result = await this.client.get<unknown>(`/api/v1/response/internal/missions/${encodeURIComponent(id)}${query.size ? '?' + query : ''}`, {
        headers: { authorization: `Bearer ${token}` },
      });
    } catch (error) {
      if (error instanceof AppError && error.code === 'RESPONSE_UNAVAILABLE') throw error;
      throw unavailable();
    }
    if (result.status === 404) throw new AppError('SUPPLY_MISSION_NOT_FOUND', { status: 404 });
    if (result.status !== 200 || !result.body || typeof result.body !== 'object') throw unavailable();
    const value = result.body as Record<string, unknown>;
    const members = value.member_user_ids;
    const leaders = value.leader_user_ids;
    const campaignId = value.campaign_id;
    if (value.id !== id || typeof value.request_id !== 'string' || typeof value.team_id !== 'string' ||
        typeof value.team_name !== 'string' || !Array.isArray(leaders) || !leaders.every((leader) => typeof leader === 'string') ||
        !Number.isInteger(value.work_cycle) || !(MISSION_STATUSES as readonly string[]).includes(String(value.status)) ||
        !(campaignId === null || typeof campaignId === 'string') || !Array.isArray(members) ||
        !members.every((member) => typeof member === 'string')) throw unavailable();
    const blocked = value.blocked_pickup_request_ids;
    if (forPickup && (!Array.isArray(blocked) || !blocked.every((requestId) => typeof requestId === 'string'))) throw unavailable();
    const destination = parseDestination(value.destination);
    return {
      ...(destination ? { destination } : {}),
      ...(Array.isArray(blocked) ? { blocked_pickup_request_ids: blocked as string[] } : {}),
      ...(Array.isArray(value.supply_categories) ? { supply_categories: value.supply_categories.filter(
        (category): category is StatedSupplyCategory => category === 'WATER' || category === 'FOOD',
      ) } : {}),
      ...(value.external_team === true ? { external_team: true } : {}),
      ...(value.is_routed === true ? { is_routed: true,
      route_state: typeof value.route_state==='string'?value.route_state:undefined,
      next_stop_kind: typeof value.next_stop_kind==='string'?value.next_stop_kind:undefined,
      route_warehouse_id: typeof value.route_warehouse_id === 'string' ? value.route_warehouse_id : undefined,
      stop_status: typeof value.stop_status === 'string' ? value.stop_status : undefined,
      supply_targets: Array.isArray(value.supply_targets) ? value.supply_targets as ResponseMission['supply_targets'] : [],
      } : {}),
      id,
      status: value.status as ResponseMission['status'],
      request_id: value.request_id,
      campaign_id: campaignId,
      team_id: value.team_id,
      team_name: value.team_name,
      work_cycle: value.work_cycle as number,
      member_user_ids: members as string[],
      leader_user_ids: leaders as string[],
      ...(Array.isArray(value.engaged_user_ids) ? { engaged_user_ids: value.engaged_user_ids.filter((user): user is string => typeof user === 'string') } : {}),
    };
  }
}
