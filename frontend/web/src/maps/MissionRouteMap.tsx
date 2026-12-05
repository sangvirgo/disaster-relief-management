import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

setWorkerUrl(workerUrl);

export function MissionRouteMap({
  route,
}: {
  route: {
    geometry: GeoJSON.LineString;
    origin?: { latitude: number; longitude: number };
    stops: { latitude: number; longitude: number; kind: string; sequence: number; status?:string; current?:boolean }[];
  };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const signature = JSON.stringify(route);
  useEffect(() => {
    if (!ref.current || !route.geometry) return;
    // Initialize the view before adding vector layers; their renderer needs pixel bounds.
    const first = route.geometry.coordinates[0];
    const map = L.map(ref.current, {
      zoomControl: true,
      center: route.origin
        ? [route.origin.latitude, route.origin.longitude]
        : [first[1], first[0]],
      zoom: 13,
    });
    maplibreGL({ style: 'https://tiles.openfreemap.org/styles/liberty' }).addTo(map);
    const line = L.geoJSON(route.geometry, {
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
        .bindTooltip('Xuất phát · vị trí đội', { permanent: true, direction: 'left' })
        .addTo(map);
    route.stops.forEach((point) => {
      const status = point.status === 'COMPLETED' ? ' · Hoàn thành' : point.status === 'FAILED' ? ' · Không hoàn thành' : point.status === 'CANCELLED' ? ' · Đã hủy' : point.current ? ' · Điểm tiếp theo' : '';
      const label = `${point.sequence}. ${point.kind === 'WAREHOUSE' ? 'Kho' : 'SOS'}${status}`;
      L.circleMarker([point.latitude, point.longitude], {
        interactive: false,
        radius: point.current ? 12 : 9,
        color: '#fff',
        weight: 2,
        fillColor: point.kind === 'WAREHOUSE' ? '#d97706' : point.status==='COMPLETED' ? '#16a34a' : point.status==='FAILED' ? '#dc2626' : point.status==='CANCELLED' ? '#94a3b8' : '#2563eb',
        fillOpacity: 1,
      })
        .bindTooltip(label, { permanent: true, direction: point.kind==='WAREHOUSE' ? 'bottom' : 'top' })
        .addTo(map);
    });
    const bounds = line.getBounds();
    route.stops.forEach(p=>bounds.extend([p.latitude,p.longitude]));
    if(route.origin)bounds.extend([route.origin.latitude,route.origin.longitude]);
    const fit = () => map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16, animate: false });
    fit();
    // Inside a dialog the container has no size yet on first fit, which zoomed out to the whole world.
    const resize = new ResizeObserver(() => {
      map.invalidateSize();
      fit();
    });
    resize.observe(ref.current);
    return () => {
      resize.disconnect();
      map.remove();
    };
  }, [signature]);
  return (
    <div
      ref={ref}
      style={{ height: 360, width: '100%', borderRadius: 12 }}
      role="region"
      aria-label="Tuyến đường ô tô đề xuất qua các điểm nhiệm vụ"
    />
  );
}
