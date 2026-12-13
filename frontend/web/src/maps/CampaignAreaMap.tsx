import { useEffect, useRef, useState, type ReactNode } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

import { WeatherLayers } from './WeatherLayers';
import { observeLeafletSize } from './observeLeafletSize';

setWorkerUrl(workerUrl);

const tileUrl = (import.meta.env.VITE_OSM_TILE_URL as string | undefined)?.trim() || '';
const savedViews = new Map<string, { lat: number; lng: number; zoom: number }>();
const mapStyleUrl =
  (import.meta.env.VITE_OPENFREEMAP_STYLE_URL as string | undefined)?.trim() ||
  'https://tiles.openfreemap.org/styles/liberty';
const tileAttribution =
  (import.meta.env.VITE_OSM_TILE_ATTRIBUTION as string | undefined)?.trim() ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

const CAMPAIGN_STATUS_VI: Record<string, string> = {
  DRAFT: 'Bản nháp',
  ACTIVE: 'Đang hoạt động',
  PAUSED: 'Tạm dừng',
  CLOSED: 'Đã kết thúc',
};

// Distinct hues so nested or overlapping areas can be told apart; the legend below the map uses the same order.
const AREA_COLORS = ['#2563eb', '#059669', '#d97706', '#db2777', '#0891b2', '#65a30d', '#9333ea', '#dc2626'];
const areaColor = (index: number) => AREA_COLORS[index % AREA_COLORS.length]!;

export type AreaMapRequest = {
  id: string;
  tracking_code: string;
  priority: string | null;
  overdue?: boolean;
  campaign_match_state: string;
  location: { latitude: number; longitude: number };
};

export type AreaMapCampaign = {
  id: string;
  name: string;
  status: string;
  center: { lat: number; lng: number };
  radius_m: number;
  /** 0–1 urgency: tints the area from calm to red so the areas needing work stand out (hotspot view). */
  heat?: number;
  /** Short summary shown in the area tooltip, e.g. open SOS and P1 counts. */
  summary?: string;
  /** Number drawn on the area badge; defaults to the position in the list. */
  label?: number;
};

export type DensityPoint = { latitude: number; longitude: number; count: number };

/** Below this zoom nearby SOS are merged into one numbered bubble; from it every SOS is drawn on its own. */
const SOS_DETAIL_ZOOM = 14;
const SOS_CLUSTER_PX = 48;
/** Once the map is zoomed in, only dots that would overlap are still merged. */
const SOS_NEAR_ZOOM = 11;
const SOS_NEAR_CLUSTER_PX = 26;

type SosFilter = 'all' | 'p1' | 'overdue' | 'unassigned';
const SOS_FILTERS: { key: SosFilter; label: string; match: (request: AreaMapRequest) => boolean }[] = [
  { key: 'all', label: 'SOS có vị trí trên bản đồ', match: () => true },
  { key: 'p1', label: 'Ưu tiên P1', match: (request) => request.priority === 'P1' },
  { key: 'overdue', label: 'Quá hạn', match: (request) => Boolean(request.overdue) },
  { key: 'unassigned', label: 'Chưa có chiến dịch', match: (request) => ['UNMATCHED', 'CONFLICT'].includes(request.campaign_match_state) },
];

const heatColor = (heat: number) => (heat >= 0.66 ? '#dc2626' : heat >= 0.33 ? '#f59e0b' : '#10b981');

export type AreaEditor = {
  /** Area being drawn or adjusted; null until the coordinator taps the map. */
  center: { lat: number; lng: number } | null;
  radiusM: number;
  /** Campaign being adjusted: its saved circle is hidden while the editable one is shown. */
  hideCampaignId?: string;
  /** Allowed radius for drag handles and drawing; defaults to the campaign range. */
  radiusRange?: { min: number; max: number };
  onChange: (center: { lat: number; lng: number }, radiusM: number) => void;
};

type AreaAnimationBase = {
  name: string;
  center: { lat: number; lng: number };
  fromRadiusM: number;
  toRadiusM: number;
  nonce: number;
};

export type AreaAnimation = AreaAnimationBase & (
  | { kind: 'campaign'; id: string }
  | { kind: 'draft'; id?: never }
);

const RADIUS_MIN_M = 500;
const RADIUS_MAX_M = 300_000;
const clampRadius = (radius: number, range?: { min: number; max: number }) =>
  Math.min(range?.max ?? RADIUS_MAX_M, Math.max(range?.min ?? RADIUS_MIN_M, radius));
const editHandleIcon = (kind: 'center' | 'radius') => L.divIcon({
  className: `campaign-edit-handle campaign-edit-handle--${kind}`,
  html: `<span aria-hidden="true">${kind === 'center' ? '+' : '↔'}</span>`,
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});
const eastOf = (center: { lat: number; lng: number }, radiusM: number): L.LatLngTuple =>
  [center.lat, center.lng + radiusM / (111_320 * Math.cos(center.lat * Math.PI / 180))];

/** Campaign areas plus unmatched SOS. With `editor`, the coordinator draws (tap), moves (drag centre) and resizes (drag edge handle) one area. */
export function CampaignAreaMap({
  requests,
  requestColor,
  campaigns,
  onSelect,
  editor,
  selectedCampaignId,
  onCampaignSelect,
  onCampaignEdit,
  editActions,
  overlay,
  focusRequestId,
  search,
  focusPoint,
  animation,
  onAnimationComplete,
  note,
  alert,
  height = 380,
  ariaLabel = 'Bản đồ chiến dịch và SOS cần quyết định',
  showLegend = true,
  highlightCampaignIds,
  viewKey,
  density,
  toolbar,
  dock,
  onZoomChange,
}: {
  viewKey?: string;
  /** SOS density cells drawn as a soft heat layer under the areas and dots; empty or absent hides it. */
  density?: DensityPoint[] | null;
  /** Extra controls at the end of the filter row above the map. */
  toolbar?: ReactNode;
  /** Panels floating along the bottom of the map, e.g. layer controls and the legend. */
  dock?: ReactNode;
  onZoomChange?: (zoom: number) => void;
  requests: AreaMapRequest[];
  /** Override SOS dot color for views that use a single SOS legend. */
  requestColor?: string;
  campaigns: AreaMapCampaign[];
  onSelect?: (requestId: string) => void;
  editor?: AreaEditor | null;
  selectedCampaignId?: string | null;
  onCampaignSelect?: (id: string) => void;
  onCampaignEdit?: (id: string) => void;
  editActions?: { onConfirm: () => void; onCancel: () => void; busy: boolean; canConfirm: boolean } | null;
  /** Controls drawn over the map (bottom-right), e.g. draw / adjust campaign tools. */
  overlay?: ReactNode;
  search?: ReactNode;
  focusPoint?: { lat: number; lng: number; nonce: number } | null;
  /** Legend and hints shown as one row above the map. */
  note?: ReactNode;
  /** Pan/zoom to one SOS marker and pulse it; a new `nonce` re-triggers the focus. */
  focusRequestId?: { id: string; nonce: number } | null;
  /** Reveal a saved area after an update, or the editable draft when a SOS starts a new campaign. */
  animation?: AreaAnimation | null;
  onAnimationComplete?: () => void;
  alert?: ReactNode;
  height?: number | string;
  ariaLabel?: string;
  /** The numbered list under the map; hide it when the page already lists the campaigns beside the map. */
  showLegend?: boolean;
  /** Campaigns to emphasise (e.g. the areas a conflicting SOS falls into); the others are dimmed. */
  highlightCampaignIds?: string[] | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const editLayerRef = useRef<L.LayerGroup | null>(null);
  const expansionLayerRef = useRef<L.LayerGroup | null>(null);
  const boundsRef = useRef<L.LatLngTuple[]>([]);
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const editorRef = useRef(editor);
  editorRef.current = editor;
  const campaignSelectRef = useRef(onCampaignSelect);
  campaignSelectRef.current = onCampaignSelect;
  const campaignEditRef = useRef(onCampaignEdit);
  campaignEditRef.current = onCampaignEdit;
  const animationCompleteRef = useRef(onAnimationComplete);
  animationCompleteRef.current = onAnimationComplete;
  const focusedRef = useRef(false);
  const viewChosenRef = useRef(false);
  const initialFitRef = useRef(false);
  const selectedViewRef = useRef<string | undefined>(undefined);
  const markersRef = useRef(new Map<string, L.CircleMarker>());
  const dotRendererRef = useRef<L.SVG | null>(null);
  const sosLayerRef = useRef<L.LayerGroup | null>(null);
  const requestsRef = useRef(requests);
  requestsRef.current = requests;
  const [zoom, setZoom] = useState(6);
  const [sosFilter, setSosFilter] = useState<SosFilter>('all');
  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);
  // Bumped (debounced) after the map stops moving, so close-up views draw only the SOS dots that are on screen.
  const [viewTick, setViewTick] = useState(0);

  useEffect(() => {
    if (!containerRef.current) return;
    const saved = viewKey ? savedViews.get(viewKey) : undefined;
    if (saved) { initialFitRef.current = true; viewChosenRef.current = true; }
    const map = L.map(containerRef.current, { center: saved ? [saved.lat, saved.lng] : [16.1, 107.7], zoom: saved?.zoom ?? 6, zoomControl: false, doubleClickZoom: false });
    const saveView = () => {
      if (!viewKey) return;
      const at = map.getCenter();
      savedViews.set(viewKey, { lat: at.lat, lng: at.lng, zoom: map.getZoom() });
    };
    map.on('moveend', saveView);
    L.control.zoom({ zoomInTitle: 'Phóng to', zoomOutTitle: 'Thu nhỏ' }).addTo(map);
    const vector = tileUrl ? undefined : maplibreGL({ style: mapStyleUrl, locale: { 'Map.Title': 'Bản đồ' } }).addTo(map);
    if (tileUrl) L.tileLayer(tileUrl, { attribution: tileAttribution, maxZoom: 19 }).addTo(map);
    mapRef.current = map;
    setMapInstance(map);
    const updateZoom = () => setZoom(map.getZoom());
    map.on('zoomend', updateZoom);
    let viewTimer = 0;
    const bumpView = () => { window.clearTimeout(viewTimer); viewTimer = window.setTimeout(() => setViewTick((n) => n + 1), 120); };
    map.on('moveend', bumpView);
    updateZoom();
    layerRef.current = L.layerGroup().addTo(map);
    sosLayerRef.current = L.layerGroup().addTo(map);
    editLayerRef.current = L.layerGroup().addTo(map);
    expansionLayerRef.current = L.layerGroup().addTo(map);
    map.on('click', (event: L.LeafletMouseEvent) => {
      const current = editorRef.current;
      if (!current) return;
      const center = { lat: event.latlng.lat, lng: event.latlng.lng };
      current.onChange(center, current.radiusM);
      viewChosenRef.current = true;
    });
    const chooseView = () => { viewChosenRef.current = true; };
    map.on('dragstart', chooseView);
    map.getContainer().addEventListener('wheel', chooseView, { passive: true });
    map.getContainer().addEventListener('pointerdown', chooseView, { passive: true });
    const stopObserving = observeLeafletSize(map, vector?.getMaplibreMap(), () => {
      if (!viewChosenRef.current && boundsRef.current.length && !focusedRef.current && !editorRef.current) {
        map.fitBounds(boundsRef.current, { padding: [24, 24], maxZoom: 12, animate: false });
        initialFitRef.current = true;
      }
    });
    return () => {
      stopObserving();
      map.getContainer().removeEventListener('wheel', chooseView);
      map.getContainer().removeEventListener('pointerdown', chooseView);
      map.off('moveend', saveView);
      map.off('zoomend', updateZoom);
      map.off('moveend', bumpView);
      window.clearTimeout(viewTimer);
      map.remove();
      setMapInstance(null);
      mapRef.current = null;
      layerRef.current = null;
      sosLayerRef.current = null;
      dotRendererRef.current = null;
      editLayerRef.current = null;
      expansionLayerRef.current = null;
    };
  }, []);

  const hideId = editor?.hideCampaignId;
  const expandingId = animation?.kind === 'campaign' ? animation.id : undefined;
  const revealingDraft = animation?.kind === 'draft';
  const editing = Boolean(editor);
  const centerLat = editor?.center?.lat;
  const centerLng = editor?.center?.lng;
  const editRadius = editor?.radiusM;
  useEffect(() => {
    const map = mapRef.current;
    const layer = editLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    map.getContainer().style.cursor = editing && centerLat === undefined ? 'crosshair' : '';
    if (!editing || revealingDraft || centerLat === undefined || centerLng === undefined || editRadius === undefined) return;
    const center = { lat: centerLat, lng: centerLng };
    const circle = L.circle([center.lat, center.lng], {
      radius: editRadius, color: '#111827', weight: 3, dashArray: '8 5', fillColor: '#2563eb', fillOpacity: 0.12, interactive: false,
    }).addTo(layer);
    const centerMarker = L.marker([center.lat, center.lng], { title: 'Di chuyển tâm vùng chiến dịch', alt: 'Tâm vùng chiến dịch', icon: editHandleIcon('center'), draggable: true, zIndexOffset: 2000 })
      .bindTooltip('Kéo để di chuyển vùng').addTo(layer);
    const radiusMarker = L.marker(eastOf(center, editRadius), { title: 'Điều chỉnh bán kính vùng chiến dịch', alt: 'Bán kính vùng chiến dịch', icon: editHandleIcon('radius'), draggable: true, zIndexOffset: 2000 })
      .bindTooltip('Kéo để đổi bán kính').addTo(layer);
    const commit = (nextCenter: { lat: number; lng: number }, radius: number) =>
      editorRef.current?.onChange(nextCenter, clampRadius(Math.round(radius / 100) * 100, editorRef.current?.radiusRange));
    centerMarker.on('drag', () => {
      const at = centerMarker.getLatLng();
      circle.setLatLng(at);
      radiusMarker.setLatLng(eastOf({ lat: at.lat, lng: at.lng }, editRadius));
    });
    centerMarker.on('dragend', () => { const at = centerMarker.getLatLng(); commit({ lat: at.lat, lng: at.lng }, editRadius); });
    radiusMarker.on('drag', () => {
      const radius = clampRadius(map.distance([center.lat, center.lng], radiusMarker.getLatLng()), editorRef.current?.radiusRange);
      circle.setRadius(radius);
    });
    radiusMarker.on('dragend', () => commit(center, map.distance([center.lat, center.lng], radiusMarker.getLatLng())));
  }, [editing, revealingDraft, centerLat, centerLng, editRadius]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const bounds: L.LatLngTuple[] = [];
    campaigns.forEach((campaign, index) => {
      if (campaign.id === hideId || campaign.id === expandingId) return;
      const active = campaign.status === 'ACTIVE';
      const heat = campaign.heat == null ? null : Math.min(1, Math.max(0, campaign.heat));
      const color = heat == null ? areaColor(index) : heatColor(heat);
      const highlighted = highlightCampaignIds?.length ? highlightCampaignIds.includes(campaign.id) : null;
      const hint = campaignEditRef.current ? ' · nhấp đúp để chỉnh vùng' : campaignSelectRef.current ? ' · bấm để chọn' : '';
      L.circle([campaign.center.lat, campaign.center.lng], {
        radius: campaign.radius_m,
        color,
        weight: highlighted ? 4 : heat == null ? 2 : 2 + Math.round(heat * 2),
        opacity: highlighted === false ? 0.35 : 1,
        dashArray: active ? undefined : '6 4',
        fillColor: color,
        fillOpacity: highlighted ? 0.14 : highlighted === false ? 0.02 : heat == null ? 0.05 : 0.06 + heat * 0.14,
        className: 'campaign-area-circle',
      }).on('click', () => {
        if (heat != null) campaignSelectRef.current?.(campaign.id);
      }).on('dblclick', (event: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(event);
        campaignEditRef.current?.(campaign.id);
      }).bindTooltip(`${campaign.name}${campaign.summary ? ` · ${campaign.summary}` : ''}${hint}`, { sticky: true }).addTo(layer);
      // Name sits on the circle's northern edge, so nested circles get labels at different heights.
      const edge: L.LatLngTuple = [campaign.center.lat + campaign.radius_m / 111_320, campaign.center.lng];
      L.marker(edge, {
        interactive: true,
        icon: L.divIcon({
          className: 'campaign-area-label',
          html: `<span style="border-color:${color};color:${color}">${campaign.label ?? index + 1}</span>`,
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        }),
      }).bindTooltip(campaign.name).on('click', () => campaignSelectRef.current?.(campaign.id))
        .on('dblclick', () => campaignEditRef.current?.(campaign.id)).addTo(layer);
      // Fit the whole circle, not only its centre, so a lone campaign is shown at a sensible zoom.
      const extent = L.latLng(campaign.center.lat, campaign.center.lng).toBounds(campaign.radius_m * 2);
      bounds.push([extent.getSouth(), extent.getWest()], [extent.getNorth(), extent.getEast()]);
    });
    for (const request of requests) bounds.push([request.location.latitude, request.location.longitude]);
    boundsRef.current = bounds;
    map.invalidateSize({ pan: false });
    const size = map.getSize();
    if (bounds.length && !initialFitRef.current && !viewChosenRef.current && !focusedRef.current && !editing && size.x > 0 && size.y > 0) {
      map.fitBounds(bounds, { padding: [24, 24], maxZoom: 12, animate: false });
      initialFitRef.current = true;
    }
  }, [requests, campaigns, hideId, expandingId, editing, highlightCampaignIds]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = sosLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    markersRef.current.clear();
    // SOS dots live in their own pane above the campaign number badges, so a dot is never hidden under a circle label.
    const dotPane = map.getPane('sos-dots') ?? map.createPane('sos-dots');
    dotPane.style.zIndex = '650';
    const renderer = (dotRendererRef.current ??= L.svg({ pane: 'sos-dots' }));
    const detailed = zoom >= SOS_DETAIL_ZOOM;
    const groups = new Map<string, AreaMapRequest[]>();
    const clusterPx = zoom >= SOS_NEAR_ZOOM ? SOS_NEAR_CLUSTER_PX : SOS_CLUSTER_PX;
    // Close-up: only SOS inside the (padded) screen get a dot, and labels stay permanent only while few are visible.
    const view = detailed ? map.getBounds().pad(0.4) : null;
    const visible = requests.filter(SOS_FILTERS.find((item) => item.key === sosFilter)!.match)
      .filter((request) => !view || view.contains([request.location.latitude, request.location.longitude]));
    const fewDots = visible.length <= 25;
    for (const request of visible) {
      let key = request.id;
      if (!detailed) {
        const cell = map.project([request.location.latitude, request.location.longitude], zoom).divideBy(clusterPx).floor();
        key = `${cell.x}:${cell.y}`;
      }
      const group = groups.get(key);
      if (group) group.push(request); else groups.set(key, [request]);
    }
    // Conflicts are drawn last (on top) and with a red halo so they stand out from the blue dots.
    const unassigned = (state: string) => state === 'UNMATCHED' || state === 'CONFLICT';
    const rank = (group: AreaMapRequest[]) => (group.some((item) => unassigned(item.campaign_match_state)) ? 2 : 0)
      + (group.some((item) => item.priority === 'P1') ? 1 : 0);
    for (const group of [...groups.values()].sort((a, b) => rank(a) - rank(b))) {
      const request = group[0]!;
      const position: L.LatLngTuple = [request.location.latitude, request.location.longitude];
      const color = requestColor ?? (rank(group) >= 2 ? '#dc2626' : '#2563eb');
      if (group.length > 1) {
        const points = group.map((item): L.LatLngTuple => [item.location.latitude, item.location.longitude]);
        const bounds = L.latLngBounds(points);
        const p1 = group.filter((item) => item.priority === 'P1').length;
        const label = `${group.length} SOS gần nhau${p1 ? ` · ${p1} P1` : ''} · bấm để phóng to`;
        L.marker(bounds.getCenter(), {
          pane: 'sos-dots', title: label, alt: label,
          icon: L.divIcon({
            className: 'campaign-sos-cluster' + (p1 ? ' campaign-sos-cluster--urgent' : ''),
            html: `<span style="background:${color}">${group.length}</span>`,
            iconSize: [34, 34], iconAnchor: [17, 17],
          }),
        }).on('click', () => {
          viewChosenRef.current = true;
          map.fitBounds(bounds, { padding: [48, 48], maxZoom: SOS_DETAIL_ZOOM });
        }).addTo(layer);
        continue;
      }
      const conflict = request.campaign_match_state === 'CONFLICT';
      const label = `${request.tracking_code}${request.priority ? ` · ${request.priority}` : ''}${request.overdue ? ' · Quá hạn' : ''}${conflict ? ' · trùng nhiều vùng' : ''}`;
      if (conflict) {
        L.circleMarker(position, { renderer, radius: 15, color: '#dc2626', weight: 2, fillColor: '#dc2626', fillOpacity: 0.18, interactive: false }).addTo(layer);
      }
      const urgent = request.priority === 'P1';
      const marker = L.circleMarker(position, {
        renderer,
        radius: urgent ? 12 : 9,
        color: urgent ? '#f59e0b' : '#ffffff',
        weight: 3,
        // Red: not attached to any campaign. Blue: attached to a campaign and still open.
        fillColor: color,
        fillOpacity: 1,
        className: 'campaign-sos-dot' + (urgent ? ' campaign-sos-dot--urgent' : '') + (conflict ? ' campaign-sos-dot--conflict' : ''),
      })
        .bindTooltip(label, { permanent: (detailed && fewDots) || (urgent && zoom >= SOS_NEAR_ZOOM), direction: 'top', offset: [0, -8], className: 'campaign-sos-tooltip' + (urgent ? ' campaign-sos-tooltip--urgent' : '') })
        .on('click', () => selectRef.current?.(request.id))
        .addTo(layer);
      markersRef.current.set(request.id, marker);
    }
  }, [requests, requestColor, zoom, sosFilter, viewTick]);

  useEffect(() => { onZoomChange?.(zoom); }, [zoom, onZoomChange]);

  useEffect(() => {
    if (!mapInstance || !density?.length) return;
    // Own pane between the base map and the campaign circles, so the heat never hides an area or a dot.
    const pane = mapInstance.getPane('sos-density') ?? mapInstance.createPane('sos-density');
    pane.style.zIndex = '350';
    pane.style.pointerEvents = 'none';
    const max = Math.max(1, ...density.map((point) => point.count));
    const layer = L.layerGroup(density.map((point) => {
      const weight = Math.sqrt(point.count / max);
      const size = Math.round(44 + weight * 76);
      return L.marker([point.latitude, point.longitude], {
        pane: 'sos-density', interactive: false, keyboard: false,
        icon: L.divIcon({
          className: `sos-density-blob sos-density-blob--${weight >= 0.66 ? 'high' : weight >= 0.4 ? 'mid' : 'low'}`,
          html: '<span></span>', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
        }),
      });
    })).addTo(mapInstance);
    return () => { layer.remove(); };
  }, [mapInstance, density]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const selected = campaigns.find((campaign) => campaign.id === selectedCampaignId);
    if (!selected) {
      focusedRef.current = false;
      selectedViewRef.current = undefined;
      return;
    }
    if (selectedViewRef.current === selected.id) return;
    selectedViewRef.current = selected.id;
    viewChosenRef.current = true;
    focusedRef.current = true;
    map.invalidateSize();
    // Circle.getBounds() needs a circle already mounted on the map. Derive the
    // visible area from the center and diameter so selecting a campaign cannot
    // throw during React's effect phase.
    const bounds = L.latLng(selected.center.lat, selected.center.lng).toBounds(selected.radius_m * 2);
    map.stop();
    map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14, animate: false });
    containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [selectedCampaignId, campaigns, editing]);

  const animationNonce = animation?.nonce;
  useEffect(() => {
    const map = mapRef.current;
    const layer = expansionLayerRef.current;
    if (!map || !layer || !animation) return;
    layer.clearLayers();
    const index = animation.kind === 'campaign' ? campaigns.findIndex(campaign => campaign.id === animation.id) : -1;
    const color = areaColor(Math.max(0, index));
    const circle = L.circle([animation.center.lat, animation.center.lng], {
      radius: Math.max(1, animation.fromRadiusM), color, weight: 3,
      dashArray: animation.kind === 'draft' ? '8 5' : undefined,
      fillColor: color, fillOpacity: 0.14,
      className: `campaign-area-circle campaign-area-circle--${animation.kind === 'draft' ? 'revealing' : 'expanding'}`,
      interactive: false,
    }).addTo(layer);
    map.invalidateSize();
    map.stop();
    map.fitBounds(L.latLng(animation.center.lat, animation.center.lng).toBounds(animation.toRadiusM * 2),
      { padding: [40, 40], maxZoom: 14, animate: false });
    containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      circle.setRadius(animation.toRadiusM);
      animationCompleteRef.current?.();
      return () => layer.clearLayers();
    }
    let frame = 0;
    let startedAt: number | null = null;
    const tick = (now: number) => {
      startedAt ??= now;
      const progress = Math.min(1, (now - startedAt) / 2200);
      const eased = 1 - (1 - progress) ** 3;
      circle.setRadius(animation.fromRadiusM + (animation.toRadiusM - animation.fromRadiusM) * eased);
      if (progress < 1) frame = window.requestAnimationFrame(tick);
      else animationCompleteRef.current?.();
    };
    frame = window.requestAnimationFrame(tick);
    return () => { window.cancelAnimationFrame(frame); layer.clearLayers(); };
    // A new map command is the only reason to restart the animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animationNonce]);

  const focusNonce = focusRequestId?.nonce;
  const focusId = focusRequestId?.id;
  useEffect(() => {
    const map = mapRef.current;
    const target = requestsRef.current.find((item) => item.id === focusId);
    if (!map || !target) return;
    setSosFilter('all');
    containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    map.invalidateSize();
    map.stop();
    const at = L.latLng(target.location.latitude, target.location.longitude);
    map.flyTo(at, Math.max(map.getZoom(), SOS_DETAIL_ZOOM), { duration: 0.8 });
    // The dot only exists once the zoom has left the clustered levels.
    const reveal = window.setTimeout(() => markersRef.current.get(target.id)?.bringToFront().openTooltip(), 1000);
    const ring = L.marker(at, {
      interactive: false, keyboard: false, zIndexOffset: 3000,
      icon: L.divIcon({ className: 'sos-focus-ring', html: '<span></span>', iconSize: [44, 44], iconAnchor: [22, 22] }),
    }).addTo(map);
    const timer = window.setTimeout(() => ring.remove(), 4500);
    return () => { window.clearTimeout(reveal); window.clearTimeout(timer); ring.remove(); };
    // Triggered only by a new focus request (nonce), not by data refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNonce, focusId]);

  useEffect(() => {
    if (!focusPoint || !mapRef.current) return;
    mapRef.current.flyTo([focusPoint.lat, focusPoint.lng], 13, { duration: 0.8 });
  }, [focusPoint]);

  return (
    <>
      {note && <p className="campaign-area-map__note">{note}{requests.length > 1 && <span>Số trong chấm: nhiều SOS gần nhau, bấm để phóng to.</span>}</p>}
      {(requests.length > 1 || toolbar) && <div className="campaign-area-filters" role="group" aria-label="Lọc SOS trên bản đồ">
        {requests.length > 1 && SOS_FILTERS.map((item) => {
          const count = requests.filter(item.match).length;
          return (count > 0 || item.key === sosFilter) && <button type="button" key={item.key} aria-pressed={sosFilter === item.key}
            onClick={() => setSosFilter(item.key)}>{item.label} <b>{count}</b></button>;
        })}
        {toolbar}
        <button type="button" className="campaign-area-filters__fit" onClick={() => {
          const shown = requests.filter(SOS_FILTERS.find((item) => item.key === sosFilter)!.match);
          const points = shown.map((item): L.LatLngTuple => [item.location.latitude, item.location.longitude]);
          const bounds = sosFilter === 'all' ? boundsRef.current : points;
          if (!bounds.length) return;
          viewChosenRef.current = true;
          mapRef.current?.fitBounds(bounds, { padding: [32, 32], maxZoom: 13 });
        }}>Xem toàn cảnh</button>
      </div>}
      <div className={`campaign-area-map-shell${search ? ' campaign-area-map-shell--searchable' : ''}`}>
        <div
          ref={containerRef}
          className="campaign-area-map"
          role="region"
          aria-label={ariaLabel}
          style={{ height, width: '100%', borderRadius: 8 }}
        />
        <WeatherLayers map={mapInstance} />
        {search && <div className="campaign-area-map__search">{search}</div>}
        {overlay && <div className="campaign-area-map__tools">{overlay}</div>}
        {dock && <div className="campaign-area-map__dock">{dock}</div>}
        {alert && <div className="campaign-area-map__alert">{alert}</div>}
        {animation && <div className="campaign-area-map__expansion" role="status">
          {animation.kind === 'draft' ? 'Đang đặt vùng chiến dịch mới…' : `Đang mở rộng ${animation.name}: ${(animation.fromRadiusM / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} → ${(animation.toRadiusM / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km`}
        </div>}
        {editActions && <div className="campaign-area-map__confirm" role="group" aria-label="Xác nhận thay đổi vùng chiến dịch">
          <span>Áp dụng vòng vừa chỉnh?</span>
          <button type="button" className="campaign-area-map__accept" aria-label="Xác nhận vùng mới" title="Xác nhận vùng mới"
            disabled={editActions.busy || !editActions.canConfirm} onClick={editActions.onConfirm}>✓</button>
          <button type="button" className="campaign-area-map__reject" aria-label="Bỏ thay đổi, về vòng ban đầu" title="Bỏ thay đổi, về vòng ban đầu"
            disabled={editActions.busy} onClick={editActions.onCancel}>✕</button>
        </div>}
      </div>
      {showLegend && campaigns.length > 0 && (
        <section className="sos-fold"><h3 className="section-heading">Chú giải chiến dịch ({campaigns.length})</h3>
        <ol className="campaign-area-legend" aria-label="Chú giải vùng chiến dịch">
          {campaigns.map((campaign, index) => (
            <li key={campaign.id}>
              <button type="button" className="campaign-area-legend__button" aria-pressed={selectedCampaignId === campaign.id}
                title={`${CAMPAIGN_STATUS_VI[campaign.status] ?? campaign.status} · bán kính ${(campaign.radius_m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km`}
                onClick={() => onCampaignSelect?.(campaign.id)}>
                <span className="campaign-area-legend__badge" style={{ borderColor: campaign.heat == null ? areaColor(index) : heatColor(campaign.heat), color: campaign.heat == null ? areaColor(index) : heatColor(campaign.heat) }}>{index + 1}</span>
                <strong>{campaign.name}</strong>
                {campaign.summary && <span className="muted">{campaign.summary}</span>}
                {campaign.status !== 'ACTIVE' && <span className="muted">{CAMPAIGN_STATUS_VI[campaign.status] ?? campaign.status}</span>}
              </button>
            </li>
          ))}
        </ol>
        </section>
      )}
    </>
  );
}
