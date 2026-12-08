import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../../api/client';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import type { CommandSpec } from '../../components/CommandForm';
import { StatusBadge } from '../../components/StatusBadge';
import { ListNav } from '../../components/ui/Pager';
import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { timeLabel } from '../../i18n/labels';
import { formatQuantity } from '../../i18n/quantity';
import './drive-detail.css';

type Line = { item_name: string; unit_name: string; quantity: string };
type Delivery = {
  id: string; public_code: string; donor_name: string; donor_phone: string; status: string; created_at: string;
  declared_items: Line[]; accepted_items: Line[];
};

const lines = (items: Line[] | undefined) => items?.length
  ? items.map((line) => <span key={line.item_name} className="drive-donors__line">{line.item_name}: {formatQuantity(line.quantity)} {line.unit_name}</span>)
  : '—';

/** Who gave what in one drive. Phones arrive already masked from the server. */
export function DriveDonors({ driveId }: { driveId: string }) {
  const [cursor, setCursor, previous, page] = useCursorNav<string>('');
  const [data, setData] = useState<{ items: Delivery[]; more?: boolean; cursor?: string } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setData(null); setError('');
    const params = new URLSearchParams({ drive_id: driveId, limit: String(LIST_PAGE_SIZE) });
    if (cursor) params.set('cursor', cursor);
    api<{ items: Delivery[]; more?: boolean; cursor?: string }>('logistics', `/donation-deliveries?${params}`)
      .then((result) => { if (active) setData(result); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Chưa tải được danh sách người đóng góp.'); });
    return () => { active = false; };
  }, [driveId, cursor]);
  return <section className="drive-donors" aria-label="Người đã đóng góp">
    <h3>Người đã đóng góp</h3>
    {error ? <p className="notice error" role="alert">{error}</p>
      : !data ? <p role="status">Đang tải…</p>
        : !data.items.length ? <p className="muted">Chưa có lượt đóng góp nào.</p>
          : <div className="operations-table-scroll">
            <ResponsiveTable compact={[0, 2, 3]} className="drive-donors-table">
              <thead><tr><th scope="col">Người đóng góp</th><th scope="col">Đã khai báo</th><th scope="col">Đã nhập kho</th><th scope="col">Trạng thái</th></tr></thead>
              <tbody>{data.items.map((delivery) => <tr key={delivery.id}>
                <th scope="row"><strong>{delivery.donor_name}</strong>
                  <small>{delivery.donor_phone} · Mã {delivery.public_code}</small>
                  <small>{timeLabel(delivery.created_at)}</small></th>
                <td>{lines(delivery.declared_items)}</td>
                <td>{lines(delivery.accepted_items)}</td>
                <td><StatusBadge status={delivery.status} /></td>
              </tr>)}</tbody>
            </ResponsiveTable>
          </div>}
    {data && data.items.length > 0 && <ListNav page={page} count={data.items.length} hasNext={Boolean(data.more && data.cursor)} loading={false}
      onPrev={previous} onNext={() => data.cursor && setCursor(data.cursor)} />}
  </section>;
}

/** Pause and close stay out of the way until chosen; each says what it does before asking for the reason. */
export function DriveStatusActions({ id, version, command }: { id: string; version: number; command: (spec: CommandSpec) => ReactNode }) {
  const [choice, setChoice] = useState<'pause' | 'close' | null>(null);
  const pause = choice === 'pause';
  return <section className="drive-status-actions" aria-label="Trạng thái đợt quyên góp">
    <div className="drive-status-actions__buttons">
      <button type="button" className="button secondary" aria-pressed={choice === 'pause'} onClick={() => setChoice(pause ? null : 'pause')}>Tạm dừng đợt</button>
      <button type="button" className="button secondary drive-status-actions__danger" aria-pressed={choice === 'close'} onClick={() => setChoice(choice === 'close' ? null : 'close')}>Đóng đợt</button>
    </div>
    {choice && <div className={`drive-status-actions__panel${pause ? '' : ' is-danger'}`}>
      <p>{pause
        ? 'Đợt ngừng nhận đóng góp mới. Bạn có thể bấm “Tiếp tục đợt” để mở lại.'
        : 'Đợt kết thúc và không mở lại được. Chỉ đóng khi không còn cần nhận thêm.'}</p>
      {command({
        title: pause ? 'Tạm dừng đợt' : 'Đóng đợt',
        hideTitle: true,
        service: 'logistics',
        path: `/donation-drives/${id}/${choice}`,
        version,
        fields: [{ name: 'reason', label: pause ? 'Lý do tạm dừng' : 'Lý do đóng', required: true, maxLength: 500 }],
        warning: pause ? 'Tạm dừng tiếp nhận đóng góp?' : 'Đóng đợt quyên góp này? Đợt đã đóng không mở lại được.',
      })}
    </div>}
  </section>;
}
