import { reserveFloor } from '../src/supply-gaps/replenishment-input';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { calculatePosition, DEFAULT_POLICY, rankReplenishmentSources, splitReplenishment } from '../src/supply-gaps/replenishment';
import { UpdateReplenishmentParametersDto } from '../src/supply-gaps/supply-gaps.dto';

const position = (a: bigint, i: bigint, d: bigint, history: bigint, season = true) =>
  calculatePosition(a, 0n, i, d, history, season, DEFAULT_POLICY);

describe('max-min replenishment', () => {
  it('preserves the floor without history and stops at the exact boundary', () => {
    const floor = reserveFloor({ item_type_code: 'NUOC_UONG', unit_code: 'CHAI' }, 0);
    const stock = (available: bigint, consumption = 0n, demand = 0n) =>
      calculatePosition(available, 0n, 0n, demand, consumption, false, DEFAULT_POLICY, floor);
    expect(stock(300n)).toMatchObject({ min: 100n, max: 100n, spare: 200n, has_history: false });
    expect(stock(100n)).toMatchObject({ spare: 0n, severity: null });
    expect(stock(99n)).toMatchObject({ quantity: 1n, severity: 'YELLOW', spare: -1n });
    expect(stock(300n, 600n, 30n)).toMatchObject({ min: 140n, max: 280n, spare: 130n });
    expect(stock(300n, 30n, 20n).spare).toBe(180n);
    expect(reserveFloor({ item_type_code: 'NUOC_UONG', unit_code: 'LIT' }, 3)).toBe(1000n);
  });

  it('orders to maximum and separates urgent demand from the buffer', () => {
    expect(position(150n, 0n, 500n, 600n)).toMatchObject({
      min: 210n, max: 420n, severity: 'RED', quantity: 770n, urgent: 350n, buffer: 420n,
    });
  });

  it('ranks eligible sources by distance and keeps their own minimum and unmet demand', () => {
    const base = { name: 'Kho', active: true, affected: false, mapped: true, coords: null, destination: null };
    const sources = rankReplenishmentSources([
      { ...base, id: 'S2', distance_km: 280, spare: position(2000n, 0n, 0n, 300n).spare },
      { ...base, id: 'S1', distance_km: 95, spare: position(900n, 0n, 60n, 600n).spare },
      { ...base, id: 'S3', distance_km: 10, spare: 1000n, affected: true },
      { ...base, id: 'S4', distance_km: 11, spare: position(150n, 0n, 100n, 300n).spare },
      { ...base, id: 'S5', distance_km: null, spare: 1000n, mapped: false },
      { ...base, id: 'S6', distance_km: 1, spare: 1000n, active: false },
    ], new Map([['S1', 95]]));
    expect(sources[0]).toMatchObject({ id: 'S1', eligible: true, spare: 630n, approximate: false });
    expect(sources[1]).toMatchObject({ id: 'S2', eligible: true, spare: 1895n, approximate: true });
    expect(sources.find(row => row.id === 'S3')?.reason).toBe('IN_ACTIVE_CAMPAIGN_AREA');
    expect(sources.find(row => row.id === 'S4')).toMatchObject({ reason: 'NO_SPARE', spare: -55n });
    expect(sources.find(row => row.id === 'S5')?.reason).toBe('NO_LOCATION');
    expect(sources.find(row => row.id === 'S6')?.reason).toBe('INACTIVE');
    expect(splitReplenishment(770n, sources[0]!.spare)).toEqual({ transfer: 630n, drive: 140n });
  });

  it('breaks equal effective distances by warehouse id', () => {
    const base = { name: 'Kho', active: true, affected: false, mapped: true, coords: null, destination: null, spare: 1n };
    expect(rankReplenishmentSources([{ ...base, id: 'B', distance_km: 10 }, { ...base, id: 'A', distance_km: 9 }],
      new Map([['A', 10]])).map(row => row.id)).toEqual(['A', 'B']);
  });

  it('opens a history-only YELLOW order with ceilings and the non-seasonal factor', () => {
    expect(position(80n, 0n, 0n, 400n, false)).toMatchObject({ min: 94n, max: 187n, severity: 'YELLOW', quantity: 107n });
  });

  it('uses known demand alone when there is no positive history', () => {
    expect(position(150n, 0n, 90n, 0n)).toMatchObject({ min: 0n, max: 0n, has_history: false, severity: null });
    expect(position(150n, 0n, 200n, 0n)).toMatchObject({ severity: 'RED', quantity: 50n, buffer: 0n });
    expect(position(150n, 0n, 90n, -50n).consumption).toBe(0n);
  });

  it('includes incoming transfers and puts the balance into donations when all sources are excluded', () => {
    expect(position(150n, 770n, 500n, 600n).severity).toBeNull();
    expect(splitReplenishment(position(0n, 0n, 40n, 0n).quantity, 0n)).toEqual({ transfer: 0n, drive: 40n });
  });

  it('works at scale three and applies a changed seasonal multiplier', () => {
    expect(position(12500n, 0n, 40250n, 300000n, false)).toMatchObject({
      severity: 'RED', min: 70000n, max: 140000n, quantity: 167750n,
    });
    expect(calculatePosition(150n, 0n, 0n, 500n, 600n, true, { ...DEFAULT_POLICY, season_factor: '2.25' }))
      .toMatchObject({ min: 315n, max: 630n });
  });

  it('validates parameter precision and ranges', async () => {
    const input = { expected_version: 1, min_days: 7, max_days: 14, season_factor: '1.50' };
    expect(await validate(plainToInstance(UpdateReplenishmentParametersDto, input))).toEqual([]);
    for (const edits of [{ season_factor: '3.01' }, { season_factor: '1.235' }, { min_days: 0 }, { max_days: 91 }]) {
      expect(await validate(plainToInstance(UpdateReplenishmentParametersDto, { ...input, ...edits }))).toHaveLength(1);
    }
  });
});
