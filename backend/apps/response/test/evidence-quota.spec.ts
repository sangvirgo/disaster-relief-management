import type { EntityManager } from 'typeorm';
import { EvidenceService } from '../src/evidence/evidence.service';

const requestId = '00000000-0000-4000-8000-000000000001';
const mib = 1024 * 1024;

function service() {
  return new EvidenceService({} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
}

describe('Response evidence quotas', () => {
  const reserve = service()['reserveQuota'];

  it('keeps two request photos and one mission photo in separate per-SOS allowances', async () => {
    let photos = 2;
    let missionPhotos = 1;
    const manager = {
      query: async (sql: string, args: unknown[]) => {
        expect(args).toEqual([requestId]);
        expect(sql).toContain("e.state IN ('PENDING','READY')");
        const mission = sql.includes('e.mission_stop_id');
        if (mission) {
          expect(sql).not.toContain('e.request_id=$1');
          expect(sql).toContain("FROM mission_stop WHERE request_id=$1 AND kind='SOS'");
          expect(sql).toContain('FROM mission WHERE request_id=$1 AND NOT is_routed');
        } else {
          expect(sql).toContain('WHERE e.request_id=$1');
          expect(sql).not.toContain('e.mission_id');
        }
        return [{ count: mission ? missionPhotos : photos, used: '0' }];
      },
    } as unknown as EntityManager;
    for (; photos < 5; photos++) await reserve(manager, requestId, null, mib, 'REQUEST');
    await expect(reserve(manager, requestId, null, mib, 'REQUEST')).rejects.toMatchObject({ code: 'EVIDENCE_LIMIT_REACHED' });
    for (; missionPhotos < 5; missionPhotos++) await reserve(manager, requestId, null, mib, 'MISSION');
    await expect(reserve(manager, requestId, null, mib, 'MISSION')).rejects.toMatchObject({ code: 'EVIDENCE_LIMIT_REACHED' });
  });

  it('rejects an upload that would exceed the per-request byte cap', async () => {
    const manager = { query: async () => [{ count: 1, used: String(100 * mib - 1) }] };

    for (const scope of ['REQUEST', 'MISSION'] as const) {
      await expect(reserve(manager as unknown as EntityManager, requestId, null, 1, scope)).resolves.toBeUndefined();
      await expect(reserve(manager as unknown as EntityManager, requestId, null, 2, scope)).rejects.toMatchObject({ code: 'EVIDENCE_LIMIT_REACHED' });
    }
  });

  it('rejects a guest upload that would exceed the hourly IP byte cap', async () => {
    const manager = {
      query: async (sql: string) => sql.includes('upload_source_ip_hash')
        ? [{ used: String(200 * mib - 1) }]
        : [{ count: 1, used: '0' }],
    };

    await expect(reserve(manager as unknown as EntityManager, requestId, 'v1:purpose-bound-ip-hash', 2 * mib, 'REQUEST')).rejects.toMatchObject({ code: 'EVIDENCE_LIMIT_REACHED' });
  });
});
