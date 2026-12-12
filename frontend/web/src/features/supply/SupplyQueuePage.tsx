import { markSupplyInboxSeen } from '../../app/supplyInboxSeen';
import { ResponsiveTable, ResponsiveTableRow } from '../../components/ui/ResponsiveTable';
import { announceSupplyUpdate } from './liveSupply';
import { readCombinedSupplyPage } from './combinedSupplyPage';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../../api/client';
import { fetchAll } from '../../api/fetchAll';
import { sendRetryableCommand } from '../../api/retryableCommand';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { useUrlView } from '../../app/useUrlView';
import { DetailSurface } from '../../components/DetailSurface';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Dropdown } from '../../components/ui/Dropdown';
import { EmptyState } from '../../components/ui/EmptyState';
import { ListNav } from '../../components/ui/Pager';
import { Skeleton } from '../../components/ui/Skeleton';
import { timeLabel } from '../../i18n/labels';
import {
  deadlineText, isUrgent, normalizePickupCode, quantityText, supplyStatusLabels, supplyStatusTones,
  type SupplyQueuePage as QueuePage, type SupplyQueueRow, type SupplyStatus,
} from './supplyModel';
import './supply.css';
import './compact-operations.css';
import { toast } from '../../components/toast';
import { ListFilters } from '../../components/ui/ListFilters';
import { SupplyReturnsQueue } from './SupplyReturnsQueue';

const STATUS_OPTIONS: Array<{ id: SupplyStatus | 'all'; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'READY', label: 'Chờ nhận hàng' },
  { id: 'HANDED_OVER', label: 'Đã giao' },
  { id: 'EXPIRED', label: 'Hết hạn' },
  { id: 'CANCELLED', label: 'Đã hủy' },
];
const STATUS_VALUES = ['all', 'READY', 'HANDED_OVER', 'EXPIRED', 'CANCELLED'] as const;

type Dialog = { mode: 'handover' | 'cancel'; row: SupplyQueueRow } | null;

/**
 * Operations: the one place where goods leave a warehouse. Teams ask for goods from their mission; the system reserves
 * them here. Staff only see the team name and the goods, hand them over when the team reads out its six-digit code, and
 * may cancel a request they cannot serve. No slips, approvals or reconciliation.
 */
export function SupplyQueuePage({ userId, pendingReturns, canBrowseWarehouses }: { userId: string; pendingReturns: number; canBrowseWarehouses: boolean }) {
  const filterId = useId();
  const [status, setStatus] = useUrlView('status', STATUS_VALUES, 'READY');
  const [search, setSearch] = useState('');
  const previousStatus = useRef(status);
  const [warehouseId, setWarehouseId] = useState('');
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string }>>([]);
  const [rows, setRows] = useState<SupplyQueueRow[]>([]);
  const [cursor, setCursor, prevPage, pageIndex] = useCursorNav<string>('');
  const [next, setNext] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<Dialog>(null);

  useEffect(() => {
    if (!canBrowseWarehouses) return;
    let live = true;
    void fetchAll<{ id?: string; name?: string; status?: string }>('logistics', '/warehouses')
      .then((items) => {
        if (live) setWarehouses(items.filter((item) => item.id && item.status === 'ACTIVE').map((item) => ({ id: item.id!, name: item.name || 'Kho' })));
      })
      .catch(() => { /* The filter is optional; the queue still loads without it. */ });
    return () => { live = false; };
  }, [canBrowseWarehouses]);

  const warehouseFilter = canBrowseWarehouses ? warehouseId : '';
  useEffect(() => {
    if (previousStatus.current !== status) {
      previousStatus.current = status;
      setCursor('');
      setRows([]);
      setNext('');
      if (cursor) return;
    }
    let live = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
    if (status !== 'all') params.set('status', status);
    if (warehouseFilter) params.set('warehouse_id', warehouseFilter);
    if (search) params.set('q', search);
    if (cursor) params.set('cursor', cursor);
    const request = status === 'all'
      ? readCombinedSupplyPage(cursor, LIST_PAGE_SIZE, (groupStatus, groupCursor, limit) => {
          const groupParams = new URLSearchParams({ status: groupStatus, limit: String(limit), ...(warehouseFilter ? { warehouse_id: warehouseFilter } : {}), ...(search ? { q: search } : {}), ...(groupCursor ? { cursor: groupCursor } : {}) });
          return api<QueuePage>('logistics', '/supply-requests/queue?' + groupParams);
        })
      : api<QueuePage>('logistics', '/supply-requests/queue?' + params);
    request
      .then((page) => {
        if (!live) return;
        setRows(page.items);
        setNext(page.more && page.cursor ? page.cursor : '');
      })
      .catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'Không tải được danh sách giao hàng.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [status, warehouseFilter, search, cursor, revision]);

  // Teams keep arriving: refresh the waiting list every 30 seconds while nothing is open.
  useEffect(() => {
    if ((status !== 'READY' && status !== 'all') || dialog) return;
    const timer = window.setInterval(() => setRevision((value) => value + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [status, dialog]);

  function changeStatus(value: string) {
    setRows([]);
    setNext('');
    setLoading(true);
    setStatus(value as SupplyStatus | 'all');
    setCursor('');
  }

  function finished(message: string) {
    announceSupplyUpdate();
    setDialog(null);
    toast.success(message);
    setRevision((value) => value + 1);
  }

  return (
    <div className="operations-workspace supply-page">
      <section className="card supply-queue">
        <div className="supply-queue__toolbar"><h2>Yêu cầu giao hàng</h2><button type="button" className="button secondary" onClick={() => document.getElementById('supply-returns')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Hàng đội trả về kho{pendingReturns > 0 ? ` (${pendingReturns})` : ''}</button></div>
        <ListFilters search={search} onSearch={(value) => { setRows([]); setNext(''); setSearch(value); setCursor(''); }}
          status={status === 'all' ? '' : status} onStatus={value => changeStatus(value || 'all')}
          statuses={STATUS_OPTIONS.filter(option => option.id !== 'all').map(option => [option.id, option.label] as const)} statusLabel="Trạng thái yêu cầu hàng" allLabel="Tất cả trạng thái"
          searchLabel="Tìm yêu cầu theo tên đội hoặc kho" searchPlaceholder="Tên đội hoặc kho" loading={loading}
          extraActive={Boolean(warehouseFilter)} onClear={() => { setRows([]); setNext(''); setWarehouseId(''); setCursor(''); }}
          summary={loading && rows.length === 0 ? 'Đang tải…' : <><strong>{rows.length}</strong> yêu cầu trên trang</>}
          actions={<button type="button" className="button secondary refresh-action" aria-label="Làm mới danh sách giao hàng" disabled={loading}
            onClick={() => setRevision((value) => value + 1)}>Làm mới</button>}>
          {canBrowseWarehouses && warehouses.length > 1 && (
            <span className="filter-bar__select supply-queue__filter" data-static-label>
              <Dropdown id={filterId} aria-label="Lọc theo kho" value={warehouseId} onChange={(event) => { setRows([]); setNext(''); setLoading(true); setWarehouseId(event.target.value); setCursor(''); }}>
                <option value="">Tất cả kho</option>
                {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
              </Dropdown>
            </span>
          )}
        </ListFilters>
        {status === 'READY' && <p className="supply-queue__hint"><span aria-hidden="true">ⓘ</span> Soạn sẵn hàng theo từng dòng. Khi đội đến, bấm <strong>Giao hàng</strong> và nhập mã 6 số đội trưởng đọc. Dòng viền đỏ là yêu cầu sắp hết hạn giữ hàng.</p>}
        <p className="supply-queue__hint">Danh sách này chỉ hiện hàng kho đã giữ để giao cho đội. Phần hàng còn thiếu được theo dõi tại mục “Thiếu hàng và danh mục”, không nằm trong số lượng bàn giao. {canBrowseWarehouses && <a href="?workspace=operations&page=supply&section=gaps">Xem cảnh báo thiếu hàng</a>}</p>
        {error && <p className="notice error" role="alert">{error}</p>}
        <div>
          {loading && rows.length === 0 ? <Skeleton rows={4} /> : rows.length === 0 && !error ? (
            <EmptyState
              title={search ? 'Không có yêu cầu phù hợp' : status === 'READY' ? 'Chưa có đội nào chờ nhận hàng' : 'Không có yêu cầu nào'}
              description={status === 'READY'
                ? 'Khi trưởng đội gửi yêu cầu hàng từ nhiệm vụ, yêu cầu sẽ xuất hiện ở đây kèm danh sách hàng cần soạn.'
                : 'Thử chọn trạng thái hoặc kho khác.'}
            />
          ) : (
            <div className="supply-table-scroll" role="region" aria-label="Bảng yêu cầu giao hàng" tabIndex={0}>
              <ResponsiveTable compact={[0, 4, 5]} className="supply-table" aria-busy={loading}>
                <thead><tr>
                  <th scope="col">Đội</th><th scope="col">Kho</th><th scope="col">Hàng cần soạn</th>
                  <th scope="col">{status === 'READY' ? 'Hạn giữ hàng' : status === 'HANDED_OVER' ? 'Giao lúc' : 'Cập nhật'}</th>
                  <th scope="col">Trạng thái</th><th scope="col">Thao tác</th>
                </tr></thead>
                <tbody>{rows.map((row) => <QueueRow key={row.id} row={row} disabled={loading || Boolean(error)} onHandOver={() => { markSupplyInboxSeen(userId, [`request:${row.id}`]); setDialog({ mode: 'handover', row }); }}
                  onCancel={() => { markSupplyInboxSeen(userId, [`request:${row.id}`]); setDialog({ mode: 'cancel', row }); }} />)}</tbody>
              </ResponsiveTable>
            </div>
          )}
        </div>
        <ListNav page={pageIndex} hasNext={Boolean(next)} loading={loading} count={rows.length} noun="yêu cầu"
          onPrev={prevPage} onNext={() => setCursor(next)} />
      </section>
      <SupplyReturnsQueue userId={userId} />
      {dialog?.mode === 'handover' && <HandOverDialog row={dialog.row} onClose={() => setDialog(null)}
        onDone={() => finished(`Đã giao hàng cho ${dialog.row.team_name}. Tồn kho đã được trừ.`)} onStale={() => { setDialog(null); setRevision((value) => value + 1); }} />}
      {dialog?.mode === 'cancel' && <CancelDialog row={dialog.row} onClose={() => setDialog(null)}
        onDone={() => finished('Đã hủy yêu cầu và trả hàng về kệ.')} />}
    </div>
  );
}

function QueueRow({ row, disabled, onHandOver, onCancel }: { row: SupplyQueueRow; disabled: boolean; onHandOver: () => void; onCancel: () => void }) {
  const urgent = row.status === 'READY' && isUrgent(row.expires_at);
  return (
    <ResponsiveTableRow className={urgent ? 'supply-table__row--urgent' : undefined}>
      <th scope="row" data-label="Đội">
        <span className="supply-table__team">{row.team_name}</span>
        <small>Gửi lúc {timeLabel(row.created_at)}</small>
      </th>
      <td data-label="Kho">{row.warehouse.name}</td>
      <td data-label="Hàng cần soạn">
        {row.lines.length === 0 ? <span className="muted">Không còn hàng để giao</span> : <ul className="supply-table__items">
          {row.lines.map((line) => <li key={line.item_id}><span>{line.item_name}</span><strong>{quantityText(line.quantity, line.unit_name, line.item_id)}</strong></li>)}
        </ul>}
      </td>
      <td data-label="Thời hạn">
        {row.status === 'READY' ? <span className={urgent ? 'supply-deadline supply-deadline--urgent' : 'supply-deadline'}>{deadlineText(row.expires_at)}</span>
          : row.status === 'HANDED_OVER' && row.handed_over_at ? <time dateTime={row.handed_over_at}>{timeLabel(row.handed_over_at)}</time>
            : <span className="muted">—</span>}
      </td>
      <td data-label="Trạng thái"><Badge tone={supplyStatusTones[row.status]}>{supplyStatusLabels[row.status]}</Badge></td>
      <td data-label="Thao tác" className="supply-table__actions">
        {row.status === 'READY' ? <>
          <Button disabled={disabled} onClick={onHandOver}>Giao hàng</Button>
          <Button variant="secondary" disabled={disabled} onClick={onCancel}>Không giao được</Button>
        </> : <span className="muted">—</span>}
      </td>
    </ResponsiveTableRow>
  );
}

function HandOverDialog({ row, onClose, onDone, onStale }: { row: SupplyQueueRow; onClose: () => void; onDone: () => void; onStale: () => void }) {
  const codeId = useId();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (code.length !== 6) { setError('Mã nhận hàng gồm đúng 6 chữ số.'); return; }
    setBusy(true);
    setError('');
    try {
      await sendRetryableCommand(`supply-handover:${row.id}`, 'logistics', `/supply-requests/${row.id}/hand-over`, {
        expected_version: row.version, pickup_code: code,
      });
      onDone();
    } catch (cause) {
      const failure = cause as { code?: string; message?: string };
      if (failure.code === 'VERSION_CONFLICT' || failure.code === 'STATE_TRANSITION_INVALID') { onStale(); return; }
      setError(failure.message || 'Không giao được hàng.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <DetailSurface modal open heading={`Giao hàng cho ${row.team_name}`} label="Giao hàng cho đội" onClose={onClose} className="supply-dialog">
      <form onSubmit={submit} className="supply-dialog__body" aria-busy={busy}>
        <p className="supply-dialog__warehouse">{row.warehouse.name}</p>
        <div className="supply-dialog__goods"><h3>Hàng bàn giao</h3><ul className="supply-card__items">
          {row.lines.map((line) => <li key={line.item_id}><span>{line.item_name}</span><strong>{quantityText(line.quantity, line.unit_name, line.item_id)}</strong></li>)}
        </ul></div>
        <p className="muted">Chỉ bàn giao số hàng đã giữ ở trên. Xem mục “Thiếu hàng và danh mục” để xử lý nhu cầu chưa được cấp đủ.</p>
        <div className="supply-pickup-field" data-static-label>
          <label htmlFor={codeId}>Mã nhận hàng của đội</label>
          <p id={`${codeId}-hint`}>Nhờ đội trưởng đọc mã 6 số trong nhiệm vụ.</p>
          <input id={codeId} type="text" inputMode="numeric" autoComplete="off" autoFocus maxLength={6} placeholder="••••••" disabled={busy}
            value={code} onChange={(event) => { setCode(normalizePickupCode(event.target.value)); setError(''); }} aria-invalid={Boolean(error)} aria-describedby={`${codeId}-hint${error ? ` ${codeId}-error` : ''}`} />
          {error && <p id={`${codeId}-error`} className="field-error" role="alert">{error}</p>}
        </div>
        <div className="supply-dialog__actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Quay lại</Button>
          <Button type="submit" loading={busy} disabled={code.length !== 6}>Xác nhận đã giao</Button>
        </div>
      </form>
    </DetailSurface>
  );
}

function CancelDialog({ row, onClose, onDone }: { row: SupplyQueueRow; onClose: () => void; onDone: () => void }) {
  const reasonId = useId();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!reason.trim()) { setError('Vui lòng ghi lý do để đội và điều phối viên biết.'); return; }
    setBusy(true);
    setError('');
    try {
      await sendRetryableCommand(`supply-cancel:${row.id}`, 'logistics', `/supply-requests/${row.id}/cancel`, {
        expected_version: row.version, reason: reason.trim(),
      });
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không hủy được yêu cầu.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <DetailSurface modal open heading="Không giao được hàng" label="Hủy yêu cầu hàng" onClose={onClose} className="supply-dialog">
      <form onSubmit={submit} className="supply-dialog__body">
        <p>Hàng đang giữ cho <strong>{row.team_name}</strong> sẽ trả lại kệ. Đội có thể gửi yêu cầu mới. Nhu cầu SOS vẫn còn và tiếp tục được tính vào cảnh báo thiếu hàng.</p>
        <label htmlFor={reasonId} className="supply-code-field">
          <span>Lý do</span>
          <textarea id={reasonId} rows={3} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)}
            placeholder="Ví dụ: hàng bị ẩm, không đủ số lượng thực tế" />
        </label>
        {error && <p className="notice error" role="alert">{error}</p>}
        <div className="supply-dialog__actions">
          <Button type="button" variant="secondary" onClick={onClose}>Quay lại</Button>
          <Button type="submit" variant="danger" loading={busy}>Hủy yêu cầu</Button>
        </div>
      </form>
    </DetailSurface>
  );
}
