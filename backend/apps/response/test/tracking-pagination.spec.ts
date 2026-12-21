import { jest } from '@jest/globals';
import { decodeKeysetCursor } from '@c48/technical/pagination/keyset';
import { AppError } from '@c48/technical/errors/errors';
import { TrackingService } from '../src/tracking/tracking.service';

const requestId = '00000000-0000-4000-8000-000000000001';
const exactTime = '2026-10-11T12:34:56.123456Z';
const publicTime = '2026-10-11T12:34:56.123Z';

function makeService(rows: unknown[]) {
  const dataSource = { query: jest.fn().mockResolvedValue(rows) };
  const sessions = {
    require: jest.fn().mockResolvedValue({ userId: 'reporter-1' }),
    optional: jest.fn().mockResolvedValue(undefined),
  };
  const access = {
    validTrackingSecret: jest.fn().mockReturnValue(true),
    forRequest: jest.fn().mockResolvedValue({ id: requestId }),
    byTrackingCode: jest.fn().mockRejectedValue({ code: 'NOT_FOUND', status: 404 }),
  };
  return {
    service: new TrackingService(dataSource as never, {} as never, access as never, sessions as never, {} as never, {} as never, {} as never),
    dataSource,
    access,
    sessions,
  };
}

describe('reporter keyset pagination', () => {
  it.each([
    [null, { userId: 'caller' }, true],
    ['caller', { userId: 'caller' }, false],
    ['someone-else', { userId: 'caller' }, false],
    [null, null, false],
    [null, new AppError('IDENTITY_UNAVAILABLE', { status: 503 }), false],
  ])('returns claimability without identifying the current owner (%s)', async (owner, session, canClaim) => {
    const { service, access, sessions } = makeService([]);
    access.byTrackingCode.mockResolvedValue({
      id: requestId, tracking_code: '01HJKMNPQR', reporter_user_id: owner,
      status: 'SUBMITTED', version: 1, received_at: publicTime,
    });
    if (session instanceof AppError) sessions.optional.mockRejectedValue(session);
    else sessions.optional.mockResolvedValue(session);

    const view = await service.track('01HJKMNPQR', {} as never);

    expect(view.can_claim).toBe(canClaim);
    expect(view).not.toHaveProperty('branch_progress');
    expect(view).not.toHaveProperty('reporter_user_id');
    expect(JSON.stringify(view)).not.toContain('someone-else');
  });

  it('shows relief updates under the public code without revealing branch identifiers', async () => {
    const { service, access } = makeService([]);
    const root = { id: requestId, tracking_code: '01HJKMNPQR', reporter_user_id: 'caller',
      status: 'SUBMITTED', version: 1, received_at: publicTime, grouped: true, rescue_status: 'SUBMITTED' };
    for (const relief_status of ['SUBMITTED', 'VERIFYING']) {
      access.byTrackingCode.mockResolvedValue({ ...root, relief_status });
      const view = await service.track(root.tracking_code, {} as never);
      expect(view.branch_progress).toMatchObject({
        rescue: { status: 'SUBMITTED' }, relief: { status: relief_status }, complete: false,
      });
      expect(view).not.toHaveProperty('split_requests');
      expect(view).not.toHaveProperty('split_from');
    }
  });

  it('keeps the original description separate from the latest report', async () => {
    const { service, access, dataSource } = makeService([]);
    access.byTrackingCode.mockResolvedValue({
      id: requestId, tracking_code: '01HJKMNPQR', reporter_user_id: 'caller',
      status: 'VERIFYING', version: 4, received_at: publicTime, description: 'Nước đã dâng tới tầng hai.',
    });
    dataSource.query.mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ original_description: 'Gia đình đang ở trên gác.' }]);

    const view = await service.track('01HJKMNPQR', {} as never);

    expect(view.original_description).toBe('Gia đình đang ở trên gác.');
    expect(view.current_description).toBe('Nước đã dâng tới tầng hai.');
  });

  it('returns current-cycle mission progress separately from request status without staff data', async () => {
    const { service, dataSource } = makeService([{ id: requestId, tracking_code: '01HJKMNPQR', status: 'TRIAGED',
      received_at: publicTime, cursor_received_at: exactTime, rescue_progress: { active: 0, completed: 1 },
      reporter_contact_phone: 'private', description: 'private', mission_id: 'private' }]);
    const page = await service.mine({}, {} as never);
    expect(page.items[0]?.rescue_progress).toEqual({ active: 0, completed: 1 });
    expect(page.items[0]?.status).toBe('TRIAGED');
    expect(JSON.stringify(page)).not.toContain('private');
    expect(dataSource.query.mock.calls[0]?.[0]).toContain('m.work_cycle=assistance_request.work_cycle');
  });

  it('returns the active accepted team contact on code-authorized tracking only', async () => {
    const { service, access, dataSource, sessions } = makeService([]);
    const lookupUsers = jest.fn(async () => [{ id: 'leader-1', display_name: 'Nguyễn An' }]);
    Object.assign(sessions, { lookupUsers });
    await expect(service.track('WRONG', {} as never)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(dataSource.query).not.toHaveBeenCalled();
    access.byTrackingCode.mockResolvedValue({
      id: requestId, tracking_code: '01HJKMNPQR', reporter_user_id: 'caller',
      status: 'IN_PROGRESS', version: 4, received_at: publicTime,
    });
    dataSource.query.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{
      assigned_team: { name: 'Đội cứu hộ', leader_id: 'leader-1', contact_phone: '+84912345678' },
    }]);
    const view = await service.track('01HJKMNPQR', {} as never);
    expect(lookupUsers).toHaveBeenCalledWith(['leader-1']);
    expect(view.assigned_team).toEqual({ name: 'Đội cứu hộ', leader_name: 'Nguyễn An', contact_phone: '+84912345678' });
    const sql = dataSource.query.mock.calls[2]?.[0];
    expect(sql).toContain("m.status IN ('ACCEPTED','EN_ROUTE','ON_SCENE')");
    expect(sql).toContain('m.work_cycle=r.work_cycle');
    expect(sql).not.toContain('external_contact_note');
  });
  it('projects only READY mission media linked to the tracked SOS', async () => {
    const { service, access, dataSource } = makeService([]);
    access.byTrackingCode.mockResolvedValue({
      id: requestId, tracking_code: '01HJKMNPQR', reporter_user_id: null,
      status: 'RESOLVED', version: 4, received_at: publicTime,
    });
    const missionMedia = { id: 'mission-photo', state: 'READY', size_bytes: '256', detected_mime: 'image/jpeg',
      checksum: 'checksum', created_at: exactTime, object_key: 'private-path', uploader_user_id: 'private-user' };
    dataSource.query.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([])
      .mockResolvedValueOnce([]).mockResolvedValueOnce([missionMedia]);

    const view = await service.track('01HJKMNPQR', {} as never);

    expect(view.evidence).toEqual([]);
    expect(view.mission_evidence).toEqual([{ id: 'mission-photo', state: 'READY', size_bytes: 256,
      detected_mime: 'image/jpeg', checksum: 'checksum', created_at: publicTime }]);
    const [sql, parameters] = dataSource.query.mock.calls[4] as unknown as [string, string[]];
    expect(sql).toContain("WHERE state='READY'");
    expect(sql).toContain("FROM mission_stop WHERE request_id=$1 AND kind='SOS'");
    expect(sql).toContain('FROM mission WHERE request_id=$1 AND NOT is_routed');
    expect(parameters).toEqual([requestId]);
  });

  it('preserves PostgreSQL microseconds in the personal request cursor', async () => {
    const { service, dataSource } = makeService([
      { id: requestId, tracking_code: '01HJKMNPQR', status: 'SUBMITTED', received_at: new Date(publicTime), cursor_received_at: exactTime },
      { id: '00000000-0000-4000-8000-000000000002', tracking_code: '01HJKMNPQS', status: 'SUBMITTED', received_at: new Date(publicTime), cursor_received_at: exactTime },
    ]);

    const page = await service.mine({ limit: 1 }, {} as never);
    expect(page.items[0]?.received_at).toBe(publicTime);
    expect(decodeKeysetCursor(page.cursor!, { reporter_user_id: 'reporter-1', q: '', reporter_phone: null }).sort).toEqual([exactTime]);
    expect(dataSource.query.mock.calls[0]?.[0]).toContain('to_char(received_at AT TIME ZONE');
  });

  it('searches only the signed-in reporter’s SOS by tracking code or normalized exact phone', async () => {
    const { service, dataSource } = makeService([]);

    await service.mine({ q: '+84 (912) 345-678' }, {} as never);

    const [sql, values] = dataSource.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain('root.reporter_user_id=$1');
    expect(sql).toContain('root.dispatch_code IS NULL OR root.split_from_request_id IS NULL');
    expect(sql).toMatch(/tracking_code ILIKE \$\d+.*OR reporter_contact_phone=\$\d+/s);
    expect(values[0]).toBe('reporter-1');
    expect(values).toContain('%+84 (912) 345-678%');
    expect(values).toContain('+84912345678');
  });

  it('preserves PostgreSQL microseconds in the reporter event cursor', async () => {
    const { service, dataSource } = makeService([
      { id: requestId, event_type: 'REPORTER_SUPPLEMENT', occurred_at: new Date(publicTime), cursor_occurred_at: exactTime, public_text_code: 'REPORTER_SUPPLEMENT' },
      { id: '00000000-0000-4000-8000-000000000002', event_type: 'REQUEST_SUBMITTED', occurred_at: new Date(publicTime), cursor_occurred_at: exactTime, public_text_code: 'REQUEST_SUBMITTED' },
    ]);

    const request = { ip: '203.0.113.40', socket: { remoteAddress: '203.0.113.40' } } as never;
    const page = await service.events(requestId, '01HJKMNPQR', { limit: 1 }, request);
    expect(page.items[0]?.occurred_at).toBe(publicTime);
    expect(decodeKeysetCursor(page.cursor!, { request_id: requestId, visibility: 'REPORTER' }).sort).toEqual([exactTime]);
    expect(dataSource.query.mock.calls[0]?.[0]).toContain('to_char(occurred_at AT TIME ZONE');
  });

  it('limits tracking reads to thirty per minute across track and event routes for each client IP', async () => {
    const { service, access } = makeService([]);
    const request = { ip: '203.0.113.41', socket: { remoteAddress: '203.0.113.41' } } as never;

    for (let attempt = 0; attempt < 30; attempt++) {
      await expect(service.track('01HJKMNPQR', request)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    await expect(service.events(requestId, '01HJKMNPQR', {}, request))
      .rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });
    expect(access.byTrackingCode).toHaveBeenCalledTimes(30);
    expect(access.forRequest).not.toHaveBeenCalled();
  });

  it('limits tracking reads to three hundred per hour and releases the limit when the oldest request expires', async () => {
    let now = 1_000_000;
    const dateNow = jest.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const { service, access } = makeService([]);
      const request = { ip: '203.0.113.42', socket: { remoteAddress: '203.0.113.42' } } as never;

      for (let tenMinuteWindow = 0; tenMinuteWindow < 6; tenMinuteWindow++) {
        if (tenMinuteWindow > 0) now += 10 * 60_000;
        for (let attempt = 0; attempt < 50; attempt++) {
          if (attempt > 0 && attempt % 30 === 0) now += 60_000;
          await expect(service.track('01HJKMNPQR', request)).rejects.toMatchObject({ code: 'NOT_FOUND' });
        }
      }

      await expect(service.track('01HJKMNPQR', request)).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });
      now = 1_000_000 + 60 * 60_000;
      await expect(service.track('01HJKMNPQR', request)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(access.byTrackingCode).toHaveBeenCalledTimes(301);
    } finally {
      dateNow.mockRestore();
    }
  });

  it('limits full-map cleanup to once per minute and frees expired client keys', () => {
    let now = 1_000_000;
    const dateNow = jest.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const { service } = makeService([]);
      const limiter = (service as unknown as {
        readRateLimiter: { assertAllowed(clientIp: string): void; prune(timestamp: number): void };
      }).readRateLimiter;
      const prune = jest.spyOn(limiter, 'prune');
      const captureError = (clientIp: string): unknown => {
        try {
          limiter.assertAllowed(clientIp);
          return undefined;
        } catch (error) {
          return error;
        }
      };

      for (let client = 0; client < 20_000; client++) limiter.assertAllowed(`client-${client}`);

      expect(captureError('overflow-one')).toMatchObject({ code: 'RATE_LIMITED', status: 429 });
      expect(prune).toHaveBeenCalledTimes(1);
      now += 59_999;
      expect(captureError('overflow-two')).toMatchObject({ code: 'RATE_LIMITED', status: 429 });
      expect(prune).toHaveBeenCalledTimes(1);

      now += 1;
      expect(captureError('overflow-three')).toMatchObject({ code: 'RATE_LIMITED', status: 429 });
      expect(prune).toHaveBeenCalledTimes(2);
      now += 60 * 60_000;
      expect(captureError('after-expiry')).toBeUndefined();
      expect(prune).toHaveBeenCalledTimes(3);
    } finally {
      dateNow.mockRestore();
    }
  });
});
