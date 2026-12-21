export interface RequestOperationsConfig {
  overdueMinutes: number;
}

export interface OperationRequestRow {
  id: string;
  tracking_code: string;
  dispatch_code?: string | null;
  tracking_secret_hash: string | null;
  reporter_user_id: string | null;
  reporter_name: string | null;
  reporter_contact_phone: string | null;
  source_ip_hash: string | null;
  report_mode: 'SELF' | 'PROXY';
  status: string;
  version: number;
  review_lane: string;
  received_at: Date | string;
  verifying_since: Date | string | null;
  campaign_id: string | null;
  campaign_match_state: 'UNMATCHED' | 'AUTO_ATTACHED' | 'CONFLICT' | 'MANUAL';
  campaign_candidate_ids: string[] | null;
  reported_incident?: string | null;
  description: string | null;
  relief_items_text?: string | null;
  incident_category_code: string;
  reporter_declared_danger: boolean;
  needs_rescue: boolean;
  needs_relief_supplies: boolean;
  priority: string | null;
  priority_basis: string | null;
  work_cycle: number;
  canonical_request_id: string | null;
  attribution_locked_at: Date | string | null;
}

export interface QueueRow {
  id: string;
  tracking_code: string;
  status: string;
  priority: string | null;
  campaign_id: string | null;
  campaign_match_state: 'UNMATCHED' | 'AUTO_ATTACHED' | 'CONFLICT' | 'MANUAL';
  campaign_candidate_ids: string[] | null;
  review_lane: string;
  report_mode: string;
  category: string;
  people_affected: number | null;
  received_at: Date | string;
  cursor_received_at: string;
  declared_danger: boolean;
  overdue: boolean;
  reporter_contact_phone: string | null;
  longitude: number | string | null;
  latitude: number | string | null;
  proxy_activity_flags: string[] | null;
}

export interface RequestEventRow {
  id: string;
  event_type: string;
  visibility: 'REPORTER' | 'STAFF';
  from_status: string | null;
  to_status: string | null;
  reason: string | null;
  payload: Record<string, unknown> | null;
  occurred_at: Date | string;
  cursor_occurred_at: string;
  actor_user_id: string | null;
  mission_team_name?: string | null;
  mission_kind?: string | null;
  mission_to_status?: string | null;
  mission_reason?: string | null;
  mission_outcome_note?: string | null;
  mission_recorded_basis?: string | null;
  mission_reported_by?: string | null;
}

export interface ValidatedSourceRefs {
  attempts: Array<{ id: string; outcome: string }>;
  evidence: Array<{ id: string; uploader_user_id: string | null; upload_source_ip_hash: string | null; independent: boolean }>;
  requests: Array<{ id: string; independent: boolean }>;
  independent: boolean;
}
