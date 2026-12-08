import { markSupplyInboxSeen } from '../../app/supplyInboxSeen';
import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { useEffect, useState } from 'react';
import { api, newCommandKey } from '../../api/client';
import { useCursorNav, LIST_PAGE_SIZE } from '../../api/useCursorNav';
import { DetailSurface } from '../../components/DetailSurface';
import { ListNav } from '../../components/ui/Pager';
import { timeLabel } from '../../i18n/labels';
import { quantityText } from './supplyModel';
import { announceSupplyUpdate } from './liveSupply';

type ReturnRow = { id: string; team_name: string; warehouse: { id: string; name: string };
  requested_at: string; version: number; lines: { item_id: string; item_name: string; unit_name: string; quantity: string }[] };

/** Operations staff confirm physical goods returned by a team; no SOS details are shown. */
export function SupplyReturnsQueue({ userId }: { userId: string }) {
  const [items, setItems] = useState<ReturnRow[]>([]);
  const [cursor, setCursor, prev, page] = useCursorNav<string>('');
  const [next, setNext] = useState('');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<ReturnRow | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setLoading(true); setError('');
    const params = new URLSearchParams({ limit: String(LIST_PAGE_SIZE) });
    if (cursor) params.set('cursor', cursor);
    void api<{ items: ReturnRow[]; more: boolean; cursor?: string }>('logistics', `/supply-requests/returns/queue?${params}`)
      .then((result) => { if (live) { setItems(result.items); setNext(result.more ? result.cursor || '' : ''); } })
      .catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'Không tải được hàng chờ nhận lại.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [cursor, revision]);
  useEffect(() => {
    if (selected) return;
    const timer = window.setInterval(() => setRevision((value) => value + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [selected]);
  async function confirm() {
    if (!selected || !checked || busy) return;
    setBusy(true); setError('');
    try {
      await api('logistics', `/supply-requests/returns/${selected.id}/confirm`, { method: 'POST',
        body: { expected_version: selected.version }, idempotencyKey: newCommandKey() });
      setSelected(null); setChecked(false); setCursor(''); setRevision((value) => value + 1);
      announceSupplyUpdate();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Chưa xác nhận được hàng trả về.'); }
    finally { setBusy(false); }
  }
  return <section id="supply-returns" style={{ scrollMarginTop: 88 }} className="card supply-inbox" aria-label="Hàng đội trả về kho">
    <div className="supply-queue__toolbar"><h2>Hàng đội trả về kho</h2>
      <button type="button" className="button secondary small" disabled={loading} onClick={() => setRevision((value) => value + 1)}>Làm mới</button></div>
    <p className="muted">Đối chiếu đủ số lượng hàng đội mang về rồi xác nhận. Tồn kho chỉ tăng sau bước này.</p>
    {error && <p className="notice error" role="alert">{error}</p>}
    {loading && !items.length && <p role="status">Đang tải hàng chờ nhận lại…</p>}
    {!loading && !items.length && !error && <p className="muted">Chưa có hàng chờ nhận lại.</p>}
    {!!items.length && <div className="supply-table-scroll" role="region" aria-label="Bảng hàng đội trả về" tabIndex={0}>
      <ResponsiveTable compact={[0, -1]} className="supply-table"><thead><tr><th scope="col">Đội</th><th scope="col">Kho</th><th scope="col">Hàng cần nhận lại</th><th scope="col">Yêu cầu lúc</th><th scope="col">Thao tác</th></tr></thead>
        <tbody>{items.map((row) => <tr key={row.id}><th scope="row">{row.team_name}</th><td>{row.warehouse.name}</td>
          <td><ul className="supply-table__items">{row.lines.map((line) => <li key={line.item_id}><span>{line.item_name}</span><strong>{quantityText(line.quantity, line.unit_name, line.item_id)}</strong></li>)}</ul></td>
          <td>{timeLabel(row.requested_at)}</td><td><button type="button" className="button secondary small" onClick={() => { markSupplyInboxSeen(userId, [`return:${row.id}`]); setSelected(row); setChecked(false); }}>Nhận lại hàng</button></td></tr>)}</tbody></ResponsiveTable>
    </div>}
    {!!items.length && <ListNav page={page} hasNext={Boolean(next)} loading={loading} count={items.length} noun="yêu cầu trả hàng" onPrev={prev} onNext={() => setCursor(next)} />}
    {selected && <DetailSurface modal open heading={`Nhận lại hàng từ ${selected.team_name}`} label="Xác nhận trả hàng về kho"
      onClose={() => { if (!busy) { setSelected(null); setChecked(false); } }}>
      <div className="supply-dialog__body"><p>Kho nhận: <strong>{selected.warehouse.name}</strong></p>
        <ul className="supply-card__items">{selected.lines.map((line) => <li key={line.item_id}><span>{line.item_name}</span><strong>{quantityText(line.quantity, line.unit_name, line.item_id)}</strong></li>)}</ul>
        <label><input type="checkbox" checked={checked} disabled={busy} onChange={(event) => setChecked(event.target.checked)} /> Tôi đã kiểm đếm đủ số hàng trên và nhận lại vào kho.</label>
        {error && <p className="notice error" role="alert">{error}</p>}
        <div className="supply-dialog__actions"><button type="button" className="button secondary" disabled={busy} onClick={() => { setSelected(null); setChecked(false); }}>Quay lại</button>
          <button type="button" className="button primary" disabled={busy || !checked || !selected.lines.length} onClick={() => void confirm()}>{busy ? 'Đang ghi nhận…' : 'Xác nhận nhập lại kho'}</button></div>
      </div>
    </DetailSurface>}
  </section>;
}
