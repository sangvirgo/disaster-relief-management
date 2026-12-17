import { jest } from '@jest/globals';
import type { EntityManager } from 'typeorm';
import { splitAtIntake } from '../src/requests/request-branch';

it('creates submitted relief before clearing goods from the rescue branch, without a verification decision', async () => {
  const query = jest.fn<(...args: unknown[]) => Promise<unknown[]>>()
    .mockResolvedValueOnce([{ id: 'child' }])
    .mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ version: 1, workCycle: 1, needsRescue: false, needsReliefSupplies: true,
      description: 'Cần nước uống', incidentCategoryCode: 'FLOOD', peopleAffected: 2 }])
    .mockResolvedValue([]);
  const manager = { query } as unknown as EntityManager;
  await splitAtIntake(manager, 'root', () => 'INTERNAL01');
  expect(query.mock.calls[0][1]).toEqual(['root', 'INTERNAL01', true, 'SUBMITTED', true]);
  expect(query.mock.calls[0][0]).toContain("p.tracking_code || '-2'");
  expect(query.mock.calls[1][1]).toEqual(['child', 'root']);
  expect(query.mock.calls[2][0]).toContain("tracking_code || '-1'");
  expect(query.mock.calls[3][0]).toContain('REQUEST_SUBMITTED');
  expect(query.mock.calls.flat().join(' ')).not.toContain('verification_decision');
  expect(query.mock.calls[5][0]).toContain('INSERT INTO ai_advisory');
});
