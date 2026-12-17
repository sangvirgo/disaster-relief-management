import type { MissionRoutePlan, MissionRouteStop, MissionRouteView } from '../../../types/api';

export const pendingStop = (stop: MissionRouteStop) =>
  !['COMPLETED', 'FAILED', 'CANCELLED'].includes(stop.status);

export function roadCoordinates(route: MissionRoutePlan | null): [number, number][] {
  const points = route?.geometry?.coordinates;
  if (!points || points.length < 2 || !points.every(point =>
    Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
    Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90)) return [];
  return points.map(([lng, lat]) => [lat, lng]);
}

export function missionMap(view: MissionRouteView, terminal: boolean) {
  const stops = terminal ? view.stops : view.stops.filter(pendingStop);
  const route = terminal ? view.initial_route ?? null : view.route_state === 'READY' ? view.route : null;
  const position = view.team_position;
  return {
    stops,
    route,
    team_position: !terminal && position && Number.isFinite(position.latitude) &&
      Number.isFinite(position.longitude) && Number.isFinite(Date.parse(position.captured_at)) ? position : null,
  };
}
