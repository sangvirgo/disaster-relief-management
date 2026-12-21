import type { Mission } from '../../../types/api';

// Approved updates may clear a previous value. Only dispatch changes the destination.
export function missionSituation(mission: Mission) {
  const current = mission.current_situation;
  const facts = current ?? mission;
  const destination = mission.location?.coordinates;
  const reported = current?.location?.coordinates;
  return {
    description: facts.description,
    people: facts.people_affected,
    danger: facts.declared_danger,
    locationChanged: Boolean(current?.changed_since_assignment && reported &&
      (reported[0] !== destination?.[0] || reported[1] !== destination?.[1])),
  };
}
