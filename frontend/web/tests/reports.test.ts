import assert from 'node:assert/strict';
import test from 'node:test';
import { quantityCell, reportLayout, reportRows, workbook } from '../src/features/reports/report.ts';

test('grouped downloads distinguish totals from detail and preserve the print data', () => {
  const rows = [['Đội', 'Tổng', 2], ['Đội', 'Sẵn sàng', 2], ['SOS', 'Tổng', 0]];
  const layout = reportLayout({
    title: 'Ứng cứu', headers: ['Nhóm', 'Phân loại', 'Số lượng'],
    grouped: true, numericColumns: [2], rows,
  });
  assert.deepEqual(layout.columns.map(column => column.numeric), [false, false, true]);
  assert.deepEqual(layout.lines.map(line => line.total), [true, false, true]);
  assert.deepEqual(layout.lines[1].values, ['1.1', 'Sẵn sàng', 2]);
  assert.equal(rows[1][0], 'Đội');
  assert.equal(layout.lines[2].values[2], 0);
});

test('group reports retain units separately from numeric quantities', () => {
  const layout = reportLayout({
    title: 'Báo cáo vận hành', headers: ['Nhóm', 'Phân loại', 'Đơn vị tính', 'Số lượng'],
    grouped: true, numericColumns: [3],
    rows: [['Quyên góp', 'Tổng', 'Đợt', 2], ['Quyên góp', 'Đang mở', 'Đợt', 2]],
  });
  assert.equal(layout.units, 2);
  assert.deepEqual(layout.lines[1].values, ['1.1', 'Đang mở', 'Đợt', 2]);
  assert.deepEqual(layout.columns.map(column => column.numeric), [false, false, false, true]);
});

test('export walks both cursor contracts from the first page', async () => {
  const rows = await reportRows(async cursor => {
    if (!cursor) return { items: [1], next_cursor: 'a' };
    if (cursor === 'a') return { items: [2], more: true, cursor: 'b' };
    return { items: [3], more: false, cursor: 'b' };
  });
  assert.deepEqual(rows, [1, 2, 3]);
});

test('export rejects incomplete data and repeated cursors', async () => {
  await assert.rejects(reportRows(async () => ({ items: [], more: true })), /Thiếu trang/);
  await assert.rejects(reportRows(async () => ({ items: [], next_cursor: 'a' })), /bị lặp/);
  await assert.rejects(reportRows(async cursor => {
    if (cursor) throw new Error('Không có quyền');
    return { items: [1], next_cursor: 'a' };
  }), /Không có quyền/);
});

test('reconciliation distinguishes zero from missing values and generates an XLSX archive', async () => {
  assert.equal(quantityCell('0'), 0);
  assert.equal(quantityCell(null), '—');
  assert.equal(quantityCell('12.5'), 12.5);
  const file = await workbook({
    title: 'Đối soát kho', headers: ['Vật phẩm', 'Số lượng'],
    rows: [['Nước uống', 0], ['=1+2', 12.5]],
  });
  assert.equal(await file.slice(0, 2).text(), 'PK');
  assert.match(await file.text(), /xl\/worksheets\/sheet1.xml/);
});
