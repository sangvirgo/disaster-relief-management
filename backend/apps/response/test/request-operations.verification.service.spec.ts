import { jest } from '@jest/globals';
import type { Grant } from '@c48/identity-contracts/permissions';
import type { IdempotentCommand } from '@c48/technical/idempotency/idempotency';
import { RequestOperationsCommandRunner } from '../src/operations/request-operations.command-runner.service';
import { RequestOperationsPersistenceService } from '../src/operations/request-operations.persistence.service';
import { RequestOperationsVerificationService } from '../src/operations/request-operations.verification.service';
import type { OperationRequestRow } from '../src/operations/request-operations.types';

const requestId = '40000000-0000-4000-8000-000000000001';
const userId = '60000000-0000-4000-8000-000000000001';
const evidenceId = '90000000-0000-4000-8000-000000000001';
const splitId = '40000000-0000-4000-8000-000000000002';

function fixture(options: { reportMode?: 'SELF' | 'PROXY'; evidenceReady?: boolean; grants?: Grant[]; bothNeeds?: boolean } = {}) {
  const row: OperationRequestRow = {
    id: requestId, tracking_code: '01HJKMNPQR', tracking_secret_hash: null, reporter_user_id: null,
    reporter_name: null, reporter_contact_phone: null, source_ip_hash: null, report_mode: options.reportMode ?? 'SELF',
    status: 'VERIFYING', version: 2, review_lane: 'NORMAL', received_at: '2026-10-26T00:00:00Z',
    verifying_since: '2026-10-26T00:01:00Z', campaign_id: null,
    description: 'Nước ngập.', incident_category_code: 'FLOOD', reporter_declared_danger: false,
    needs_rescue: true, needs_relief_supplies: options.bothNeeds === true, priority: null, priority_basis: null,
    work_cycle: 1, canonical_request_id: null, attribution_locked_at: null,
  };
  const manager = {
    query: jest.fn(async (sql: string, _parameters: unknown[] = []): Promise<unknown[]> => {
      if (sql.includes('WHERE split_from_request_id=$1 AND status')) return [];
      if (sql.includes('INSERT INTO assistance_request')) return [{ id: splitId, tracking_code: '01HJKMNPQS', reporter_user_id: null }];
      if (sql.includes('FROM assistance_request WHERE id=$1')) return [row];
      if (sql.includes('SELECT 1 FROM incident_category')) return _parameters[0] === 'FIRE' ? [{}] : [];
      if (sql.includes('FROM contact_attempt')) return [];
      if (sql.includes('FROM evidence_metadata')) return options.evidenceReady ? [{ id: evidenceId, uploader_user_id: null, upload_source_ip_hash: null }] : [];
      if (sql.includes('FROM assistance_request r JOIN request_subject')) {
        return [{ ...row, longitude: 106.7, latitude: 10.77, people_affected: 2, location_source: 'GPS' }];
      }
      if (sql.includes('INSERT INTO verification_decision')) return [{ id: 'a0000000-0000-4000-8000-000000000001' }];
      if (sql.includes('INSERT INTO request_event')) return [{ id: 'b0000000-0000-4000-8000-000000000001' }];
      if (sql.includes('UPDATE assistance_request')) return [[{ id: requestId, status: 'VERIFIED', version: 3, verification_revision: 'b0000000-0000-4000-8000-000000000001' }], 1];
      return [];
    }),
  };
  const sessions = { require: async () => ({ userId, grants: options.grants ?? [{ role_code: 'COORDINATOR', scope_type: 'SYSTEM' }] }) };
  const idempotency = { execute: async (_source: unknown, command: IdempotentCommand<Record<string, unknown>>) => {
    const outcome = await command.execute(manager as never);
    return { status: outcome.status, value: outcome.value, replay: false };
  } };
  const runner = new RequestOperationsCommandRunner({} as never, idempotency as never, { assertCanCoordinate: jest.fn(async () => undefined) } as never);
  const service = new RequestOperationsVerificationService({} as never, sessions as never, new RequestOperationsPersistenceService(), runner);
  const verify = (body: Record<string, unknown>) => service.verify(requestId, { expected_version: 2, ...body } as never, '80000000-0000-4000-8000-000000000001', {} as never);
  const changeCategory = (incident_category_code: string) => service.changeCategory(requestId, {
    incident_category_code, expected_version: 2,
  }, '80000000-0000-4000-8000-000000000001', {} as never);
  return { manager, verify, changeCategory };
}

describe('request verification without a phone-contact step', () => {
  it('records a category correction without overwriting the original report or verifying the SOS', async () => {
    const { changeCategory, manager } = fixture();
    await changeCategory('FIRE');
    expect(manager.query.mock.calls.some(([sql]) => sql.includes('SET incident_category_code=$2, version=version+1'))).toBe(true);
    expect(manager.query.mock.calls.some(([, args]) => args?.includes('CATEGORY_CORRECTED'))).toBe(true);
    expect(manager.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO verification_decision'))).toBe(false);
  });

  it('rejects a non-catalog correction', async () => {
    await expect(fixture().changeCategory('UNKNOWN')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('verifies a SELF request from a stated review of the flagged location, information and images with no contact attempt', async () => {
    const { manager, verify } = fixture();
    const result = await verify({ basis: 'EVIDENCE_REVIEWED', reason: 'Đã đối chiếu vị trí, thông tin và hình ảnh.' });
    expect(result.value.status).toBe('VERIFIED');
    expect(manager.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO verification_decision'))).toBe(true);
  });

  it('verifies from ready evidence alone', async () => {
    const { verify } = fixture({ evidenceReady: true });
    const result = await verify({ basis: 'EVIDENCE_REVIEWED', source_refs: { evidence_ids: [evidenceId] } });
    expect(result.value.status).toBe('VERIFIED');
  });

  it('allows evidence from the grouped parent in the same campaign scope', async () => {
    const { manager, verify } = fixture({ evidenceReady: true });
    const result = await verify({ basis: 'EVIDENCE_REVIEWED', source_refs: { evidence_ids: [evidenceId] } });
    expect(result.value.status).toBe('VERIFIED');
    const lookup = manager.query.mock.calls.find(([sql]) => sql.includes('FROM evidence_metadata'));
    expect(lookup?.[0]).toContain('p.id=c.split_from_request_id');
    expect(lookup?.[0]).toContain('c.dispatch_code IS NOT NULL');
    expect(lookup?.[0]).toContain('p.campaign_id IS NOT DISTINCT FROM c.campaign_id');
    expect(lookup?.[1]).toEqual([requestId, [evidenceId]]);
  });

  it('rejects an evidence ID outside the request evidence scope even if a reason is supplied', async () => {
    const { verify } = fixture();
    await expect(verify({ basis: 'EVIDENCE_REVIEWED', reason: 'Đã đối chiếu.', source_refs: { evidence_ids: [evidenceId] } }))
      .rejects.toMatchObject({ code: 'VERIFICATION_BASIS_REQUIRED', status: 400 });
  });

  it('denies campaign-only verification of an unassigned request before writing', async () => {
    const { manager, verify } = fixture({ grants: [{
      role_code: 'COORDINATOR', scope_type: 'CAMPAIGN', campaign_id: '00000000-0000-4000-8000-000000000009',
    }] });

    await expect(verify({ basis: 'EVIDENCE_REVIEWED', reason: 'Đã đối chiếu.' }))
      .rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    expect(manager.query.mock.calls.filter(([sql]) => /^\s*(INSERT|UPDATE)/u.test(sql))).toEqual([]);
  });

  it('rejects an empty review: no evidence and no stated reason', async () => {
    const { manager, verify } = fixture();
    await expect(verify({ basis: 'EVIDENCE_REVIEWED' })).rejects.toMatchObject({ code: 'VERIFICATION_BASIS_REQUIRED' });
    expect(manager.query.mock.calls.filter(([sql]) => /^\s*(INSERT|UPDATE)/u.test(sql))).toEqual([]);
  });

  it('never reports NO_CONTACT_ATTEMPT for verification', async () => {
    const { verify } = fixture();
    await expect(verify({ basis: 'EVIDENCE_REVIEWED' })).rejects.not.toMatchObject({ code: 'NO_CONTACT_ATTEMPT' });
  });

  it('verifies a PROXY report with the same basis as a self report', async () => {
    const { verify } = fixture({ reportMode: 'PROXY' });
    await expect(verify({ basis: 'EVIDENCE_REVIEWED', reason: 'Đã đối chiếu.' })).resolves.toMatchObject({ value: { status: 'VERIFIED' } });
  });
});

describe('rescue and relief are separate SOS once verified', () => {
  it('splits the goods of a report that asks for both into a verified relief SOS', async () => {
    const { manager, verify } = fixture({ bothNeeds: true });
    const result = await verify({ basis: 'EVIDENCE_REVIEWED', reason: 'Đã đối chiếu vị trí và thông tin.' });

    expect(result.value).toMatchObject({ status: 'VERIFIED', split_request: { id: splitId, tracking_code: '01HJKMNPQS', need: 'RELIEF' } });
    const calls = manager.query.mock.calls;
    const child = calls.find(([sql]) => sql.includes('INSERT INTO assistance_request'));
    expect(child?.[0]).toContain('$4,p.id');
    expect(child?.[1]).toEqual([requestId, expect.any(String), true, 'VERIFIED', false]);
    const dropped = calls.findIndex(([sql]) => sql.includes('SET needs_relief_supplies=CASE'));
    expect(dropped).toBeGreaterThan(-1);
    // The parent's approved snapshot is taken after the goods moved to the child.
    expect(calls.slice(dropped).some(([sql]) => sql.includes('FROM assistance_request r JOIN request_subject') && sql.includes('r.report_mode'))).toBe(true);
    expect(calls.some(([sql, parameters]) => sql.includes('INSERT INTO request_event') && (parameters as unknown[])[2] === 'REQUEST_NEED_SPLIT')).toBe(true);
  });

  it('applies the needs the coordinator confirmed and both still splits', async () => {
    const { manager, verify } = fixture();
    const result = await verify({ basis: 'EVIDENCE_REVIEWED', reason: 'Đã gọi lại, gia đình cần cả hai.', need: 'BOTH' });
    expect(result.value).toMatchObject({ split_request: { need: 'RELIEF' } });
    const corrected = manager.query.mock.calls.find(([sql]) => sql.includes('reporter_declared_danger=reporter_declared_danger AND $2'));
    expect(corrected?.[1]).toEqual([requestId, true, true]);
    expect(manager.query.mock.calls.some(([sql, parameters]) => sql.includes('INSERT INTO request_event') && (parameters as unknown[])[2] === 'NEEDS_CORRECTED')).toBe(true);
  });

  it('does not split a rescue-only report', async () => {
    const { manager, verify } = fixture();
    const result = await verify({ basis: 'EVIDENCE_REVIEWED', reason: 'Đã đối chiếu vị trí và thông tin.' });
    expect(result.value).not.toHaveProperty('split_request');
    expect(manager.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO assistance_request'))).toBe(false);
  });
});
