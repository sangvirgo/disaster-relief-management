import { canRequestRouteSupply, routeProgress } from './routedMissionState';
import { AutoEvidenceUpload } from '../../components/AutoEvidenceUpload';
import type { EvidenceMedia } from '../../components/EvidenceGallery';
import { useEffect, useRef, useState } from 'react';
import { api, newCommandKey } from '../../api/client';
import { MissionRouteMap } from '../../maps/MissionRouteMap';
import { DetailRecordTable } from '../../components/ui/DetailRecordTable';
import { Dropdown } from '../../components/ui/Dropdown';
import { MissionProgress } from './MissionProgress';
import { RouteSupplyRequest } from './RouteSupplyRequest';
import { StatusBadge } from '../../components/StatusBadge';
import './mission-planner.css';

type Stop = {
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
  people_affected?: number;
  location: { latitude: number; longitude: number };
};
type View = {
  initial_route?: View['route'];
  route_state: string;
  route_error?: string;
  route_revision: number;
  mission_id: string;
  status: string;
  version: number;
  can_cancel: boolean;
  can_closeout: boolean;
  can_manage: boolean;
  on_behalf: boolean;
  stops: Stop[];
  route: {
    origin?: { latitude: number; longitude: number };
    geometry: GeoJSON.LineString;
    stops: { latitude: number; longitude: number; sequence: number; kind: string }[];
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
  version: number;
  warehouse?: { name: string };
  lines?: { item_name: string; unit_name: string; reserved_quantity: string; shortfall_quantity: string }[];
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

export function RoutedMissionPanel({
  missionId,
  onChange,
  compact = false,
}: {
  missionId: string;
  onChange: () => void;
  compact?: boolean;
}) {
  const [view, setView] = useState<View | null>(null);
  const [supplies, setSupplies] = useState<Supply[]>([]);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [note, setNote] = useState('');
  const [reporter, setReporter] = useState('');
  const [basis, setBasis] = useState('PHONE');
  const [closeoutMessage, setCloseoutMessage] = useState('');
  const [mapMode, setMapMode] = useState<'all' | 'current'>('all');
  const keys = useRef(new Map<string, string>());
  const commandKey = (signature: string) => {
    if (!keys.current.has(signature)) keys.current.set(signature, newCommandKey());
    return keys.current.get(signature)!;
  };
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const next = await api<View>('response', `/missions/${missionId}/route`);
        if (live) { setView(next); setLoadError(''); }
        if (!compact && next.route?.supply_plan) {
          const result = await api<{ items: Supply[] }>(
            'logistics',
            `/supply-requests?mission_id=${missionId}`
          );
          if (live) setSupplies(result.items);
        }
      } catch (cause) {
        if (live) setLoadError(cause instanceof Error ? cause.message : 'Chưa tải được nhiệm vụ.');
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
  }, [missionId, revision, compact]);
  const current = view?.stops.find((s) => !['COMPLETED', 'FAILED', 'CANCELLED'].includes(s.status));
  async function act(action: string) {
    if (!view || busy) return;
    setBusy(true);
    setError('');
    const body = {
      action,
      expected_version: view.version,
      ...(current ? { stop_id: current.id } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(view.on_behalf ? { recorded_basis: basis, reported_by: reporter.trim() } : {}),
    };
    try {
      await api('response', `/missions/${missionId}/route-actions`, {
        method: 'POST',
        body,
        idempotencyKey: commandKey(JSON.stringify(body)),
      });
      setNote('');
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
    if (!view || busy) return;
    setBusy(true);
    setError('');
    const path = existing ? `/supply-requests/${existing.id}/deliver` : '/supply-requests';
    const body = existing
      ? { expected_version: existing.version, reason: note.trim() }
      : {
          mission_id: missionId,
          request_id: target.request_id,
          warehouse_id: view.route.supply_plan!.warehouse.id,
          lines: target.lines,
        };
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
  function openRoute() {
    const url=new URL(location.href);url.searchParams.set('mission_route',missionId);
    history.replaceState(null,'',url);window.dispatchEvent(new PopStateEvent('popstate'));
  }
  if (!view) return <p role="status">{loadError || 'Đang tải tuyến nhiệm vụ…'}</p>;
  const terminal = ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'DECLINED', 'CANCELLED'].includes(
    view.status
  );
  const progress = routeProgress(view.stops);
  const routeReady = view.route_state === 'READY';
  const blocked = busy || uploadBusy || (view.on_behalf && !reporter.trim());
  const completedStops = view.stops.filter(s=>s.kind==='SOS' && s.status==='COMPLETED');
  const closedStops = completedStops.filter(s=>s.request_status==='CLOSED' && s.request_work_cycle===s.work_cycle).length;
  const overviewRoute = view.initial_route || view.route;
  const displayedRoute = mapMode === 'all' ? overviewRoute : view.route;
  const mapRoute = displayedRoute && {...displayedRoute, stops: (mapMode === 'all' ? view.stops : view.stops.filter(s=>view.route.stops.some(p=>p.sequence===s.sequence))).map(s=>({...s.location,sequence:s.sequence,kind:s.kind,status:s.status,current:!terminal && s.id===current?.id}))};
  const closeoutDone = terminal && completedStops.length > 0 && closedStops === completedStops.length;
  return (
    <section className="mission-planner" aria-label="Tuyến và tiến độ từng SOS">
      <header className="mission-planner__head">
        <div>
          <span className="mission-planner__kind">{view.stops.filter(s=>s.kind==='SOS').length > 1 ? `Nhiệm vụ gộp ${view.stops.filter(s=>s.kind==='SOS').length} SOS` : 'Nhiệm vụ một SOS'}</span>
          <h3>Tuyến nhiệm vụ</h3>
        </div>
        <span className={`mission-planner__state mission-planner__state--${view.status.toLowerCase()}`}>{labels[view.status]}</span>
      </header>
      {closeoutDone && <p className="mission-closeout-status" role="status">✓ Đã kết thúc xử lý · Đã đóng {closedStops} SOS</p>}
      <MissionProgress stops={view.stops} />
      {(error || loadError) && <p className="notice error" role="alert">{error || loadError}</p>}
      {closeoutMessage && !closeoutDone && <p className="notice" role="status">{closeoutMessage}</p>}

      {(compact || (terminal && view.can_closeout && completedStops.length > 0 && !closeoutDone)) && <div className="mission-planner__summary-actions">
        {compact && <button type="button" className="button secondary" onClick={openRoute}>{terminal ? 'Xem tuyến và kết quả từng điểm' : 'Xem tuyến và cập nhật từng điểm'}</button>}
        {terminal && view.can_closeout && completedStops.length > 0 && !closeoutDone && <button type="button" className="button primary" disabled={busy} onClick={()=>void closeout()}>{busy ? 'Đang kết thúc…' : 'Kết thúc xử lý nhiệm vụ'}</button>}
      </div>}
      {terminal && progress.failed > 0 && !closeoutDone && <p className="muted">SOS không hoàn thành được trả về hàng đợi ngay khi báo thất bại nếu không còn đội khác đang xử lý.</p>}
      {!compact && <>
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
      {mapRoute && (routeReady || terminal) && (
        <>
          {view.route_revision > 1 && <div className="mission-map-switch" role="group" aria-label="Phạm vi tuyến hiển thị"><button type="button" aria-pressed={mapMode==='all'} onClick={()=>setMapMode('all')}>Toàn bộ nhiệm vụ</button><button type="button" aria-pressed={mapMode==='current'} onClick={()=>setMapMode('current')}>Tuyến cập nhật</button></div>}
          <MissionRouteMap route={mapRoute} />
          <div className="mission-map-legend"><span>● Hoàn thành</span><span>● Không hoàn thành</span><span>● Chưa xử lý</span><span>● Kho</span></div>
          <p>
            {mapMode==='all' && view.route_revision>1 ? 'Tuyến được giao ban đầu · ' : ''}
            {(displayedRoute.distance_m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}{' '}
            km · khoảng {Math.ceil(displayedRoute.duration_s / 60)} phút di chuyển
          </p>
        </>
      )}
      {current && !terminal && (
        <section className="mission-next-stop">
          <div className="mission-next-stop__heading"><div><span className="mission-next-stop__eyebrow">Điểm tiếp theo · {labels[current.status]}</span><h4>
            {current.sequence}.{' '}
            {current.kind === 'WAREHOUSE' ? 'Kho lấy hàng' : current.tracking_code}
          </h4></div>
          <a
            className="button primary"
            target="_blank"
            rel="noopener noreferrer"
            href={`https://www.google.com/maps/dir/?api=1${view.route?.origin ? `&origin=${view.route.origin.latitude},${view.route.origin.longitude}` : ''}&destination=${current.location.latitude},${current.location.longitude}&travelmode=driving`}
          >
            Chỉ đường đến đây ↗
          </a>
          </div>
          {current.description && <p>{current.description}</p>}
          <p className="muted">
            Mở Google Maps đến đúng điểm này bằng ô tô. Thứ tự ghé theo tuyến nhiệm vụ.
          </p>
        </section>
      )}
      {view.can_manage && !terminal && (
        <div className="form-stack">
          {view.on_behalf && (
            <>
              <label>
                Người của đội báo tiến độ
                <input
                  value={reporter}
                  maxLength={200}
                  onChange={(e) => setReporter(e.target.value)}
                />
              </label>
              <label>
                Hình thức liên lạc
                <Dropdown value={basis} onChange={(e) => setBasis(e.target.value)}>
                  <option value="PHONE">Điện thoại</option>
                  <option value="RADIO">Bộ đàm</option>
                  <option value="IN_PERSON">Trực tiếp</option>
                  <option value="OTHER">Khác</option>
                </Dropdown>
              </label>
            </>
          )}
          {current?.kind === 'SOS' && (
            <AutoEvidenceUpload
              key={current.id}
              service="response"
              path={`/missions/${missionId}/evidence?stop_id=${current.id}`}
              title="Minh chứng tại SOS này"
              items={current.evidence || []}
              disabled={busy}
              onBusyChange={setUploadBusy}
            />
          )}
          <label>
            Kết quả tại điểm / lý do
            <textarea maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="action-grid">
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
                  disabled={blocked || !note.trim()}
                  onClick={() => void act('DECLINE')}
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
                    Đi đến điểm {current.sequence}
                  </button>
                )}
                {current?.status === 'EN_ROUTE' && (
                  <button
                    className="button primary"
                    disabled={blocked}
                    onClick={() => void act('ARRIVE')}
                  >
                    Đã đến điểm {current.sequence}
                  </button>
                )}
                {current?.kind === 'SOS' && ['EN_ROUTE', 'ON_SCENE'].includes(current.status) && (
                  <button
                    className="button secondary"
                    disabled={blocked || !note.trim()}
                    onClick={() => void act('FAIL_STOP')}
                  >
                    Báo cáo gặp trở ngại / Không hoàn thành SOS này
                  </button>
                )}
                {current?.status === 'ON_SCENE' && (
                  <>
                    <button
                      className="button primary"
                      disabled={blocked || !note.trim()}
                      onClick={() => void act('COMPLETE_STOP')}
                    >
                      {current.kind === 'WAREHOUSE'
                        ? 'Đã nhận hàng tại kho, chuyển điểm'
                        : 'Hoàn thành SOS này'}
                    </button>
                  </>
                )}
              </>
            )}
            {view.can_cancel && (
              <button
                className="button danger"
                disabled={blocked || !note.trim()}
                onClick={() => void act('CANCEL')}
              >
                Dừng nhiệm vụ
              </button>
            )}
          </div>
          {view.route?.supply_plan && (
            <section>
              <h4>Hàng cứu trợ của tuyến nhiệm vụ</h4>
              {view.can_manage && <RouteSupplyRequest missionId={missionId} warehouseId={view.route.supply_plan.warehouse.id}
                names={Object.fromEntries(view.stops.filter(s=>s.request_id).map(s=>[s.request_id!,s.tracking_code || 'SOS']))}
                targets={view.route.supply_plan.targets.filter(target=>!supplies.some(s=>s.request_id===target.request_id && ['READY','HANDED_OVER'].includes(s.status)) && canRequestRouteSupply(view.status,view.route_state,current?.kind,view.stops.find(s=>s.request_id===target.request_id)?.status))}
                onSent={()=>{setRevision(n=>n+1);onChange();}} />}
              <DetailRecordTable
                recordKey={missionId + '-supplies'}
                columns={['SOS', 'Tình trạng', 'Hàng nhận / còn thiếu', 'Mã lấy hàng', 'Thao tác']}
                noun="phiếu"
                empty="Không có phiếu hàng."
                rows={view.route.supply_plan.targets.map((target) => {
                  const receipt = supplies.find(
                    (s) =>
                      s.request_id === target.request_id &&
                      ['READY', 'HANDED_OVER'].includes(s.status)
                  );
                  const stop = view.stops.find((s) => s.request_id === target.request_id);
                  return {
                    id: target.request_id,
                    cells: [
                      stop?.tracking_code || 'SOS',
                      receipt?.delivered_at
                        ? 'Đã giao tại SOS'
                        : receipt
                          ? labels[receipt.status]
                          : 'Chưa yêu cầu lấy hàng',
                      receipt?.lines?.map(line => <div key={line.item_name}>
                        {line.item_name}: {Number(line.reserved_quantity).toLocaleString('vi-VN')} {line.unit_name}
                        {Number(line.shortfall_quantity) > 0 && <small className="route-supply-shortfall">Còn thiếu {Number(line.shortfall_quantity).toLocaleString('vi-VN')} {line.unit_name}</small>}
                      </div>) || '—',
                      receipt?.pickup_code || '—',
                      receipt?.status === 'HANDED_OVER' && !receipt.delivered_at ? (
                        <button
                          className="button secondary small"
                          disabled={
                            busy ||
                            current?.id !== stop?.id ||
                            current?.status !== 'ON_SCENE' ||
                            !note.trim()
                          }
                          onClick={() => void supplyAction(target, receipt)}
                        >
                          Xác nhận giao tại SOS
                        </button>
                      ) : (
                        '—'
                      ),
                    ],
                  };
                })}
              />
            </section>
          )}
        </div>
      )}
      <div className="mission-itinerary"><DetailRecordTable
        recordKey={missionId}
        columns={['Điểm', 'SOS / Kho', 'Ưu tiên', 'Tiến độ đội', 'Hồ sơ SOS', 'Kết quả']}
        noun="điểm"
        empty="Chưa có điểm nhiệm vụ."
        rows={view.stops.map((s) => ({
          id: s.id,
          cells: [
            s.sequence,
            s.kind === 'WAREHOUSE' ? 'Kho lấy hàng' : s.tracking_code || 'SOS',
            s.priority || '—',
            labels[s.status],
            s.kind === 'SOS' && s.request_status ? <StatusBadge status={s.request_status} context="sos" /> : '—',
            s.outcome_note || '—',
          ],
        }))}
      /></div>

      </>}
    </section>
  );
}
