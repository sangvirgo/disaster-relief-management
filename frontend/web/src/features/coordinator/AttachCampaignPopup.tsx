import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, newCommandKey } from '../../api/client';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { DetailSurface } from '../../components/DetailSurface';
import { toast } from '../../components/toast';
import { Pager } from '../../components/ui/Pager';
import { attachCampaignAndContinue } from './campaignAttachFlow';
import { campaignCursorForOrigin } from './campaignPickerState';

type CampaignOption = { id: string; name: string; center: { lat: number; lng: number } | null };
type CampaignPage = { items: CampaignOption[]; more: boolean; cursor?: string };

function distanceKm(location: [number, number] | undefined, center: CampaignOption['center']) {
  if (!location || !center) return null;
  const [lng, lat] = location;
  const rad = Math.PI / 180;
  const a = Math.sin((center.lat - lat) * rad / 2) ** 2
    + Math.cos(lat * rad) * Math.cos(center.lat * rad) * Math.sin((center.lng - lng) * rad / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function AttachCampaignPopup({ requestId, version, location, candidateIds = [], onSuccess, onStale }: {
  requestId: string; version: number; location?: [number, number]; candidateIds?: string[] | null;
  onSuccess: () => void; onStale: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [cursor, setCursor, prevPage, page] = useCursorNav<string>('');
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([]);
  const [next, setNext] = useState('');
  const [selected, setSelected] = useState<CampaignOption | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const pendingKey = useRef<string | null>(null);
  const submitMode = useRef<'continue' | 'handover'>('continue');
  const nearbyCampaigns = useMemo(() => campaigns
    .map((campaign) => ({ campaign, distance: distanceKm(location, campaign.center) })), [campaigns, location]);

  useEffect(() => {
    const timer = window.setTimeout(() => { setCursor(''); setQuery(search.trim()); }, 250);
    return () => window.clearTimeout(timer);
  }, [search, setCursor]);

  const [lng, lat] = location ?? [];
  const originKey = lat === undefined || lng === undefined ? '' : `${lat},${lng}`;
  const previousOrigin = useRef(originKey);
  useEffect(() => {
    if (!open) return;
    const pageCursor = campaignCursorForOrigin(cursor, previousOrigin.current, originKey);
    previousOrigin.current = originKey;
    if (pageCursor !== cursor) {
      setCursor(pageCursor);
      return;
    }
    let live = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ status: 'ACTIVE', limit: String(LIST_PAGE_SIZE) });
    if (lat !== undefined && lng !== undefined) {
      params.set('lat', String(lat));
      params.set('lng', String(lng));
    }
    if (query) params.set('q', query);
    if (pageCursor) params.set('cursor', pageCursor);
    api<CampaignPage>('response', `/campaigns?${params}`)
      .then((result) => {
        if (!live) return;
        setCampaigns(result.items);
        setNext(result.more ? result.cursor || '' : '');
      })
      .catch((cause) => {
        if (live) { setCampaigns([]); setNext(''); setError(cause instanceof Error ? cause.message : 'Không thể tải chiến dịch.'); }
      })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [open, query, cursor, revision, lat, lng, originKey, setCursor]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selected || busy) return;
    const mode = submitMode.current;
    submitMode.current = 'continue';
    setBusy(true);
    setError('');
    pendingKey.current ||= newCommandKey();
    try {
      const outcome = await attachCampaignAndContinue(mode, () => api('response', `/requests/${requestId}/attach-campaign`, {
        method: 'POST', body: { campaign_id: selected.id, expected_version: version }, idempotencyKey: pendingKey.current!,
      }), () => api('response', `/requests/${requestId}/claim`, {
        method: 'POST', idempotencyKey: newCommandKey(),
      }));
      pendingKey.current = null;
      setOpen(false);
      onSuccess();
      if (outcome === 'CLAIM_FAILED') {
        toast.warning('Đã gắn SOS vào chiến dịch nhưng chưa nhận lại xử lý. Hãy bấm “Nhận xử lý” để tiếp tục.');
      } else {
        toast.success(outcome === 'CONTINUED'
          ? 'Đã gắn SOS vào chiến dịch và tiếp tục xử lý.'
          : 'Đã gắn SOS vào chiến dịch. Bạn không còn nhận xử lý; điều phối viên khác có thể nhận SOS.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa gắn được SOS vào chiến dịch.');
      if (cause instanceof ApiError && ['VERSION_CONFLICT', 'STATE_TRANSITION_INVALID'].includes(cause.code)) {
        pendingKey.current = null;
        onStale();
      }
    } finally { setBusy(false); }
  }

  return <div className="secondary-command">
    <div className="sos-action-entry">
      <button type="button" className="button secondary" onClick={() => setOpen(true)}>Gắn vào chiến dịch cứu trợ</button>
      <DetailSurface modal open={open} onClose={() => setOpen(false)} label="Gắn vào chiến dịch cứu trợ"
        heading={<span className="attach-campaign-heading"><img src="/reliva-logo.png" alt="" />Gắn vào chiến dịch cứu trợ</span>}
        className="attach-campaign-dialog" scrollBody>
        <form className="attach-campaign-form" onSubmit={(event) => { void submit(event); }}>
          <div className="attach-campaign-search" data-static-label>
            <label htmlFor="attach-campaign-search">Tìm chiến dịch</label>
            <input id="attach-campaign-search" type="search" value={search} placeholder="Nhập tên chiến dịch…"
              onChange={(event) => setSearch(event.target.value)} />
          </div>
          <div className="attach-campaign-results" role="region" aria-label="Danh sách chiến dịch" tabIndex={0}>
            {loading ? <p className="empty" role="status">Đang tải chiến dịch…</p>
              : error ? <p className="notice error" role="alert">{error} <button type="button" className="button secondary" onClick={() => setRevision((value) => value + 1)}>Thử lại</button></p>
                : campaigns.length ? <ResponsiveTable compact={[0, 1, 2]} className="operations-record-table attach-campaign-table">
                  <thead><tr><th scope="col">Chiến dịch</th><th scope="col">Khoảng cách</th><th scope="col">Thao tác</th></tr></thead>
                  <tbody>{nearbyCampaigns.map(({ campaign, distance }) => <tr key={campaign.id}>
                    <th scope="row">{campaign.name}{candidateIds?.includes(campaign.id) && <small className="attach-campaign-nearby">Trong vùng SOS</small>}</th>
                    <td>{distance === null ? '—' : `${Math.round(distance)} km`}</td>
                    <td><button type="button" className="button secondary" aria-pressed={selected?.id === campaign.id}
                      onClick={() => { setSelected(campaign); pendingKey.current = null; }}>
                      {selected?.id === campaign.id ? 'Đã chọn' : 'Chọn'}
                    </button></td>
                  </tr>)}</tbody>
                </ResponsiveTable> : <p className="empty">Không tìm thấy chiến dịch đang hoạt động phù hợp.</p>}
          </div>
          <Pager page={page} hasNext={Boolean(next)} loading={loading} onPrev={prevPage}
            onNext={() => next && setCursor(next)} count={campaigns.length} noun="chiến dịch" />
          <div className="attach-campaign-footer">
            <span>{selected ? <>Đã chọn: <strong>{selected.name}</strong></> : 'Chưa chọn chiến dịch.'}</span>
            <button type="submit" className="button secondary" disabled={!selected || busy} onClick={() => { submitMode.current = 'handover'; }}>
              {busy ? 'Đang gắn…' : 'Gắn và để người khác nhận'}
            </button>
            <button type="submit" className="button" disabled={!selected || busy} onClick={() => { submitMode.current = 'continue'; }}>
              {busy ? 'Đang gắn…' : 'Gắn và tiếp tục xử lý'}
            </button>
          </div>
          <p className="muted">“Gắn và để người khác nhận” bỏ quyền nhận xử lý của bạn. “Gắn và tiếp tục xử lý” giữ bạn là người xử lý SOS. Cả hai đều trở về hồ sơ này.</p>
        </form>
      </DetailSurface>
    </div>
  </div>;
}
