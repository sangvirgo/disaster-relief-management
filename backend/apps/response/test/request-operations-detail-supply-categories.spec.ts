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

  it('uses the routed mission decline for SOS history while preserving other stop statuses', async () => {
    const dataSource = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT people_affected')) return [{ people_affected: 2 }];
        if (sql.includes('SELECT handled_by,handled_at')) return [{ handled_by: null, handled_at: null }];
        if (sql.includes('AS last_status')) return [{
          status: 'DECLINED', is_routed: true, created_at: new Date(), last_occurred_at: new Date(),
          last_reason: 'Đội đang thực hiện nhiệm vụ khác.',
        }];
        return [];
      }),
    };
    const service = new RequestOperationsQueriesService(
      dataSource as never,
      { require: jest.fn(async () => ({ userId: 'coordinator', grants: [{ role_code: 'COORDINATOR', scope_type: 'SYSTEM' }] })) } as never,
      { overdueMinutes: 15 },
      { staffRequest: jest.fn(async () => ({
        id: requestId, status: 'TRIAGED', version: 3, work_cycle: 1, campaign_id: null,
        campaign_candidate_ids: [], received_at: new Date(),
      })) } as never,
    );

    await expect(service.detail(requestId, {} as never)).resolves.toMatchObject({
      mission_history: { items: [{ status: 'DECLINED', is_routed: true, last_reason: 'Đội đang thực hiện nhiệm vụ khác.' }] },
    });
    const historyQuery = dataSource.query.mock.calls.find(([sql]) => sql.includes('AS last_status'))?.[0];
    expect(historyQuery).toContain("CASE WHEN m.parent_status='DECLINED' THEN m.parent_status ELSE m.status END AS status");
    expect(historyQuery).toContain("m.parent_status='DECLINED' AND to_status='DECLINED'");
  });
});
