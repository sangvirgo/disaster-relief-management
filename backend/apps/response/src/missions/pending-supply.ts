/** Query alias r is the SOS. The work cycle isolates reopened reports. */
export const pendingSupplySql = `COALESCE((SELECT ev.payload->>'deferred_supply'='true' FROM request_event ev
  WHERE ev.request_id=r.id AND ev.event_type='MISSION_COMPLETED'
    AND ev.payload->>'work_cycle'=r.work_cycle::text
  ORDER BY ev.occurred_at DESC,ev.id DESC LIMIT 1),false)`;
