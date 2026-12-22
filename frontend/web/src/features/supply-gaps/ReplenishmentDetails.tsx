import { useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import { sendRetryableCommand } from '../../api/retryableCommand';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { ListNav } from '../../components/ui/Pager';
import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { timeLabel } from '../../i18n/labels';
import { formatDailyConsumption, formatQuantity, quantityFitsScale, remainingQuantity } from '../../i18n/quantity';
import { sourceReasonLabels, type ReplenishmentPlan, type SupplyGap } from './supplyModel';

export type Approval = { gap: SupplyGap; transfer_code: string | null; drive_id: string | null };
export const qty = (value: string) => formatQuantity(value);
const positive = (value: string) => /[1-9]/u.test(value) && !value.startsWith('-');
const sourceFor = (plan: ReplenishmentPlan) => plan.candidates.find(row => row.id === plan.chosen_source_id);

export function proposalText(plan: ReplenishmentPlan | null, compact = false): string {
  if (!plan) return '—';
  const transfer = plan.approved?.transfer_qty ?? plan.transfer_qty;
  const drive = plan.approved?.drive_qty ?? plan.drive_qty;
  if (compact) return [positive(transfer) && `Chuyển ${qty(transfer)}`, positive(drive) && `Quyên góp ${qty(drive)}`].filter(Boolean).join(' · ') || '—';
  const source = plan.approved ? plan.candidates.find(row => row.id === plan.approved?.source_warehouse_id) : sourceFor(plan);
  const parts = [];
  if (positive(transfer)) parts.push(`Điều chuyển ${qty(transfer)}${source ? ` từ ${source.name}` : ''}`);
  if (positive(drive)) parts.push(`${parts.length ? 'quyên góp' : 'Quyên góp'} ${qty(drive)}`);
  return parts.join(' + ') || '—';
}

function asUnits(value: string, scale: number): bigint {
  const [whole, fraction = ''] = value.trim().replace(',', '.').split('.');
  return BigInt(whole + fraction.padEnd(scale, '0'));
}

function decimal(units: bigint, scale: number): string {
  if (!scale) return String(units);
  const digits = String(units).padStart(scale + 1, '0');
  return `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

export function ReplenishmentDetails({ gap, unit }: { gap: SupplyGap; unit: string }) {
  const [cursorToken, setCursor, prev, page] = useCursorNav<string>('');
  const cursor = Number(cursorToken);
  const p = gap.plan;
  if (!p) return <p>{gap.reason_codes.includes('MANUAL_PREPARE') ? 'Cảnh báo chủ động để chuẩn bị vật phẩm.' : 'Chưa có số liệu tính đề xuất.'}</p>;
  const source = sourceFor(p);
  const afterDemand = decimal(asUnits(p.stock_position, gap.scale) + asUnits(p.quantity, gap.scale) - asUnits(p.demand, gap.scale), gap.scale);
  const keepAtDestination = decimal(asUnits(p.demand, gap.scale) + asUnits(p.min, gap.scale), gap.scale);
  const rows = [
    ['Nhu cầu đã biết', qty(p.demand), source ? qty(source.demand) : '—', '—'],
    ['Khả dụng', qty(p.available), source ? qty(source.available) : '—', '—'],
    ['Đang về', qty(p.incoming), source ? qty(source.incoming) : '—', qty(p.pledges)],
    ['Phải giữ lại', qty(keepAtDestination), source ? qty(source.keep) : '—', '—'],
    ['Cần / Cho được', qty(p.quantity), source ? qty(source.spare) : '—', qty(p.drive_qty)],
    ['Phương án', `Nhận ${qty(p.quantity)}`, positive(p.transfer_qty) ? `Chuyển ${qty(p.transfer_qty)}` : '—', `Kêu gọi ${qty(p.drive_qty)}`],
    ['Sau khi hoàn tất', `${qty(afterDemand)} sau khi đáp ứng nhu cầu`, source ? qty(source.free_after_transfer) : '—', `Bổ sung ${qty(p.drive_qty)}`],
  ];
  const list = p.candidates.slice(cursor, cursor + LIST_PAGE_SIZE);
  const rules = p.parameters;
  const withUnit = (value: string) => value === '—' ? value : `${value} ${unit || '(chưa rõ đơn vị)'}`;
  return <>
    {p.approved && <p>Đã duyệt {proposalText(p)}</p>}
    <section className="supply-consumption" aria-label="Tiêu thụ và dự trữ tại kho nhận">
      <dl>
        <div><dt>Tiêu thụ ròng trong {rules.history_days} ngày</dt><dd>{withUnit(qty(p.amc_total))}</dd></div>
        <div><dt>Trung bình mỗi ngày</dt><dd>{withUnit(formatDailyConsumption(p.amc_total, rules.history_days))}</dd></div>
        <div><dt>Tồn tối thiểu ({rules.min_days} ngày)</dt><dd>{withUnit(qty(p.min))}</dd></div>
        <div><dt>Tồn mục tiêu ({rules.max_days} ngày)</dt><dd>{withUnit(qty(p.max))}</dd></div>
      </dl>
      <p>{p.has_history
        ? 'Tiêu thụ ròng là lượng hàng đã xuất cứu trợ trừ lượng nhận trả trong kỳ. Không tính điều chuyển giữa các kho.'
        : 'Kho chưa có tiêu thụ ròng dương trong kỳ. Hệ thống áp dụng mức dự trữ tối thiểu mặc định của mặt hàng.'}</p>
    </section>
    <h3>Bảng 3 bên{unit && ` (đơn vị tính: ${unit})`}</h3>
    <div className="operations-table-scroll">
      <ResponsiveTable compact={[0, 1, 2, 3]} className="operations-record-table">
        <thead><tr><th>Nội dung</th><th>Kho nhận</th><th>Kho nguồn đề xuất{source ? ` · ${source.name}` : ''}</th><th>Quyên góp</th></tr></thead>
        <tbody>{rows.map(([label, ...values]) => <tr key={label}><th scope="row">{label}</th>{values.map((value, i) => <td key={i}>{value}</td>)}</tr>)}</tbody>
      </ResponsiveTable>
    </div>
    <p>Số liệu lúc {new Date(p.computed_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}</p>
    {p.candidates.length > 0 && <section>
      <h3>Kho ứng viên</h3>
      <div className="operations-table-scroll">
        <ResponsiveTable compact={[0, 1, 2, 3]} className="operations-record-table">
          <thead><tr><th>Kho</th><th>Khoảng cách</th><th>Hàng dư</th><th>Kết quả</th></tr></thead>
          <tbody>{list.map(row => <tr key={row.id}>
            <th scope="row">{row.name}</th>
            <td>{row.distance_km == null ? '—' : `${row.approximate ? '≈ ' : ''}${row.distance_km.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km`}</td>
            <td>{qty(row.spare)}</td><td>{row.reason ? sourceReasonLabels[row.reason] : row.id === p.chosen_source_id ? 'Được đề xuất' : 'Đủ điều kiện'}</td>
          </tr>)}</tbody>
        </ResponsiveTable>
      </div>
      <ListNav page={page} hasNext={cursor + LIST_PAGE_SIZE < p.candidates.length} loading={false}
        onPrev={prev} onNext={() => setCursor(String(cursor + LIST_PAGE_SIZE))} count={list.length} noun="kho" />
    </section>}
    {gap.dismissed_reason && <p>Lý do bỏ qua: {gap.dismissed_reason}{gap.dismissed_until ? ` · Đến ${timeLabel(gap.dismissed_until)}` : ''}</p>}
  </>;
}

export function ApproveProposal({ gap, unit, onApproved, onStale }: {
  unit: string; gap: SupplyGap & { plan: ReplenishmentPlan }; onApproved: (result: Approval) => void; onStale: (message: string) => void;
}) {
  const plan = gap.plan;
  const [quantity, setQuantity] = useState(plan.quantity);
  const [source, setSource] = useState(plan.chosen_source_id ?? '');
  const [transfer, setTransfer] = useState(plan.transfer_qty);
  const [title, setTitle] = useState(gap.draft.title ?? `Quyên góp bổ sung ${gap.item_name}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const choices = plan.candidates.filter(row => row.eligible);
  const sourceRow = choices.find(row => row.id === source);
  function changeSource(id: string) {
    setSource(id);
    const spare = choices.find(row => row.id === id)?.spare ?? '0';
    const wanted = /^\d+(?:[.,]\d+)?$/u.test(quantity) ? quantity : plan.quantity;
    setTransfer(asUnits(spare, gap.scale) < asUnits(wanted, gap.scale) ? spare : wanted);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const path = `/supply-gaps/${gap.id}/approve`;
      const result = await sendRetryableCommand<Approval>(path, 'logistics', path, {
        expected_version: gap.version, quantity: quantity.replace(',', '.'), ...(source ? { source_warehouse_id: source } : {}),
        transfer_quantity: source ? transfer.replace(',', '.') : '0', ...(title.trim() ? { drive: { title: title.trim() } } : {}),
      });
      onApproved(result);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'SUPPLY_GAP_STALE') onStale(cause.message);
      else setError(cause instanceof Error ? cause.message : 'Chưa duyệt được đề xuất.');
    } finally { setBusy(false); }
  }
  const step = gap.scale ? decimal(1n, gap.scale) : '1';
  const moved = source ? transfer : '0';
  const drive = quantityFitsScale(quantity, gap.scale) && quantityFitsScale(moved, gap.scale)
    && remainingQuantity(moved, quantity) === '0' ? remainingQuantity(quantity, moved) : null;
  const suffix = unit ? ' (' + unit + ')' : '';
  return <form className="command-form supply-approval" onSubmit={submit}>
    <h3>Duyệt đề xuất</h3>
    <label>Tổng cần bổ sung{suffix}<input type="number" required min={step} max={plan.quantity} step={step}
      value={quantity} onChange={event => {
        const value = event.target.value;
        setQuantity(value);
        if (/^\d+(?:[.,]\d+)?$/u.test(value) && asUnits(value, gap.scale) < asUnits(transfer || '0', gap.scale)) setTransfer(value);
      }} /></label>
    <label>Kho nguồn<select value={source} onChange={event => changeSource(event.target.value)}>
      <option value="">Chỉ quyên góp</option>
      {choices.map(row => <option key={row.id} value={row.id}>{row.name} · Dư {qty(row.spare)}</option>)}
    </select></label>
    <label>Số lượng điều chuyển{suffix}<input type="number" required disabled={!source} min="0" max={sourceRow?.spare ?? '0'} step={step}
      value={transfer} onChange={event => setTransfer(event.target.value)} /></label>
    <p role="status">Cần quyên góp <strong>{drive === null ? '—' : [qty(drive), unit].join(' ')}</strong>
      {drive === '0' && ' · Không cần mở đợt quyên góp'}
    </p>
    {drive !== '0' && <label className="supply-approval__title">Tên đợt quyên góp<textarea rows={2} value={title} maxLength={200} onChange={event => setTitle(event.target.value)} /></label>}
    {error && <p className="notice error" role="alert">{error}</p>}
    <button type="submit" className="button primary" disabled={busy}>{busy ? 'Đang duyệt…' : 'Duyệt đề xuất'}</button>
  </form>;
}
