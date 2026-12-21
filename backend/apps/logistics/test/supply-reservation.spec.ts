import { describe, expect, it, jest } from '@jest/globals';
import type { EntityManager } from 'typeorm';
import { lockTopUpRequests, topUpSupplyRequests } from '../src/supply-requests/supply-reservation';

describe('arrival top-up', () => {
  it('locks READY unexpired requests oldest first before crediting stock', async () => {
    const query = jest.fn(async (_sql: string, _params?: unknown[]) => [{ id: 'first', version: 1 }]);
    await expect(lockTopUpRequests({ query } as unknown as EntityManager, 'warehouse', ['water']))
      .resolves.toEqual([{ id: 'first', version: 1 }]);
    expect(query.mock.calls[0]?.[0]).toMatch(/status='READY'.*expires_at>clock_timestamp\(\)/u);
    expect(query.mock.calls[0]?.[0]).toContain('ORDER BY s.created_at,s.id FOR UPDATE OF s');
    expect(query.mock.calls[1]?.[0]).toContain('FOR UPDATE OF c');
  });

  it('extends an existing commitment and creates one for a zero-stock line', async () => {
    const reserves: unknown[][] = [];
    const changes: unknown[][] = [];
    const audits: unknown[][] = [];
    let available = 8;
    const query = jest.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('SELECT l.item_id')) return [{
        relief_need_id: params[0] === 'first' ? 'need-1' : 'need-2', item_id: 'water',
        commitment_id: params[0] === 'first' ? 'commit-existing' : null,
        balance_id: 'balance', scale: 0, shortage: '5', reserved_quantity: params[0] === 'first' ? '2' : '0',
      }];
      if (sql.includes('AS free FROM stock_balance')) return [{ free: String(available) }];
      if (sql.includes('INSERT INTO commitment')) return [{ id: 'commit-new' }];
      if (sql.includes('INSERT INTO stock_movement')) { reserves.push(params); available -= Number(params[1]); }
      if (sql.includes('UPDATE supply_request_line')) changes.push(params);
      if (sql.includes('SUPPLY_REQUEST_TOPPED_UP')) audits.push(params);
      return [];
    });
    await topUpSupplyRequests({ query } as unknown as EntityManager, 'warehouse', [{ item_id: 'water', quantity: '9', unit_scale: 0 }],
      'actor', [{ id: 'first', version: 1 }, { id: 'second', version: 3 }]);
    expect(reserves).toEqual([
      ['balance', '5', 'commit-existing', 'SUPPLY_TOP_UP:first:need-1:2', 'actor'],
      ['balance', '3', 'commit-new', 'SUPPLY_TOP_UP:second:need-2:4', 'actor'],
    ]);
    expect(changes).toEqual([['first', 'need-1', '5', 'commit-existing'], ['second', 'need-2', '3', 'commit-new']]);
    expect(query.mock.calls.find(([sql]) => sql.includes('UPDATE commitment'))?.[1]).toEqual(['commit-existing', '5']);
    expect(audits).toHaveLength(2);
    expect(available).toBe(0);
  });

  it('stops when the credited amount is used even if old free stock remains', async () => {
    const query = jest.fn(async (sql: string, _params?: unknown[]) => {
      if (sql.includes('SELECT l.item_id')) return [{
        relief_need_id: 'need', item_id: 'rice', commitment_id: 'commit', balance_id: 'balance',
        scale: 3, shortage: '2.000', reserved_quantity: '1.000',
      }];
      if (sql.includes('AS free FROM stock_balance')) return [{ free: '10.000' }];
      return [];
    });
    await topUpSupplyRequests({ query } as unknown as EntityManager, 'warehouse', [{ item_id: 'rice', quantity: '0.750', unit_scale: 3 }],
      'actor', [{ id: 'first', version: 1 }, { id: 'second', version: 1 }]);
    expect(query.mock.calls.filter(([sql]) => sql.includes('SELECT l.item_id'))).toHaveLength(1);
    expect(query.mock.calls.find(([sql]) => sql.includes('INSERT INTO stock_movement'))).toEqual([
      expect.stringContaining("'RESERVE'"), ['balance', '0.750', 'commit', 'SUPPLY_TOP_UP:first:need:2', 'actor'],
    ]);
  });
});
