import { useCursorPages } from '../../api/useCursorPages';
import { LIST_PAGE_SIZE } from '../../api/useCursorNav';

export type ExternalTeam = {
  id: string; name: string; version: number; status: 'ACTIVE' | 'INACTIVE'; availability: 'AVAILABLE' | 'UNAVAILABLE';
  reporting_mode: 'COORDINATOR'; external_contact_note?: string | null; contact_phone?: string | null;
  busy?: boolean; distance_m?: number; skill_eligible?: boolean; position: { age_s: number } | null;
};

export function useExternalDispatchTeams(requestId: string, enabled: boolean, includeDistant: boolean, search: string) {
  const query = new URLSearchParams({ reporting_mode: 'COORDINATOR', eligible_for_request_id: requestId, include_ineligible: 'true',
    ...(!includeDistant ? { nearby_only: 'true' } : {}), ...(search.trim().length >= 2 ? { q: search.trim() } : {}),
  });
  return useCursorPages<ExternalTeam>('response', '/teams?' + query, LIST_PAGE_SIZE, enabled);
};
