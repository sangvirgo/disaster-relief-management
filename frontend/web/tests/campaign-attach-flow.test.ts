import { test } from 'node:test';
import assert from 'node:assert/strict';

type Outcome = 'HANDED_OVER' | 'CONTINUED' | 'CLAIM_FAILED';
type AttachFlow = (
  mode: 'continue' | 'handover',
  attach: () => Promise<unknown>,
  claim: () => Promise<unknown>,
) => Promise<Outcome>;

async function loadAttachFlow(): Promise<AttachFlow | undefined> {
  const module = await import('../src/features/coordinator/campaignAttachFlow.ts').catch((cause) => {
    if (cause instanceof Error && 'code' in cause && cause.code === 'ERR_MODULE_NOT_FOUND') return undefined;
    throw cause;
  });
  return module?.attachCampaignAndContinue as AttachFlow | undefined;
}

test('continues processing by claiming after attaching with the existing claim command', async () => {
  const attachCampaignAndContinue = await loadAttachFlow();
  assert.equal(typeof attachCampaignAndContinue, 'function');
  if (!attachCampaignAndContinue) return;

  const calls: string[] = [];
  const outcome = await attachCampaignAndContinue('continue', async () => { calls.push('attach'); }, async () => { calls.push('claim'); });

  assert.equal(outcome, 'CONTINUED');
  assert.deepEqual(calls, ['attach', 'claim']);
});

test('handover attaches without reclaiming the SOS', async () => {
  const attachCampaignAndContinue = await loadAttachFlow();
  assert.equal(typeof attachCampaignAndContinue, 'function');
  if (!attachCampaignAndContinue) return;

  const calls: string[] = [];
  const outcome = await attachCampaignAndContinue('handover', async () => { calls.push('attach'); }, async () => { calls.push('claim'); });

  assert.equal(outcome, 'HANDED_OVER');
  assert.deepEqual(calls, ['attach']);
});

test('reports a failed reclaim after keeping the successful campaign attachment', async () => {
  const attachCampaignAndContinue = await loadAttachFlow();
  assert.equal(typeof attachCampaignAndContinue, 'function');
  if (!attachCampaignAndContinue) return;

  let attached = false;
  const outcome = await attachCampaignAndContinue('continue', async () => { attached = true; }, async () => { throw new Error('claim failed'); });

  assert.equal(attached, true);
  assert.equal(outcome, 'CLAIM_FAILED');
});
