import { jest } from '@jest/globals';
import type { Request } from 'express';
import { EvidenceService } from '../src/evidence/evidence.service';
import { AppError } from '@c48/technical/errors/errors';
const requestId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000000002';
const evidenceId = '00000000-0000-4000-8000-000000000003';
const volunteer = { role_code: 'VOLUNTEER', scope_type: 'SYSTEM', campaign_id: null };
function createService(leader: boolean, grants = [volunteer], sessionPresent = true) {
  const query = jest.fn(async (sql: string) => sql.includes('FROM evidence_metadata')
    ? [{ id: evidenceId, request_id: requestId, mission_id: null, object_key: 'private-sos-photo', state: 'READY', campaign_id: null, team_id: null }]
    : leader ? [{}] : []);
  const access = { forRequest: jest.fn(async () => { throw new AppError('NOT_FOUND', { status: 404 }); }) };
  const sessions = { optional: jest.fn(async () => sessionPresent ? { userId, grants } : null) };
  const storage = { signedGetUrl: jest.fn(async () => 'https://storage.example/signed-photo') };
  const service = new EvidenceService({ query } as never, {} as never, access as never, sessions as never, {} as never, storage as never, { signedUrlTtlSeconds: 60 } as never);
  return { service, query, storage };
}
describe('assigned leader SOS media downloads', () => {
  it('rechecks current volunteer leadership and exact SOS assignment before signing', async () => {
    const { service, query, storage } = createService(true);
    await expect(service.download(evidenceId, undefined, {} as Request)).resolves.toEqual({ url: 'https://storage.example/signed-photo', expires_in: 60 });
    const [sql, values] = query.mock.calls[1] as unknown as [string, unknown[]];
    expect(sql).toContain('m.request_id=$1'); expect(sql).toContain('tm.user_id=$2');
    expect(sql).toContain("tm.member_role='LEADER'"); expect(sql).toContain('tm.left_at IS NULL');
    expect(values).toEqual([requestId, userId]); expect(storage.signedGetUrl).toHaveBeenCalledWith('private-sos-photo', 60);
  });
  it('rejects a user without current leadership on a team assigned to this SOS', async () => {
    const { service, storage } = createService(false);
    await expect(service.download(evidenceId, undefined, {} as Request)).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect(storage.signedGetUrl).not.toHaveBeenCalled();
  });
  it.each([false, true])('does not grant source media without a volunteer grant (session=%s)', async sessionPresent => {
    const { service, storage, query } = createService(true, [], sessionPresent);
    await expect(service.download(evidenceId, undefined, {} as Request)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(storage.signedGetUrl).not.toHaveBeenCalled(); expect(query).toHaveBeenCalledTimes(1);
  });
});

describe('reporter mission evidence downloads', () => {
  const stopRequestId = '00000000-0000-4000-8000-000000000004';
  const trackingCode = '01HJKMNPQR';

  it.each([requestId, stopRequestId])('signs only against the SOS that owns the evidence (%s)', async reporterRequestId => {
    const query = jest.fn(async (_sql: string) => [{
      id: evidenceId, request_id: null, mission_id: 'mission', reporter_request_id: reporterRequestId,
      object_key: 'private-mission-photo', state: 'READY', campaign_id: null, team_id: 'team',
    }]);
    const access = { forRequest: jest.fn(async (id: string, code: string) => {
      if (id !== reporterRequestId || code !== trackingCode) throw new AppError('NOT_FOUND', { status: 404 });
    }) };
    const sessions = { optional: jest.fn(async () => null) };
    const storage = { signedGetUrl: jest.fn(async () => 'https://storage.example/signed-photo') };
    const service = new EvidenceService({ query } as never, {} as never, access as never, sessions as never, {} as never, storage as never, { signedUrlTtlSeconds: 60 } as never);

    await expect(service.download(evidenceId, trackingCode, {} as Request)).resolves.toMatchObject({ expires_in: 60 });
    expect(access.forRequest).toHaveBeenCalledWith(reporterRequestId, trackingCode);
    expect(sessions.optional).not.toHaveBeenCalled();
    expect(query.mock.calls[0]?.[0]).toContain("WHEN ms.kind='SOS' THEN ms.request_id");
    expect(query.mock.calls[0]?.[0]).toContain('WHEN NOT m.is_routed AND e.mission_stop_id IS NULL THEN m.request_id');
    expect(query.mock.calls[0]?.[0]).toContain("e.state='READY'");

    storage.signedGetUrl.mockClear();
    await expect(service.download(evidenceId, '01HJKMNPQS', {} as Request)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(storage.signedGetUrl).not.toHaveBeenCalled();
  });
});
