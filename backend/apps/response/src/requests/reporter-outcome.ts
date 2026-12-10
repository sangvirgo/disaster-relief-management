import type { DataSource } from 'typeorm';

export const reporterOutcomeEvents = { SENT_BY_MISTAKE: 'REPORTER_SENT_BY_MISTAKE', SAFE: 'REPORTER_SAFE' } as const;

export async function latestReporterOutcome(
  queryable: Pick<DataSource, 'query'>, requestId: string, workCycle: number,
): Promise<{ event_type: typeof reporterOutcomeEvents[keyof typeof reporterOutcomeEvents]; occurred_at: Date | string } | undefined> {
  const [event] = await queryable.query(
    `SELECT event_type,occurred_at FROM request_event
      WHERE request_id=$1 AND payload->>'work_cycle'=$2::text AND event_type=ANY($3::text[])
      ORDER BY occurred_at DESC,id DESC LIMIT 1`,
    [requestId, workCycle, Object.values(reporterOutcomeEvents)],
  ) as Array<{ event_type: typeof reporterOutcomeEvents[keyof typeof reporterOutcomeEvents]; occurred_at: Date | string }>;
  return event;
}
