import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeResolvedRequest, verifyAndPrioritize, verifyRequest } from '../src/features/coordinator/verificationPriority.ts';
import { waitForResolution } from '../src/features/coordinator/waitForResolution.ts';

test('manual verification and priority use fresh versions at every stage', async () => {
  const states = [{ status: 'SUBMITTED', version: 3 }, { status: 'VERIFYING', version: 4 }, { status: 'VERIFIED', version: 5 }];
  const calls: { path: string; body?: Record<string, unknown> }[] = [];
  await verifyAndPrioritize(async <T>(path: string, body?: Record<string, unknown>) => {
    calls.push({ path, body }); return (body ? {} : states.shift()) as T;
  }, 'sos', { basis: 'EVIDENCE_REVIEWED', reason: 'Đã đối chiếu', source_refs: { evidence_ids: ['image'] } }, { priority: 'P1' });
  assert.deepEqual(calls.filter(call => call.body).map(call => [call.path, call.body?.expected_version]), [
    ['/requests/sos/start-verification', 3], ['/requests/sos/verify', 4], ['/requests/sos/triage', 5],
  ]);
  assert.deepEqual(calls[3].body?.source_refs, { evidence_ids: ['image'] });
});
test('verification can finish before a coordinator chooses priority', async () => {
  const states = [{ status: 'SUBMITTED', version: 3 }, { status: 'VERIFYING', version: 4 }, { status: 'VERIFIED', version: 5 }];
  const commands: Array<[string, Record<string, unknown>]> = [];
  const result = await verifyRequest(async <T>(path: string, body?: Record<string, unknown>) => {
    if (body) { commands.push([path, body]); return {} as T; }
    return states.shift() as T;
  }, 'relief', { basis: 'EVIDENCE_REVIEWED', reason: 'Đã đối chiếu vị trí và nhu cầu cứu trợ.' });
  assert.equal(result.status, 'VERIFIED');
  assert.deepEqual(commands, [
    ['/requests/relief/start-verification', { expected_version: 3 }],
    ['/requests/relief/verify', { expected_version: 4, basis: 'EVIDENCE_REVIEWED', reason: 'Đã đối chiếu vị trí và nhu cầu cứu trợ.' }],
  ]);
});

test('retry after successful verification sends only triage', async () => {
  const commands: string[] = [];
  await verifyAndPrioritize(async <T>(path: string, body?: Record<string, unknown>) => {
    if (body) commands.push(path); return { status: 'VERIFIED', version: 8 } as T;
  }, 'sos', {}, { priority: 'P2' });
  assert.deepEqual(commands, ['/requests/sos/triage']);
});
test('a failed verification never submits priority', async () => {
  const commands: string[] = [];
  await assert.rejects(verifyAndPrioritize(async <T>(path: string, body?: Record<string, unknown>) => {
    if (body) { commands.push(path); throw new Error('Không đủ căn cứ xác minh'); }
    return { status: 'VERIFYING', version: 1 } as T;
  }, 'sos', {}, { priority: 'P1' }), /Không đủ căn cứ/);
  assert.deepEqual(commands, ['/requests/sos/verify']);
});
test('changed or terminal SOS cannot be assigned a priority by this flow', async () => {
  await assert.rejects(verifyAndPrioritize(async <T>() => ({ status: 'CLOSED', version: 9 }) as T, 'sos', {}, {}), /đổi trạng thái/);
});
test('completion waits through pending states until the operation is completed', async () => {
  const states = ['PENDING', 'PENDING', 'COMPLETED']; let pauses = 0;
  const state = await waitForResolution(async () => ({ state: states.shift()! }), async () => { pauses++; }, new AbortController().signal);
  assert.equal(state, 'COMPLETED'); assert.equal(pauses, 2);
});
test('aborted operation is not reported as completed', async () => {
  assert.equal(await waitForResolution(async () => ({ state: 'ABORTED' }), async () => {}, new AbortController().signal), 'ABORTED');
});
test('pending timeout and an unmounted form cannot report completion', async () => {
  await assert.rejects(waitForResolution(async () => ({ state: 'PENDING' }), async () => {}, new AbortController().signal, 2), /chưa hoàn tất/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(waitForResolution(async () => ({ state: 'COMPLETED' }), async () => {}, controller.signal), /dừng theo dõi/);
});
test('completion closes the settled SOS with its latest version; closed retries do not repeat the command', async () => {
  const commands: unknown[] = [];
  await closeResolvedRequest(async <T>(_path: string, body?: Record<string, unknown>) => {
    if (body) commands.push(body); return { status: 'RESOLVED', version: 12 } as T;
  }, 'sos');
  assert.deepEqual(commands, [{ expected_version: 12 }]);
  await closeResolvedRequest(async <T>(_path: string, body?: Record<string, unknown>) => {
    assert.equal(body, undefined); return { status: 'CLOSED', version: 13 } as T;
  }, 'sos');
});
test('completion never closes a request while resolution is still pending', async () => {
  await assert.rejects(closeResolvedRequest(async <T>() => ({ status: 'RESOLVING', version: 11 }) as T, 'sos'), /chưa xử lý xong/);
});

test('concurrent completion is successful only after verifying the SOS is actually closed', async () => {
  let reads = 0;
  await closeResolvedRequest(async <T>(_path: string, body?: Record<string, unknown>) => {
    if (body) throw new Error('VERSION_CONFLICT');
    return { status: reads++ ? 'CLOSED' : 'RESOLVED', version: 12 } as T;
  }, 'sos');
});
