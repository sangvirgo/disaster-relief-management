import { routeTravelAction, cancelledPickupNotice, partialCloseoutMessage, canRequestRouteSupply, routeProgress } from './routedMissionState';
import { AutoEvidenceUpload } from '../../components/AutoEvidenceUpload';
import type { EvidenceMedia } from '../../components/EvidenceGallery';
import { useEffect, useId, useRef, useState } from 'react';
import { api, newCommandKey } from '../../api/client';
import { sendRetryableCommand } from '../../api/retryableCommand';
import { announceSupplyUpdate } from '../supply/liveSupply';
import { MissionRouteLegend, MissionRouteMap } from '../../maps/MissionRouteMap';
import { DetailRecordTable } from '../../components/ui/DetailRecordTable';
import { Dropdown } from '../../components/ui/Dropdown';
import { confirmAction } from '../../components/confirmAction';
import { MissionProgress } from './MissionProgress';
import { RouteSupplyRequest } from './RouteSupplyRequest';
import { StatusBadge } from '../../components/StatusBadge';
import { loadTeamReporter, saveTeamReporter } from './teamReporter';
import { timeLabel } from '../../i18n/labels';
import './mission-planner.css';

type Stop = {
  deferred_supply?: boolean;
  followup_status?: string | null;
  supply_pending?: boolean;
  delivery_only?: boolean;
  needs_rescue?: boolean;
  work_cycle?: number;
  request_work_cycle?: number;
  request_status?: string;
  evidence?: EvidenceMedia[];
  id: string;
  request_id: string | null;
  sequence: number;
  kind: string;
  status: string;
  tracking_code?: string;
  priority?: string;
  outcome_note?: string;
  description?: string;
  people_affected?: number | null;
  reporter_contact_phone?: string | null;
  location: { latitude: number; longitude: number };
};
import { RescueTimingNote, type RescueTiming } from './RescueTimingNote';
type View = {
  initial_route?: View['route'];
  route_state: string;
  route_error?: string;
  route_revision: number;
  mission_id: string;
  team?: { name: string; contact_phone: string | null; leader_name: string | null; leader_phone: string | null } | null;
  status: string;
  version: number;
  can_cancel: boolean;
  can_closeout: boolean;
  can_manage: boolean;
  on_behalf: boolean;
  team_position?: { latitude: number; longitude: number; captured_at: string } | null;
  stops: Stop[];
  route: {
    origin?: { latitude: number; longitude: number };
    geometry: GeoJSON.LineString;
    stops: (RescueTiming & { latitude: number; longitude: number; sequence: number; kind: string })[];
    distance_m: number;
    duration_s: number;
    supply_plan?: {
      warehouse: { id: string };
      targets: { request_id: string; lines: { item_id: string; quantity: string }[] }[];
    };
  };
};
type Supply = {
  id: string;
  request_id: string;
  status: string;
  pickup_code?: string;
  delivered_at?: string;
  cancel_reason?: string | null;
  version: number;
  warehouse?: { name: string };
  lines?: { item_id: string; request_id: string; delivered_at?: string; item_name: string; unit_name: string; reserved_quantity: string; shortfall_quantity: string }[];
  returns?: { request_id: string; status: 'REQUESTED' | 'CONFIRMED' }[];
};
const labels: Record<string, string> = {
  OFFERED: 'Chờ đội nhận',
  ACCEPTED: 'Đã nhận nhiệm vụ',
  PENDING: 'Chưa đến',
  EN_ROUTE: 'Đang di chuyển',
  ON_SCENE: 'Đã đến',
  COMPLETED: 'Hoàn thành',
  PARTIALLY_COMPLETED: 'Hoàn thành một phần',
  FAILED: 'Thất bại',
  CANCELLED: 'Đã hủy',
  DECLINED: 'Đã từ chối',
  READY: 'Chờ lấy hàng',
  HANDED_OVER: 'Đã lấy hàng',
};

function SupplyLines({ lines }: { lines: NonNullable<Supply['lines']> }) {
  if (!lines.length) return <span className="muted">—</span>;
  const amount = (value: string | number) => Number(value).toLocaleString('vi-VN');
  return <ul className="supply-lines">{lines.filter(line => Number(line.reserved_quantity) > 0 || Number(line.shortfall_quantity) > 0).map(line => <li key={line.item_id}>
    <span>{line.item_name}</span>
    {Number(line.reserved_quantity) > 0 && <strong>{amount(line.reserved_quantity)} {line.unit_name}</strong>}
    {Number(line.shortfall_quantity) > 0
      ? <em data-short>Thiếu {amount(line.shortfall_quantity)} {line.unit_name}</em>
      : <em>Đủ theo phiếu</em>}
  </li>)}</ul>;
}

export function RoutedMissionPanel({
  missionId,
  refreshRevision = 0,
  onChange,
}: {
  missionId: string;
  refreshRevision?: number;
  onChange: () => void;
}) {
  const [view, setView] = useState<View | null>(null);
  const [supplies, setSupplies] = useState<Supply[]>([]);
  const [canSettleSupply, setCanSettleSupply] = useState(false);
  const [cancellingSupplyId, setCancellingSupplyId] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [uploadBusy, setUploadBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [note, setNote] = useState('');
  const [secondaryAction, setSecondaryAction] = useState<'DECLINE' | 'FAIL_STOP' | 'CANCEL' | null>(null);
  const [secondaryNote, setSecondaryNote] = useState('');
  const deliveryNoteHint = useId();
  const [reporter, setReporter] = useState(() => loadTeamReporter(missionId).name || 'Đầu mối của đội');
  const [basis, setBasis] = useState(() => loadTeamReporter(missionId).basis);
  const [closeoutMessage, setCloseoutMessage] = useState('');
  const keys = useRef(new Map<string, string>());
  const commandKey = (signature: string) => {
    if (!keys.current.has(signature)) keys.current.set(signature, newCommandKey());
    return keys.current.get(signature)!;
  };
  useEffect(() => {
    let live = true;
    let loadingRoute = false;
    const load = async () => {
      if (!live || loadingRoute) return;
      loadingRoute = true;
      try {
        const next = await api<View>('response', `/missions/${missionId}/route`);
        if (live) { setView(next); setLoadError(''); }
        if (next.route?.supply_plan || next.initial_route?.supply_plan) {
          const result = await api<{ items: Supply[]; can_settle: boolean }>(
            'logistics',
            `/supply-requests?mission_id=${missionId}`
          );
          if (live) { setSupplies(result.items); setCanSettleSupply(result.can_settle); }
        }
      } catch (cause) {
        if (live) setLoadError(cause instanceof Error ? cause.message : 'Chưa tải được nhiệm vụ.');
      } finally {
        loadingRoute = false;
      }
    };
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [missionId, revision, refreshRevision]);
  const current = view?.stops.find((s) => !['COMPLETED', 'FAILED', 'CANCELLED'].includes(s.status));
  useEffect(() => { setSecondaryAction(null); setSecondaryNote(''); }, [missionId, view?.status, current?.id, current?.status]);
  async function act(action: string, actionNote = note) {
    if (!view || busy) return;
    setBusy(true);
    setError('');
    const body = {
      action,
      expected_version: view.version,
      ...(current ? { stop_id: current.id } : {}),
      ...(actionNote.trim() || action === 'COMPLETE_STOP' ? { note: actionNote.trim() || 'Đã hỗ trợ xong tại điểm.' } : {}),
      ...(view.on_behalf ? { recorded_basis: basis, reported_by: reporter.trim() } : {}),
    };
    try {
      await api('response', `/missions/${missionId}/route-actions`, {
        method: 'POST',
        body,
        idempotencyKey: commandKey(JSON.stringify(body)),
      });
      setNote('');
      setSecondaryAction(null);
      setSecondaryNote('');
      setRevision((n) => n + 1);
      onChange();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa cập nhật được tiến độ.');
      setRevision((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }
  async function supplyAction(
    target: { request_id: string; lines: { item_id: string; quantity: string }[] },
    existing?: Supply
  ) {
    const reason = note.trim();
    if (!view || busy || !existing || !reason || reason.length > 1000) return;
    setBusy(true);
    setError('');
    const path = `/supply-requests/${existing.id}/deliver`;
    const body = { expected_version: existing.version, request_id: target.request_id, reason };
    try {
      await api('logistics', path, {
        method: 'POST',
        body,
        idempotencyKey: commandKey(path + JSON.stringify(body)),
      });
      setRevision((n) => n + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa cập nhật được hàng.');
    } finally {
      setBusy(false);
    }
  }
  async function closeout() {
    if (!view || busy) return;
    const shortages = supplies.filter(supply => supply.status === 'HANDED_OVER').flatMap(supply => supply.lines ?? []).filter(line => Number(line.shortfall_quantity) > 0);
    if (shortages.length && !await confirmAction('Nhiệm vụ còn hàng chưa cấp đủ. Kết thúc sẽ đóng các SOS đủ điều kiện, không có nghĩa người dân đã nhận đủ hàng. Hãy xác định cách xử lý nhu cầu còn thiếu trước khi tiếp tục.', { title: 'Kết thúc khi còn thiếu hàng?', tone: 'warning' })) return;
    setBusy(true); setError(''); setCloseoutMessage('');
    try {
      const result = await api<{closed:number;pending:number;blocked:number;items:{request_id:string;status:string;message?:string}[]}>(
        'response', `/missions/${missionId}/closeout`, {method:'POST',body:{expected_version:view.version},idempotencyKey:commandKey(`closeout:${missionId}:${view.version}`)});
      setCloseoutMessage(`Đã đóng ${result.closed} SOS.${result.pending ? ` Đang hoàn tất ${result.pending} SOS; bạn có thể tiếp tục công việc khác.` : ''}${result.blocked ? ` ${result.blocked} SOS chưa đủ điều kiện kết thúc.` : ''}`);
      if(result.blocked) setError(result.items.filter(s=>s.status==='BLOCKED').map(s=>`${view.stops.find(p=>p.request_id===s.request_id)?.tracking_code || 'SOS'}: ${s.message}`).join(' '));
      setRevision(n=>n+1); onChange();
    } catch(cause) { setError(cause instanceof Error ? cause.message : 'Chưa kết thúc được nhiệm vụ.'); }
    finally {setBusy(false);}
  }
  async function cancelSupply(supply: Supply) {
    if (busy || !cancelReason.trim()) return;
    setBusy(true);
    setCancelError('');
    try {
      const cancelled = await sendRetryableCommand<Supply>(`route-supply-cancel:${supply.id}`, 'logistics', `/supply-requests/${supply.id}/cancel`, {
        expected_version: supply.version, reason: cancelReason.trim(),
      });
      setSupplies(items => items.map(item => item.id === supply.id ? cancelled : item));
      setCancellingSupplyId('');
      setCancelReason('');
      announceSupplyUpdate();
      onChange();
    } catch (cause) {
      setCancelError(cause instanceof Error ? cause.message : 'Chưa hủy được phiếu lấy hàng.');
    } finally {
      setRevision(n => n + 1);
      setBusy(false);
    }
  }
  async function requestReturn(supply: Supply, stop: Stop) {
    if (!stop.request_id || busy) return;
    if (!await confirmAction(`Phần hàng chưa giao cho SOS ${stop.tracking_code || ''} sẽ được đội mang lại ${supply.warehouse?.name || 'kho đã nhận'}. Quản lý vận hành sẽ kiểm đếm và xác nhận nhập lại kho. Tiếp tục?`,
      { title: 'Yêu cầu trả hàng về kho', tone: 'warning' })) return;
    setBusy(true); setError('');
    try {
      const body = { expected_version: supply.version, request_id: stop.request_id,
        reason: 'Điểm SOS trong tuyến không hoàn thành; hàng chưa giao được đội mang về kho.' };
      await api('logistics', `/supply-requests/${supply.id}/returns`, { method: 'POST', body,
        idempotencyKey: commandKey(`return:${supply.id}:${stop.request_id}:${supply.version}`) });
      setRevision((value) => value + 1); onChange();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Chưa gửi được yêu cầu trả hàng.'); }
    finally { setBusy(false); }
  }
  if (!view) return <p role="status">{loadError || 'Đang tải tuyến nhiệm vụ…'}</p>;
  const terminal = ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'DECLINED', 'CANCELLED'].includes(
    view.status
  );
  const progress = routeProgress(view.stops);
  const routeReady = view.route_state === 'READY';
  const blocked = busy || uploadBusy || (view.on_behalf && !reporter.trim());
  const sosStops = view.stops.filter(s=>s.kind==='SOS');
  const closableStops = sosStops.filter(s=>s.status==='COMPLETED');
  const isClosed = (stop: Stop) => stop.request_status==='CLOSED' && stop.request_work_cycle===stop.work_cycle;
  const openClosableStops = closableStops.filter(s=>!isClosed(s) && !s.deferred_supply);
  const closedStops = sosStops.filter(isClosed).length;
  const overviewRoute = view.initial_route || view.route;
  const taskAt = (stop: Stop) => {
    if (stop.kind === 'WAREHOUSE') return 'Lấy hàng';
    if (stop.deferred_supply) {
      if (stop.status !== 'COMPLETED') return 'Cứu người trước · giao hàng sau';
      const action = stop.delivery_only || stop.needs_rescue === false ? 'Giao một phần' : 'Đã cứu hộ';
      if (stop.work_cycle !== stop.request_work_cycle) return action + ' · Chu kỳ trước';
      if (stop.followup_status === 'COMPLETED' && stop.supply_pending === false) return action + ' · Đã giao bổ sung';
      if (['CLOSED', 'RESOLVED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(stop.request_status ?? ''))
        return action + ' · Đã kết thúc hỗ trợ';
      if (stop.followup_status === 'OFFERED') return action + ' · Chờ đội nhận giao bổ sung';
      if (['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(stop.followup_status ?? '')) return action + ' · Đang giao bổ sung';
      return action + ' · Chờ giao bổ sung';
    }
    if (stop.delivery_only) return 'Giao hàng bổ sung';
    if (overviewRoute?.supply_plan?.targets.some(t => t.request_id === stop.request_id))
      return stop.needs_rescue ? 'Cứu người và giao hàng' : 'Giao hàng';
    return stop.needs_rescue ? 'Cứu người' : 'Hỗ trợ tại điểm';
  };
  // While the mission runs only the remaining route is drawn; a finished mission shows everything it covered.
  const displayedRoute = terminal ? overviewRoute : view.route;
  const routeDistance = displayedRoute && (routeReady || terminal) && (
    <strong className="mission-route-distance">
      {view.route_revision > 1 ? (terminal ? 'Tuyến ban đầu · ' : 'Tuyến đã cập nhật · ') : 'Toàn tuyến · '}
      {(displayedRoute.distance_m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km
      {' · '}khoảng {Math.ceil(displayedRoute.duration_s / 60)} phút
    </strong>
  );
  const mapRoute = displayedRoute && {...displayedRoute, stops: (terminal ? view.stops : view.stops.filter(s=>!['COMPLETED','FAILED','CANCELLED'].includes(s.status))).map(s=>({...s.location,sequence:s.sequence,kind:s.kind,status:s.status,current:!terminal && s.id===current?.id}))};
  const closeoutDone = terminal && sosStops.length > 0 && closedStops === sosStops.length;
  const readySupply = supplies.find(s => s.status === 'READY');
  const supplyHistory = supplies.filter(supply => supply.status === 'HANDED_OVER').flatMap(supply =>
    view.stops.filter(stop => stop.request_id && (terminal || stop.status === 'CANCELLED') &&
      supply.lines?.some(line => line.request_id === stop.request_id)).map(stop => ({
      supply, stop, lines: supply.lines!.filter(line => line.request_id === stop.request_id),
    })));
  const canReturn = (supply: Supply, stop: Stop, lines: NonNullable<Supply['lines']>) => canSettleSupply &&
    (stop.status === 'CANCELLED' || (stop.status === 'FAILED' && ['PARTIALLY_COMPLETED', 'FAILED'].includes(view.status))) &&
    !lines.some(line => Boolean(line.delivered_at)) && !supply.returns?.some(entry => entry.request_id === stop.request_id) &&
    lines.some(line => Number(line.reserved_quantity) > 0);
  const canReturnAny = supplyHistory.some(({ supply, stop, lines }) => canReturn(supply, stop, lines));
  const pickupComplete = supplies.some(s => s.status === 'HANDED_OVER');
  const atWarehouse = current?.kind === 'WAREHOUSE' && view.status !== 'OFFERED';
  const pickupStep = pickupComplete ? 2 : readySupply ? 1 : 0;
  const awaitingDelivery = supplies.some(s => s.status === 'HANDED_OVER' && s.lines?.some(line => !line.delivered_at));
  const deliveryNoteRequired = current?.kind === 'SOS' && current.status === 'ON_SCENE' && supplies.some(s =>
    s.status === 'HANDED_OVER' && s.lines?.some(line => line.request_id === current.request_id && Number(line.reserved_quantity) > 0 && !line.delivered_at) && !s.returns?.some(entry => entry.request_id === current.request_id && entry.status === 'CONFIRMED'));
  const supplyTable = view.route?.supply_plan && (
            <section className="mission-supply-table">
              <h4>Hàng cứu trợ theo từng SOS</h4>
              <DetailRecordTable
                recordKey={missionId + '-supplies'}
                compact={awaitingDelivery ? [0, 1, -1] : [0, 1]} columns={['SOS', 'Tình trạng', 'Hàng nhận', ...(awaitingDelivery ? ['Thao tác'] : [])]}
                noun="điểm SOS"
                empty="Không có yêu cầu hàng."
                rows={view.route.supply_plan.targets.filter(target => terminal || atWarehouse || target.request_id === current?.request_id).map((target) => {
                  const receipt = supplies.find(
                    (s) =>
                      (s.request_id === target.request_id || s.lines?.some(line=>line.request_id===target.request_id)) &&
                      ['READY', 'HANDED_OVER'].includes(s.status)
                  );
                  const targetLines=receipt?.lines?.filter(line=>line.request_id===target.request_id) || [];
                  const targetDelivered=targetLines.some(line=>Boolean(line.delivered_at));
                  const targetReturned = receipt?.returns?.find(entry => entry.request_id === target.request_id);
                  const stop = view.stops.find((s) => s.request_id === target.request_id);
                  return {
                    id: target.request_id,
                    cells: [
                      stop?.tracking_code || 'SOS',
                      targetReturned ? (targetReturned.status === 'CONFIRMED' ? 'Kho đã nhận lại hàng' : 'Chờ kho xác nhận trả hàng') : targetDelivered
                        ? 'Đã xác nhận tại SOS'
                        : receipt
                          ? labels[receipt.status]
                          : 'Chưa yêu cầu lấy hàng',
                      <SupplyLines lines={targetLines} />,
                      ...(awaitingDelivery ? [
                      canSettleSupply && receipt?.status === 'HANDED_OVER' && targetLines.some(line => Number(line.reserved_quantity) > 0) && !targetDelivered && !targetReturned && current?.id === stop?.id && current?.status === 'ON_SCENE' ? (
                        <button
                          className="button secondary small"
                          disabled={
                            busy ||
                            current?.id !== stop?.id ||
                            current?.status !== 'ON_SCENE' ||
                            !note.trim() ||
                            note.trim().length > 1000
                          }
                          onClick={() => void supplyAction(target, receipt)}
                        >
                          Xác nhận đã giao hàng
                        </button>
                      ) : (
                        '—'
                      ),
                      ] : []),
                    ],
                  };
                })}
              />
            </section>
  );
  const cancelledSupply = supplies.find(s => s.status === 'CANCELLED' && s.cancel_reason);
  return (
    <section className="mission-planner mission-route-panel" aria-label="Tuyến và tiến độ từng SOS">
      <header className="mission-planner__head">
        <h3>{view.team?.name || 'Tuyến nhiệm vụ'}</h3>
        {sosStops.length > 1 && <span>{progress.completed}/{sosStops.length} SOS hoàn thành</span>}
        {view.team?.leader_name && <span>Đội trưởng: {view.team.leader_name}</span>}
        <span className={`mission-planner__state mission-planner__state--${view.status.toLowerCase()}`}>{labels[view.status]}</span>
      </header>
      {view.on_behalf && (view.team?.contact_phone || view.team?.leader_phone) && (
        <div className="mission-team-call">
          {view.status === 'OFFERED' && <span>Nếu đội chưa phản hồi, hãy gọi để xác minh tiến độ.</span>}
          {view.team.contact_phone && view.team.contact_phone !== view.team.leader_phone &&
            <a href={`tel:${view.team.contact_phone}`}>Gọi đội <strong>{view.team.contact_phone}</strong></a>}
          {view.team.leader_phone &&
            <a href={`tel:${view.team.leader_phone}`}>Gọi đội trưởng <strong>{view.team.leader_phone}</strong></a>}
        </div>
      )}
      {closeoutDone && <p className="mission-closeout-status" role="status">✓ Đã kết thúc xử lý · Đã đóng {closedStops} SOS</p>}
      {terminal && !closeoutDone && closedStops > 0 && <p className="mission-closeout-status" role="status">{partialCloseoutMessage(closedStops, sosStops.length, progress.failed, progress.cancelled)}</p>}
      {(loadError || (error && terminal)) && <p className="notice error" role="alert">{loadError || error}</p>}
      {closeoutMessage && !closeoutDone && <p className="notice" role="status">{closeoutMessage}</p>}
      {terminal && supplies.some(supply => supply.status === 'HANDED_OVER' && supply.lines?.some(line => Number(line.shortfall_quantity) > 0)) && <p className="notice warning" role="status">Chuyến giao đã kết thúc nhưng vẫn còn hàng chưa cấp đủ. Xem số lượng còn thiếu trong chi tiết tuyến và bố trí hỗ trợ tiếp.</p>}
      {cancelledSupply?.cancel_reason && !pickupComplete && !readySupply && <p className="notice warning" role="status">{cancelledPickupNotice(cancelledSupply.cancel_reason)}</p>}

      {terminal && view.can_closeout && openClosableStops.length > 0 && <div className="mission-planner__summary-actions">
        <button type="button" className="button primary" disabled={busy} onClick={()=>void closeout()}>{busy ? 'Đang kết thúc…' : 'Kết thúc xử lý nhiệm vụ'}</button>
      </div>}
      {terminal && progress.failed > 0 && !closeoutDone && <p className="muted">SOS không hoàn thành được trả về hàng đợi ngay khi báo thất bại nếu không còn đội khác đang xử lý.</p>}
      {!terminal && !routeReady && (
        <div className={view.route_state === 'FAILED' ? 'notice error' : 'notice'} role="status">
          {view.route_state === 'FAILED' ? (
            <>
              <p>
                {view.route_error === 'ROUTE_ORIGIN_REQUIRED'
                  ? 'Đội cần cập nhật vị trí trước khi tính lại tuyến.'
                  : 'Chưa tính được tuyến mới. Vui lòng thử lại; hệ thống giữ nguyên kết quả các điểm đã xử lý.'}
              </p>
              <button
                className="button secondary"
                disabled={blocked}
                onClick={() => void act('RETRY_ROUTE')}
              >
                Tính lại tuyến
              </button>
            </>
          ) : (
            <>
              <progress aria-label="Đang tính lại tuyến đường" />
              <p>Đang tính lại tuyến từ vị trí đội. Chờ tuyến sẵn sàng trước khi chuyển điểm.</p>
            </>
          )}
        </div>
      )}
      {!terminal && routeReady && view.route_revision > 1 && (
        <p className="notice" role="status">
          Tuyến còn lại đã được cập nhật từ vị trí đội.
        </p>
      )}
      {!terminal && (current || view.can_manage) && <div className="mission-route-toolbar" role="group" aria-label="Thao tác nhiệm vụ">
        {view.can_manage && <>
            {view.status === 'OFFERED' ? (
              <>
                <button
                  className="button primary"
                  disabled={blocked}
                  onClick={() => void act('ACCEPT')}
                >
                  Nhận nhiệm vụ
                </button>
                <button
                  className="button secondary"
                  disabled={blocked}
                  aria-expanded={secondaryAction === 'DECLINE'}
                  onClick={() => setSecondaryAction(secondaryAction === 'DECLINE' ? null : 'DECLINE')}
                >
                  Từ chối nhiệm vụ
                </button>
              </>
            ) : (
              <>
                {current?.status === 'PENDING' && (
                  <button
                    className="button primary"
                    disabled={blocked || !routeReady}
                    onClick={() => void act('START')}
                  >
                    {routeTravelAction('PENDING', current.sequence)}
                  </button>
                )}
                {current?.status === 'EN_ROUTE' && (
                  <button
                    className="button primary"
                    disabled={blocked}
                    onClick={() => void act('ARRIVE')}
                  >
                    {routeTravelAction('EN_ROUTE', current.sequence)}
                  </button>
                )}
                {current?.status === 'ON_SCENE' && current.kind === 'SOS' && (
                  <>
                    <button
                      className="button primary"
                      disabled={blocked || deliveryNoteRequired || Boolean(loadError)}
                      aria-describedby={deliveryNoteRequired ? deliveryNoteHint : undefined}
                      onClick={() => void act('COMPLETE_STOP')}
                    >
                      Hoàn thành điểm {current.sequence}
                    </button>
                  </>
                )}
                {current?.kind === 'WAREHOUSE' && current.status === 'ON_SCENE' && pickupComplete && (
                  <button
                    className="button primary"
                    disabled={blocked}
                    onClick={() => void act('COMPLETE_STOP')}
                  >
                    Đã nhận hàng, đi điểm tiếp theo
                  </button>
                )}
              </>
            )}
        </>}
        {current && <>
            {current.kind === 'SOS' && current.reporter_contact_phone && (
              <a className="button secondary mission-call" href={`tel:${current.reporter_contact_phone}`}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M7 3H4a2 2 0 0 0-2 2c.5 9 8 16.5 17 17a2 2 0 0 0 2-2v-3l-5-2-2 2a15 15 0 0 1-7-7l2-2z" />
                </svg>
                Gọi người báo {current.reporter_contact_phone}
              </a>
            )}
            <a
              className="button secondary mission-directions"
              aria-label="Chỉ đường đến đây bằng Google Maps (mở thẻ mới)"
              target="_blank"
              rel="noopener noreferrer"
              href={`https://www.google.com/maps/dir/?api=1${(view.team_position ?? view.route?.origin) ? `&origin=${(view.team_position ?? view.route!.origin!).latitude},${(view.team_position ?? view.route!.origin!).longitude}` : ''}&destination=${current.location.latitude},${current.location.longitude}&travelmode=driving`}
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 2 22 12 12 22 2 12Z" /><path d="M9 15v-3a1 1 0 0 1 1-1h6m-2.5-2.5L16 11l-2.5 2.5" />
              </svg>
              Chỉ đường
            </a>
        </>}
        {view.can_manage && !atWarehouse && view.status !== 'OFFERED' && <>
          {current?.kind === 'SOS' && ['EN_ROUTE', 'ON_SCENE'].includes(current.status) && <button type="button" className="button secondary mission-obstacle" disabled={blocked}
            onClick={() => setSecondaryAction('FAIL_STOP')}>Báo trở ngại</button>}
          {view.can_cancel && <button type="button" className="button danger mission-stop-action" disabled={busy || uploadBusy}
            onClick={() => setSecondaryAction('CANCEL')}>Dừng nhiệm vụ</button>}
        </>}
      </div>}
      <div className="mission-route-workspace">
      {terminal && sosStops.length > 0 && <MissionProgress stops={view.stops} />}
      {!terminal && (current || view.can_manage) && <div className="mission-route-work">
      {current && (
        <section className="mission-next-stop">
          <div className="mission-next-stop__heading"><div><span className="mission-next-stop__eyebrow">{taskAt(current)} · {labels[current.status]}</span><h4>
            {current.sequence}.{' '}
            {current.kind === 'WAREHOUSE' ? 'Kho lấy hàng' : current.tracking_code}
            {current.priority && ` · ${current.priority}`}
          </h4>{routeDistance}</div>
          </div>
          {current.kind === 'SOS' && typeof current.people_affected === 'number' && (
            <p className="mission-next-stop__people">Số người bị ảnh hưởng: <strong>{current.people_affected}</strong></p>
          )}
          {current.description && <div className="mission-next-stop__description">
            <h5>Tình huống tại điểm này</h5><p>{current.description}</p>
          </div>}
        </section>
      )}
      {view.can_manage && (
        <div className="form-stack">
          {error && <p className="notice error" role="alert">{error}</p>}
          {deliveryNoteRequired && <p className="notice warning" role="status">Chưa thể báo hoàn thành. Hãy ghi chú và bấm “Xác nhận đã giao hàng” ngay bên dưới.</p>}
          {!atWarehouse && current?.status === 'ON_SCENE' && <label className="routed-mission-note" data-static-label>
            <span>{deliveryNoteRequired ? 'Ghi chú bàn giao (bắt buộc để xác nhận giao hàng)' : 'Kết quả tại điểm hoặc lý do'}</span>
            <textarea required={deliveryNoteRequired} aria-describedby={deliveryNoteRequired ? deliveryNoteHint : undefined}
              maxLength={deliveryNoteRequired ? 1000 : 2000} value={note} onChange={(e) => setNote(e.target.value)} />
            {deliveryNoteRequired && <small id={deliveryNoteHint}>Ghi người nhận và số lượng đã giao, tối đa 1.000 ký tự.</small>}
          </label>}
          {view.status !== 'OFFERED' && !atWarehouse && view.route?.supply_plan && supplies.some(s => ['READY', 'HANDED_OVER'].includes(s.status)) && supplyTable}
          {secondaryAction && !atWarehouse && <div className="form-stack command-form">
            <label>Lý do {secondaryAction === 'DECLINE' ? 'từ chối nhiệm vụ' : secondaryAction === 'FAIL_STOP' ? 'không hoàn thành SOS này' : 'dừng nhiệm vụ'} (bắt buộc)
              <textarea required maxLength={2000} value={secondaryNote} onChange={event => setSecondaryNote(event.target.value)} />
            </label>
            <div className="button-row">
              <button type="button" className="button secondary" disabled={busy} onClick={() => setSecondaryAction(null)}>Quay lại</button>
              <button type="button" className="button danger" disabled={blocked || !secondaryNote.trim()} onClick={() => void act(secondaryAction, secondaryNote)}>
                {secondaryAction === 'DECLINE' ? 'Xác nhận từ chối' : secondaryAction === 'FAIL_STOP' ? 'Xác nhận báo cáo trở ngại' : 'Xác nhận dừng nhiệm vụ'}
              </button>
            </div>
          </div>}
          {view.on_behalf && (
            <div className="mission-reporter-fields" data-static-label>
              <label>
                <span>Người báo tiến độ</span>
                <input
                  value={reporter}
                  maxLength={200}
                  onChange={(e) => { setReporter(e.target.value); saveTeamReporter(missionId, { name: e.target.value, basis }); }}
                />
                {view.team?.leader_name && <small>Đội trưởng {view.team.leader_name}</small>}
              </label>
              <label>
                <span>Hình thức liên lạc</span>
                <Dropdown aria-label="Hình thức liên lạc" value={basis} onChange={(e) => { setBasis(e.target.value); saveTeamReporter(missionId, { name: reporter, basis: e.target.value }); }}>
                  <option value="PHONE">Điện thoại</option>
                  <option value="RADIO">Bộ đàm</option>
                  <option value="IN_PERSON">Trực tiếp</option>
                  <option value="OTHER">Khác</option>
                </Dropdown>
              </label>
            </div>
          )}
          {current?.kind === 'SOS' && current.status === 'ON_SCENE' && (
            <AutoEvidenceUpload
              key={current.id}
              service="response"
              path={`/missions/${missionId}/evidence?stop_id=${current.id}`}
              title="Minh chứng"
              items={current.evidence || []}
              disabled={busy}
              onBusyChange={setUploadBusy}
            />
          )}
          {atWarehouse && (
            <section className="warehouse-pickup" aria-label="Lấy hàng tại kho">
              <h4>Lấy hàng tại kho</h4>
              <ol className="warehouse-pickup__steps">
                {['Gửi yêu cầu hàng', 'Đưa mã cho nhân viên kho', 'Nhận hàng và đi tiếp'].map((step, index) => (
                  <li key={step} data-state={index < pickupStep ? 'done' : index === pickupStep ? 'current' : 'todo'} aria-current={index === pickupStep ? 'step' : undefined}>{step}</li>
                ))}
              </ol>
              {view.route?.supply_plan && <RouteSupplyRequest missionId={missionId} warehouseId={view.route.supply_plan.warehouse.id}
                  names={Object.fromEntries(view.stops.filter(s=>s.request_id).map(s=>[s.request_id!,s.tracking_code || 'SOS']))}
                  targets={supplies.some(s=>['READY','HANDED_OVER'].includes(s.status)) ? [] : view.route.supply_plan.targets.filter(target=>canRequestRouteSupply(view.status,view.route_state,current?.kind,view.stops.find(s=>s.request_id===target.request_id)?.status))}
                  onSent={()=>{setRevision(n=>n+1);onChange();}} />}
              {readySupply && <>
                <p className="warehouse-pickup__code" role="status"><span>Mã lấy hàng · dùng chung cho cả nhiệm vụ</span><strong>{readySupply.pickup_code}</strong></p>
                <p className="muted">Kho đã giữ hàng. Chờ nhân viên kho giao và xác nhận mã; màn hình tự cập nhật.</p>
                {canSettleSupply && (cancellingSupplyId === readySupply.id ? (
                  <section className="warehouse-pickup__cancel" aria-label="Xác nhận hủy phiếu lấy hàng">
                    <p>Kho sẽ giải phóng hàng đang giữ cho phiếu này.</p>
                    <label data-static-label><span>Lý do hủy phiếu</span>
                      <textarea value={cancelReason} onChange={event => setCancelReason(event.target.value)} maxLength={1000} disabled={busy} autoFocus />
                    </label>
                    <div className="button-row">
                      <button type="button" className="button secondary" disabled={busy} onClick={() => { setCancellingSupplyId(''); setCancelError(''); }}>Giữ phiếu</button>
                      <button type="button" className="button danger" disabled={busy || !cancelReason.trim()} onClick={() => void cancelSupply(readySupply)}>{busy ? 'Đang hủy…' : 'Xác nhận hủy phiếu'}</button>
                    </div>
                  </section>
                ) : <button type="button" className="button secondary" disabled={busy} onClick={() => { setCancellingSupplyId(readySupply.id); setCancelReason(''); setCancelError(''); }}>Hủy phiếu lấy hàng</button>)}
              </>}
              {cancelError && <p className="notice error" role="alert">{cancelError}</p>}
              {view.route?.supply_plan && supplies.some(s => ['READY', 'HANDED_OVER'].includes(s.status)) && supplyTable}
              {pickupComplete && current.status !== 'ON_SCENE' && <p className="muted" role="status">Đã nhận hàng. Bấm “{routeTravelAction(current.status, current.sequence)}” để đi tiếp.</p>}
              {(!pickupComplete || view.can_cancel) && (
                <section className="warehouse-pickup__problem">
                  <h3 className="section-heading">Gặp trở ngại tại kho?</h3>
                  <label>
                    Lý do
                    <textarea maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
                  </label>
                  {readySupply && <p className="muted">Hủy phiếu lấy hàng trước khi bỏ qua điểm kho.</p>}
                  {!readySupply && !pickupComplete && current.status === 'PENDING' && <p className="muted">Chỉ bỏ qua được khi đội đã xuất phát đến kho.</p>}
                  <div className="routed-mission-actions">
                    {!pickupComplete && !readySupply && ['EN_ROUTE', 'ON_SCENE'].includes(current.status) && (
                      <button type="button" className="button secondary" disabled={blocked || !note.trim()} onClick={() => void act('FAIL_STOP')}>Báo không lấy được hàng tại kho</button>
                    )}
                    {view.can_cancel && <button type="button" className="button danger" disabled={busy || uploadBusy || !note.trim()} onClick={() => void act('CANCEL')}>Dừng nhiệm vụ</button>}
                  </div>
                </section>
              )}
            </section>
          )}
        </div>
      )}
      {sosStops.length > 1 && <MissionProgress stops={view.stops} />}
      </div>}
      {mapRoute && (routeReady || terminal) && (
        <section className="mission-route-map mission-map-details">
          <h4>Bản đồ tuyến nhiệm vụ</h4>
          <div className="mission-route-meta">
            {(terminal || !current) && routeDistance}
            <MissionRouteLegend stops={mapRoute.stops} />
          </div>
          <MissionRouteMap route={mapRoute} teamPosition={terminal ? null : view.team_position} />
          {!terminal && <small className="muted">{view.team_position
            ? `Vị trí đội ghi nhận gần nhất lúc ${timeLabel(view.team_position.captured_at)}.`
            : 'Đội chưa gửi vị trí.'}</small>}
        </section>
      )}
      </div>
      {supplyHistory.length > 0 && (
        <section className="mission-supply-history">
          <h4>Hàng cứu trợ của nhiệm vụ</h4>
          <DetailRecordTable
            recordKey={missionId + '-completed-supplies'}
            compact={canReturnAny ? [0, 3, -1] : [0, 2]} columns={['SOS', 'Kho', 'Hàng đã nhận', 'Xác nhận', ...(canReturnAny ? ['Thao tác'] : [])]}
            noun="điểm SOS"
            empty="Không có yêu cầu hàng."
            rows={supplyHistory.map(({ supply, stop, lines: targetLines }) => {
              const delivered = targetLines.some(line => Boolean(line.delivered_at));
              const returned = supply.returns?.find(entry => entry.request_id === stop.request_id);
              return {
                id: `${supply.id}:${stop.id}`,
                cells: [
                  stop.tracking_code || 'SOS',
                  supply.warehouse?.name || 'Kho',
                  <SupplyLines lines={targetLines} />,
                  delivered ? 'Đã giao tại SOS' : returned?.status === 'CONFIRMED' ? 'Kho đã nhận lại'
                    : returned?.status === 'REQUESTED' ? 'Chờ kho nhận lại' : 'Chưa xác nhận',
                  ...(canReturnAny ? [canReturn(supply, stop, targetLines)
                    ? <button type="button" className="button secondary small" disabled={busy} onClick={() => void requestReturn(supply, stop)}>Yêu cầu trả hàng</button>
                    : '—'] : []),
                ],
              };
            })}
          />
        </section>
      )}
      <section className="mission-itinerary"><h4>Các điểm trong tuyến</h4><DetailRecordTable
        recordKey={missionId}
        compact={[1, 3, 4, -1]} columns={['Điểm', 'SOS / Kho', 'Ưu tiên', 'Tiến độ đội', 'Hồ sơ SOS', 'Kết quả']}
        noun="điểm"
        empty="Chưa có điểm nhiệm vụ."
        rows={view.stops.map((s) => ({
          id: s.id,
          cells: [
            s.sequence,
            s.kind === 'WAREHOUSE' ? 'Kho lấy hàng' : <div className="mission-stop-contact"><strong>{s.tracking_code || 'SOS'}</strong><span>{taskAt(s)}</span>
              {routeReady && !terminal && s.status === 'PENDING' &&
                <RescueTimingNote stop={view.route.stops.find(p => p.id === s.request_id)} />}
            </div>,
            s.priority || '—',
            <span className="stop-state" data-status={s.status}>{labels[s.status]}</span>,
            s.kind === 'SOS' ? <div className="mission-stop-contact">
              {s.request_status && <StatusBadge status={s.request_status} context="sos" />}
              {typeof s.people_affected === 'number' && <span>{s.people_affected} người cần hỗ trợ</span>}
              {s.reporter_contact_phone && <a href={`tel:${s.reporter_contact_phone}`}>Gọi người báo</a>}
            </div> : '—',
            s.outcome_note || '—',
          ],
        }))}
      /></section>

    </section>
  );
}
