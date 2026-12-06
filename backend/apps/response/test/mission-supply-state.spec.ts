import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { missionSupplyState } from '../src/missions/mission-supply-state';

describe('single-mission goods settlement boundary', () => {
  afterEach(() => jest.restoreAllMocks());
  const sessions = { serviceToken: async () => 'test-service-token' };
  it('preserves unsettled goods returned by Logistics', async () => {
    const value = { ready: true, unsettled: true, open_request: false, targets: [{ request_id: 'sos', delivered: false }] };
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => value } as Response);
    await expect(missionSupplyState('mission', sessions as never)).resolves.toEqual(value);
  });
  it.each([{}, { ready: true, unsettled: false, open_request: false, targets: [{}] }])('fails closed for malformed settlement evidence', async value => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => value } as Response);
    await expect(missionSupplyState('mission', sessions as never)).rejects.toMatchObject({ code: 'SUPPLY_PLAN_UNAVAILABLE', status: 503 });
  });
  it('does not treat an unavailable Logistics API as settled goods', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false } as Response);
    await expect(missionSupplyState('mission', sessions as never)).rejects.toMatchObject({ code: 'SUPPLY_PLAN_UNAVAILABLE', status: 503 });
  });
});
