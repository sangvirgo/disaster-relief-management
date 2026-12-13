import { AppError } from '@c48/technical/errors/errors';
import type { ReporterSessionService } from '../requests/reporter-session';

export async function missionSupplyState(id: string, sessions: ReporterSessionService): Promise<{
  ready: boolean; unsettled: boolean; open_request: boolean; targets: { request_id: string; delivered: boolean; shortfall?: boolean }[];
}> {
  try {
    const token = await sessions.serviceToken('logistics');
    const base = process.env.LOGISTICS_BASE_URL || 'http://logistics-api:3003';
    const response = await fetch(`${base}/api/v1/logistics/internal/mission-routing/${id}/pickup-state`, {
      headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('SUPPLY_STATE_UNAVAILABLE');
    const value = await response.json() as Awaited<ReturnType<typeof missionSupplyState>>;
    if (typeof value?.ready !== 'boolean' || typeof value.unsettled !== 'boolean' || typeof value.open_request !== 'boolean' ||
      !Array.isArray(value.targets) || value.targets.some(target => typeof target.request_id !== 'string' || typeof target.delivered !== 'boolean')) {
      throw new Error('SUPPLY_STATE_INVALID');
    }
    return value;
  } catch {
    throw new AppError('SUPPLY_PLAN_UNAVAILABLE', { status: 503,
      userMessage: 'Chưa kiểm tra được tình trạng hàng. Vui lòng thử lại.' });
  }
}
