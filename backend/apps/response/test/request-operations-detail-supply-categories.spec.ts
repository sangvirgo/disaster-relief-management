import { jest } from '@jest/globals';
import { RequestOperationsQueriesService } from '../src/operations/request-operations.queries.service';

const requestId = '11111111-1111-4111-8111-111111111111';

describe('request detail supply categories', () => {
  it('returns the same dedicated-field-first categories used by mission suggestions', async () => {
    const dataSource = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT people_affected')) return [{ people_affected: 2, longitude: 105, latitude: 16 }];
        if (sql.includes('SELECT r.relief_items_text,e.payload')) return [{ relief_items_text: 'Cần mì gói và nước uống', description: 'Cần gạo' }];
        if (sql.includes('SELECT handled_by,handled_at')) return [{ handled_by: null, handled_at: null }];
        return [];
      }),
    };
    const row = {
      id: requestId, status: 'TRIAGED', version: 2, work_cycle: 1, campaign_id: null, canonical_request_id: null,
      reporter_user_id: null, reporter_name: null, reporter_contact_phone: null, reporter_declared_danger: false,
      incident_category_code: 'FLOOD', description: 'Cần gạo', needs_rescue: false, needs_relief_supplies: true,
      tracking_code: 'ABC1234567', report_mode: 'SELF', priority: 'P3', priority_basis: 'HUMAN', review_lane: 'NORMAL',
      campaign_match_state: 'UNMATCHED', campaign_candidate_ids: [], received_at: new Date(),
    };
    const service = new RequestOperationsQueriesService(
      dataSource as never,
      { require: jest.fn(async () => ({ userId: 'coordinator', grants: [{ role_code: 'COORDINATOR', scope_type: 'SYSTEM' }] })) } as never,
      { overdueMinutes: 15 },
      { staffRequest: jest.fn(async () => row) } as never,
    );

    await expect(service.detail(requestId, {} as never)).resolves.toMatchObject({ supply_categories: ['FOOD', 'WATER'] });
    expect(dataSource.query.mock.calls.find(([sql]) => sql.includes('SELECT r.relief_items_text,e.payload'))?.[0])
      .toContain('r.verification_revision');
  });
});
