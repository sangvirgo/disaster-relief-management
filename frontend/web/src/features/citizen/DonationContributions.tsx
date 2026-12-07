import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { useCursorPages } from '../../api/useCursorPages';
import { LIST_PAGE_SIZE } from '../../api/useCursorNav';
import { Pager } from '../../components/ui/Pager';
import { formatQuantity } from '../../i18n/quantity';

type ContributionItem = {
  item_id: string;
  item_name: string;
  unit_name: string;
  accepted_quantity: string;
};

type Contribution = {
  donor_display_name: string;
  received_at: string;
  items: ContributionItem[];
};

export function DonationContributions({ driveId }: { driveId: string }) {
  const pages = useCursorPages<Contribution>(
    'logistics',
    `/public/donation-drives/${encodeURIComponent(driveId)}/contributions`,
    LIST_PAGE_SIZE,
  );

  return <section className="donation-contributions" aria-labelledby="donation-contributions-title">
    <div className="donation-contributions__heading">
      <div>
        <h3 id="donation-contributions-title">Đóng góp đã tiếp nhận</h3>
        <p>Chỉ hiển thị vật phẩm đã kiểm đếm, duyệt và ghi sổ. Tên được công khai khi người đóng góp đồng ý.</p>
      </div>
    </div>
    {pages.loading && <p role="status" className="muted">Đang tải danh sách đóng góp…</p>}
    {pages.error && <p role="alert" className="notice error">{pages.error}</p>}
    {!pages.loading && !pages.error && pages.items.length === 0 &&
      <p className="donation-contributions__empty">Chưa có vật phẩm nào được ghi sổ cho đợt này.</p>}
    {pages.items.length > 0 && <div className="workspace-table-scroll">
      <ResponsiveTable compact={[0, 2]} className="workspace-table donation-contributions__table">
        <thead><tr>
          <th scope="col">Người đóng góp</th>
          <th scope="col">Vật phẩm và số lượng</th>
          <th scope="col">Ngày tiếp nhận</th>
        </tr></thead>
        <tbody>{pages.items.map((contribution, index) => <tr key={`${contribution.received_at}-${index}`}>
          <th scope="row">{contribution.donor_display_name}</th>
          <td><ul>{contribution.items.map((item) => <li key={item.item_id}>
            <strong>{item.item_name}</strong><span>{formatQuantity(item.accepted_quantity)} {item.unit_name}</span>
          </li>)}</ul></td>
          <td className="workspace-table__time">{new Date(contribution.received_at).toLocaleString('vi-VN')}</td>
        </tr>)}</tbody>
      </ResponsiveTable>
    </div>}
    <Pager page={pages.page} hasNext={pages.hasNext} loading={pages.loading}
      onPrev={pages.prev} onNext={pages.next} count={pages.items.length} noun="lượt đóng góp" />
  </section>;
}
