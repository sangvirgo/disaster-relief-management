import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { SUPPLY_UPDATED, announceSupplyUpdate } from './liveSupply';
import { itemUnitName } from '../../i18n/units';
import { useEffect, useId, useState } from 'react';
import { api, ApiError } from '../../api/client';
import { fetchAll } from '../../api/fetchAll';
import { forgetCommandKey, sendRetryableCommand } from '../../api/retryableCommand';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Dropdown } from '../../components/ui/Dropdown';
import { Skeleton } from '../../components/ui/Skeleton';
import { timeLabel } from '../../i18n/labels';
import { quantityInput } from '../../i18n/quantity';
import { prepareSupplyLines, validSupplyQuantity } from './supplyDraft';
import { readSupplyDraft, writeSupplyDraft, clearSupplyDraft, refreshSupplyDraft, type SupplySessionLine } from './supplySessionDraft';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { ListNav } from '../../components/ui/Pager';
import {
  deadlineText, isUrgent, quantityText, suggestionBasisLabels, supplyStatusLabels, supplyStatusTones,
  type MissionSupply, type SuggestionBasis, type SupplySuggestion, type SupplyTeamRequest,
} from './supplyModel';
import './supply.css';

interface CatalogItem {
  id: string;
  name: string;
  unit_name: string;
  scale: number;
}

interface DraftLine extends SupplySessionLine {
  item_name: string;
  unit_name: string;
  basis?: SuggestionBasis;
}

const LIVE_MISSION = ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'];

/**
 * Relief goods for one app-team mission. The leader or coordinator
 * asks for goods in one step: the list is pre-filled from the AI/norm
 * suggestion and stays editable. The system picks the warehouse and returns a pickup code to read out at the warehouse.
 */
export function MissionSupplyPanel({ missionId, missionStatus, userId, onBehalf = false, collapseOptionalRequest = false, showDeliverySteps = false, onCompletionChange }: {
  missionId: string;
  missionStatus: string;
  userId: string;
  /** True on the coordinator screen: requests are made on behalf of the team. */
  onBehalf?: boolean;
  collapseOptionalRequest?: boolean;
  onCompletionChange?: (state: { missionId: string; blocked: boolean }) => void;
  showDeliverySteps?: boolean;
}) {
  const headingId = useId();
  const [data, setData] = useState<MissionSupply | null>(null);
  const [historyData, setHistoryData] = useState<MissionSupply | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState(false);
  const [revision, setRevision] = useState(0);
  const [composing, setComposing] = useState(() => LIVE_MISSION.includes(missionStatus) && readSupplyDraft(userId, missionId) !== null);
  const [requestDismissed, setRequestDismissed] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [historyCursor, setHistoryCursor, previousHistory, historyPage] = useCursorNav<string>('');

  useEffect(() => {
    let live = true, running = false, permitted = true, queued = false;
    let timer: number | undefined;
    async function refresh() {
      if (!live || !permitted) return;
      if (running) { queued = true; return; }
      window.clearTimeout(timer);
      if (document.visibilityState === 'hidden') { timer = window.setTimeout(() => void refresh(), 3000); return; }
      running = true; setLoading(true);
      try {
        const path = '/supply-requests?mission_id=' + encodeURIComponent(missionId) + `&limit=${LIST_PAGE_SIZE}`;
        const [value, historyValue] = await Promise.all([
          api<MissionSupply>('logistics', path),
          historyCursor ? api<MissionSupply>('logistics', path + '&cursor=' + encodeURIComponent(historyCursor)) : Promise.resolve(null),
        ]);
        if (live) {
          setData(value); setHistoryData(historyValue ?? value); setHidden(false); setError('');
          // Keep the current step live while browsing the paginated history.
          onCompletionChange?.({ missionId, blocked: value.items.some(item =>
            item.status === 'READY' || (item.status === 'HANDED_OVER' && item.routed_delivery && !item.delivered_at &&
              item.lines.some(line => Number(line.reserved_quantity) > 0) &&
              !item.returns?.some(entry => entry.request_id === item.request_id && entry.status === 'CONFIRMED'))),
          });
        }
      } catch (cause) {
        if (!live) return;
        onCompletionChange?.({ missionId, blocked: true });
        if (cause instanceof ApiError && (cause.code === 'FORBIDDEN' || cause.status === 403)) { setHidden(true); permitted = false; }
        else setError(cause instanceof Error ? cause.message : 'Không tải được thông tin hàng cứu trợ.');
      } finally {
        running = false;
        if (live) { setLoading(false); const delay = queued ? 0 : 3000; queued = false; if (permitted) timer = window.setTimeout(() => void refresh(), delay); }
      }
    }
    const wake = () => void refresh();
    const storage = (event: StorageEvent) => { if (event.key === SUPPLY_UPDATED) wake(); };
    void refresh();
    window.addEventListener('focus', wake); window.addEventListener(SUPPLY_UPDATED, wake);
    window.addEventListener('storage', storage); document.addEventListener('visibilitychange', wake);
    return () => { live = false; window.clearTimeout(timer); window.removeEventListener('focus', wake); window.removeEventListener(SUPPLY_UPDATED, wake); window.removeEventListener('storage', storage); document.removeEventListener('visibilitychange', wake); };
  }, [missionId, missionStatus, revision, userId, historyCursor, onCompletionChange]);

  const open = data?.items.find((item) => item.status === 'READY') ?? null;
  const history = (historyData?.items ?? []).filter((item) => item.id !== open?.id);
  const visibleHistory = history;
  const returnable = [...(data?.items ?? []), ...history].filter(item => item.status === 'HANDED_OVER' && item.routed_delivery && !item.delivered_at && item.lines.some(line => Number(line.reserved_quantity) > 0) && !item.returns?.some(entry => entry.status === 'CONFIRMED'));
  const settlement = returnable.find(item => item.id === settlingId)
    ?? returnable.find(item => !item.returns?.some(entry => entry.status === 'CONFIRMED')) ?? returnable[0];
  const received = settlement ?? data?.items.find(item => item.status === 'HANDED_OVER');
  const returnedToWarehouse = received?.returns?.some(item => item.status === 'CONFIRMED');
  const canRequest = Boolean(data?.can_request) && LIVE_MISSION.includes(missionStatus);
  useEffect(() => {
    if (open || !LIVE_MISSION.includes(missionStatus)) clearSupplyDraft(userId, missionId);
  }, [open?.id, missionStatus, userId, missionId]);
  if (hidden) return null;
  if (collapseOptionalRequest && canRequest && !open && !received && !composing && !history.length && !error) {
    return <Button variant="secondary" size="sm" aria-expanded={false} onClick={() => setComposing(true)}>
      Yêu cầu hàng cứu trợ
    </Button>;
  }

  return (
    <section className={`card supply-panel${data && !open && !composing ? ' supply-panel--compact' : ''}`} aria-labelledby={headingId}>
      <div className="supply-panel__head">
        <h3 id={headingId}>Hàng cứu trợ cho nhiệm vụ</h3>
        <Button variant="ghost" size="sm" disabled={loading} onClick={() => setRevision((value) => value + 1)} aria-label="Tải lại hàng cứu trợ" title="Tải lại hàng cứu trợ">↻</Button>
      </div>
      {loading && !data && <Skeleton rows={2} label="Đang tải hàng cứu trợ…" />}
      {error && <p className="notice error" role="alert">{error}</p>}
      {showDeliverySteps && LIVE_MISSION.includes(missionStatus) && !received?.delivered_at && !returnedToWarehouse && <p className="mission-supply-steps">
        1 Gửi yêu cầu hàng → 2 Lấy hàng tại kho với mã nhận hàng → 3 Giao hàng cho người dân và bấm “Xác nhận đã giao hàng” → 4 Báo hoàn thành.
        <strong> Phải bấm “Xác nhận đã giao hàng” thì mới báo hoàn thành được.</strong>
      </p>}
      {data && open && <OpenRequest request={open} canCancel={canRequest} onChanged={() => setRevision((value) => value + 1)} />}
      {!open && received && (
        <div className="supply-received" role="status">
          <strong>{returnedToWarehouse ? '✓ Kho đã nhận lại hàng chưa giao' : received.delivered_at
            ? '✓ Đội đã xác nhận giao hàng cho người cần hỗ trợ'
            : '✓ Đã nhận hàng cứu trợ'}</strong>
          {!received.delivered_at && !returnedToWarehouse && <span>Nhận tại {received.warehouse.name} · {timeLabel(received.handed_over_at || received.created_at)}</span>}
          {!received.delivered_at && !returnedToWarehouse && <small>{received.lines.filter(line => Number(line.reserved_quantity) > 0).map(line => `${line.item_name}: ${quantityText(line.reserved_quantity, line.unit_name, line.item_id)}`).join('; ')}</small>}
          {!returnedToWarehouse && <ShortfallNotice request={received} />}
        </div>
      )}
      {data?.can_settle && settlement && <SupplySettlement key={settlement.id} supply={settlement} missionStatus={missionStatus} onChanged={() => {
          announceSupplyUpdate(); setRevision(value => value + 1);
        }} />}
      {data && !open && !composing && (collapseOptionalRequest || requestDismissed || received || !canRequest) && (
        <div className="supply-panel__empty">
          {!received && <p className="muted">Chưa có yêu cầu hàng cứu trợ.</p>}
          {!canRequest && received && !returnedToWarehouse && !received.delivered_at && (
            <p className="muted">Kho đã giao hàng cho đội; chưa có xác nhận giao tới người cần hỗ trợ.</p>
          )}
          {canRequest && !settlement && (received
            ? <section><h3 className="section-heading">Cần bổ sung thêm hàng?</h3><Button variant="secondary" onClick={() => setComposing(true)}>Yêu cầu thêm hàng</Button></section>
            : <Button variant={collapseOptionalRequest ? 'secondary' : 'primary'} onClick={() => setComposing(true)}>Yêu cầu hàng cứu trợ</Button>)}
        </div>
      )}
      {data && !open && !settlement && (composing || (!collapseOptionalRequest && !requestDismissed && !received)) && canRequest && (
        <RequestForm key={`${userId}:${missionId}`} userId={userId} missionId={missionId} onBehalf={onBehalf} onCancel={() => { clearSupplyDraft(userId, missionId); setComposing(false); setRequestDismissed(true); }}
          onCreated={() => { announceSupplyUpdate(); setComposing(false); setRevision((value) => value + 1); }} />
      )}
      {(history.length > 0 || historyCursor || historyData?.more) && (
        <div className="supply-panel__history">
          <button type="button" className="button secondary supply-history-toggle" aria-expanded={showHistory} onClick={() => setShowHistory((value) => !value)}>
            {showHistory ? 'Ẩn lịch sử yêu cầu' : 'Xem lịch sử yêu cầu'}
          </button>
          {showHistory && (
            <div className="workspace-table-scroll"><ResponsiveTable compact={[0, 1, -1]} className="workspace-table"><thead><tr><th>Kho</th><th>Trạng thái</th><th>Hàng</th><th>Thời điểm</th><th>Thao tác</th></tr></thead><tbody>
              {visibleHistory.map((item) => (
                <tr key={item.id}><td>{item.warehouse.name}</td>
                  <td>
                    <Badge tone={supplyStatusTones[item.status]}>{supplyStatusLabels[item.status]}</Badge>
                    {item.delivered_at && <div className="muted">Đội đã giao tại điểm SOS · {timeLabel(item.delivered_at)}</div>}
                  </td>
                  <td>{item.lines.filter(line => Number(line.reserved_quantity) > 0).map((line) => `${line.item_name} ${quantityText(line.reserved_quantity, line.unit_name, line.item_id)}`).join(', ')}</td>
                  <td>{timeLabel(item.handed_over_at || item.cancelled_at || item.created_at)}</td>
                  <td>{data?.can_settle && returnable.some(request => request.id === item.id) ? <Button variant="secondary" onClick={() => setSettlingId(item.id)}>Xử lý hàng</Button> : item.cancel_reason || '—'}</td>
                </tr>
              ))}
            </tbody></ResponsiveTable></div>
          )}
          {showHistory && <ListNav page={historyPage} count={visibleHistory.length} loading={loading} hasNext={Boolean(historyData?.more && historyData.cursor)}
            onPrev={previousHistory} onNext={() => setHistoryCursor(historyData?.cursor || '')} noun="yêu cầu" />}
        </div>
      )}
    </section>
  );
}

function ShortfallNotice({ request }: { request: SupplyTeamRequest }) {
  const missing = request.lines.filter(line => Number(line.shortfall_quantity) > 0);
  if (!missing.length) return null;
  return <p className="notice" role="status"><strong>Hàng còn thiếu: </strong>
    {missing.map(line => `${line.item_name}: thiếu ${quantityText(line.shortfall_quantity, line.unit_name, line.item_id)}`).join('; ')}.
    {' Quản lý vận hành sẽ xử lý phần thiếu và phối hợp với kho để bổ sung.'}
  </p>;
}

function SupplySettlement({ supply, missionStatus, onChanged }: { supply: SupplyTeamRequest; missionStatus: string; onChanged: () => void }) {
  const deliveryNoteHint = useId();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const returned = supply.returns?.find(item => item.request_id === supply.request_id);
  async function settle(action: 'deliver' | 'returns') {
    setBusy(true); setError('');
    try {
      await sendRetryableCommand(`supply-${action}:${supply.id}`, 'logistics', `/supply-requests/${supply.id}/${action}`, {
        expected_version: supply.version, request_id: supply.request_id, reason: reason.trim(),
      });
      onChanged();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Chưa ghi nhận được kết quả xử lý hàng.'); }
    finally { setBusy(false); }
  }
  if (returned) return <p className="notice">{returned.status === 'CONFIRMED' ? 'Kho đã nhận lại hàng chưa giao.' : 'Đang chờ kho xác nhận nhận lại hàng.'}</p>;
  const returnOnly = missionStatus !== 'ON_SCENE';
  const beforeArrival = ['ACCEPTED', 'EN_ROUTE'].includes(missionStatus);
  const settlementForm = <div className="form-stack">
    <p>{returnOnly ? `Gửi yêu cầu trả hàng và mang hàng chưa giao về ${supply.warehouse.name} để kho kiểm đếm, xác nhận. SOS chỉ có thể kết thúc sau khi hàng được xử lý.`
      : `Xác nhận đã giao hàng hoặc yêu cầu trả hàng chưa giao về ${supply.warehouse.name}.`}</p>
    <label>{returnOnly ? 'Lý do trả hàng (bắt buộc)' : 'Ghi chú giao hoặc trả hàng (bắt buộc)'}
      <textarea required aria-describedby={deliveryNoteHint} value={reason} onChange={event => setReason(event.target.value)} maxLength={1000} />
      <small id={deliveryNoteHint}>{returnOnly ? 'Nêu lý do mang hàng về kho.' : 'Ghi rõ hàng đã bàn giao cho ai hoặc lý do trả hàng về kho.'}</small>
    </label>
    <div className="button-row">
      {missionStatus === 'ON_SCENE' && <Button disabled={busy || !reason.trim()} onClick={() => void settle('deliver')}>Xác nhận đã giao hàng</Button>}
      <Button variant={returnOnly ? 'primary' : 'secondary'} disabled={busy || !reason.trim()} onClick={() => void settle('returns')}>Yêu cầu trả hàng về kho</Button>
    </div>
    {error && <p className="notice error" role="alert">{error}</p>}
  </div>;
  return beforeArrival ? <div className="form-stack">
    <p className="notice" role="status">Đội đã nhận hàng. Khi đến hiện trường, bấm “Đã tới hiện trường” để mở thao tác xác nhận giao hàng.</p>
    <section><h3 className="section-heading">Không thể giao hàng? Yêu cầu trả hàng</h3>{settlementForm}</section>
  </div> : settlementForm;
}

function OpenRequest({ request, canCancel, onChanged }: { request: SupplyTeamRequest; canCancel: boolean; onChanged: () => void }) {
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const urgent = isUrgent(request.expires_at);
  const mapUrl = request.warehouse.location
    ? `https://www.google.com/maps/dir/?api=1&destination=${request.warehouse.location.lat},${request.warehouse.location.lng}`
    : '';

  async function cancel(event: React.FormEvent) {
    event.preventDefault();
    if (!reason.trim()) { setError('Vui lòng ghi lý do hủy.'); return; }
    setBusy(true);
    setError('');
    try {
      await sendRetryableCommand(`supply-cancel:${request.id}`, 'logistics', `/supply-requests/${request.id}/cancel`, {
        expected_version: request.version, reason: reason.trim(),
      });
      announceSupplyUpdate();
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không hủy được yêu cầu.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="supply-open">
      <div className="supply-code" aria-live="polite">
        <span>Mã nhận hàng</span>
        <strong aria-label={`Mã nhận hàng ${request.pickup_code?.split('').join(' ')}`}>{request.pickup_code}</strong>
        <small className={urgent ? 'supply-deadline supply-deadline--urgent' : 'supply-deadline'}>{deadlineText(request.expires_at)}</small>
      </div>
      <div className="supply-open__where">
        <div><span className="supply-open__eyebrow">Điểm nhận hàng</span><strong>{request.warehouse.name}</strong>
          {request.warehouse.address_note && <p>{request.warehouse.address_note}</p>}
        </div>
        {mapUrl && <a className="button supply-directions" href={mapUrl} target="_blank" rel="noopener noreferrer" aria-label="Chỉ đường đến kho, mở Google Maps trong thẻ mới"><span aria-hidden="true">↗</span> Chỉ đường đến kho</a>}
      </div>
      <p className="supply-open__hint">Đọc mã nhận hàng cho nhân viên kho khi đến lấy hàng.</p>
      <ul className="supply-card__items" aria-label="Hàng đã giữ cho đội">
        {request.lines.filter(line => Number(line.reserved_quantity) > 0).map((line) => (
          <li key={line.item_id}>
            <span>{line.item_name}</span>
            <strong>{quantityText(line.reserved_quantity, line.unit_name, line.item_id)}</strong>
          </li>
        ))}
      </ul>
      <ShortfallNotice request={request} />
      {canCancel && !cancelling && <div className="supply-open__actions"><Button variant="ghost" size="sm" onClick={() => setCancelling(true)}>Hủy yêu cầu</Button></div>}
      {cancelling && (
        <form className="supply-inline-form" onSubmit={cancel}>
          <p className="muted">Hủy phiếu chỉ trả phần hàng đang giữ về kho. Nhu cầu của SOS vẫn còn và có thể tiếp tục xuất hiện trong cảnh báo thiếu hàng.</p>
          <label>
            <span>Lý do hủy</span>
            <input value={reason} maxLength={1000} onChange={(event) => setReason(event.target.value)} placeholder="Ví dụ: đã nhận hàng từ nguồn khác" />
          </label>
          {error && <p className="notice error" role="alert">{error}</p>}
          <div className="supply-open__actions">
            <Button type="button" variant="secondary" size="sm" onClick={() => setCancelling(false)}>Quay lại</Button>
            <Button type="submit" variant="danger" size="sm" loading={busy}>Hủy yêu cầu</Button>
          </div>
        </form>
      )}
    </div>
  );
}

function RequestForm({ missionId, userId, onBehalf, onCancel, onCreated }: {
  missionId: string; userId: string; onBehalf: boolean; onCancel: () => void; onCreated: () => void;
}) {
  const addId = useId();
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [suggestionNotice, setSuggestionNotice] = useState('');
  const [warehousePreview, setWarehousePreview] = useState('');
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [lookupRevision, setLookupRevision] = useState(0);
  const [restored, setRestored] = useState(false);
  const [refreshedDraft, setRefreshedDraft] = useState(false);
  const [draftEdited, setDraftEdited] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setCatalogFailed(false);
    setSuggestionNotice('');
    setError('');
    Promise.allSettled([
      api<SupplySuggestion>('logistics', `/supply-requests/suggestion?mission_id=${encodeURIComponent(missionId)}`),
      fetchAll<{ id?: string; name?: string; status?: string; unit?: { display_name?: string; scale?: number } }>('logistics', '/items'),
    ]).then(([suggestion, items]) => {
      if (!live) return;
      if (suggestion.status === 'fulfilled') {
        setWarehousePreview(suggestion.value.warehouse_preview?.name ?? '');
          if (!suggestion.value.lines.length) setSuggestionNotice('Đang tổng hợp hoặc chưa có nhu cầu hàng còn thiếu. Bạn có thể tải lại gợi ý hoặc chọn hàng theo nhu cầu thực tế.');
        setLines(current => current.length ? current : suggestion.value.lines.map((line) => ({
          item_id: line.item_id, item_name: line.item_name, unit_name: itemUnitName(line.item_id, line.unit_name), quantity: quantityInput(line.quantity), basis: line.basis,
        })));
      }
      if (suggestion.status === 'rejected') setSuggestionNotice('Chưa tải được gợi ý vật phẩm. Bạn vẫn có thể chọn hàng từ danh mục nếu danh mục đã tải được.');
      if (items.status === 'fulfilled') {
        const catalogItems = items.value.filter((item) => item.id && item.status === 'ACTIVE').map((item) => ({
          id: item.id!, name: item.name || 'Mặt hàng', unit_name: itemUnitName(item.id, item.unit?.display_name), scale: Number(item.unit?.scale ?? 0),
        }));
        setCatalog(catalogItems);
        const draft = readSupplyDraft(userId, missionId);
        if (draft && lookupRevision === 0) {
          const refreshed = refreshSupplyDraft(draft, suggestion.status === 'fulfilled'
            ? suggestion.value.lines.map(line => ({ ...line, quantity: quantityInput(line.quantity) })) : []);
          setLines(refreshed.map(line => {
            const item = catalogItems.find(item => item.id === line.item_id);
            return { ...line, item_name: item?.name ?? 'Vật phẩm không còn trong danh mục', unit_name: item?.unit_name ?? '' };
          }));
          setRestored(true);
          setRefreshedDraft(refreshed.some((line, index) => line.quantity !== draft[index].quantity));
        }
      }
      else setCatalogFailed(true);
      if (suggestion.status === 'rejected' && items.status === 'rejected') setError('Không tải được gợi ý và danh mục hàng. Hãy thử lại.');
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [missionId, userId, lookupRevision]);
  useEffect(() => {
    if (draftEdited && !loading && !catalogFailed) setSaved(writeSupplyDraft(userId, missionId, lines));
  }, [draftEdited, lines, loading, catalogFailed, userId, missionId]);

  const scaleOf = (itemId: string) => catalog.find((item) => item.id === itemId)?.scale ?? -1;
  const quantityError = (line: DraftLine) => scaleOf(line.item_id) < 0 ? 'Chưa tải được đơn vị vật phẩm. Hãy thử tải lại danh mục.'
    : validSupplyQuantity(line.quantity, scaleOf(line.item_id)) ? '' : Number(line.quantity) > 1000 ? 'Mỗi vật phẩm cho một SOS tối đa 1.000 đơn vị.'
      : scaleOf(line.item_id) === 0 ? 'Nhập số nguyên từ 0 đến 1.000.' : `Nhập số từ 0 đến 1.000, tối đa ${scaleOf(line.item_id)} chữ số thập phân.`;
  const available = catalog.filter((item) => !lines.some((line) => line.item_id === item.id));

  function update(index: number, quantity: string) {
    setLines((current) => current.map((line, at) => (at === index ? { ...line, quantity: quantity.replace(',', '.'), edited: true } : line)));
    setDraftEdited(true);
    forgetCommandKey(`supply-create:${missionId}`);
  }

  function add(itemId: string) {
    const item = catalog.find((candidate) => candidate.id === itemId);
    if (!item) return;
    setLines((current) => [...current, { item_id: item.id, item_name: item.name, unit_name: item.unit_name, quantity: '0', edited: true }]);
    setDraftEdited(true);
    setAdding('');
    forgetCommandKey(`supply-create:${missionId}`);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const prepared = prepareSupplyLines(lines, scaleOf);
    const chosen = prepared.lines;
    if (!chosen) { setError(prepared.invalidItemIds.length ? 'Kiểm tra các số lượng được đánh dấu bên dưới. Chưa có mặt hàng nào được gửi.' : 'Chọn ít nhất một mặt hàng với số lượng lớn hơn 0.'); return; }
    setBusy(true);
    setError('');
    try {
      await sendRetryableCommand(`supply-create:${missionId}`, 'logistics', '/supply-requests', {
        mission_id: missionId,
        lines: chosen.map((line) => ({ item_id: line.item_id, quantity: line.quantity })),
      });
      clearSupplyDraft(userId, missionId);
      onCreated();
    } catch (cause) {
      setError(cause instanceof ApiError && cause.code === 'SUPPLY_NO_STOCK'
        ? 'Hiện không kho nào đủ các mặt hàng này. Quản lý vận hành sẽ xử lý nhu cầu bổ sung.'
        : cause instanceof Error ? cause.message : 'Không gửi được yêu cầu hàng.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Skeleton rows={3} label="Đang chuẩn bị danh sách gợi ý…" />;
  return (
    <form className="supply-form" onSubmit={submit}>
      {(saved || restored) && <p className="supply-open__hint" role="status">{restored ? 'Đã khôi phục bản nháp.' : 'Đã lưu bản nháp trong phiên này.'} {refreshedDraft && 'Số lượng chưa chỉnh đã được cập nhật theo gợi ý mới. '}Số lượng chưa được gửi tới kho.</p>}
      <p className="muted">
        {restored ? 'Kiểm tra lại số lượng trong bản nháp trước khi gửi.' : lines.some((line) => line.basis)
          ? 'Danh sách được gợi ý sẵn từ thông tin SOS. Hãy kiểm tra và sửa số lượng theo thực tế trước khi gửi.'
          : 'Chưa có gợi ý cho SOS này. Thêm các mặt hàng đội cần mang theo.'}
        {' Chỉ gửi các mặt hàng có số lượng lớn hơn 0.'}
        {onBehalf && ' Bạn đang gửi yêu cầu thay cho đội.'}
      </p>
      {lines.length > 0 && (
        <ul className="supply-form__lines">
          {lines.map((line, index) => (
            <li key={line.item_id}>
              <div>
                <strong>{line.item_name}</strong>
                {line.basis && <small className="muted">{suggestionBasisLabels[line.basis]}</small>}
              </div>
              <label className="supply-form__qty" data-static-label>
                <span className="supply-form__qty-label">Số lượng <span className="required-mark" aria-hidden="true">*</span></span>
                <div className="supply-form__qty-control">
                  <input required aria-label={`Số lượng ${line.item_name}`} inputMode="decimal" value={line.quantity} aria-invalid={Boolean(quantityError(line))} aria-describedby={quantityError(line) ? `${addId}-${line.item_id}-error` : undefined} onChange={(event) => update(index, event.target.value)} />
                  <span>{line.unit_name}</span>
                </div>
              </label>
              <Button type="button" variant="ghost" size="sm" aria-label={`Xóa ${line.item_name}`}
                onClick={() => {
                  setLines((current) => current.filter((_, at) => at !== index));
                  setDraftEdited(true);
                  forgetCommandKey(`supply-create:${missionId}`);
                }}>Xóa</Button>
              {quantityError(line) && <small id={`${addId}-${line.item_id}-error`} className="field-error supply-form__line-error">{quantityError(line)}</small>}
            </li>
          ))}
        </ul>
      )}
      {suggestionNotice && <p className="notice" role="status">{suggestionNotice}</p>}
      {warehousePreview && <p className="notice">Kho dự kiến: <strong>{warehousePreview}</strong>. Đây chưa phải điểm nhận cuối cùng. Sau khi gửi, kiểm tra tên kho và mã nhận hàng trước khi xuất phát; máy chủ có thể chọn kho khác theo tồn kho.</p>}
      <p className="muted">Đối chiếu danh sách với lời người dân. Nếu thiếu vật phẩm như sữa hoặc thuốc, chọn “Thêm mặt hàng”; nếu danh mục chưa có, báo điều phối viên để được hỗ trợ. Không coi vật phẩm vắng trong gợi ý là không cần.</p>
      {catalogFailed && <div className="notice error" role="alert"><p>Chưa tải được danh mục và đơn vị vật phẩm. Các số lượng đang nhập được giữ nguyên.</p><Button type="button" variant="secondary" onClick={() => setLookupRevision(value => value + 1)}>Thử tải lại danh mục</Button></div>}
      {available.length > 0 && (
        <label className="filter supply-form__add" htmlFor={addId}>
          <span>Thêm mặt hàng</span>
          <Dropdown id={addId} value={adding} onChange={(event) => add(event.target.value)}>
            <option value="">Chọn mặt hàng…</option>
            {available.map((item) => <option key={item.id} value={item.id}>{item.name}{item.unit_name ? ` (${item.unit_name})` : ''}</option>)}
          </Dropdown>
        </label>
      )}
      {error && <p className="notice error" role="alert">{error}</p>}
      <p className="supply-open__hint">Yêu cầu được gửi tới kho do hệ thống chọn. Nhân viên kho soạn hàng; đội trưởng dùng mã nhận hàng để xác nhận bàn giao tại kho.</p>
      <div className="supply-open__actions">
        <Button type="button" variant="secondary" onClick={onCancel}>Hủy</Button>
        <Button type="submit" loading={busy} disabled={!lines.some(line => Number(line.quantity) > 0)}>Gửi yêu cầu</Button>
      </div>
      {!lines.some(line => Number(line.quantity) > 0) && <small className="field-error" role="status">Nhập số lượng lớn hơn 0 cho ít nhất một vật phẩm để gửi yêu cầu.</small>}
    </form>
  );
}
