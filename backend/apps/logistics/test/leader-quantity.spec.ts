import { SupplyRequestsService } from '../src/supply-requests/supply-requests.service';

describe('final pickup quantities', () => {
  it.each([
    { leader: true, commitments: false, requested: '2' },
    { leader: false, commitments: false, requested: '6' },
    { leader: true, commitments: true, requested: '5' },
  ])('preserves commitments and applies the correct authority %j', async ({ leader, commitments, requested }) => {
    const service = new SupplyRequestsService({} as never, {} as never, {} as never, {} as never, {} as never);
    const need = {
      id: 'water', source: 'ESTIMATED', original_quantity: '6', requested_quantity: '6', estimated_quantity: '6',
      created_at: new Date(), status: 'OPEN', unit_scale: 0, version: 1,
    };
    let audited = false;
    const query = async (sql: string, params: string[]) => {
      if (sql.includes('SELECT i.item_type_code')) return [{ scale: 0, unit_code: 'CHAI', name: 'Nước chai' }];
      if (sql.includes('FROM need_norm')) return [];
      // One delivered, one held, one outstanding, one returned and one released.
      if (sql.includes('FROM commitment')) return commitments ? [{
        quantity: '5', released_quantity: '1', issued_quantity: '3', delivered_quantity: '1', returned_quantity: '1',
      }] : [];
      if (sql.includes('UPDATE relief_need')) {
        need.requested_quantity = params[1]!;
        need.source = 'CONFIRMED';
      }
      if (sql.includes('INSERT INTO audit_log')) {
        expect(JSON.parse(params[3]!)).toMatchObject({ requested_quantity: '6' });
        expect(JSON.parse(params[4]!)).toMatchObject({ requested_quantity: requested, source: 'CONFIRMED' });
        audited = true;
      }
      return [need];
    };
    await Reflect.get(service, 'confirmNeed').call(service, { query }, 'cycle',
      { item_id: 'water', units: 2n, quantity: '2', scale: 0 }, 'actor', 'pickup', { people_affected: 2 }, leader);
    expect(need.requested_quantity).toBe(requested);
    expect(audited).toBe(true);
  });
});
