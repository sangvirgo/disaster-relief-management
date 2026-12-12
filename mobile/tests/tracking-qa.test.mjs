import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { trackingOutcomeMessage } from '../src/features/tracking/trackingOutcomeMessage.ts';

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
