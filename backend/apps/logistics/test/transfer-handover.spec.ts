import { jest } from '@jest/globals';
import type { EntityManager } from 'typeorm';
import { actions, type Scope, type Transfer } from '../src/transfers/transfer-rules';
import { checkHandover, handoverCode, revealHandover, revealStage, transferRequestHash } from '../src/transfers/transfer-handover';
import { handoverQrPath } from '../src/transfers/slip-qr';

const transfer = {
  id: 'slip',
  code: 'DC-000012',
  status: 'ACCEPTED',
  team_id: 'T',
  source_warehouse_id: 'A',
  destination_warehouse_id: 'B',
  issued_by: 'source',
} as Transfer;
const actor = (user: string, warehouses: string[] = [], teams: string[] = []): Scope => ({
  user,
  warehouses,
  teams,
  manager: user === 'manager',
  coordinator: user === 'coordinator',
});
const source = actor('source', ['A']);
const destination = actor('recipient', ['B']);
const leader = actor('leader', [], ['T']);
const transit = { ...transfer, status: 'IN_TRANSIT', dispatched_by: 'source' };
const arrived = { ...transit, status: 'ARRIVED' };
const previous = process.env.SECRET_HASH_PEPPER_DONATION;
const dao = (locked = false, failures = 0) => {
  const query = jest.fn<() => Promise<unknown>>().mockResolvedValue([{ nonce: 'nonce', locked, failures }]);
  return { query, db: { query } as unknown as EntityManager };
};

describe('Private transfer handovers', () => {
  beforeAll(() => {
    process.env.SECRET_HASH_PEPPER_DONATION = 'x'.repeat(48);
  });
  afterAll(() => {
    if (previous === undefined) delete process.env.SECRET_HASH_PEPPER_DONATION;
    else process.env.SECRET_HASH_PEPPER_DONATION = previous;
  });

  it('reveals only the appropriate stage and never to the counterparty', async () => {
    const { db } = dao();
    for (const row of [transfer, transit, arrived]) {
      for (const other of [destination, actor('manager'), actor('coordinator'), actor('other', ['X']), actor('otherTeam', [], ['X'])]) {
        expect(revealStage(row, other)).toBeNull();
        await expect(revealHandover(db, row, other)).rejects.toMatchObject({ status: 403 });
      }
    }
    expect(revealStage(transfer, source)).toBe('PICKUP');
    expect(revealStage(transfer, leader)).toBeNull();
    expect(revealStage(transit, source)).toBeNull();
    expect(revealStage(transit, leader)).toBe('RECEIPT');
    expect(revealStage(arrived, leader)).toBe('RECEIPT');
    for (const status of ['SELECTED', 'ASSIGNED', 'PICKED_UP', 'CANCELLED', 'RECEIVED', 'RECONCILED', 'DISCREPANCY']) {
      for (const s of [source, leader]) expect(revealStage({ ...transfer, status }, s)).toBeNull();
    }
  });
  it('does not permit one account to show and enter its own code', () => {
    for (const dual of [actor('s', ['A'], ['T']), actor('d', ['B'], ['T'])]) {
      expect(revealStage(transfer, dual)).toBeNull();
      expect(revealStage(arrived, dual)).toBeNull();
      expect(actions(transfer, dual)).not.toContain('pickup');
      expect(actions(arrived, dual)).not.toContain('receive');
    }
  });
  it('uses numeric QR only and keeps receipt stable across arrival', async () => {
    const { db } = dao();
    const first = await revealHandover(db, transfer, source);
    const second = await revealHandover(db, transit, leader);
    expect(first.handover_code).toMatch(/^\d{6}$/);
    expect(second.handover_code).not.toBe(first.handover_code);
    expect(first.qr_path).not.toBe(second.qr_path);
    expect(() => handoverQrPath(transfer.code)).toThrow();
    expect(handoverQrPath('000001')).toBeTruthy();
    expect(await revealHandover(db, arrived, leader)).toEqual(second);
    expect(handoverCode(transfer, 'new-assignment', 'PICKUP')).not.toEqual(first.handover_code);
    const proof = (handover_code: string) => ({ expected_version: 2, handover_code });
    expect(await checkHandover(db, arrived, 'receive', proof(first.handover_code))).toEqual(409);
    expect(await checkHandover(db, arrived, 'receive', proof(second.handover_code))).toEqual(200);
    expect(transferRequestHash('slip', proof(first.handover_code))).not.toEqual(transferRequestHash('slip', proof(second.handover_code)));
  });
  it('locks both reveal and verification at five failures', async () => {
    const first = handoverCode(transfer, 'nonce', 'PICKUP');
    const bad = first === '000000' ? '111111' : '000000';
    const fifth = dao(false, 4);
    expect(await checkHandover(fifth.db, transfer, 'pickup', { expected_version: 1, handover_code: bad })).toBe(429);
    expect(fifth.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE transfer_handover'), ['slip', 5, 5]);
    const locked = dao(true, 5);
    expect(await checkHandover(locked.db, transfer, 'pickup', { expected_version: 1, handover_code: first })).toBe(429);
    await expect(revealHandover(locked.db, transfer, source)).rejects.toMatchObject({ status: 429 });
  });
  it('external receipt checks the document and cannot reveal a team credential', async () => {
    const { db } = dao();
    const external = { ...transit, team_id: null, reference: 'BB-123' };
    expect(revealStage(external, source)).toBeNull();
    expect(await checkHandover(db, external, 'receive', { expected_version: 1, reference: 'different' })).toBe(409);
    expect(await checkHandover(db, external, 'receive', { expected_version: 1, reference: 'BB-123' })).toBe(200);
  });
});
