import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { availabilityBlock, canCarryTransfers, pickupLines, pickupQuantity, transferFeedback } from '../src/features/volunteer/utils/transport.ts';
import { incidentError } from '../src/utils/formValidation.ts';

test('TC-17 only active APP leaders with a volunteer grant see the carrier queue', () => {
  const team = { status: 'ACTIVE', reporting_mode: 'APP' };
  assert.equal(canCarryTransfers(team, true, true), true);
  assert.equal(canCarryTransfers(team, false, true), false);
  assert.equal(canCarryTransfers(team, true, false), false);
  assert.equal(canCarryTransfers({ ...team, status: 'INACTIVE' }, true, true), false);
  assert.equal(canCarryTransfers({ ...team, reporting_mode: 'COORDINATOR' }, true, true), false);
});

test('TC-17 transfer duty blocks both switches without blocking pauses during an accepted SOS', () => {
  const team = { id: 'mine', busy: true };
  const mission = { team, status: 'ACCEPTED' };
  for (const available of [true, false]) {
    assert.match(availabilityBlock(team, [], available), /liên kho/);
    assert.match(availabilityBlock(team, [{ ...mission, team: { id: 'other' } }], available), /liên kho/);
    assert.equal(availabilityBlock({ ...team, busy: false }, [], available), null);
  }
  assert.equal(availabilityBlock(team, [mission], true), null);
  assert.match(availabilityBlock(team, [mission], false), /kết thúc/);
  assert.match(availabilityBlock(team, [{ ...mission, status: 'OFFERED' }], true), /lời mời/);
});

test('TC-17 pickup accepts zero, unit precision and decimal commas, rejects over-limit counts', () => {
  assert.equal(pickupQuantity('0', 0), '0');
  assert.equal(pickupQuantity('0002,100', 1), '2.1');
  assert.equal(pickupQuantity('9999.000', 3), '9999');
  assert.equal(pickupQuantity('1.01', 1), null);
  for (const invalid of ['', '-1', '1e2', '9999.001', '1.1111', '0,0,1']) {
    assert.equal(pickupQuantity(invalid, 3), null);
  }
});

test('TC-17 only replenishment pickups support 15 integer digits and exact thousandths', () => {
  const slip = { lines: [{ item_id: 'water', item_name: 'Nước', unit_scale: 3 }] };
  assert.match(pickupLines(slip, ['10000']).error, /9\.999/);
  const proposal = { ...slip, supply_gap_id: 'gap' };
  for (const fraction of ['001', '002']) {
    assert.deepEqual(pickupLines(proposal, ['999999999999999,' + fraction]).lines,
      [{ item_id: 'water', quantity: '999999999999999.' + fraction }]);
  }
  assert.match(pickupLines(proposal, ['1000000000000000']).error, /15 chữ số/);
  assert.match(pickupLines(proposal, ['10000.0001']).error, /3 chữ số/);
});

test('TC-17 pickup validates every page and a mismatch stays available for recount', () => {
  const lines = Array.from({ length: 30 }, (_, i) => ({
    item_id: String(i), item_name: 'Hàng ' + i, unit_scale: 0, issued_quantity: '1', team_quantity: null,
  }));
  const slip = { status: 'ACCEPTED', lines };
  const counts = Array(30).fill('1');
  counts[24] = '1.2';
  assert.match(pickupLines(slip, counts).error, /Hàng 24/);
  counts[24] = '0';
  assert.deepEqual(pickupLines(slip, counts).lines[24], { item_id: '24', quantity: '0' });
  assert.match(transferFeedback(slip), /Đã nhận nhiệm vụ/);
  lines[24].team_quantity = '0';
  assert.match(transferFeedback(slip), /kiểm đếm lại/);
  assert.match(transferFeedback({ status: 'PICKED_UP' }), /chờ kho/);
  assert.match(transferFeedback({ status: 'RESERVED' }), /từ chối/);
  assert.match(transferFeedback({ status: 'ARRIVED' }), /mã QR/);
});

test('TC-17 read acknowledgement uses the displayed version and retries keep the command key', async () => {
  const source = readFileSync(new URL('../src/api/logisticsApi.ts', import.meta.url), 'utf8');
  const calls = [];
  const apiClient = {
    async get(...args) { calls.push(args); return { data: { count: 3 } }; },
    async post(...args) { calls.push(args); return { data: { status: 'ACCEPTED' } }; },
  };
  const exports = {};
  runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: () => ({ apiClient }) });
  const api = exports.LogisticsApi;
  for (const action of ['accept', 'reject', 'pickup', 'arrive']) {
    const payload = { expected_version: 3 };
    if (action === 'pickup') Object.assign(payload, { handover_code: '000037', lines: [{ item_id: 'water', quantity: '10000' }] });
    if (action === 'reject') payload.reason = 'Đường ngập';
    await api.updateTransfer('child', action, payload, 'key-' + action);
    assert.deepEqual(JSON.parse(JSON.stringify(calls.pop())), [
      '/logistics/transfers/child/' + action, payload, { headers: { 'Idempotency-Key': 'key-' + action } },
    ]);
  }
  await api.getTransferHandover('a');
  await api.getTransfer('a');
  await api.getTransfers(20, 'cursor', 'DC-000123');
  assert.equal(await api.getPendingTransferCount(), 3);
  await api.markTransferSeen('a', 4);
  const body = { expected_version: 4, reason: 'Đường ngập' };
  for (let i = 0; i < 2; i++) await api.updateTransfer('a', 'reject', body, 'retry-key');
  const command = ['/logistics/transfers/a/reject', body, { headers: { 'Idempotency-Key': 'retry-key' } }];
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['/logistics/transfers/a/handover-code'],
    ['/logistics/transfers/a'],
    ['/logistics/transfers', { params: { limit: 20, cursor: 'cursor', q: 'DC-000123' } }],
    ['/logistics/transfers/pending/count'],
    ['/logistics/transfers/a/seen', { expected_version: 4 }],
    command, command,
  ]);
});

test('SELF and PROXY accept catalog additions and a one-line Vietnamese incident name', () => {
  assert.equal(incidentError('NEW_CODE', ''), undefined);
  assert.equal(incidentError('OTHER', 'Vỡ đê'), undefined);
  assert.equal(incidentError('OTHER', 'Đ'.repeat(60)), undefined);
  assert.match(incidentError('', ''), /chọn/);
  assert.match(incidentError('OTHER', 'Đ'.repeat(61)), /60/);
  assert.match(incidentError('OTHER', 'Ngập\nlụt'), /một dòng/);
  assert.match(incidentError('OTHER', '...'), /chữ cái/);
});
