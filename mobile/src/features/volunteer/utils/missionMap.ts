import type { MissionRoutePlan, MissionRouteStop, MissionRouteView, MissionStatus } from '../../../types/api';

export const pendingStop = (stop: MissionRouteStop) =>
  !['COMPLETED', 'FAILED', 'CANCELLED'].includes(stop.status);

export const markerLabels = {
  '#DC2626': 'Điểm hiện tại của tuyến',
  '#D97706': 'Điểm chờ đến',
  '#15803D': 'Đã hoàn thành',
  '#9F1239': 'Không hoàn thành',
  '#64748B': 'Đã hủy',
  '#0369A1': 'Kho chờ lấy hàng',
  '#7C3AED': 'Vị trí đội gần nhất',
  '#475569': 'Đã từ chối',
  '#0F766E': 'Hoàn thành một phần',
};

export function markerColor(stop: MissionRouteStop, currentId?: string | null, singleStatus?: MissionStatus): keyof typeof markerLabels {
  const status = singleStatus ?? stop.status;
  switch (status) {
    case 'COMPLETED': return '#15803D';
    case 'PARTIALLY_COMPLETED': return '#0F766E';
    case 'DECLINED': return '#475569';
    case 'FAILED': return '#9F1239';
    case 'CANCELLED': return '#64748B';
    case 'EN_ROUTE':
    case 'ON_SCENE': return '#DC2626';
    default:
      return currentId === stop.id ? '#DC2626' : stop.kind === 'WAREHOUSE' ? '#0369A1' : '#D97706';
  }
}

export function roadCoordinates(route: MissionRoutePlan | null): [number, number][] {
  const points = route?.geometry?.coordinates;
  if (!points || points.length < 2 || !points.every(point =>
    Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
    Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90)) return [];
  return points.map(([lng, lat]) => [lat, lng]);
}

export function missionMap(view: MissionRouteView, terminal: boolean) {
  // Route revisions cover the remaining journey. Stop history stays visible.
  const stops = view.stops;
  const route = terminal ? view.initial_route ?? null : view.route_state === 'READY' ? view.route : null;
  const position = view.team_position;
  return {
    stops,
    route,
    team_position: !terminal && position && Number.isFinite(position.latitude) &&
      Number.isFinite(position.longitude) && Math.abs(position.latitude) <= 90 &&
      Math.abs(position.longitude) <= 180 && Number.isFinite(Date.parse(position.captured_at)) ? position : null,
  };
}
