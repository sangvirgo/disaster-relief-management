import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client';
import type { components } from '../../api/generated/response';
import type { DensityPoint } from '../../maps/CampaignAreaMap';

export type DensityStatus = 'unverified' | 'confirmed';

/** SOS of the last seven days aggregated by the server; the cell size follows the map zoom. */
export function useSosDensity(enabled: boolean, zoom: number, status: DensityStatus, category: string, revision: number) {
  const cell = zoom >= 13 ? 250 : zoom >= 11 ? 500 : zoom >= 9 ? 1000 : 5000;
  const [points, setPoints] = useState<DensityPoint[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setError('');
    const params = new URLSearchParams({
      from: new Date(Date.now() - 7 * 86_400_000).toISOString(), to: new Date().toISOString(),
      status_layer: status, cell_m: String(cell),
    });
    if (category) params.set('category', category);
    api<components['schemas']['HeatmapResult']>('response', `/map/heatmap?${params}`)
      .then((result) => {
        if (live) setPoints(result.items.map((item) => ({
          longitude: item.center.coordinates[0]!, latitude: item.center.coordinates[1]!, count: item.count,
        })));
      })
      .catch((cause) => {
        if (!live) return;
        setPoints(null);
        setError(cause instanceof Error ? cause.message : 'Không thể tải mật độ SOS.');
      });
    return () => { live = false; };
  }, [enabled, cell, status, category, revision]);
  const total = useMemo(() => (points ?? []).reduce((sum, point) => sum + point.count, 0), [points]);
  return { points: enabled ? points : null, total, error: enabled ? error : '', loading: enabled && !points && !error };
}
