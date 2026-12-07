export type CampaignAttachOutcome = 'HANDED_OVER' | 'CONTINUED' | 'CLAIM_FAILED';

export async function attachCampaignAndContinue(
  mode: 'continue' | 'handover',
  attach: () => Promise<unknown>,
  claim: () => Promise<unknown>,
): Promise<CampaignAttachOutcome> {
  await attach();
  if (mode === 'handover') return 'HANDED_OVER';
  try {
    await claim();
    return 'CONTINUED';
  } catch {
    return 'CLAIM_FAILED';
  }
}
