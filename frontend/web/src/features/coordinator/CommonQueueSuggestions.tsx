import { DetailSurface } from '../../components/DetailSurface';
import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { LocationPicker } from '../../maps/LocationPicker';
import { Dropdown } from '../../components/ui/Dropdown';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, newCommandKey } from '../../api/client';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { Pager } from '../../components/ui/Pager';
import { ListFilters } from '../../components/ui/ListFilters';
import { CampaignAreaMap, type AreaAnimation } from '../../maps/CampaignAreaMap';
import { toast } from '../../components/toast';
import { Badge } from '../../components/ui/Badge';
import { PriorityBadge } from '../../components/PriorityBadge';
import { label } from '../../i18n/labels';
import { useSosDensity, type DensityStatus } from './useSosDensity';

const INCIDENT_CATEGORIES = ['FLOOD', 'STORM', 'LANDSLIDE', 'FIRE', 'TRAPPED', 'MEDICAL', 'SUPPLY_SHORTAGE', 'OTHER', 'UNKNOWN'] as const;

type LatLng = { latitude: number; longitude: number };
type NearestCampaign = {
  id: string; name: string; status: string; version: number; radius_m: number;
  distance_m: number; inside_area: boolean; suggested_radius_m: number;
};
type SuggestionRequest = {
  id: string;
  tracking_code: string;
  priority: string | null;
  status: string;
  version: number;
  campaign_match_state: string;
  location: LatLng;
  received_at: string;
  candidate_campaign_ids: string[];
  needs_relief_supplies?: boolean;
  nearest_campaign: NearestCampaign | null;
};
type MapPoint = {
  id: string; tracking_code: string; priority: string | null; campaign_match_state: string; location: LatLng;
};
type SuggestionCluster = {
  id: string; request_ids: string[]; count: number; center: LatLng; suggested_radius_m: number; highest_priority: string | null;
};
type SuggestionCampaign = {
  id: string; name: string; status: string; version: number; center: { lat: number; lng: number }; radius_m: number;
};
type Suggestions = {
  requests: SuggestionRequest[];
  total: number;
  supply_need_total?: number;
  more: boolean;
  cursor?: string;
  map_points: MapPoint[];
  clusters: SuggestionCluster[];
  campaigns: SuggestionCampaign[];
  attach_targets: { id: string; name: string }[];
};
type MatchFilter = '' | 'UNMATCHED' | 'CONFLICT';
/** Live load of a campaign, from the coordination overview; used to compare the areas a conflicting SOS falls into. */
export type CampaignLoad = { id: string; open: number; overdue: number; coordinators: number };

const PAGE_SIZE = LIST_PAGE_SIZE;
// Area used when a SOS is outside every campaign and there is no nearby campaign to extend.
const NEW_CAMPAIGN_RADIUS_M = 3_000;
const MAX_RADIUS_M = 300_000;
const API_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const STATE_VI: Record<string, string> = { UNMATCHED: 'Ngoài mọi vùng', CONFLICT: 'Trùng nhiều vùng' };
const FILTERS: Array<[MatchFilter, string]> = [['', 'Tất cả'], ['UNMATCHED', 'Ngoài mọi vùng'], ['CONFLICT', 'Trùng nhiều vùng']];

const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : 'Chưa thực hiện được thao tác. Hãy thử lại.');
function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (value: number) => value * Math.PI / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
const km = (meters: number) => (meters / 1000).toFixed(1).replace('.', ',');
const post = <T,>(path: string, body: unknown) =>
  api<T>('response', path, { method: 'POST', body, idempotencyKey: newCommandKey() });

/**
 * Control panel for the primary coordinator. Draw or adjust campaign areas on the map, and decide for each SOS that has no
 * campaign (outside every area, or inside several) whether to attach it to a campaign or start a new one.
 */
export function CommonQueueSuggestions({ onChanged, loads = [], density, onDensityChange }: {
  onChanged: () => void; loads?: CampaignLoad[]; density: boolean; onDensityChange: (on: boolean) => void;
}) {
  const [zoom, setZoom] = useState(6);
  const [densityStatus, setDensityStatus] = useState<DensityStatus>('unverified');
  const [densityCategory, setDensityCategory] = useState('');
  const [legendOpen, setLegendOpen] = useState(false);
  const [data, setData] = useState<Suggestions | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);
  const [highlight, setHighlight] = useState('');
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [campaignRequests, setCampaignRequests] = useState<MapPoint[]>([]);
  const [attachedPoints, setAttachedPoints] = useState<MapPoint[]>([]);
  const [filter, setFilter] = useState<MatchFilter>('');
  const [search, setSearch] = useState('');
  const [cursor, setCursor, prevPage, pageIndex] = useCursorNav<string>('');
  const [clusterCursor, setClusterCursor, previousClusters, clusterPage] = useCursorNav<string>('');
  const [comparisonId, setComparisonId] = useState<string | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});
  useEffect(() => { setClusterCursor(''); }, [revision, filter, search, setClusterCursor]);
  const [mapFocus, setMapFocus] = useState<{ id: string; nonce: number } | null>(null);
  const [conflictFocus, setConflictFocus] = useState<string[] | null>(null);
  const [areaAnimation, setAreaAnimation] = useState<(AreaAnimation & { attachedCount?: number }) | null>(null);
  // Map editor: draw a new campaign area, or adjust an existing one (kind 'adjust' carries the campaign id).
  const [editMode, setEditMode] = useState<{ kind: 'create' } | { kind: 'adjust'; id: string } | null>(null);
  const [searchPoint, setSearchPoint] = useState<{ lat: number; lng: number; nonce: number } | null>(null);
  const [draftCenter, setDraftCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [draftRadius, setDraftRadius] = useState(NEW_CAMPAIGN_RADIUS_M);
  const draftNameInput = useRef<HTMLInputElement>(null);
  const [draftName, setDraftName] = useState('');
  const [pendingAdjustment, setPendingAdjustment] = useState(false);

  const heat = useSosDensity(density, zoom, densityStatus, densityCategory, revision);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
    if (filter) params.set('match_state', filter);
    if (search) params.set('q', search);
    if (cursor) params.set('cursor', cursor);
    api<Suggestions>('response', `/campaigns/common-queue/suggestions?${params}`)
      .then((value) => { if (live) setData(value); })
      .catch((cause) => { if (live) setError(messageOf(cause)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [revision, filter, search, cursor]);

  // Open SOS already attached to a campaign (blue dots on the overview map).
  useEffect(() => {
    let live = true;
    const load = async () => {
      const points: MapPoint[] = [];
      for (const state of ['AUTO_ATTACHED', 'MANUAL']) {
        let next = '';
        let pages = 0;
        do {
          const params = new URLSearchParams({ campaign_match_state: state, limit: '100' });
          if (next) params.set('cursor', next);
          const page = await api<{ items: Array<{ id: string; tracking_code: string; status: string; priority: string | null;
            campaign_id?: string | null; approx_location?: { latitude: number; longitude: number } | null }>; more: boolean; cursor?: string }>('response', `/requests?${params}`);
          points.push(...page.items.filter((item) => item.campaign_id && item.approx_location
            && !['RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(item.status)).map((item) => ({
            id: item.id, tracking_code: item.tracking_code, priority: item.priority, campaign_match_state: 'CAMPAIGN', location: item.approx_location!,
          })));
          next = page.more ? page.cursor ?? '' : '';
          pages += 1;
        } while (next && pages < 5);
      }
      if (live) setAttachedPoints(points);
    };
    void load().catch(() => { if (live) setAttachedPoints([]); });
    return () => { live = false; };
  }, [revision]);

  useEffect(() => {
    if (!selectedCampaignId) { setCampaignRequests([]); return; }
    let live = true;
    setCampaignRequests([]);
    const load = async () => {
      const points: MapPoint[] = [];
      for (const lane of ['NORMAL', 'RATE_LIMITED_REVIEW', 'PROXY_QUOTA_REVIEW']) {
        let next = '';
        do {
          const params = new URLSearchParams({ campaign_id: selectedCampaignId, review_lane: lane, limit: '100' });
          if (next) params.set('cursor', next);
          const page = await api<{ items: Array<{ id: string; tracking_code: string; status: string; priority: string | null;
            approx_location?: { latitude: number; longitude: number } | null }>; more: boolean; cursor?: string }>('response', `/requests?${params}`);
          points.push(...page.items.filter((item) => !['RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(item.status)
            && item.approx_location).map((item) => ({ id: item.id, tracking_code: item.tracking_code,
            priority: item.priority, campaign_match_state: 'CAMPAIGN', location: item.approx_location! })));
          next = page.more ? page.cursor ?? '' : '';
        } while (next && points.length < 1000);
      }
      if (live) setCampaignRequests(points);
    };
    void load().catch((cause) => { if (live) setError(messageOf(cause)); });
    return () => { live = false; };
  }, [selectedCampaignId, revision]);

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
      toast.success(success);
      setCursor('');
      onChanged();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
      setRevision((value) => value + 1);
    }
  }

  const attachTargets = data?.attach_targets ?? [];
  const loadById = useMemo(() => new Map(loads.map((load) => [load.id, load])), [loads]);
  const targetName = (id: string) => attachTargets.find((target) => target.id === id)?.name ?? data?.campaigns.find((campaign) => campaign.id === id)?.name ?? 'Chiến dịch';
  /** Distance from the SOS to each candidate centre, nearest first; the nearest is the (advisory) suggestion. */
  const rankCandidates = (item: SuggestionRequest) => {
    const point = { lat: item.location.latitude, lng: item.location.longitude };
    return item.candidate_campaign_ids.map((id) => {
      const center = data?.campaigns.find((campaign) => campaign.id === id)?.center;
      return { id, distance: center ? haversineM(center, point) : Number.POSITIVE_INFINITY };
    }).filter((candidate) => attachTargets.some((target) => target.id === candidate.id))
      .sort((a, b) => a.distance - b.distance);
  };
  const conflictsOnPage = (data?.requests ?? []).filter((item) => item.campaign_match_state === 'CONFLICT' && rankCandidates(item).length > 0);
  async function attachConflictsBySuggestion() {
    const plan = conflictsOnPage.map((item) => ({ item, target: rankCandidates(item)[0]!.id }));
    if (!plan.length) return;
    let done = 0;
    const failed: string[] = [];
    await run(async () => {
      for (const { item, target } of plan) {
        try {
          await post(`/requests/${item.id}/attach-campaign`, { campaign_id: target, expected_version: item.version });
          done += 1;
        } catch { failed.push(item.tracking_code); }
      }
      if (failed.length) throw new Error(`Đã gắn ${done} SOS. Chưa gắn được: ${failed.join(', ')} (SOS có thể vừa được người khác xử lý). Hãy tải lại và thử từng SOS.`);
    }, `Đã gắn ${plan.length} SOS trùng vùng vào chiến dịch gần nhất.`);
  }
  const attach = (item: SuggestionRequest, campaignId: string) => run(
    () => post(`/requests/${item.id}/attach-campaign`, { campaign_id: campaignId, expected_version: item.version }).then(() => undefined),
    `Đã gắn ${item.tracking_code} vào chiến dịch.`,
  );
  async function expandArea(campaign: SuggestionCampaign, radiusM: number) {
    setBusy(true);
    setError('');
    setMessage('');
    setSelectedCampaignId(campaign.id);
    document.querySelector('.common-queue-suggestions .campaign-area-map')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    try {
      const result = await post<{ attached_request_count?: number }>(`/campaigns/${campaign.id}/area`,
        { expected_version: campaign.version, center: campaign.center, radius_m: radiusM });
      setData(current => current ? {
        ...current,
        campaigns: current.campaigns.map(item => item.id === campaign.id ? { ...item, radius_m: radiusM } : item),
      } : current);
      setAreaAnimation({ kind: 'campaign', id: campaign.id, name: campaign.name, center: campaign.center,
        fromRadiusM: campaign.radius_m, toRadiusM: radiusM, attachedCount: result.attached_request_count ?? 0, nonce: Date.now() });
    } catch (cause) {
      setError(messageOf(cause));
      setBusy(false);
      setRevision(value => value + 1);
    }
  }

  function finishAreaAnimation() {
    if (!areaAnimation) return;
    setAreaAnimation(null);
    if (areaAnimation.kind === 'draft') return;
    const attachedCount = areaAnimation.attachedCount ?? 0;
    const attachedMessage = attachedCount > 0
      ? `Đã gắn ${attachedCount} SOS trong vùng mới.`
      : 'Chưa có SOS nào được gắn trong lần mở rộng này.';
    toast.success(`Đã mở rộng vùng ${areaAnimation.name} đến ${km(areaAnimation.toRadiusM)} km. ${attachedMessage}`);
    setCursor('');
    setRevision(value => value + 1);
    onChanged();
    setBusy(false);
  }
  function startCreate() {
    setAreaAnimation(null);
    setEditMode({ kind: 'create' }); setDraftCenter(searchPoint ? { lat: searchPoint.lat, lng: searchPoint.lng } : null); setDraftRadius(NEW_CAMPAIGN_RADIUS_M); setDraftName('');
    setPendingAdjustment(false);
    setError(''); setMessage('');
  }
  function startCreateAt(name: string, center: LatLng, radiusM = NEW_CAMPAIGN_RADIUS_M) {
    const position = { lat: center.latitude, lng: center.longitude };
    setSelectedCampaignId(null);
    setMapFocus(null);
    setEditMode({ kind: 'create' });
    setDraftCenter(position); setDraftRadius(radiusM); setDraftName(name);
    setPendingAdjustment(false);
    setError(''); setMessage('');
    setAreaAnimation({ kind: 'draft', name, center: position, fromRadiusM: 0, toRadiusM: radiusM, nonce: Date.now() });
  }
  function createAtSos(item: SuggestionRequest) {
    startCreateAt(`SOS ${item.tracking_code}`, item.location);
    requestAnimationFrame(() => {
      draftNameInput.current?.focus({ preventScroll: true });
      draftNameInput.current?.scrollIntoView({ block: 'center' });
    });
  }
  function startAdjust(id: string) {
    const campaign = data?.campaigns.find((item) => item.id === id);
    if (!campaign) { setEditMode(null); return; }
    setSelectedCampaignId(id);
    setEditMode({ kind: 'adjust', id }); setDraftCenter(campaign.center); setDraftRadius(campaign.radius_m);
    setPendingAdjustment(false);
    setError(''); setMessage('');
  }
  function cancelEdit() {
    setEditMode(null); setDraftCenter(null); setPendingAdjustment(false); setError('');
    setAreaAnimation(current => current?.kind === 'draft' ? null : current);
  }
  const draftReady = Boolean(draftCenter) && Number.isInteger(draftRadius) && draftRadius >= 500 && draftRadius <= MAX_RADIUS_M;
  const coveredByDraft = useMemo(() => {
    if (!draftCenter || !data) return 0;
    return data.map_points.filter((item) => haversineM(draftCenter, { lat: item.location.latitude, lng: item.location.longitude }) <= draftRadius).length;
  }, [data, draftCenter, draftRadius]);
  const adjusting = editMode?.kind === 'adjust' ? data?.campaigns.find((item) => item.id === editMode.id) : undefined;
  const invalidCampaignId = Boolean(adjusting && !API_UUID.test(adjusting.id));

  async function createFromDraft(activate: boolean) {
    if (!draftCenter || !draftReady) return;
    const name = draftName.trim().normalize('NFC');
    if (!name) { setError('Hãy đặt tên cho chiến dịch.'); return; }
    await run(async () => {
      const created = await post<{ id: string; version: number }>('/campaigns', { name, center: draftCenter, radius_m: draftRadius });
      if (activate) {
        try { await post(`/campaigns/${created.id}/activate`, { expected_version: created.version }); }
        catch (cause) {
          setSelectedCampaignId(created.id);
          cancelEdit();
          setRevision((value) => value + 1);
          throw new Error(`Đã tạo bản nháp "${name}" nhưng chưa kích hoạt được: ${messageOf(cause)}. Hãy kích hoạt từ danh sách chiến dịch.`);
        }
      }
      setSelectedCampaignId(created.id);
      cancelEdit();
    }, activate ? `Đã tạo và kích hoạt chiến dịch "${name}".` : `Đã lưu bản nháp "${name}".`);
  }
  async function saveAdjusted() {
    if (!adjusting || !draftCenter || !draftReady || invalidCampaignId) return;
    await run(async () => {
      if (adjusting.status === 'DRAFT') {
        await api('response', `/campaigns/${adjusting.id}`, {
          method: 'PATCH', body: { expected_version: adjusting.version, center: draftCenter, radius_m: draftRadius }, idempotencyKey: newCommandKey(),
        });
      } else {
        await post(`/campaigns/${adjusting.id}/area`, { expected_version: adjusting.version, center: draftCenter, radius_m: draftRadius });
      }
      cancelEdit();
      setSelectedCampaignId(adjusting.id);
    }, `Đã lưu vùng "${adjusting.name}" với bán kính ${km(draftRadius)} km.`);
  }

  const stamp = () => new Date().toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const changeFilter = (value: MatchFilter) => { setFilter(value); setCursor(''); };
  const changeSearch = (value: string) => { setSearch(value); setCursor(''); };

  if (loading && !data) return <p role="status">Đang tải bản đồ chiến dịch…</p>;
  const requests = data?.requests ?? [];
  const comparison = requests.find(item => item.id === comparisonId);

  return (
    <section className="card common-queue-suggestions">
      {error && !editMode && <p className="notice error" role="alert">{error}</p>}
      {message && <p className="notice" role="status">{message}</p>}

      {heat.error && <p className="notice error" role="alert">{heat.error}</p>}

      <CampaignAreaMap
        density={heat.points}
        onZoomChange={setZoom}
        toolbar={<button type="button" className="density-toggle" aria-pressed={density} onClick={() => onDensityChange(!density)}>Mật độ SOS</button>}
        viewKey="coordinator-sos-campaigns"
        height="clamp(540px, 76dvh, 880px)"
        focusRequestId={mapFocus}
        focusPoint={searchPoint}
        search={<LocationPicker initiallyOpen hideMap hideToggle selectOnPick closeOnSelect={false}
          value={searchPoint ? { latitude: searchPoint.lat, longitude: searchPoint.lng } : null}
          onSelect={point => {
            if (!point) return;
            const center = { lat: point.latitude, lng: point.longitude };
            setSearchPoint({ ...center, nonce: Date.now() });
            if (editMode) { setDraftCenter(center); if (editMode.kind === 'adjust') setPendingAdjustment(true); }
          }} />}
        dock={editMode ? null : <>
          {density && <div className="density-bar" role="group" aria-label="Lọc lớp mật độ SOS">
        <div className="segmented" role="group" aria-label="Lớp dữ liệu SOS">
          <button type="button" aria-pressed={densityStatus === 'unverified'} onClick={() => setDensityStatus('unverified')}>Chưa xác minh</button>
          <button type="button" aria-pressed={densityStatus === 'confirmed'} onClick={() => setDensityStatus('confirmed')}>Đã xác minh</button>
        </div>
        <Dropdown value={densityCategory} onChange={(event) => setDensityCategory(event.target.value)} aria-label="Lọc theo loại sự cố">
          <option value="">Mọi loại sự cố</option>
          {INCIDENT_CATEGORIES.map((code) => <option key={code} value={code}>{label(code)}</option>)}
        </Dropdown>
        <span role="status">{heat.loading ? 'Đang tải mật độ…' : <><strong>{heat.total}</strong> SOS · 7 ngày gần đây</>}</span>
        <span className="density-bar__legend">Ít <i aria-hidden="true" /> Nhiều</span>
      </div>}
          <div className="map-legend">
            <button type="button" className="map-legend__toggle" aria-expanded={legendOpen} onClick={() => setLegendOpen(value => !value)}>ⓘ Chú giải</button>
            {legendOpen && <div className="map-legend__body">
              <span><i className="map-sos-swatch map-sos-swatch--linked" aria-hidden="true" /> SOS đã gắn chiến dịch</span>
              <span><i className="map-sos-swatch map-sos-swatch--unassigned" aria-hidden="true" /> SOS cần phân vùng</span>
              <span><i className="map-sos-swatch map-sos-swatch--urgent" aria-hidden="true" /> Ưu tiên P1</span>
              <span><i className="map-note-swatch map-note-swatch--solid" aria-hidden="true" /> Đang hoạt động</span>
              <span><i className="map-note-swatch map-note-swatch--dashed" aria-hidden="true" /> Tạm dừng hoặc bản nháp</span>
              <span>Số trong chấm: nhiều SOS gần nhau, bấm để phóng to.</span>
              <span>Nhấp đúp vòng chiến dịch để chỉnh vùng.</span>
            </div>}
          </div>
        </>}
        alert={data && data.total > 0 ? <button type="button" className="campaign-map-alert"
          onClick={() => document.getElementById('sos-unassigned')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
          <span className="campaign-map-alert__icon" aria-hidden="true">!</span>
          <span><strong>{data.total} SOS chưa có chiến dịch</strong><small>Cần quyết định ngay · bấm để xem danh sách</small></span>
        </button> : null}
        overlay={<>
          <div className="campaign-tools__bar">
            <button type="button" className="button primary" disabled={busy || editMode?.kind === 'create'} onClick={startCreate}>＋ Vẽ mới</button>
          </div>
          {editMode && <div className="campaign-tools__panel">
            <p className="campaign-tools__hint" role="status">
              {!draftCenter ? 'Chạm lên bản đồ để đặt tâm vùng.' : editMode.kind === 'create'
                ? 'Vùng mới chưa lưu. Kéo ✥ để di chuyển, kéo ↔ để đổi bán kính, rồi xác nhận tạo.'
                : 'Kéo ✥ để di chuyển, kéo ↔ để đổi bán kính.'}
            </p>
            {editMode.kind === 'create' && <label>Tên chiến dịch
              <input ref={draftNameInput} value={draftName} maxLength={200} onChange={(event) => setDraftName(event.target.value)} placeholder="Ví dụ: Cứu trợ lũ Hải Phòng" />
            </label>}
            {editMode.kind === 'adjust' && <label>Bán kính (m)
              <input type="number" min={500} max={MAX_RADIUS_M} step={500} value={draftRadius}
                onChange={(event) => { setDraftRadius(Math.round(Number(event.target.value))); setPendingAdjustment(true); }} />
            </label>}
            {draftReady && editMode.kind === 'adjust' && <span className="muted">≈ {km(draftRadius)} km · {coveredByDraft} SOS chưa thuộc vùng nằm trong vòng này</span>}
            {adjusting && adjusting.status === 'ACTIVE' && <span className="muted">SOS chưa thuộc vùng nằm trong vùng mới sẽ được gắn vào chiến dịch này.</span>}
            {invalidCampaignId && <p className="notice warning" role="alert">Chiến dịch này có mã dữ liệu không hợp lệ nên chưa lưu được vùng.</p>}
            {error && <p className="notice error" role="alert">{error}</p>}
            {editMode.kind === 'create' && <div className="campaign-tools__actions">
              <button type="button" className="button primary" disabled={busy || areaAnimation?.kind === 'draft' || !draftReady || !draftName.trim()} onClick={() => void createFromDraft(true)}>Tạo và kích hoạt</button>
              <button type="button" className="button secondary" disabled={busy || areaAnimation?.kind === 'draft' || !draftReady || !draftName.trim()} onClick={() => void createFromDraft(false)}>Lưu nháp</button>
              <button type="button" className="button secondary" disabled={busy} onClick={cancelEdit}>Hủy</button>
            </div>}
            {editMode.kind === 'adjust' && !pendingAdjustment && <div className="campaign-tools__actions">
              <button type="button" className="button secondary" disabled={busy} onClick={cancelEdit}>Đóng</button>
            </div>}
          </div>}
        </>}
        requests={selectedCampaignId ? campaignRequests : [...(data?.map_points ?? []), ...attachedPoints]}
        campaigns={data?.campaigns ?? []}
        animation={areaAnimation}
        onAnimationComplete={finishAreaAnimation}
        selectedCampaignId={selectedCampaignId}
        highlightCampaignIds={selectedCampaignId ? null : conflictFocus}
        onCampaignSelect={(id) => { cancelEdit(); setConflictFocus(null); setSelectedCampaignId(id); }}
        onCampaignEdit={(id) => { setSelectedCampaignId(id); startAdjust(id); }}
        editor={editMode ? {
          center: draftCenter, radiusM: draftRadius, hideCampaignId: adjusting?.id,
          onChange: (center, radiusM) => {
            if (editMode.kind === 'create') setAreaAnimation(current => current?.kind === 'draft' ? null : current);
            setDraftCenter(center); setDraftRadius(radiusM);
            if (editMode.kind === 'adjust') setPendingAdjustment(true);
          },
        } : null}
        editActions={editMode?.kind === 'adjust' && pendingAdjustment ? {
          onConfirm: () => void saveAdjusted(), onCancel: cancelEdit, busy, canConfirm: draftReady && !invalidCampaignId,
        } : null}
        onSelect={selectedCampaignId ? undefined : (id) => {
          setHighlight(id);
          document.getElementById(`sos-suggestion-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }}
      />
      {selectedCampaignId && <p className="muted">Đang xem SOS còn mở trong chiến dịch. Chọn chiến dịch khác ở danh sách bên dưới hoặc xem toàn cảnh.</p>}
      {selectedCampaignId && <button type="button" className="button secondary campaign-map-reset" onClick={() => setSelectedCampaignId(null)}>Xem toàn cảnh</button>}

      {data && data.clusters.length > 0 && (
        <section className="sos-fold">
          <h3 className="section-heading">Cụm SOS gần nhau ({data.clusters.length}) — gợi ý tạo chiến dịch</h3>
          <div className="workspace-table-scroll"><ResponsiveTable className="workspace-table" compact={[0, -1]}>
            <thead><tr><th scope="col">Cụm</th><th scope="col">SOS</th><th scope="col">Ưu tiên cao nhất</th><th scope="col">Bán kính</th><th scope="col">Thao tác</th></tr></thead>
            <tbody>{data.clusters.slice(Number(clusterCursor || 0), Number(clusterCursor || 0) + LIST_PAGE_SIZE).map((cluster, index) => <tr key={cluster.id}>
              <th scope="row">{Number(clusterCursor || 0) + index + 1}</th><td>{cluster.count}</td><td>{cluster.highest_priority ?? 'Chưa rõ'}</td><td>{km(cluster.suggested_radius_m)} km</td>
              <td><button type="button" className="button secondary" disabled={busy} onClick={() => startCreateAt(`Cụm SOS ${stamp()}`, cluster.center, cluster.suggested_radius_m)}>Tạo chiến dịch cho cụm</button></td>
            </tr>)}</tbody>
          </ResponsiveTable></div>
          <Pager page={clusterPage} hasNext={Number(clusterCursor || 0) + LIST_PAGE_SIZE < data.clusters.length} loading={loading || busy}
            onPrev={previousClusters} onNext={() => setClusterCursor(String(Number(clusterCursor || 0) + LIST_PAGE_SIZE))}
            count={data.clusters.slice(Number(clusterCursor || 0), Number(clusterCursor || 0) + LIST_PAGE_SIZE).length} noun="cụm SOS" />
        </section>
      )}

      <div className="suggestion-group" id="sos-unassigned">
        <div className="section-header">
          <h4>SOS chưa có chiến dịch{data ? ` (${data.total})` : ''}</h4>
        </div>
        <ListFilters search={search} onSearch={changeSearch} searchLabel="Tìm SOS chưa có chiến dịch theo mã SOS"
          searchPlaceholder="Mã SOS" loading={loading} extraActive={Boolean(filter)} onClear={() => changeFilter('')}
          summary={data ? <><strong>{requests.length}</strong> SOS trên trang</> : undefined}>
          <div className="campaign-filters" role="group" aria-label="Lọc SOS chưa có chiến dịch">
            {FILTERS.map(([value, title]) => (
              <button key={value || 'all'} type="button" className={filter === value ? 'active' : ''} aria-pressed={filter === value} onClick={() => changeFilter(value)}>{title}</button>
            ))}
          </div>
        </ListFilters>
        {data && ((data.supply_need_total ?? 0) > 0 || conflictsOnPage.length > 0) && <div className="suggestion-summary">
          <div role="status">
            {(data.supply_need_total ?? 0) > 0 && <span>Toàn bộ hàng đợi có <strong>{data.supply_need_total} SOS</strong> cần hàng.</span>}
            {conflictsOnPage.length > 0 && <span><strong>{conflictsOnPage.length} SOS</strong> trùng vùng trên trang này.</span>}
          </div>
          {conflictsOnPage.length > 1 && <button type="button" className="button secondary" disabled={busy}
            title="Gắn từng SOS vào chiến dịch có tâm gần nhất trong các vùng trùng"
            onClick={() => void attachConflictsBySuggestion()}>Gắn {conflictsOnPage.length} SOS vào vùng gần nhất</button>}
        </div>}
        {data && requests.length === 0 && <p className="empty">{search || filter ? 'Không có SOS phù hợp. Hãy thử xóa bộ lọc.' : 'Không còn SOS nào cần quyết định chiến dịch.'}</p>}
        {requests.length > 0 && <div className="workspace-table-scroll"><ResponsiveTable compact={[0, 4]} className="workspace-table suggestion-table">
        <thead><tr><th scope="col">Mã SOS</th><th scope="col">Ưu tiên</th><th scope="col">Tình trạng vùng</th><th scope="col">Chiến dịch gần nhất</th><th scope="col">Thao tác</th></tr></thead>
        <tbody>{requests.map((item) => {
          const nearest = item.nearest_campaign;
          const nearestCampaign = nearest && data?.campaigns.find((campaign) => campaign.id === nearest.id);
          const canExpand = Boolean(nearest && nearestCampaign && !nearest.inside_area
            && nearest.suggested_radius_m <= Math.min(MAX_RADIUS_M, nearest.radius_m * 3));
          const candidates = new Set(item.candidate_campaign_ids);
          const campaignCenters = new Map(data?.campaigns.map((campaign) => [campaign.id, campaign.center]));
          const distance = (id: string) => {
            const center = campaignCenters.get(id);
            return center ? haversineM(center, { lat: item.location.latitude, lng: item.location.longitude }) : Number.POSITIVE_INFINITY;
          };
          const options = [...attachTargets].sort((a, b) =>
            Number(candidates.has(b.id)) - Number(candidates.has(a.id)) || distance(a.id) - distance(b.id));
          const selectedTarget = options.find(target => target.id === choice[item.id]) ?? options[0];
          const comparisonCount = item.campaign_match_state === 'CONFLICT' ? rankCandidates(item).length : 0;
          return <tr className={highlight === item.id ? 'is-highlighted' : ''} key={item.id} id={`sos-suggestion-${item.id}`}>
            <th scope="row"><button type="button" className="suggestion-code-link" title="Xem vị trí SOS trên bản đồ"
              onClick={() => { setSelectedCampaignId(null); cancelEdit(); setHighlight(item.id); setConflictFocus(item.campaign_match_state === 'CONFLICT' ? item.candidate_campaign_ids : null); setMapFocus({ id: item.id, nonce: Date.now() }); }}>{item.tracking_code}</button>
              <span className="suggestion-mobile-state">
                {item.priority && <strong>{item.priority} · </strong>}
                {STATE_VI[item.campaign_match_state] ?? 'Cần phân vùng'}
              </span>
            </th>
            <td>{item.priority ? <PriorityBadge priority={item.priority as 'P1' | 'P2' | 'P3' | 'P4'} /> : <span className="muted">—</span>}</td>
            <td><div className="suggestion-table__tags">
              <Badge tone={item.campaign_match_state === 'CONFLICT' ? 'danger' : 'warning'} kind="meta">{STATE_VI[item.campaign_match_state] ?? 'Cần phân vùng'}</Badge>
              {item.needs_relief_supplies && <Badge tone="info" kind="meta">Cần hàng cứu trợ</Badge>}
            </div></td>
            <td className="suggestion-table__nearest"><strong title={nearest?.name}>{nearest?.name || 'Chưa có chiến dịch'}</strong>
              {nearest && <small>Cách {km(nearest.distance_m)} km</small>}
              {comparisonCount > 1 && <button type="button" className="suggestion-compare-link"
                aria-haspopup="dialog" onClick={() => setComparisonId(item.id)}>So sánh {comparisonCount} vùng</button>}
              {canExpand && nearestCampaign && nearest && <button type="button" disabled={busy}
                className="suggestion-compare-link" aria-label={`Mở rộng vùng ${nearest.name} đến ${km(nearest.suggested_radius_m)} km`}
                onClick={() => void expandArea(nearestCampaign, nearest.suggested_radius_m)}>
                Mở rộng đến {km(nearest.suggested_radius_m)} km
              </button>}
            </td>
            <td className="suggestion-table__actions">
              <div className="suggestion-table__attach">
                {selectedTarget ? <>
                  <Dropdown title={selectedTarget.name} aria-label={`Chiến dịch để gắn ${item.tracking_code}, đang chọn ${selectedTarget.name}`}
                    value={selectedTarget.id} disabled={busy}
                    onChange={event => setChoice(current => ({ ...current, [item.id]: event.target.value }))}>
                    {options.map(target => <option key={target.id} value={target.id}>
                      {target.name}{Number.isFinite(distance(target.id)) ? ` · ${km(distance(target.id))} km` : ''}{candidates.has(target.id) ? ' · Trong vùng' : ''}
                    </option>)}
                  </Dropdown>
                  <button type="button" className="button primary" disabled={busy}
                    title={`Gắn vào ${selectedTarget.name}`} aria-label={`Gắn SOS ${item.tracking_code} vào ${selectedTarget.name}`}
                    onClick={() => void attach(item, selectedTarget.id)}>Gắn</button>
                </> : <span className="muted">Chưa có chiến dịch để gắn.</span>}
                <button type="button" className="button secondary suggestion-create" disabled={busy}
                  aria-label={`Tạo chiến dịch tại đây cho SOS ${item.tracking_code}`}
                  onClick={() => createAtSos(item)}>
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <path d="M8 2.5v11M2.5 8h11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                  Tạo chiến dịch tại đây
                </button>
              </div>
            </td>
          </tr>;
        })}</tbody></ResponsiveTable></div>}
        {comparison && <DetailSurface modal open scrollBody className="suggestion-comparison"
          heading={`So sánh vùng cho SOS ${comparison.tracking_code}`} onClose={() => setComparisonId(null)}>
          <div className="workspace-table-scroll">
            <ResponsiveTable compact={[0, 1, 5]} className="workspace-table">
              <thead><tr><th>Chiến dịch</th><th>Khoảng cách</th><th>SOS mở</th><th>Điều phối</th><th>Quá hạn</th><th>Thao tác</th></tr></thead>
              <tbody>{rankCandidates(comparison).map((candidate, index) => {
                const load = loadById.get(candidate.id);
                return <tr key={candidate.id}>
                  <th scope="row">{targetName(candidate.id)}
                    {index === 0 && Number.isFinite(candidate.distance) && <small>Tâm gần nhất</small>}
                  </th>
                  <td>{Number.isFinite(candidate.distance) ? `${km(candidate.distance)} km` : '—'}</td>
                  <td>{load?.open ?? '—'}</td>
                  <td>{load?.coordinators ?? '—'}</td>
                  <td className={load?.overdue ? 'suggestion-overdue' : ''}>{load?.overdue ?? '—'}</td>
                  <td><button type="button" className="button secondary" disabled={busy}
                    onClick={() => { setComparisonId(null); void attach(comparison, candidate.id); }}>Gắn vào đây</button></td>
                </tr>;
              })}</tbody>
            </ResponsiveTable>
          </div>
        </DetailSurface>}
        <Pager page={pageIndex} hasNext={Boolean(data?.more)} loading={loading || busy} onPrev={prevPage}
          onNext={() => data?.cursor && setCursor(data.cursor)} count={requests.length} noun="SOS" />
      </div>
    </section>
  );
}
