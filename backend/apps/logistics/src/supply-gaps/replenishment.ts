import { decimalFromUnits, quantityUnits } from '../common/quantity';

export interface ReplenishmentPolicy {
  min_days: number;
  max_days: number;
  history_days: number;
  season_factor: string;
  version: number;
}

export const DEFAULT_POLICY: ReplenishmentPolicy = {
  min_days: 7, max_days: 14, history_days: 30, season_factor: '1.50', version: 1,
};

export function positive(units: bigint): bigint {
  return units > 0n ? units : 0n;
}

export function calculatePosition(
  available: bigint, pledges: bigint, transfers: bigint, demand: bigint, consumption: bigint,
  inSeason: boolean, policy: ReplenishmentPolicy, floor = 0n,
) {
  const factor = inSeason ? policy.season_factor : '1.00';
  const numerator = positive(consumption) * quantityUnits(factor, 2);
  const denominator = 100n * BigInt(policy.history_days);
  const level = (days: number) => (numerator * BigInt(days) + denominator - 1n) / denominator;
  const minimum = level(policy.min_days);
  const maximum = level(policy.max_days);
  const min = minimum > floor ? minimum : floor;
  const max = maximum > min ? maximum : min;
  const position = available + pledges + transfers;
  const has_history = numerator > 0n;
  const urgent = positive(demand - position);
  const quantity = positive(demand + max - position);
  const severity = urgent > 0n ? 'RED' : position - demand < min ? 'YELLOW' : null;
  return {
    available, pledges, transfers, demand, consumption: positive(consumption), min, max, position,
    quantity, urgent, buffer: quantity - urgent, has_history, factor, in_season: inSeason,
    severity, spare: available - demand - min,
  } as const;
}

export interface SourceLocation {
  id: string;
  name: string;
  active: boolean;
  affected: boolean;
  mapped: boolean;
  coords: string | null;
  destination: string | null;
  distance_km: number | null;
}

export type SourceReason = 'INACTIVE' | 'IN_ACTIVE_CAMPAIGN_AREA' | 'NO_LOCATION' | 'NO_SPARE';

export function rankReplenishmentSources<T extends SourceLocation & { spare: bigint }>(
  rows: T[], road: ReadonlyMap<string, number>,
) {
  return rows.map(row => {
    const reason: SourceReason | null = !row.active ? 'INACTIVE'
      : row.affected ? 'IN_ACTIVE_CAMPAIGN_AREA'
        : !row.mapped ? 'NO_LOCATION'
          : row.spare <= 0n ? 'NO_SPARE' : null;
    const km = road.get(row.id);
    const approximate = km === undefined || !Number.isFinite(km);
    return { ...row, reason, eligible: reason === null, approximate, distance_km: approximate ? row.distance_km : km };
  }).sort((a, b) => Number(b.eligible) - Number(a.eligible)
    || (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity) || a.id.localeCompare(b.id));
}

export function splitReplenishment(quantity: bigint, spare: bigint) {
  const transfer = quantity < positive(spare) ? quantity : positive(spare);
  return { transfer, drive: quantity - transfer };
}

export function positionSnapshot(position: ReturnType<typeof calculatePosition>, scale: number) {
  const decimal = (units: bigint) => decimalFromUnits(units, scale);
  return {
    available: decimal(position.available), pledges: decimal(position.pledges), transfers: decimal(position.transfers),
    incoming: decimal(position.pledges + position.transfers), demand: decimal(position.demand),
    amc_total: decimal(position.consumption), min: decimal(position.min), max: decimal(position.max),
    stock_position: decimal(position.position), quantity: decimal(position.quantity), urgent: decimal(position.urgent),
    buffer: decimal(position.buffer), has_history: position.has_history, factor: position.factor, in_season: position.in_season,
  };
}
