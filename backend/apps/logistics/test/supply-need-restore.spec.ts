import { restoreSupplyNeeds } from '../src/supply-requests/supply-requests.helpers';

describe('cancelled supply request need restoration', () => {
  it('restores the previous estimate after all previously issued goods were returned', async () => {
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const query = async (sql: string, values: unknown[] = []): Promise<unknown[]> => {
      calls.push({ sql, values });
      if (sql.includes("FROM audit_log") && sql.includes("entity_type='relief_need'")) return [{
        action: 'NEED_REQUESTED_BY_TEAM', reason: 'supply_request:request-1',
        before_state: { requested_quantity: '2', source: 'ESTIMATED', status: 'OPEN' },
        after_state: { version: 2 },
      }];
      if (sql.includes('SELECT requested_quantity::text,version,status FROM relief_need')) return [{ requested_quantity: '999999', version: 2, status: 'OPEN' }];
      if (sql.includes('FROM commitment WHERE relief_need_id')) {
        return sql.includes('issued_quantity>returned_quantity') ? [] : [{ used: true }];
      }
      if (sql.includes('SELECT n.id,n.cycle_id')) return [{
        id: 'need-1', cycle_id: 'cycle-1', request_id: 'sos-1', work_cycle: 1, campaign_id: null,
        item_id: 'item-1', item_name: 'Nước uống', unit_code: 'BOTTLE', unit_name: 'chai', unit_scale: 0,
        original_quantity: '2', requested_quantity: '999999', cancelled_remaining: '0',
        status: 'OPEN', source: 'CONFIRMED', estimate_basis: null, version: 2, created_at: new Date(), reference_estimate_quantity: null,
      }];
      return [];
    };
    await restoreSupplyNeeds({ query } as never, [{ relief_need_id: 'need-1' }] as never, 'user-1', 'request-1');
    expect(calls.find((call) => call.sql.includes('UPDATE relief_need SET requested_quantity'))?.values)
      .toEqual(['need-1', '2', 'ESTIMATED', 'OPEN']);
    expect(calls.some((call) => call.sql.includes('INSERT INTO audit_log'))).toBe(true);
  });

  it('preserves a need changed after the supply request was created', async () => {
    const calls: string[] = [];
    const query = async (sql: string): Promise<unknown[]> => {
      calls.push(sql);
      return sql.includes('FROM audit_log') ? [{ action: 'NEED_INCREASED', reason: 'Điều phối viên cập nhật' }] : [];
    };
    await restoreSupplyNeeds({ query } as never, [{ relief_need_id: 'need-1' }] as never, 'user-1', 'request-1');
    expect(calls.some((sql) => sql.includes('UPDATE relief_need'))).toBe(false);
  });
});
