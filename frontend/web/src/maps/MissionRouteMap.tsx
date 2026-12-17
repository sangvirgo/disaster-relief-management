import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { observeLeafletSize } from './observeLeafletSize';

setWorkerUrl(workerUrl);

const stopStyles = {
  WAREHOUSE: { color: '#d97706', label: 'Kho' },
  COMPLETED: { color: '#16a34a', label: 'Hoàn thành' },
  FAILED: { color: '#dc2626', label: 'Không hoàn thành' },
  CANCELLED: { color: '#94a3b8', label: 'Đã hủy' },
  PENDING: { color: '#2563eb', label: 'Chưa xử lý' },
};

function stopStyle({ kind, status }: { kind: string; status?: string }) {
  if (kind === 'WAREHOUSE') return stopStyles.WAREHOUSE;
  if (status === 'COMPLETED' || status === 'FAILED' || status === 'CANCELLED') return stopStyles[status];
  return stopStyles.PENDING;
}

export function MissionRouteLegend({ stops }: { stops: { kind: string; status?: string }[] }) {
  const entries = new Set(stops.map(stopStyle));
  return (
    <div className="mission-map-legend">
      {Array.from(entries, ({ color, label }) => (
        <span key={label}><span aria-hidden="true" style={{ color }}>●</span> {label}</span>
      ))}
    </div>
  );
}

export function MissionRouteMap({
  route,
  teamPosition,
}: {
  /** Latest reported team position; drawn on top of the planned origin so the map follows the team. */
  teamPosition?: { latitude: number; longitude: number } | null;
  route: {
    /** Absent for a mission without a computed route: only the points are shown, never a made-up line. */
    geometry?: GeoJSON.LineString;
    origin?: { latitude: number; longitude: number };
    stops: { latitude: number; longitude: number; kind: string; sequence: number; status?:string; current?:boolean }[];
  };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const signature = JSON.stringify([route, teamPosition?.latitude, teamPosition?.longitude]);
  useEffect(() => {
    const start = route.origin ?? route.stops[0];
    if (!ref.current || !start) return;
    // Initialize the view before adding vector layers; their renderer needs pixel bounds.
    const map = L.map(ref.current, {
      zoomControl: false,
      center: [start.latitude, start.longitude],
      zoom: 13,
    });
    L.control.zoom({ zoomInTitle: 'Phóng to', zoomOutTitle: 'Thu nhỏ' }).addTo(map);
    const vector = maplibreGL({ style: 'https://tiles.openfreemap.org/styles/liberty' }).addTo(map);
    const line = route.geometry && L.geoJSON(route.geometry, {
      interactive: false,
      style: { color: '#2563eb', weight: 5 },
    }).addTo(map);
    if (route.origin)
      L.circleMarker([route.origin.latitude, route.origin.longitude], {
        interactive: false,
        radius: 10,
        color: '#fff',
        weight: 2,
        fillColor: '#059669',
        fillOpacity: 1,
      })
        .bindTooltip('Điểm xuất phát', { permanent: true, direction: 'left' })
        .addTo(map);
    route.stops.forEach((point) => {
      const status = point.status === 'COMPLETED' ? ' · Hoàn thành' : point.status === 'FAILED' ? ' · Không hoàn thành' : point.status === 'CANCELLED' ? ' · Đã hủy' : point.current ? ' · Điểm tiếp theo' : '';
      const label = `${point.sequence}. ${point.kind === 'WAREHOUSE' ? 'Kho' : 'SOS'}${status}`;
      L.circleMarker([point.latitude, point.longitude], {
        interactive: false,
        radius: point.current ? 12 : 9,
        color: '#fff',
        weight: 2,
        fillColor: stopStyle(point).color,
        fillOpacity: 1,
      })
        .bindTooltip(label, { permanent: true, direction: point.kind==='WAREHOUSE' ? 'bottom' : 'top' })
        .addTo(map);
    });
    if (teamPosition)
      L.circleMarker([teamPosition.latitude, teamPosition.longitude], {
        interactive: false, radius: 8, color: '#fff', weight: 3, fillColor: '#7c3aed', fillOpacity: 1,
      })
        .bindTooltip('Vị trí đội ghi nhận gần nhất', { permanent: true, direction: 'right' })
        .addTo(map);
    const bounds = line ? line.getBounds() : L.latLngBounds([]);
    if (teamPosition) bounds.extend([teamPosition.latitude, teamPosition.longitude]);
    route.stops.forEach(p=>bounds.extend([p.latitude,p.longitude]));
    if(route.origin)bounds.extend([route.origin.latitude,route.origin.longitude]);
    const stopObserving = observeLeafletSize(map, vector.getMaplibreMap(), () => {
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16, animate: false });
    });
    return () => {
      stopObserving();
      map.remove();
    };
  }, [signature]);
  return (
    <div
      ref={ref}
      style={{ isolation: 'isolate', position: 'relative', zIndex: 0, height: 360, width: '100%', borderRadius: 12 }}
      role="region"
      aria-label="Tuyến đường bộ tham khảo qua các điểm nhiệm vụ"
    />
  );
}
