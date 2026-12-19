import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { watchTracking } from '../src/features/citizen/watchTracking.ts';

test('the account stream refreshes again for a change during a pending snapshot and stops on logout', async (t) => {
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  t.after(() => { Reflect.deleteProperty(navigator, 'onLine'); });
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const win = Object.assign(new EventTarget(), { clearTimeout, setTimeout });
  Object.assign(globalThis, { document: doc, window: win });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
    Reflect.deleteProperty(globalThis, 'window');
  });

  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  const path = '/api/v1/response/notices/updates';
  const request = t.mock.method(globalThis, 'fetch', async () =>
    new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } }));
  const received: number[] = [];
  let reads = 0;
  let resume!: () => void;
  const first = new Promise<void>(resolve => { resume = resolve; });
  const stop = watchTracking(async () => {
    if (++reads === 1) await first;
    return reads;
  }, result => received.push(result), undefined, path);
  const send = (data: string) => controller.enqueue(new TextEncoder().encode(data));
  send('data: ready\n\n');
  await tick();
  send(': keepalive\n\ndata: cha');
  send('nged\n\n');
  await tick();
  assert.equal(reads, 1);
  resume();
  await tick();
  assert.deepEqual(received, [1, 2]);
  const [url, options] = request.mock.calls[0]!.arguments;
  assert.equal(url, path);
  assert.equal(options?.credentials, 'include');
  assert.equal(new Headers(options?.headers).has('X-Tracking-Code'), false);
  stop();
  assert.equal(options?.signal?.aborted, true);
  controller.close();
});
