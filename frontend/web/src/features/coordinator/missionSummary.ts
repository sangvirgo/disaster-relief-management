export function rescueNeedLabel(needsRescue: boolean | null | undefined): string {
  if (needsRescue === true) return 'Cần cứu hộ';
  if (needsRescue === false) return 'Không cần';
  return 'Chưa khai báo';
}

export function completedMissionNotice(missionKind: string | null | undefined, needsReliefSupplies: boolean): string {
  const completion = missionKind === 'DELIVERY'
    ? 'Đội đã hoàn thành nhiệm vụ giao hàng cứu trợ.'
    : missionKind === 'COMBINED'
      ? 'Đội đã hoàn thành nhiệm vụ cứu hộ và giao hàng cứu trợ.'
      : missionKind === 'RESCUE'
        ? 'Đội đã hoàn thành nhiệm vụ cứu hộ.'
        : 'Đội đã hoàn thành nhiệm vụ.';
  return `${completion} SOS chưa kết thúc${needsReliefSupplies ? '; nhu cầu vật tư được theo dõi riêng.' : '.'}`;
}

export function suggestedResolutionBasis(missionKind: string | null | undefined): 'RESCUE_COMPLETED' | 'SUPPLY_ONLY' | undefined {
  if (missionKind === 'RESCUE' || missionKind === 'COMBINED') return 'RESCUE_COMPLETED';
  if (missionKind === 'DELIVERY') return 'SUPPLY_ONLY';
  return undefined;
}

export function resolutionBasisOptions(
  missions: readonly { status: string; work_cycle?: number; mission_kind: string }[],
  workCycle?: number,
) {
  const completedMissions = missions.filter((mission) =>
    workCycle !== undefined && mission.status === 'COMPLETED' && mission.work_cycle === workCycle,
  );
  const hasCompletedMission = completedMissions.length > 0;
  // The API permits SUPPLY_ONLY only when every completed mission is DELIVERY.
  const hasRescueMission = completedMissions.some((mission) => mission.mission_kind !== 'DELIVERY');
  const disabledBases: Partial<Record<'RESCUE_COMPLETED' | 'SUPPLY_ONLY' | 'NO_ACTION_REQUIRED', string>> = {};

  if (hasRescueMission) {
    disabledBases.SUPPLY_ONLY = 'Không áp dụng khi đã có nhiệm vụ cứu hộ hoàn thành.';
    disabledBases.NO_ACTION_REQUIRED = 'Đã có nhiệm vụ hoàn thành trong chu kỳ SOS hiện tại.';
  } else if (hasCompletedMission) {
    disabledBases.RESCUE_COMPLETED = 'Cần có nhiệm vụ cứu hộ đã hoàn thành trong chu kỳ SOS hiện tại.';
    disabledBases.NO_ACTION_REQUIRED = 'Đã có nhiệm vụ hoàn thành trong chu kỳ SOS hiện tại.';
  } else {
    disabledBases.RESCUE_COMPLETED = 'Cần có nhiệm vụ cứu hộ đã hoàn thành trong chu kỳ SOS hiện tại.';
  }

  return {
    suggestedBasis: hasRescueMission ? 'RESCUE_COMPLETED' as const
      : hasCompletedMission ? 'SUPPLY_ONLY' as const : undefined,
    disabledBases,
  };
}
