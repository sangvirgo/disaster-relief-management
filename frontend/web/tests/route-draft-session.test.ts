import assert from 'node:assert/strict';
import test from 'node:test';
import { isSessionRouteDraft, rememberRouteDraft } from '../src/app/routeDraftSession.ts';

test('historical and other-session route notices cannot announce a local action', () => {
  assert.equal(isSessionRouteDraft(undefined), false);
  assert.equal(isSessionRouteDraft('historical-draft'), false);
  rememberRouteDraft('created-here');
  assert.equal(isSessionRouteDraft('created-here'), true);
  assert.equal(isSessionRouteDraft('created-in-another-session'), false);
});
