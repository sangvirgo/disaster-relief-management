import type { MissionRoutePlan, MissionRouteStop, MissionStatus } from '../../../types/api';

const clock = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

export function rescueArrival(plan: MissionRoutePlan | null, stop: MissionRouteStop, status: MissionStatus) {
  if (!plan || !stop.request_id || stop.kind !== 'SOS' || !['PENDING', 'EN_ROUTE'].includes(stop.status)) return null;
  const visit = plan.stops.find(point => point.id === stop.request_id);
  const arrival = visit?.arrival_ms;
  const window = visit?.rescue_window;
  if (!window || arrival == null || !Number.isFinite(arrival) || !Number.isFinite(window.due_ms)) return null;

  if (status === 'OFFERED' || window.preview_travel_ms != null) {
    const start = Date.parse(plan.calculated_at ?? '');
    if (!Number.isFinite(start)) return null;
    const minutes = Math.max(1, Math.ceil((arrival - start) / 60000));
    return { estimate: `Dự kiến đến sau khoảng ${minutes} phút kể từ khi bắt đầu tuyến`, deadline: null, late: 0 };
  }

  return {
    estimate: `Dự kiến đến ${clock(arrival)} theo tuyến hiện tại`,
    deadline: `Mốc tiếp cận ${clock(window.due_ms)}`,
    late: Math.max(0, Math.ceil((arrival - window.due_ms) / 60000)),
  };
}
