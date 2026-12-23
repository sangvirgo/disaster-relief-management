import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../src/api/client.ts';
import { accountDetails, operationsDetails, responseDetails, withDetails, type Load } from '../src/features/reports/dashboardDetails.ts';
import { workbook } from '../src/features/reports/report.ts';

const lists: Record<string, any[]> = {
  '/warehouses': [
    { id: 'w1', name: 'Kho Bắc', status: 'ACTIVE', created_at: '2026-12-01T00:00:00Z' },
    { id: 'w2', name: 'Kho Nam', status: 'INACTIVE', created_at: '2026-12-01T00:00:00Z' },
    { id: 'w3', name: 'Kho Trống', status: 'ACTIVE', created_at: '2026-12-01T00:00:00Z' },
  ],
  '/stock': [
    { warehouse_id: 'w1', item_id: 'i1', item_name: 'Gạo', item_type: 'Lương thực', unit: 'kg', on_hand: '0.1', reserved: '0', available: '0.1' },
    { warehouse_id: 'w2', item_id: 'i1', item_name: 'Gạo', item_type: 'Lương thực', unit: 'kg', on_hand: '0.2', reserved: '0.2', available: '0' },
  ],
  '/donation-deliveries': [{ public_code: 'QG1', drive_title: 'Đợt 1', warehouse_name: 'Kho Bắc', status: 'POSTED', created_at: '2026-12-02T00:00:00Z',
    donor_name: 'Người tặng', donor_phone: '09******12', declared_items: [{ item_name: 'Gạo', unit_name: 'kg', quantity: '5' }], accepted_items: [] }],
  '/requests': [
    { id: 'r1', tracking_code: 'SOS1', status: 'VERIFIED', category: 'FLOOD', campaign_id: 'c1', needs_rescue: true, people_affected: null,
      reporter_contact_phone: '******1234', approx_location: { longitude: 106.123, latitude: 10.456 } },
    { id: 'r2', tracking_code: 'SOS2', status: 'CLOSED', category: 'FLOOD', campaign_id: 'c1', needs_relief_supplies: true, people_affected: 3 },
  ],
  '/campaigns': [{ id: 'c1', name: 'Chiến dịch 1', status: 'ACTIVE' }],
  '/users': [{ display_name: 'An', username: 'an', role_codes: ['WAREHOUSE_STAFF'], status: 'ACTIVE', created_at: '2026-12-01T00:00:00Z' }],
};
const calls: string[] = [];
const load: Load = async (_service, path) => {
  calls.push(path);
  const url = new URL(path, 'http://x');
  const rows = lists[url.pathname] ?? [];
  const at = Number(url.searchParams.get('cursor') ?? 0);
  return { items: rows.slice(at, at + 1), more: at + 1 < rows.length, cursor: String(at + 1) };
};
const section = (details: Awaited<ReturnType<Load>> | any, title: string) => details.sections.find((item: any) => item.title === title);

test('operations export lists every warehouse, including empty ones, with the items it holds', async () => {
  const details = await operationsDetails(load, { intake: true, reviews: false, lowThreshold: 50 });
  assert.deepEqual(section(details, 'Danh sách kho').rows.map((row: any[]) => row.slice(0, 6)), [
    ['Kho Bắc', 'Đang hoạt động', 1, 0, 1, 0], ['Kho Nam', 'Ngừng hoạt động', 1, 0, 0, 1], ['Kho Trống', 'Đang hoạt động', 0, 0, 0, 0],
  ]);
  assert.deepEqual(section(details, 'Tồn kho theo từng kho').rows, [
    ['Kho Bắc', 'Gạo', 'Lương thực', 'kg', 0.1, 0, 0.1, 'Sắp hết hàng'],
    ['Kho Nam', 'Gạo', 'Lương thực', 'kg', 0.2, 0.2, 0, 'Hết hàng'],
    ['Kho Trống', 'Chưa có vật phẩm', '—', '—', 0, 0, 0, '—'],
  ]);
  assert.deepEqual(section(details, 'Tổng tồn theo vật phẩm').rows, [['Gạo', 'Lương thực', 'kg', 2, 0.3, 0.2, 0.1]]);
  assert.deepEqual(section(details, 'Hàng quyên góp').rows[0].slice(5), ['Gạo', 'kg', 5, '—']);
  assert.equal(section(details, 'Khiếu nại quyên góp'), undefined);
  assert.doesNotMatch(JSON.stringify(details), /Người tặng|09\*/);
});

test('response export separates open from closed SOS and leaves out phones and coordinates', async () => {
  const details = await responseDetails(load, false);
  assert.equal(section(details, 'SOS đang mở').rows[0][0], 'SOS1');
  assert.equal(section(details, 'SOS đã kết thúc').rows[0][0], 'SOS2');
  assert.deepEqual(section(details, 'Chiến dịch').rows[0].slice(4, 6), [1, 2]);
  assert.doesNotMatch(JSON.stringify(details), /1234|106\.123|10\.456/);
});

test('administrators never request SOS lists; accounts show Vietnamese roles', async () => {
  calls.length = 0;
  await responseDetails(load, true);
  assert.ok(calls.every((path) => !/requests|campaigns|needs/.test(path)));
  assert.equal((await accountDetails(load)).sections[0].rows[0][2], 'Thủ kho');
});

test('a forbidden list is named in the note, while any other failure stops the export', async () => {
  const failing = (status: number): Load => (service, path) =>
    path.startsWith('/transfers') ? Promise.reject(new ApiError('X', status, 'lỗi')) : load(service, path);
  const scope = { intake: false, reviews: false };
  const details = await operationsDetails(failing(403), scope);
  assert.match(withDetails('', details).note, /không có quyền xem: điều chuyển giữa các kho/);
  await assert.rejects(operationsDetails(failing(500), scope), ApiError);
});

test('each detail table has its own worksheet, including empty tables', async () => {
  const details = await operationsDetails(load, { intake: true, reviews: true });
  const names = details.sections.map(({ title }) => title);
  assert.equal(new Set(names.map((name) => name.slice(0, 31))).size, names.length);
  for (const { headers, rows } of details.sections) for (const row of rows) assert.equal(row.length, headers.length);
  const file = await workbook({ title: 'Báo cáo vận hành', headers: ['A', 'B'], rows: [['x', 1]], ...withDetails('', details) });
  assert.match(await file.text(), new RegExp(`xl/worksheets/sheet${details.sections.length + 1}.xml`));
});
