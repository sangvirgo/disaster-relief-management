import test from 'node:test';
import assert from 'node:assert/strict';
import * as missionSummary from '../src/features/coordinator/missionSummary.ts';
const { completedMissionNotice, rescueNeedLabel } = missionSummary;

test('describes delivery completion without saying rescue was completed', () => {
  const message = completedMissionNotice('DELIVERY', true);
  assert.match(message, /giao hàng cứu trợ/);
  assert.doesNotMatch(message, /hoàn thành nhiệm vụ cứu hộ/);
  assert.match(message, /nhu cầu vật tư được theo dõi riêng/);
});

test('distinguishes no rescue need from an undeclared rescue need', () => {
  assert.equal(rescueNeedLabel(false), 'Không cần');
  assert.equal(rescueNeedLabel(null), 'Chưa khai báo');
  assert.equal(rescueNeedLabel(true), 'Cần cứu hộ');
});

test('suggests the closeout basis that matches the completed mission kind', () => {
  const suggest = (missionSummary as typeof missionSummary & {
    suggestedResolutionBasis?: (kind: string | null | undefined) => string | undefined;
  }).suggestedResolutionBasis;
  assert.equal(suggest?.('RESCUE'), 'RESCUE_COMPLETED');
  assert.equal(suggest?.('DELIVERY'), 'SUPPLY_ONLY');
  assert.equal(suggest?.('COMBINED'), 'RESCUE_COMPLETED');
});

test('uses every completed mission in the current work cycle for closeout choices', () => {
  const getOptions = (missionSummary as typeof missionSummary & {
    resolutionBasisOptions?: (missions: readonly { status: string; work_cycle?: number; mission_kind: string }[], workCycle?: number) => {
      suggestedBasis?: string;
      disabledBases: Record<string, string>;
    };
  }).resolutionBasisOptions;
  assert.equal(typeof getOptions, 'function');
  if (!getOptions) return;

  const currentCycle = getOptions([
    { status: 'COMPLETED', work_cycle: 4, mission_kind: 'DELIVERY' },
    { status: 'COMPLETED', work_cycle: 4, mission_kind: 'RESCUE' },
    { status: 'COMPLETED', work_cycle: 3, mission_kind: 'DELIVERY' },
    { status: 'FAILED', work_cycle: 4, mission_kind: 'RESCUE' },
  ], 4);
  assert.equal(currentCycle.suggestedBasis, 'RESCUE_COMPLETED');
  assert.equal(currentCycle.disabledBases.SUPPLY_ONLY, 'Không áp dụng khi đã có nhiệm vụ cứu hộ hoàn thành.');
  assert.equal(currentCycle.disabledBases.RESCUE_COMPLETED, undefined);
  assert.ok(currentCycle.disabledBases.NO_ACTION_REQUIRED);

  const deliveryOnly = getOptions([
    { status: 'COMPLETED', work_cycle: 4, mission_kind: 'DELIVERY' },
  ], 4);
  assert.equal(deliveryOnly.suggestedBasis, 'SUPPLY_ONLY');
  assert.equal(deliveryOnly.disabledBases.SUPPLY_ONLY, undefined);
  assert.ok(deliveryOnly.disabledBases.RESCUE_COMPLETED);
});
