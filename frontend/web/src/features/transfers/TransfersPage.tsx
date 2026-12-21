import { useEffect, useState, useRef } from 'react';
import type { Me } from '../../auth/session';
import { api, ApiError, newCommandKey } from '../../api/client';
import { sendRetryableCommand } from '../../api/retryableCommand';
import { fetchAll } from '../../api/fetchAll';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { ListNav } from '../../components/ui/Pager';
import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { DetailSurface } from '../../components/DetailSurface';
import { Dropdown } from '../../components/ui/Dropdown';
import { AllocationEditor } from './AllocationEditor';
import { planAllocations, type Edits } from './allocation';
import { itemUnitName } from '../../i18n/units';
import { timeLabel } from '../../i18n/labels';
import {
  amount,
  announceTransferUpdate,
  eventLabel,
  quantityDraft,
  requestQuantityError,
  format,
  initialCount,
  states,
  TRANSFER_UPDATED_STORAGE_KEY,
  verbs,
  type Transfer,
  type Source,
  type Team,
} from './model';
import { ListFilters } from '../../components/ui/ListFilters';
import { SlipField, SlipScanner } from './SlipField';
import { HandoverReveal } from './HandoverReveal';
import { isHandoverCode } from './model';
import './transfers.css';

type Page = { items: Transfer[]; cursor?: string; more: boolean };
type Save = (action: string, payload: Record<string, unknown>) => void;
type Catalog = {
  id: string;
  name: string;
  status?: string;
  unit?: { display_name: string; scale: number };
};
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : 'Không thể tải dữ liệu. Vui lòng thử lại.';

export default function TransfersPage({ user }: { user: Me }) {
  const staff = user.grants.some((g) => String(g.role_code) === 'WAREHOUSE_STAFF');
  const [prefill] = useState(() => new URLSearchParams(location.search));
  useEffect(() => {
    if (!prefill.has('request_item')) return;
    const url = new URL(location.href);
    for (const param of ['request_item', 'request_qty', 'request_warehouse'])
      url.searchParams.delete(param);
    history.replaceState(history.state, '', url);
  }, [prefill]);
  const [create, setCreate] = useState(staff && !!prefill.get('request_item'));
  const [cursor, go, back, index] = useCursorNav<string>('');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState(() => {
    const value = prefill.get('q')?.trim().toUpperCase() ?? '';
    return /^DC-\d+$/.test(value) ? value : '';
  });
  const [revision, reload] = useState(0);
  const [data, setData] = useState<Page>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<Transfer>();

  const [problem, setProblem] = useState('');
  const sending = useRef(false);
  const lastQueryKey = useRef('');
  const refresh = () => reload((x) => x + 1);
  function markSeen(slip: Transfer) {
    if (!slip.unread) return;
    void api('logistics', '/transfers/' + slip.id + '/seen', {
      method: 'POST',
      body: { expected_version: slip.version },
    })
      .then(() => {
        setData(
          (page) =>
            page && {
              ...page,
              items: page.items.map((row) =>
                row.id === slip.id && row.version === slip.version ? { ...row, unread: false } : row
              ),
            }
        );
        announceTransferUpdate();
      })
      .catch(() => {
        setNotice('Chưa lưu được trạng thái đã xem. Bạn vẫn có thể xử lý phiếu.');
      });
  }
  useEffect(() => {
    let live = true;
    const params = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
    if (cursor) params.set('cursor', cursor);
    if (query) params.set('q', query);
    if (status) params.set('status', status);
    const queryKey = user.id + '?' + params.toString();
    if (lastQueryKey.current !== queryKey) {
      lastQueryKey.current = queryKey;
      setData(undefined);
    }
    setError('');
    let refreshing = false;
    const load = () => {
      if (!live || refreshing) return;
      refreshing = true;
      void api<Page>('logistics', '/transfers?' + params)
        .then((p) => {
          if (!live) return;
          setData(p);
          setError('');
          if (!sending.current) {
            setSelected((current) => {
              if (!current) return current;
              const updated = p.items.find((row) => row.id === current.id);
              if (!updated) return current;
              const changed =
                updated.version !== current.version ||
                (updated.events?.length ?? 0) !== (current.events?.length ?? 0) ||
                updated.unread !== current.unread;
              return changed ? updated : current;
            });
          }
        })
        .catch((e) => {
          if (live)
            setError(
              e instanceof ApiError &&
                e.status === 403 &&
                user.grants.some((g) => g.role_code === 'VOLUNTEER')
                ? 'Chỉ đội trưởng được giao vận chuyển mới có thể xem và xác nhận phiếu của đội.'
                : errorText(e)
            );
        })
        .finally(() => {
          refreshing = false;
        });
    };
    load();
    const tick = () => {
      if (document.visibilityState === 'visible') load();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === TRANSFER_UPDATED_STORAGE_KEY && document.visibilityState === 'visible') load();
    };
    const timer = window.setInterval(tick, 5000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    window.addEventListener('transfer-updated', tick);
    window.addEventListener('storage', onStorage);
    return () => {
      live = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
      window.removeEventListener('transfer-updated', tick);
      window.removeEventListener('storage', onStorage);
    };
  }, [cursor, status, query, revision, user]);

  useEffect(() => {
    if (!selected) return;
    let live = true;
    const id = selected.id;
    const refreshDetail = () => {
      if (!live || document.visibilityState !== 'visible' || sending.current) return;
      void api<Transfer>('logistics', '/transfers/' + id)
        .then((fresh) => {
          if (!live || sending.current) return;
          setSelected((current) => {
            if (!current || current.id !== id) return current;
            const changed =
              fresh.version !== current.version ||
              (fresh.events?.length ?? 0) !== (current.events?.length ?? 0);
            return changed ? fresh : current;
          });
        })
        .catch(() => undefined);
    };
    const timer = window.setInterval(refreshDetail, 5000);
    window.addEventListener('focus', refreshDetail);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshDetail);
    };
  }, [selected?.id]);
  function close() {
    if (sending.current) return;
    setSelected(undefined);
    setCreate(false);
    setProblem('');
  }
  async function save(action: string, payload: Record<string, unknown>) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem('');
    const path = selected ? '/transfers/' + selected.id + '/' + action : '/transfers';
    try {
      const body = selected ? { expected_version: selected.version, ...payload } : payload;
      // Keep credentials and external handover references out of the shared retry store.
      const t =
        'handover_code' in payload || 'reference' in payload
          ? await api<Transfer>('logistics', path, {
              method: 'POST',
              body,
              idempotencyKey: newCommandKey(),
            })
          : await sendRetryableCommand<Transfer>(user.id + path, 'logistics', path, body);
      announceTransferUpdate();
      setNotice(
        action === 'source' && (t.split_count ?? 0) > 1
          ? 'Đã phân bổ cho ' + t.split_count + ' kho · Nhóm ' + (t.group_code || t.code)
          : t.code +
              ' · ' +
              (action === 'pickup' && t.status === 'ACCEPTED'
                ? 'Đã báo chênh lệch. Cần kiểm đếm lại.'
                : states[t.status])
      );
      setSelected(undefined);
      setCreate(false);

      setStatus('');
      setQuery('');
      go('');
      refresh();
    } catch (e) {
      if (action === 'source' && e instanceof ApiError && e.code === 'INSUFFICIENT_STOCK') {
        setSelected(undefined);
        setNotice('Tồn kho đã thay đổi. Mở lại phiếu để xem phân bổ mới.');
      } else if (e instanceof ApiError && (e.code === 'VERSION_CONFLICT' || e.status === 404)) {
        setSelected(undefined);

        setNotice(
          e.status === 404
            ? 'Phiếu không còn trong danh sách của bạn. Hãy kiểm tra lại phân công.'
            : 'Phiếu đã thay đổi ở nơi khác. Hãy mở lại phiếu để xem thông tin mới.'
        );
        announceTransferUpdate();
      } else {
        if (
          (action === 'pickup' || action === 'receive') &&
          e instanceof ApiError &&
          e.code === 'RATE_LIMITED'
        ) {
          setProblem('Đã nhập sai quá nhiều lần. Hãy chờ 5 phút rồi thử lại.');
        } else if (e instanceof ApiError && e.code === 'SUPPLY_CODE_MISMATCH') {
          setProblem('Mã hoặc chứng từ không khớp. Hãy kiểm tra với bên giao trước khi thử lại.');
        } else setProblem(errorText(e));
      }
      refresh();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="card transfer-page">
      <ListFilters
        search={query}
        searchLabel="Mã phiếu điều chuyển"
        searchPlaceholder="Mã phiếu, ví dụ DC-000123"
        maxLength={30}
        onSearch={(value) => {
          const term = value.trim().toUpperCase();
          if (term && !/^DC-\d+$/.test(term)) {
            setError('Nhập mã phiếu dạng DC-000123.');
            return;
          }
          setError('');
          go('');
          setQuery(term);
        }}
        status={status}
        statuses={Object.entries(states)}
        onStatus={(value) => { go(''); setStatus(value); }}
        actions={<>
          <SlipScanner onChange={(value) => { go(''); setQuery(value); }} />
          <button type="button" className="button secondary" onClick={refresh}>Làm mới</button>
          {staff && (
            <button
              type="button"
              className="button"
              onClick={() => {
                prefill.delete('request_item');
                setCreate(true);
                setNotice('');
              }}
            >
              Yêu cầu bổ sung
            </button>
          )}
        </>}
      />
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : !data ? (
        <p role="status">Đang tải phiếu…</p>
      ) : data.items.length === 0 ? (
        <p>{status || query ? 'Không có phiếu phù hợp.' : 'Chưa có phiếu điều chuyển.'}</p>
      ) : (
        <ResponsiveTable compact={[0, 3, 5]} className="operations-record-table">
          <thead>
            <tr>
              <th>Mã phiếu</th>
              <th>Tuyến kho</th>
              <th>Vận chuyển</th>
              <th>Trạng thái</th>
              <th>Cập nhật</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((t) => (
              <tr key={t.id}>
                <th scope="row">
                  {t.code}
                  {t.group_code && (t.split_count ?? 0) > 1 && (
                    <small className="tr-group">Nhóm {t.group_code}</small>
                  )}
                  {t.unread && <span className="tr-unread">Chưa xem</span>}
                </th>
                <td>
                  {t.source_name ? t.source_name + ' → ' : ''}
                  {t.destination_name}
                  {t.lines.length === 1 && (
                    <small className="tr-quantity">
                      {t.lines[0].item_name} · {format(t.lines[0].quantity)}{' '}
                      {itemUnitName(
                        t.lines[0].item_id,
                        t.lines[0].unit_name || t.lines[0].unit_code
                      )}
                    </small>
                  )}
                </td>
                <td>
                  {t.team?.name || t.carrier_name || '—'}
                  {t.team?.vehicle_plate && <div>{t.team.vehicle_plate}</div>}
                </td>
                <td>{states[t.status]}</td>
                <td>{timeLabel(t.updated_at)}</td>
                <td>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      setNotice('');
                      setSelected(t);
                      markSeen(t);
                    }}
                  >
                    {verbs[t.actions.find((a) => a !== 'cancel') || ''] || 'Chi tiết'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </ResponsiveTable>
      )}
      <ListNav
        page={index}
        hasNext={!!data?.more}
        loading={!data && !error}
        onPrev={back}
        onNext={() => data?.cursor && go(data.cursor)}
        count={data?.items.length || 0}
        noun="phiếu"
      />
      {(create || selected) && (
        <DetailSurface
          modal
          open
          scrollBody
          className="campaign-management-dialog tr-dialog"
          heading={selected ? 'Phiếu ' + selected.code : 'Yêu cầu bổ sung hàng'}
          label="Điều chuyển kho"
          onClose={close}
        >
          <fieldset
            className="tr-form"
            data-static-label
            disabled={busy}
            onChange={() => setProblem('')}
          >
            {selected ? (
              <Detail
                slip={selected}
                save={save}
                busy={busy}
                key={selected.id + selected.version}
              />
            ) : (
              <RequestForm prefill={prefill} save={save} user={user} />
            )}
          </fieldset>
          {busy && <p role="status">Đang lưu…</p>}
          {problem && (
            <p role="alert" className="error">
              {problem}
            </p>
          )}
        </DetailSurface>
      )}
    </section>
  );
}

function RequestForm({ prefill, user, save }: { prefill: URLSearchParams; user: Me; save: Save }) {
  const [items, setItems] = useState<Catalog[]>([]);
  const [wh, setWh] = useState<Catalog>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [submittedUntil, setSubmittedUntil] = useState(0);
  const nextKey = useRef(1);
  const [lines, setLines] = useState([{ key: 0, item_id: '', quantity: '', touched: false }]);
  useEffect(() => {
    let live = true;
    Promise.all([
      fetchAll<Catalog>('logistics', '/warehouses'),
      fetchAll<Catalog>('logistics', '/items'),
    ])
      .then(([warehouses, list]) => {
        if (!live) return;
        const grant = user.grants.find((g) => String(g.role_code) === 'WAREHOUSE_STAFF') as
          { warehouse_id?: string } | undefined;
        const warehouse =
          warehouses.find((w) => w.id === grant?.warehouse_id) ??
          (warehouses.length === 1 ? warehouses[0] : undefined);
        if (!warehouse) throw new Error('Không xác định được kho phụ trách.');
        setWh(warehouse);
        setItems(list.filter((i) => i.status !== 'INACTIVE'));
        const id = prefill.get('request_item');
        if (
          id &&
          prefill.get('request_warehouse') === warehouse.id &&
          list.some((i) => i.id === id)
        ) {
          setLines([
            { key: 0, item_id: id, touched: false, quantity: String(Math.min(9999, Number(prefill.get('request_qty'))) || '') },
          ]);
        }
      })
      .catch((e) => {
        if (live) setError(errorText(e));
      });
    return () => {
      live = false;
    };
  }, [user, prefill]);
  if (!wh) return <p role={error ? 'alert' : 'status'}>{error || 'Đang tải danh mục…'}</p>;
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setSubmittedUntil(nextKey.current);
        const input = lines.map((l) => ({
          item_id: l.item_id,
          quantity: amount(l.quantity, items.find((i) => i.id === l.item_id)?.unit?.scale ?? 0),
        }));
        if (input.some((l) => !l.item_id || !l.quantity)) return;
        save('', {
          destination_warehouse_id: wh.id,
          lines: input,
          ...(note.trim() ? { note: note.trim() } : {}),
        });
      }}
    >
      <h3>{wh.name}</h3>
      {lines.map((line, i) => {
        const unit = items.find((it) => it.id === line.item_id)?.unit;
        const scale = unit?.scale ?? 0;
        const submitted = line.key < submittedUntil;
        const itemError = submitted && !line.item_id;
        const message = submitted || line.touched || line.quantity ? requestQuantityError(line.quantity, scale) : '';
        return (
          <div className="tr-item" key={line.key}>
            <label>
              Vật phẩm {i + 1}
              <Dropdown
                aria-label={`Vật phẩm ${i + 1}`}
                required
                searchable
                aria-invalid={itemError}
                aria-describedby={itemError ? 'tr-item-' + line.key : undefined}
                value={line.item_id}
                onChange={(e) =>
                  setLines(
                    lines.map((v, j) => (j === i && v.item_id !== e.target.value ? { ...v, item_id: e.target.value, quantity: '', touched: false } : v))
                  )
                }
              >
                <option value="">Chọn vật phẩm</option>
                {items.map((it) => (
                  <option
                    key={it.id}
                    value={it.id}
                    disabled={lines.some((l, n) => n !== i && l.item_id === it.id)}
                  >
                    {it.name}
                  </option>
                ))}
              </Dropdown>
              {itemError && <small className="field-error" role="alert" id={'tr-item-' + line.key}>Vui lòng chọn vật phẩm.</small>}
            </label>
            <label>
              Số lượng {itemUnitName(line.item_id, unit?.display_name)}
              <input
                required
                aria-label={'Số lượng dòng ' + (i + 1)}
                aria-invalid={!!message}
                aria-describedby={message ? 'tr-qty-' + line.key : undefined}
                inputMode={scale ? 'decimal' : 'numeric'}
                value={line.quantity}
                onBlur={() => setLines((current) => current.map((l) => l.key === line.key ? { ...l, touched: true } : l))}
                onChange={(e) =>
                  setLines(lines.map((l, j) => j === i
                    ? { ...l, quantity: quantityDraft(l.quantity, e.target.value) }
                    : l))
                }
              />
              {message && <small className="field-error" role="alert" id={'tr-qty-' + line.key}>{message}</small>}
            </label>
            {lines.length > 1 && (
              <button
                type="button"
                className="button secondary tr-remove"
                aria-label={'Xóa dòng ' + (i + 1)}
                onClick={() => setLines(lines.filter((_, j) => j !== i))}
              >
                Xóa
              </button>
            )}
          </div>
        );
      })}
      {lines.length < Math.min(30, items.length) && (
        <button
          className="button secondary tr-add"
          type="button"
          onClick={() => setLines([...lines, { key: nextKey.current++, item_id: '', quantity: '', touched: false }])}
        >
          Thêm vật phẩm
        </button>
      )}
      <label>
        Lý do (nếu có)
        <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button className="button">Gửi yêu cầu</button>
    </form>
  );
}

function Detail({ slip: t, save, busy }: { slip: Transfer; save: Save; busy: boolean }) {
  const [action, setAction] = useState(t.actions.find((a) => a !== 'cancel') || '');
  const [edits, setEdits] = useState<Edits>({});
  const [sources, setSources] = useState<Source[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [choice, setChoice] = useState('');
  const [external, setExternal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  useEffect(() => {
    const clear = () => setCode('');
    const visibility = () => {
      if (document.hidden) clear();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', clear);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', clear);
    };
  }, []);
  const [counts, setCounts] = useState(() =>
    t.lines.map((l) => initialCount(l, action === 'pickup'))
  );
  const [damaged, setDamaged] = useState(t.lines.map(() => '0'));
  const issuing = action === 'issue',
    receiving = action === 'receive',
    picking = action === 'pickup';
  const counting = issuing || receiving || picking;
  const mismatch = t.lines.some(
    (l, i) =>
      Number(counts[i].replace(',', '.')) !== Number(l.issued_quantity) || Number(damaged[i]) > 0
  );
  const reasonNeeded = ['decline', 'reject', 'resolve'].includes(action) || (receiving && mismatch);
  useEffect(() => {
    if (action !== 'assign' && action !== 'source') return;
    let live = true;
    setLoading(true);
    setLookupError('');
    const path = '/transfers/' + t.id;
    const task =
      action === 'assign'
        ? api<{ items: Team[] }>('logistics', path + '/teams').then((p) => {
            if (live) {
              setTeams(p.items);
              setChoice(p.items[0]?.id ?? '');
            }
          })
        : api<{ items: Source[] }>('logistics', path + '/sources').then((p) => {
            if (live) {
              setSources(p.items);
              setEdits({});
            }
          });
    task
      .catch((e) => {
        if (live) setLookupError(errorText(e));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [t.id, action]);
  const options = t.actions.filter((a) => a !== action);
  const allocation = planAllocations(t.lines, sources, edits);
  const team = external ? undefined : (teams.find((s) => s.id === choice) ?? t.team);
  return (
    <>
      <div className="tr-summary">
        <div>
          <h3>
            {t.source_name ? t.source_name + ' → ' : 'Kho nhận · '}
            {t.destination_name}
          </h3>
          <p>
            {states[t.status]} · {timeLabel(t.updated_at)}
            {t.group_code && (t.split_count ?? 0) > 1 && ' · Nhóm ' + t.group_code}
          </p>
          {team && (
            <p>
              {action === 'assign' && 'Đội đang chọn · '}
              {[team.name, team.vehicle_plate, team.leader_name, team.phone]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          {t.carrier_name && (
            <p>
              {[
                t.carrier_name,
                t.contact,
                t.status === 'RECEIVED' || t.status === 'DISCREPANCY' || t.status === 'RECONCILED'
                  ? t.reference
                  : undefined,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          {t.note && <p>{t.note}</p>}
          {t.reason && <p>{t.reason}</p>}
        </div>
        <HandoverReveal key={t.id + ':' + t.version} slip={t} busy={busy} />
      </div>
      <dl className="tr-milestones" aria-label="Các mốc thời gian chính">
        <div>
          <dt>Tạo phiếu</dt>
          <dd>{t.created_at ? timeLabel(t.created_at) : '—'}</dd>
        </div>
        <div>
          <dt>Xuất kho</dt>
          <dd className={t.dispatched_at ? undefined : 'tr-milestone-pending'}>
            {t.dispatched_at ? timeLabel(t.dispatched_at) : 'Chưa xuất kho'}
          </dd>
        </div>
        <div>
          <dt>Nhập kho</dt>
          <dd className={t.received_at ? undefined : 'tr-milestone-pending'}>
            {t.received_at ? timeLabel(t.received_at) : 'Chưa nhập kho'}
          </dd>
        </div>
      </dl>
      <form
        key={action}
        onChange={() => setError('')}
        onSubmit={(e) => {
          e.preventDefault();
          setError('');
          const payload: Record<string, unknown> = {};
          const form = new FormData(e.currentTarget);
          for (const name of ['reason', 'carrier_name', 'contact', 'reference']) {
            if (form.has(name)) {
              const value = String(form.get(name)).trim();
              if (!value) return setError('Vui lòng nhập đầy đủ thông tin.');
              payload[name] = value;
            }
          }
          if (action === 'assign' && !external) payload.team_id = choice;
          if (action === 'source') {
            if (!allocation.valid) return setError('Phân bổ đủ số lượng yêu cầu trước khi gửi.');
            payload.allocations = allocation.allocations;
          }
          if (picking || (receiving && !t.carrier_name)) {
            if (!isHandoverCode(code)) return setError('Nhập mã bàn giao gồm 6 chữ số.');
            payload.handover_code = code;
          }
          if (counting) {
            const lines = t.lines.map((l, i) => ({
              item_id: l.item_id,
              quantity: amount(counts[i], l.unit_scale, !issuing, Boolean(t.supply_gap_id)),
              ...(receiving ? { damaged_quantity: amount(damaged[i], l.unit_scale, true, Boolean(t.supply_gap_id)) } : {}),
            }));
            if (lines.some((l) => !l.quantity || l.damaged_quantity === null))
              return setError('Kiểm tra số lượng và độ chính xác của từng đơn vị.');
            if (
              receiving &&
              lines.some(
                (l, i) =>
                  Number(l.quantity) + Number(l.damaged_quantity) >
                  Number(t.lines[i].issued_quantity) + 1e-8
              )
            )
              return setError('Tổng hàng đạt và hỏng không được vượt số lượng đã xuất.');
            payload.lines = lines;
          }
          setCode('');
          save(action, payload);
        }}
      >
        {(picking || (receiving && !t.carrier_name)) && (
          <div>
            <p>
              {picking
                ? 'Nhập mã nhận hàng từ thủ kho xuất'
                : 'Nhập mã giao hàng từ đội vận chuyển'}
            </p>
            <SlipField
              secretLabel={picking ? 'Mã nhận hàng' : 'Mã giao hàng'}
              code={code}
              onChange={setCode}
            />
          </div>
        )}
        {receiving && t.carrier_name && (
          <label>
            Mã chứng từ bàn giao
            <input
              type="password"
              autoComplete="off"
              required
              maxLength={250}
              name="reference"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </label>
        )}
        {action !== 'source' && (
          <div className="tr-lines" role="region" aria-label="Số lượng từng vật phẩm" tabIndex={0}>
            <ResponsiveTable
              compact={t.lines.some((l) => l.received_quantity != null) ? [0, -3, -1] : [0, -2, -1]}
            >
              <thead>
                <tr>
                  <th>Vật phẩm</th>
                  <th>Yêu cầu</th>
                  {t.lines.some((l) => l.issued_quantity != null) && <th>Theo phiếu</th>}
                  {t.team && !picking && <th>Đội đã nhận</th>}
                  {counting ? (
                    <>
                      <th>{issuing ? 'Cấp' : receiving ? 'Nhận đạt' : 'Thực nhận'}</th>
                      {receiving && <th>Hỏng</th>}
                    </>
                  ) : (
                    t.lines.some((l) => l.received_quantity != null) && (
                      <>
                        <th>Đạt</th>
                        <th>Hỏng</th>
                        <th>Thiếu</th>
                      </>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {t.lines.map((l, i) => (
                  <tr key={l.item_id}>
                    <th scope="row">
                      {l.item_name}
                      <small>{itemUnitName(l.item_id, l.unit_name || l.unit_code)}</small>
                    </th>
                    <td>{format(l.quantity)}</td>
                    {t.lines.some((x) => x.issued_quantity != null) && (
                      <td>{format(l.issued_quantity)}</td>
                    )}
                    {t.team && !picking && <td>{format(l.team_quantity)}</td>}
                    {counting ? (
                      <>
                        <td>
                          <input
                            required
                            aria-label={'Số lượng ' + l.item_name}
                            inputMode={l.unit_scale ? 'decimal' : 'numeric'}
                            value={counts[i]}
                            onChange={(e) =>
                              setCounts(counts.map((n, j) => (j === i ? quantityDraft(n, e.target.value) : n)))
                            }
                          />
                        </td>
                        {receiving && (
                          <td>
                            <input
                              required
                              aria-label={'Hỏng ' + l.item_name}
                              inputMode={l.unit_scale ? 'decimal' : 'numeric'}
                              value={damaged[i]}
                              onChange={(e) =>
                                setDamaged(damaged.map((n, j) => (j === i ? quantityDraft(n, e.target.value) : n)))
                              }
                            />
                          </td>
                        )}
                      </>
                    ) : (
                      t.lines.some((x) => x.received_quantity != null) && (
                        <>
                          <td>{format(l.received_quantity)}</td>
                          <td>{format(l.damaged_quantity)}</td>
                          <td>{format(l.lost_quantity)}</td>
                        </>
                      )
                    )}
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable>
          </div>
        )}
        {counting && (
          <p>
            {issuing
              ? 'Điều chỉnh số lượng theo hàng có thể cấp.'
              : picking && t.lines.some((l) => l.team_quantity != null)
                ? 'Đang hiển thị số lượng đội đã báo. Hãy kiểm đếm lại trước khi xác nhận.'
                : 'Kiểm đếm thực tế và sửa các dòng có chênh lệch.'}
          </p>
        )}
        {action === 'source' &&
          !lookupError &&
          (loading ? (
            <p role="status">Đang tìm kho và phân bổ hàng…</p>
          ) : (
            <AllocationEditor plan={allocation} edits={edits} edit={setEdits} />
          ))}
        {action === 'assign' && (
          <>
            <label>
              Hình thức vận chuyển
              <Dropdown
                aria-label="Hình thức vận chuyển"
                value={external ? 'outside' : 'team'}
                onChange={(e) => setExternal(e.target.value === 'outside')}
              >
                <option value="team">Đội trong hệ thống</option>
                <option value="outside">Đơn vị bên ngoài</option>
              </Dropdown>
            </label>
            {external ? (
              <>
                <label>
                  Đơn vị vận chuyển
                  <input required name="carrier_name" maxLength={150} />
                </label>
                <label>
                  Người đại diện và liên hệ
                  <input required name="contact" maxLength={150} />
                </label>
              </>
            ) : (
              <label>
                Đội vận chuyển
                <Dropdown
                  aria-label="Đội vận chuyển"
                  required
                  value={choice}
                  onChange={(e) => setChoice(e.target.value)}
                >
                  <option value="">
                    {loading ? 'Đang tải…' : teams.length ? 'Chọn đội' : 'Chưa có đội sẵn sàng'}
                  </option>
                  {teams.map((s) => (
                    <option key={s.id} value={s.id}>
                      {[s.name, s.vehicle_plate, s.leader_name].filter(Boolean).join(' · ')}
                      {s.id === teams[0]?.id ? ' (đề xuất)' : ''}
                    </option>
                  ))}
                </Dropdown>
              </label>
            )}
          </>
        )}
        {lookupError && !external && <p role="alert">{lookupError}</p>}
        {action === 'dispatch' && t.carrier_name && (
          <label>
            Mã vận đơn hoặc chứng từ bàn giao
            <input required name="reference" maxLength={250} />
          </label>
        )}
        {reasonNeeded && (
          <label>
            {receiving ? 'Mô tả chênh lệch' : action === 'resolve' ? 'Kết quả xử lý' : 'Lý do'}
            <textarea required name="reason" maxLength={1000} />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="tr-row">
          {action && (
            <button
              className="button"
              disabled={
                action === 'source'
                  ? !allocation.valid || loading || !!lookupError
                  : action === 'assign' && !external && (!choice || loading)
              }
            >
              {action === 'source'
                ? 'Xác nhận phân bổ'
                : picking && mismatch
                  ? 'Báo sai lệch'
                  : verbs[action]}
            </button>
          )}
          {options.map((a) => (
            <button
              type="button"
              key={a}
              className="button secondary"
              onClick={() => {
                if (a === 'cancel') {
                  save('cancel', { reason: 'Hủy theo yêu cầu của người phụ trách.' });
                  return;
                }
                setAction(a);
                setError('');
              }}
            >
              {verbs[a]}
            </button>
          ))}
        </div>
      </form>
      {t.events && t.events.length > 0 && (
        <section className="tr-timeline" aria-label="Lịch sử xử lý phiếu">
          <h4>Lịch sử xử lý phiếu</h4>
          <ol>
            {t.events.map((ev, index) => (
              <li key={ev.action + ':' + ev.created_at + ':' + index}>
                <div className="tr-timeline__head">
                  <strong>{eventLabel(ev)}</strong>
                  <time dateTime={ev.created_at}>{timeLabel(ev.created_at)}</time>
                </div>
                {ev.reason && <p className="tr-timeline__reason">{ev.reason}</p>}
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
