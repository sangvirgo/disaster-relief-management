import { DetailRecordTable } from './ui/DetailRecordTable';

export type RecountLine = {
  item_id: string;
  item_name: string;
  unit_name: string;
  counted_quantity: string;
  accepted_quantity: string;
  original_quantity: string;
  booked_quantity: string;
};

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 });
const signed = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3, signDisplay: 'exceptZero' });

export function ReceiptRecount({ lines, recordKey }: { lines: RecountLine[]; recordKey: string }) {
  if (!lines.length) return null;
  const mismatch = lines.some(line => Number(line.booked_quantity) !== Number(line.accepted_quantity));
  return <section className="receipt-recount" aria-label="Kết quả đếm lại sau khiếu nại">
    <h3>Kết quả đếm lại sau khiếu nại</h3>
    <DetailRecordTable recordKey={recordKey + '-recount'} columns={['Vật phẩm', 'Ghi sổ ban đầu', 'Đếm lại', 'Thay đổi tồn', 'Chốt tiếp nhận']}
      compact={[0, 3, 4]} noun="vật phẩm" empty="Chưa có kết quả đếm lại."
      rows={lines.map(line => {
        const quantity = (value: string) => number.format(Number(value)) + ' ' + line.unit_name;
        const delta = Number(line.booked_quantity) - Number(line.original_quantity);
        return { id: line.item_id, cells: [
          line.item_name, quantity(line.original_quantity), quantity(line.counted_quantity),
          signed.format(delta) + ' ' + line.unit_name,
          <strong>{quantity(line.accepted_quantity)}</strong>,
        ] };
      })} />
    {mismatch && <p className="notice warning" role="status">Số đã ghi sổ còn chênh lệch với kết quả đếm lại. Kho cần đối soát.</p>}
  </section>;
}
