import { hasPendingRelease } from '../src/receipts/receipt-settlement';

describe('receipt release action', () => {
  const line = (revision: number, accepted: number, held: number, posted: number) => ({
    revision, item_id: 'water', unit_scale: 0, counted_quantity: String(accepted + held),
    accepted_quantity: String(accepted), held_quantity: String(held), rejected_quantity: '0', posted: String(posted),
  });
  it.each([
    [12, 0, 12, 0, 12, false],
    [10, 2, 12, 0, 10, true],
    [10, 2, 11, 1, 10, true],
    [10, 2, 12, 0, 12, false],
    [10, 2, 11, 0, 10, false],
    [10, 2, 10, 2, 10, false],
  ] as const)('accepted/held %i/%i becomes %i/%i with %i booked', async (a, h, b, k, posted, expected) => {
    const rows = [line(1, a, h, posted), line(2, b, k, posted)];
    await expect(hasPendingRelease({ query: async () => rows } as never, 'receipt', 2)).resolves.toBe(expected);
  });
});
