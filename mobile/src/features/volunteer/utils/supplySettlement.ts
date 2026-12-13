import type { SupplyTeamRequest } from '../../../api/logisticsApi';

export function needsSupplySettlement(request: SupplyTeamRequest): boolean {
  return request.status === 'HANDED_OVER' && request.routed_delivery === true &&
    !request.delivered_at && request.lines.some((line) => Number(line.reserved_quantity) > 0) &&
    !request.returns?.some((entry) => entry.request_id === request.request_id && entry.status === 'CONFIRMED');
}

export function missionSupplyBlock(items: SupplyTeamRequest[]): 'PICKUP' | 'SETTLEMENT' | null {
  if (items.some((item) => item.status === 'READY')) return 'PICKUP';
  if (items.some(needsSupplySettlement)) return 'SETTLEMENT';
  return null;
}
