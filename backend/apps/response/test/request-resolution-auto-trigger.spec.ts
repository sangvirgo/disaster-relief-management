import { jest } from '@jest/globals';
import { automaticCandidatesSql } from '../src/resolution/request-resolution.candidates';
import { RequestResolutionService } from '../src/resolution/request-resolution.service';

describe('automatic resolution after a completing commit', () => {
  it('lets a completed routed SOS stop qualify without waiting for the whole route', () => {
    expect(automaticCandidatesSql).not.toContain("parent_status IN ('COMPLETED','PARTIALLY_COMPLETED')");
    expect(automaticCandidatesSql).toContain("active.status IN ('OFFERED','ACCEPTED','EN_ROUTE','ON_SCENE')");
    expect(automaticCandidatesSql).toContain('($2::uuid IS NULL OR r.id=$2::uuid)');
  });

  it('runs the single-request candidate query and hands the candidate to autoResolve', async () => {
    const candidate = { id: 'request-1', coordinator_user_id: 'coord-1', routed_mission_id: 'mission-1' };
    const dataSource = { query: jest.fn(async () => [candidate]) };
    const service = new RequestResolutionService(dataSource as never, {} as never, {} as never, {} as never, {} as never);
    const autoResolve = jest.spyOn(service, 'autoResolve').mockResolvedValue(true);

    await expect(service.autoResolveRequest('request-1')).resolves.toBe(true);

    expect(dataSource.query).toHaveBeenCalledWith(automaticCandidatesSql, [null, 'request-1', 1]);
    expect(autoResolve).toHaveBeenCalledWith(candidate);
  });

  it('returns false without resolving when the request is not ready', async () => {
    const dataSource = { query: jest.fn(async () => []) };
    const service = new RequestResolutionService(dataSource as never, {} as never, {} as never, {} as never, {} as never);
    const autoResolve = jest.spyOn(service, 'autoResolve');

    await expect(service.autoResolveRequest('request-2')).resolves.toBe(false);
    expect(autoResolve).not.toHaveBeenCalled();
  });

  it('keeps the command response alive when the scheduled close fails', async () => {
    const dataSource = { query: jest.fn(async () => [{ id: 'request-3' }]) };
    const service = new RequestResolutionService(dataSource as never, {} as never, {} as never, {} as never, {} as never);
    jest.spyOn(service, 'autoResolve').mockRejectedValue(new Error('logistics down'));

    expect(() => service.scheduleAutomaticResolution('request-3')).not.toThrow();
    await new Promise((resolve) => setImmediate(resolve));
  });
});
