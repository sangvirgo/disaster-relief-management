import type { MissionRouteStop } from '../../../types/api';

export function stopCompletionTitle(stop?: MissionRouteStop | null): string {
  if (stop?.delivery_only) return 'Hoàn thành giao bổ sung';
  return stop?.needs_rescue === false ? 'Hoàn thành giao hàng' : 'Hoàn thành tại điểm SOS';
}

export function routeStopTask(stop: MissionRouteStop, plannedDelivery: boolean): string {
  if (stop.kind === 'WAREHOUSE') return 'Lấy hàng';
  if (stop.deferred_supply) {
    if (stop.status !== 'COMPLETED') {
      return stop.needs_rescue === false ? 'Giao hàng sau' : 'Cứu người trước · giao hàng sau';
    }
    const completedTask = stop.delivery_only || stop.needs_rescue === false ? 'Đã giao một phần' : 'Đã cứu hộ';
    if (stop.work_cycle !== stop.request_work_cycle) return completedTask + ' · Chu kỳ trước';
    if (stop.followup_status === 'COMPLETED' && stop.supply_pending === false) return completedTask + ' · Đã giao bổ sung';
    if (stop.request_status && ['CLOSED', 'RESOLVED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(stop.request_status)) {
      return completedTask + ' · Đã kết thúc hỗ trợ';
    }
    if (stop.followup_status === 'OFFERED') return completedTask + ' · Chờ đội nhận giao bổ sung';
    if (stop.followup_status && ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(stop.followup_status)) {
      return completedTask + ' · Đang giao bổ sung';
    }
    return completedTask + ' · Chờ giao bổ sung';
  }
  if (stop.delivery_only) return 'Giao hàng bổ sung';
  // External teams carry their own goods and have no warehouse plan.
  if (stop.needs_rescue === false) return 'Giao hàng';
  if (plannedDelivery) return stop.needs_rescue ? 'Cứu người và giao hàng' : 'Giao hàng';
  return stop.needs_rescue ? 'Cứu người' : 'Hỗ trợ tại điểm';
}
