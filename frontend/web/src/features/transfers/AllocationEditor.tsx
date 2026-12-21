import { useState } from 'react';
import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { Dropdown } from '../../components/ui/Dropdown';
import { ListNav } from '../../components/ui/Pager';
import { itemUnitName } from '../../i18n/units';
import { format, quantityDraft, type Source } from './model';
import type { Edits, planAllocations } from './allocation';

function distanceLabel(source: Source) {
  const km = source.distance_km;
  if (km == null) return 'Chưa rõ khoảng cách';
  return (source.approximate ? '≈ ' : '') +
    (km < 1 ? '< 1' : Math.round(km).toLocaleString('vi-VN')) + ' km';
}

export function AllocationEditor({
  plan,
  edits,
  edit,
}: {
  plan: ReturnType<typeof planAllocations>;
  edits: Edits;
  edit: (next: Edits) => void;
}) {
  const [itemIndex, setIndex] = useState(0);
  const [cursor, go, back, page] = useCursorNav<string>('');
  const { item, rows, total, gap, shortage } = plan.plans[itemIndex];
  const unit = itemUnitName(item.item_id, item.unit_name || item.unit_code);
  // Keep the editor row in place when its warehouse changes, even if the replacement is further away.
  const [order, setOrder] = useState<Record<string, string[]>>({});
  const selected = order[item.item_id] ?? rows.filter(r => Number(r.stock.suggested) > 0).map(r => r.source.id);
  const byId = new Map(rows.map(r => [r.source.id, r]));
  const shown = selected.map(id => byId.get(id)!);
  const unused = rows.filter(r => !selected.includes(r.source.id));
  function updateRow(oldId: string | null, nextId: string | null, quantity: string) {
    const quantities = { ...edits[item.item_id] };
    if (oldId) quantities[oldId] = '0';
    if (nextId) quantities[nextId] = quantity;
    const ids = oldId
      ? selected.flatMap(id => id !== oldId ? [id] : nextId ? [nextId] : [])
      : [...selected, nextId!];
    setOrder({ ...order, [item.item_id]: ids });
    edit({ ...edits, [item.item_id]: quantities });
    if (ids.length <= Number(cursor) && cursor) back();
    if (!oldId && ids.length > Number(cursor) + LIST_PAGE_SIZE) go(String(Number(cursor) + LIST_PAGE_SIZE));
  }
  const visible = shown.slice(Number(cursor), Number(cursor) + LIST_PAGE_SIZE);
  const discrepancy = plan.plans.findIndex((p) => p.gap !== 0 || p.rows.some((r) => r.error));
  const select = (i: number) => {
    setIndex(i);
    go('');
  };
  return (
    <section className="tr-alloc" aria-label="Chia hàng theo kho">
      <div className="tr-row">
        <h3>Phân bổ theo kho</h3>
        <button
          type="button"
          className="button secondary"
          disabled={!Object.keys(edits).length}
          onClick={() => {
            edit({});
            setOrder({});
            go('');
          }}
        >
          Dùng lại đề xuất
        </button>
      </div>
      {plan.plans.length > 1 && (
        <Dropdown
          aria-label="Vật phẩm cần phân bổ"
          value={itemIndex}
          onChange={(e) => select(Number(e.target.value))}
        >
          {plan.plans.map((p, i) => (
            <option key={p.item.item_id} value={i}>
              {p.item.item_name} ·{' '}
              {p.gap > 0
                ? 'Thiếu ' + format(String(p.gap))
                : p.gap < 0
                  ? 'Dư ' + format(String(-p.gap))
                  : 'Đã đủ'}
            </option>
          ))}
        </Dropdown>
      )}
      <p role="status">
        <strong>{item.item_name}</strong> · Đã phân bổ {format(String(total))}/
        {format(item.quantity)} {unit}
        {gap !== 0 && (
          <strong className="tr-alert">
            {' '}
            · {gap > 0 ? 'Thiếu' : 'Dư'} {format(String(Math.abs(gap)))} {unit}
          </strong>
        )}
      </p>
      <p className="muted">
        Ưu tiên kho gần nhất ngoài vùng chiến dịch đang hoạt động. Dấu ≈ chỉ khoảng cách ước tính.
      </p>
      {shortage > 0 && (
        <p role="alert">
          Các kho phù hợp còn thiếu {format(String(shortage))} {unit}. Kiểm tra lại sau khi có thêm
          hàng hoặc hủy yêu cầu để lập lại.
        </p>
      )}
      {!!shown.length && (
        <table>
          <thead>
            <tr>
              <th>Kho hỗ trợ</th>
              <th>Khả dụng</th>
              <th>Phân bổ</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(({ source: s, stock, current, error }, i) => (
              <tr key={item.item_id + ':' + (Number(cursor) + i)}>
                <th scope="row">
                  <Dropdown
                    aria-label={'Kho hỗ trợ dòng ' + (Number(cursor) + i + 1) + ': ' + s.name}
                    value={s.id}
                    onChange={e => {
                      const id = e.target.value;
                      if (id !== s.id) updateRow(s.id, id || null, current);
                    }}
                  >
                    {rows.filter(r => r.source.id === s.id || !selected.includes(r.source.id)).map(r => (
                      <option key={r.source.id} value={r.source.id}>
                        {r.source.name} · {distanceLabel(r.source)}
                        {r.source.id !== s.id && ' · Còn ' + format(r.stock.available) + ' ' + unit}
                      </option>
                    ))}
                  </Dropdown>
                </th>
                <td>{format(stock.available)}</td>
                <td>
                  <input
                    inputMode={item.unit_scale ? 'decimal' : 'numeric'}
                    value={current}
                    aria-invalid={!!error}
                    aria-label={item.item_name + ' từ ' + s.name}
                    onChange={(e) =>
                      edit({
                        ...edits,
                        [item.item_id]: { ...edits[item.item_id], [s.id]: quantityDraft(current, e.target.value) },
                      })
                    }
                  />
                  {error && <small className="tr-alert">{error}</small>}
                </td>
                <td>
                  <button type="button" className="button secondary tr-remove"
                    aria-label={'Xóa ' + s.name} onClick={() => updateRow(s.id, null, '0')}>
                    Xóa
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <ListNav
        page={page}
        count={visible.length}
        noun="kho"
        hasNext={Number(cursor) + LIST_PAGE_SIZE < shown.length}
        onNext={() => go(String(Number(cursor) + LIST_PAGE_SIZE))}
        onPrev={back}
      />
      {unused.length > 0 && (
        <button
          className="button secondary"
          type="button"
          onClick={() => {
            const next = unused[0];
            updateRow(null, next.source.id, String(Math.min(Number(next.stock.available), Math.max(0, gap))));
          }}
        >
          Thêm kho hỗ trợ
        </button>
      )}
      {plan.allocations.length > 30 && <p role="alert">Chọn tối đa 30 kho cho mỗi yêu cầu.</p>}
      {discrepancy >= 0 && discrepancy !== itemIndex && (
        <button type="button" className="button secondary" onClick={() => select(discrepancy)}>
          Kiểm tra phân bổ {plan.plans[discrepancy].item.item_name}
        </button>
      )}
      {plan.valid && (
        <p role="status">
          Đủ {plan.plans.length} loại vật phẩm từ {plan.allocations.length} kho. Mỗi kho nhận một
          phiếu riêng.
        </p>
      )}
    </section>
  );
}
