import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { trackingOutcomeMessage } from '../src/features/tracking/trackingOutcomeMessage.ts';
import { mergeTimeline } from '../src/features/tracking/mergeTimeline.ts';
import { createEvidenceLinks } from '../src/utils/evidenceLinks.ts';
import { reportActions } from '../src/features/tracking/reportActions.ts';

test('a saved SOS receipt is recoverable and never becomes the next send command', async () => {
  const { outputText } = ts.transpileModule(
    readFileSync(new URL('../src/utils/secureStore.ts', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  );
  const stored = new Map();
  const module = { exports: {} };
  let sequence = 0;
  runInNewContext(outputText, {
    exports: module.exports,
    require: (name) => ({
      'expo-secure-store': {
        getItemAsync: async (key) => stored.get(key) ?? null,
        setItemAsync: async (key, value) => stored.set(key, value),
        deleteItemAsync: async (key) => stored.delete(key),
      },
      'expo-crypto': {
        randomUUID: () => `key-${++sequence}`,
        getRandomBytesAsync: async (size) => new Uint8Array(size),
      },
      'react-native': { Platform: { OS: 'android' } },
    })[name],
  });
  const { StorageService: storage } = module.exports;
  const payload = { description: 'Nước đã lên tầng một' };
  for (const [mode, actor] of [['SOS', null], ['SOS', 'reporter'], ['ProxySOS', 'reporter']]) {
    await storage[`savePending${mode}`](actor, { trackingCode: 'OLD-CODE' });
    assert.equal((await storage[`getPending${mode}`](actor)).trackingCode, 'OLD-CODE');

    const command = await storage[`getOrCreatePending${mode}`](payload, actor);
    assert.equal(command.trackingCode, undefined);
    const retry = await storage[`getOrCreatePending${mode}`](payload, actor);
    assert.equal(retry.idempotencyKey, command.idempotencyKey);
    assert.equal(retry.trackingSecret, command.trackingSecret);
    await assert.rejects(
      storage[`getOrCreatePending${mode}`]({ description: 'Thông tin khác' }, actor),
      /MUST_BE_RESUMED/,
    );
  }
});

test('UC-01 grouped updates follow the rescue root even when relief remains open', () => {
  const report = {
    can_supplement: true, status: 'IN_PROGRESS', version: 5,
    branch_progress: { rescue: { status: 'SUBMITTED' }, relief: { status: 'IN_PROGRESS' } },
  };
  assert.equal(reportActions(report).kind, 'REPORT_UPDATE');
  assert.equal(reportActions(report).addableNeed, null);
  assert.match(reportActions(report).safeWarning, /cứu hộ và cứu trợ/);
  report.branch_progress.rescue.status = 'VERIFIED';
  assert.equal(reportActions(report).kind, 'SUPPLEMENT');
  assert.equal(reportActions(report).canUpdate, true);
  for (const status of ['RESOLVING', 'RESOLVED', 'CLOSED', 'CANCELLED', 'DUPLICATE', 'REJECTED']) {
    report.branch_progress.rescue.status = status;
    assert.equal(reportActions(report).canUpdate, false, status);
    assert.equal(reportActions(report).isUpdateWindowOpen, false, status);
  }
});

test('ordinary and legacy split reports keep their own needs and respect server permissions', () => {
  const report = { status: 'VERIFYING', can_supplement: true, current_needs_rescue: true, current_needs_relief_supplies: false };
  assert.equal(reportActions(report).addableNeed, 'RELIEF');
  assert.equal(reportActions({ ...report, split_requests: [{ need: 'RELIEF', status: 'TRIAGED' }] }).addableNeed, null);
  assert.equal(reportActions({ ...report, current_needs_rescue: false, current_needs_relief_supplies: true }).addableNeed, 'RESCUE');
  assert.match(reportActions(report).safeWarning, /Các SOS khác vẫn giữ nguyên/);
  report.can_supplement = false;
  assert.equal(reportActions(report).isUpdateWindowOpen, true);
  assert.equal(reportActions(report).canUpdate, false);
  assert.equal(reportActions(report).addableNeed, null);
});

test('an acknowledged safe report reflects the current SOS status', () => {
  assert.equal(
    trackingOutcomeMessage('CANCELLED', 'SAFE'),
    'Bạn đã báo: Đã an toàn. SOS đã được hủy.',
  );
  assert.match(trackingOutcomeMessage('IN_PROGRESS', 'SAFE'), /Đang xử lý việc hủy SOS/);
  assert.match(trackingOutcomeMessage('IN_PROGRESS', 'SENT_BY_MISTAKE'), /Điều phối viên sẽ kiểm tra/);
  assert.match(trackingOutcomeMessage('CLOSED', 'SENT_BY_MISTAKE'), /Hồ sơ SOS đã kết thúc/);
});

const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('mission files appear in the gallery but never consume reporter slots or bytes', () => {
  const screen = source('../src/features/tracking/screens/SOSTrackingScreen.tsx');
  assert.match(screen, /title="Người báo SOS" items=\{uploadedEvidence\}\s+trackingCode=\{data.tracking_code\}/);
  assert.match(screen, /title="Minh chứng của đội" items=\{missionEvidence\}\s+trackingCode=\{data.tracking_code\}/);
  assert.match(screen, /trackingEvidence = \[\.\.\.missionEvidence, \.\.\.uploadedEvidence\]/);
  assert.match(screen, /evidenceCount = uploadedEvidence.length \+ selectedImages.length/);
  assert.match(screen, /totalBytes = uploadedEvidence.reduce/);
});

test('linked SOS use the tracking lookup and isolate unsent evidence across codes', () => {
  const screen = source('../src/features/tracking/screens/SOSTrackingScreen.tsx');
  assert.match(screen, /fetchTrackingData\(link\.tracking_code\)/);
  const reset = screen.slice(screen.indexOf('if (changingRequest)'), screen.indexOf('if (!normalizedCode)'));
  for (const statement of ['setSelectedImages([])', 'setPreviewImage(null)', 'setPendingSupplementCommand(null)', 'setUploadedEvidence([])']) {
    assert.ok(reset.includes(statement), statement);
  }
  assert.match(screen, /const watchedCode = data\?\.tracking_code;/);
  assert.match(screen, /getEvidenceDownloadUrl\(id, watchedCode\),\s*\), \[watchedCode\]\)/);
  assert.match(screen, /evidenceLinks\.get\(evidence\.id\);\s*if \(lookup\.current\.code !== data\.tracking_code\) return;/);
});

test('live tracking preserves older pages and deduplicates the overlap', () => {
  const event = (minute, event_type) => ({ event_type, public_text_code: event_type, occurred_at: `2026-12-13T04:${minute}:00Z` });
  const received = event('01', 'RECEIVED');
  const verified = event('02', 'REQUEST_VERIFIED');
  const accepted = event('03', 'MISSION_ACCEPTED');
  const result = mergeTimeline([received, verified], [verified, accepted]);
  assert.equal(result.overlaps, true);
  assert.deepEqual(result.items, [accepted, verified, received]);
  assert.deepEqual(mergeTimeline([received], [accepted]), { items: [accepted, received], overlaps: false });
  const older = event('00', 'SUBMITTED');
  assert.deepEqual(mergeTimeline(result.items, [received, older]).items, [accepted, verified, received, older]);
  assert.deepEqual(mergeTimeline([accepted], [accepted, accepted]).items, [accepted, accepted]);
});

test('evidence links are scoped to a lookup, share in-flight reads and expire before the signed URL', async () => {
  let now = 0;
  let calls = 0;
  const sign = async (id) => ({ url: id + ++calls, expires_in: 60 });
  const links = createEvidenceLinks(sign, () => now);
  const first = links.get('photo');
  assert.equal(links.get('photo'), first);
  await first;
  now = 54000;
  assert.equal(links.get('photo'), first);
  now = 55000;
  assert.equal((await links.get('photo')).url, 'photo2');
  links.discard('photo');
  assert.equal((await links.get('photo')).url, 'photo3');
  assert.equal((await createEvidenceLinks(sign).get('photo')).url, 'photo4');
});

test('a failed video link can be requested again on tap', async () => {
  let calls = 0;
  const links = createEvidenceLinks(async () => {
    if (++calls === 1) throw Error('offline');
    return { url: 'video', expires_in: 60 };
  });
  await assert.rejects(links.get('video'), /offline/);
  assert.equal((await links.get('video')).url, 'video');
});

test('web evidence forms send file bytes rather than a native URI descriptor', async () => {
  const { outputText } = ts.transpileModule(source('../src/api/evidenceForm.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  runInNewContext(outputText, {
    exports: module.exports,
    require: () => ({ Platform: { OS: 'web' } }),
    fetch: async () => new Response(new Uint8Array([1, 2, 3])),
    FormData, File,
  });
  const body = await module.exports.evidenceForm({ uri: 'blob:mock', name: 'evidence.png', type: 'image/png' });
  const file = body.get('file');
  assert.equal(file.name, 'evidence.png');
  assert.equal(file.type, 'image/png');
  assert.deepEqual(Array.from(new Uint8Array(await file.arrayBuffer())), [1, 2, 3]);
});

test('late GPS results preserve a manual pin and an old cache is ignored', async () => {
  const { outputText } = ts.transpileModule(source('../src/hooks/useLocation.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  const state = [];
  const started = Promise.withResolvers();
  const latestFix = Promise.withResolvers();
  const coords = { latitude: 21, longitude: 105, accuracy: 20 };
  runInNewContext(outputText, {
    exports: module.exports,
    setTimeout, clearTimeout,
    require: (name) => name === 'react' ? {
      useState: (initial) => {
        const index = state.push(initial) - 1;
        return [initial, (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
      },
      useRef: (current) => ({ current }),
      useCallback: (callback) => callback,
      useEffect: () => undefined,
    } : {
      Accuracy: { Balanced: 3 },
      requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
      getLastKnownPositionAsync: async () => ({ coords, timestamp: Date.now() - 120_000 }),
      getCurrentPositionAsync: () => { started.resolve(); return latestFix.promise; },
    },
  });
  const location = module.exports.useLocation();
  const refreshing = location.refreshLocation();
  await started.promise;
  assert.equal(state[0], null);
  location.setManualLocation(108, 16);
  latestFix.resolve({ coords, timestamp: Date.now() });
  await refreshing;
  assert.equal(state[0].source, 'MANUAL_PIN');
  assert.equal(state[0].coordinates.join(','), '108,16');
  assert.equal(state[1], false);
});

test('the tracking input accepts whitespace around pasted codes before validation', () => {
  const screen = source('../src/features/tracking/screens/SOSTrackingScreen.tsx');
  const field = screen.match(/label="Mã tra cứu"[\s\S]+?\/>/)?.[0] ?? '';
  assert.match(field, /value\.trim\(\)\.toUpperCase\(\)/);
  assert.doesNotMatch(field, /maxLength/);
});

test('the claim action only appears after the API confirms claimability for that code', () => {
  const screen = source('../src/features/citizen/screens/MyRequestsScreen.tsx');
  assert.match(screen, /claimCheck\?\.code === claimTrackingCode/);
  assert.match(screen, /await ResponseApi\.trackRequest\(claimTrackingCode\)[\s\S]*?canClaim: result\.can_claim/);
  assert.match(screen, /\{checkedClaim\?\.canClaim && <TouchableOpacity[\s\S]*?onPress=\{handleClaim\}/);
});

test('tracking streams send the code in a header and reconcile changes during a snapshot read', async () => {
  const { outputText } = ts.transpileModule(source('../src/features/tracking/watchTracking.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const encoder = new TextEncoder();
  let stream;
  let request;
  const body = new ReadableStream({ start: (controller) => { stream = controller; } });
  const module = { exports: {} };
  const watcher = { exports: {} };
  const compiledWatcher = ts.transpileModule(source('../src/api/watchApiEvents.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(compiledWatcher, {
    exports: watcher.exports,
    AbortController, TextDecoder, setTimeout: (callback) => setTimeout(callback, 0), clearTimeout,
  });
  runInNewContext(outputText, {
    exports: module.exports,
    require: (name) => name === 'expo/fetch'
      ? { fetch: async (url, options) => {
        request = { url, options };
        options.signal.addEventListener('abort', () => stream.close());
        return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
      } }
      : name.endsWith('/watchApiEvents') ? watcher.exports : { API_BASE_URL: 'https://example.test/api/v1' },
    AbortController, TextDecoder, setTimeout: (callback) => setTimeout(callback, 0), clearTimeout,
  });
  const firstRead = Promise.withResolvers();
  const finishFirstRead = Promise.withResolvers();
  const secondRead = Promise.withResolvers();
  let reads = 0;
  const stop = module.exports.watchTracking('EXAMPLE1234', async () => {
    reads += 1;
    if (reads === 1) {
      firstRead.resolve();
      await finishFirstRead.promise;
    } else secondRead.resolve();
  });

  try {
    assert.equal(request.url, 'https://example.test/api/v1/response/requests/track/updates');
    assert.equal(request.options.headers['X-Tracking-Code'], 'EXAMPLE1234');
    assert.equal(request.options.credentials, 'omit');
    stream.enqueue(encoder.encode(': keepalive\n\ndata: rea'));
    stream.enqueue(encoder.encode('dy\n\n'));
    await firstRead.promise;
    stream.enqueue(encoder.encode('data: changed\n\ndata: changed\n\n'));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(reads, 1);
    finishFirstRead.resolve();
    await secondRead.promise;
    assert.equal(reads, 2);
  } finally {
    stop();
    assert.equal(request.options.signal.aborted, true);
  }
});
