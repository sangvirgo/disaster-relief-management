// Types định nghĩa theo hợp đồng API Reliva (Identity, Response, Logistics).

export type UserRole =
  | 'CITIZEN'
  | 'VOLUNTEER'
  | 'COORDINATOR'
  | 'OPERATIONS_MANAGER'
  | 'WAREHOUSE_STAFF'
  | 'REVIEWER'
  | 'ADMIN';

export interface User {
  id: string;
  username: string;
  display_name: string;
  email?: string | null;
  email_verified_at?: string | null;
  must_change_password?: boolean;
}

export interface RoleGrant {
  id: string;
  role_code: UserRole;
  scope_type: 'SYSTEM' | 'CAMPAIGN' | 'WAREHOUSE';
  warehouse_id?: string | null;
  campaign_id?: string | null;
}

export interface NativeLoginResponse {
  user: Pick<User, 'id' | 'username' | 'display_name'>;
  access_token: string;
  refresh_token: string;
  expires_in: number;
  must_change_password: boolean;
}

export interface ApiErrorEnvelope {
  code: string;
  message: string;
  field_errors?: Record<string, string | string[]>;
  correlation_id?: string;
}

export interface DonationSummary {
  id: string;
  drive_id: string;
  drive_title: string;
  public_code: string;
  status: string;
  version: number;
  created_at: string;
  has_count_result: boolean;
}

export interface CollectionPage<T> {
  items: T[];
  more: boolean;
  cursor?: string;
  generated_at?: string;
}

export type IncidentCategoryCode = string;

export type RequestStatus =
  | 'SUBMITTED'
  | 'VERIFYING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'DUPLICATE'
  | 'TRIAGED'
  | 'DISPATCHED'
  | 'IN_PROGRESS'
  | 'RESOLVING'
  | 'RESOLVED'
  | 'CLOSED'
  | 'CANCELLED';

export type PriorityLevel = 'P1' | 'P2' | 'P3' | 'P4';

export interface GeoLocation {
  type: 'Point';
  coordinates: [number, number]; // [longitude, latitude]
  source: 'GPS' | 'MANUAL_PIN';
  accuracy_m?: number;
  captured_at?: string;
}

export interface CreateSOSPayload {
  incident_category_code: IncidentCategoryCode;
  reported_incident?: string;
  description?: string;
  people_affected?: number | null;
  children_count?: number | null;
  elderly_count?: number | null;
  reporter_name?: string;
  reporter_contact_phone?: string;
  reporter_declared_danger?: boolean;
  needs_rescue: boolean;
  needs_relief_supplies: boolean;
  relief_items_text?: string | null;
  location: GeoLocation;
}

export interface CreateProxySOSPayload extends CreateSOSPayload {
  relationship?: string | null;
  information_source?: string | null;
  last_known_situation_at?: string | null;
  contactability: 'REACHABLE' | 'UNREACHABLE' | 'UNKNOWN';
  beneficiary_contact_phone?: string;
  alternate_contact?: {
    name: string;
    phone?: string;
  };
}

export interface CreateSOSResponse {
  id: string;
  tracking_code: string;
  status: RequestStatus;
  received_at: string;
  review_lane: 'NORMAL' | 'RATE_LIMITED_REVIEW' | 'PROXY_QUOTA_REVIEW';
}

export interface RequestTimelineEvent {
  event_type: string;
  occurred_at: string;
  public_text_code: string;
}

export type ReporterOutcome = 'SENT_BY_MISTAKE' | 'SAFE';
export type ReporterOutcomeEvent = 'REPORTER_SENT_BY_MISTAKE' | 'REPORTER_SAFE';

interface BranchProgress {
  status: RequestStatus;
  stage: number;
  label: string;
}

export interface RequestTrackingDetail {
  branch_progress?: { rescue: BranchProgress; relief: BranchProgress; complete: boolean; summary: string };
  id: string;
  tracking_code: string;
  status: RequestStatus;
  version: number;
  received_at: string;
  timeline: RequestTimelineEvent[];
  more: boolean;
  cursor?: string;
  priority_visible?: false;
  rejection_reason?: string;
  duplicate_of_code?: string;
  can_supplement: boolean;
  can_report_outcome: boolean;
  reporter_outcome?: { event_type: ReporterOutcomeEvent; occurred_at: string };
  can_claim: boolean;
  original_description?: string | null;
  first_verified_description?: string | null;
  rescue_progress?: {
    active: number;
    completed: number;
  };
  assigned_team?: { name: string; leader_name?: string | null; contact_phone: string | null };
  /** The SOS this one was split from, and the SOS split from it (rescue and relief are tracked separately). */
  split_from?: TrackingSplitLink | null;
  split_requests?: TrackingSplitLink[];
  current_description?: string | null;
  current_household_reference_note?: string | null;
  current_people_affected?: number | null;
  current_children_count?: number | null;
  current_elderly_count?: number | null;
  current_reporter_declared_danger?: boolean;
  current_needs_rescue?: boolean;
  current_needs_relief_supplies?: boolean;
  supply_pending?: boolean;
  current_location?: GeoLocation;
  /** The reporter's own READY files, newest first (at most 6). */
  evidence?: RequestEvidenceReference[];
  mission_evidence?: RequestEvidenceReference[];
}

interface ReporterUpdateFields {
  expected_version: number;
  household_reference_note?: string | null;
  people_affected?: number | null;
  location?: GeoLocation;
  reporter_declared_danger?: boolean;
  relief_items_text?: string;
}

export interface RequestSupplementPayload extends ReporterUpdateFields {
  description?: string;
  children_count?: number | null;
  elderly_count?: number | null;
  needs_rescue?: boolean;
  needs_relief_supplies?: boolean;
}

export interface RequestReportUpdatePayload extends ReporterUpdateFields {
  description?: string | null;
  children_count?: number | null;
  elderly_count?: number | null;
  needs_rescue?: boolean;
  needs_relief_supplies?: boolean;
}

export interface MyRequestItem {
  report_mode?: 'SELF' | 'PROXY';
  incident_category_code?: IncidentCategoryCode;
  id: string;
  tracking_code: string;
  status: RequestStatus;
  received_at: string;
  rescue_progress?: {
    active: number;
    completed: number;
  };
}

// ==================== MISSIONS & RESCUE TEAMS ====================

export type MissionStatus =
  | 'OFFERED'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'EN_ROUTE'
  | 'ON_SCENE'
  | 'COMPLETED'
  | 'PARTIALLY_COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export type MissionProgressTarget = 'EN_ROUTE' | 'ON_SCENE' | 'COMPLETED' | 'FAILED';

export type MissionKind = 'RESCUE' | 'DELIVERY' | 'COMBINED';
export type TrackingSplitLink = { tracking_code: string; status: RequestStatus; need: 'RESCUE' | 'RELIEF' };

export type MissionStopKind = 'SOS' | 'WAREHOUSE';

export type MissionStopStatus =
  | 'PENDING'
  | 'EN_ROUTE'
  | 'ON_SCENE'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export type MissionRouteState = 'READY' | 'QUEUED' | 'COMPUTING' | 'FAILED';

export type MissionRouteActionType =
  | 'ACCEPT'
  | 'DECLINE'
  | 'START'
  | 'ARRIVE'
  | 'COMPLETE_STOP'
  | 'FAIL_STOP'
  | 'CANCEL'
  | 'RETRY_ROUTE';

export interface MissionRouteStop {
  id: string;
  request_id: string | null;
  work_cycle?: number;
  request_status?: RequestStatus | null;
  request_work_cycle?: number | null;
  deferred_supply?: boolean;
  followup_status?: MissionStatus | null;
  supply_pending?: boolean | null;
  delivery_only?: boolean;
  needs_rescue?: boolean;
  sequence: number;
  kind: MissionStopKind;
  location: { latitude: number; longitude: number };
  status: MissionStopStatus;
  priority?: PriorityLevel | null;
  evidence?: MissionEvidenceItem[];
  tracking_code?: string | null;
  outcome_note?: string | null;
  description?: string | null;
  people_affected?: number | null;
  reporter_contact_phone?: string | null;
}

export interface MissionRouteSupplyPlan {
  warehouse: { id: string; name?: string | null; location?: { latitude: number; longitude: number } };
  targets: {
    request_id: string;
    work_cycle?: number;
    lines: { item_id: string; quantity: string }[];
  }[];
}

export interface MissionRoutePlan {
  geometry?: { type: 'LineString'; coordinates: [number, number][] };
  stops: {
    id?: string;
    latitude: number;
    longitude: number;
    sequence: number;
    kind: MissionStopKind;
    arrival_ms?: number;
    rescue_window?: { due_ms: number; preview_travel_ms?: number; accepted_ms?: number } | null;
  }[];
  calculated_at?: string;
  distance_m: number;
  duration_s: number;
  supply_plan?: MissionRouteSupplyPlan | null;
}

export interface MissionRouteView {
  mission_id: string;
  is_routed: boolean;
  route_state: MissionRouteState;
  route_error?: string | null;
  route_revision: number;
  status: MissionStatus;
  version: number;
  can_manage: boolean;
  can_cancel: boolean;
  can_closeout: boolean;
  on_behalf: boolean;
  team_id: string;
  team_position?: { latitude: number; longitude: number; captured_at: string } | null;
  route: MissionRoutePlan | null;
  initial_route?: MissionRoutePlan | null;
  stops: MissionRouteStop[];
}

export interface MissionRouteActionPayload {
  action: MissionRouteActionType;
  expected_version: number;
  stop_id?: string;
  note?: string;
  recorded_basis?: 'RADIO' | 'PHONE' | 'IN_PERSON' | 'OTHER';
  reported_by?: string;
}

export interface MissionTimelineEvent {
  id: string;
  actor_user_id?: string | null;
  from_status?: string | null;
  to_status: string;
  recorded_basis?: string | null;
  reported_by?: string | null;
  reason?: string | null;
  outcome_note?: string | null;
  occurred_at: string;
  recorded_at: string;
  recorded_on_behalf: boolean;
}

export interface MissionEvidenceItem {
  id: string;
  state: string;
  size_bytes: number;
  detected_mime: string;
  checksum: string;
  created_at: string;
}

export interface RequestEvidenceReference {
  id: string;
  state: 'READY';
  size_bytes: number;
  detected_mime: 'image/jpeg' | 'image/png' | 'video/mp4';
  checksum: string;
  created_at: string;
}

export interface MissionTimelinePage {
  items: MissionTimelineEvent[];
}

export interface MissionEvidencePage {
  items: MissionEvidenceItem[];
}

export interface Mission {
  priority?: PriorityLevel | null;
  tracking_code?: string | null;
  id: string;
  request_id: string;
  is_routed?: boolean;
  team: {
    id: string;
    name: string;
    reporting_mode?: 'APP' | 'COORDINATOR';
    external_contact_note?: string | null;
  };
  version: number;
  work_cycle: number;
  status: MissionStatus;
  mission_kind?: MissionKind;
  category: IncidentCategoryCode | null;
  category_label?: string | null;
  description: string | null;
  people_affected: number | null;
  declared_danger: boolean;
  /** True only for an active leader of the mission's team; server-derived. */
  can_manage_mission: boolean;
  location: GeoLocation | null;
  reporter_contact_phone?: string | null; // Chỉ dành cho Đội trưởng
  beneficiary_contact_phone?: string | null;
  alternate_contact?: {
    name: string;
    phone?: string | null;
  } | null;
  created_at: string;
  current_situation?: {
    description: string | null;
    people_affected: number | null;
    children_count: number | null;
    elderly_count: number | null;
    declared_danger: boolean;
    location: GeoLocation | null;
    approved_at: string;
    changed_since_assignment: boolean;
  };
}

export interface MissionDetail extends Mission {
  timeline: MissionTimelinePage;
  evidence: MissionEvidencePage;
  reporter_outcome?: { event_type: ReporterOutcomeEvent; occurred_at: string };
  /** SOS scene media attached by the reporter; returned for staff and volunteer team leaders. */
  request_evidence?: MissionEvidencePage;
}

export interface TeamMemberItem {
  team_id: string;
  user_id: string;
  member_role: 'LEADER' | 'MEMBER';
  joined_at: string;
}

export interface TeamSkillOption {
  code: string;
  display_name: string;
}

export interface TeamPositionLocation {
  type: 'Point';
  coordinates: [number, number];
}

export interface TeamPositionSummary {
  location?: TeamPositionLocation;
  age_s: number;
  accuracy_m: number | null;
  source: 'GPS' | 'MANUAL_PIN' | 'COORDINATOR_REPORTED';
}

export interface RescueTeam {
  id: string;
  name: string;
  version: number;
  availability: 'AVAILABLE' | 'UNAVAILABLE';
  status: 'ACTIVE' | 'INACTIVE';
  kind: 'VOLUNTEER' | 'MILITARY' | 'GOVERNMENT' | 'OTHER';
  vehicle_plates?: string[]; vehicle_plate?: string | null;
  reporting_mode: 'APP' | 'COORDINATOR';
  skills: string[];
  position: TeamPositionSummary | null;
  busy?: boolean;
  external_contact_note?: string | null;
}

export type TeamMemberRole = 'LEADER' | 'MEMBER';

export interface TeamMember {
  user_id: string;
  display_name: string;
  member_role: TeamMemberRole;
  joined_at: string;
}

export interface TeamMembersPage extends CollectionPage<TeamMember> {
  team_id: string;
  can_manage_members: boolean;
}

export interface TeamMemberCandidate {
  user_id: string;
  username: string;
  display_name: string;
  candidate_kind?: 'VOLUNTEER' | 'CITIZEN';
  pending_invitation?: boolean;
}

// ==================== NOTICES & CAMPAIGNS ====================

export interface NoticeItem {
  id: string;
  notice_type: string;
  payload: Record<string, any>;
  created_at: string;
  read_at: string | null;
}

export interface PublicCampaign {
  id: string;
  title: string;
  objective?: string | null;
  status: 'ACTIVE' | 'PAUSED';
  starts_at?: string | null;
  ends_at?: string | null;
}

export type WeatherAlertLevel = 'WATCH' | 'WARNING' | 'SEVERE';

export interface WeatherPointForecast {
  temperature_c?: number | null;
  latitude: number;
  longitude: number;
  rain_24h_mm: number;
  peak_rain_1h_mm: number;
  max_gust_kmh: number;
  alerts: {
    code: 'HEAVY_RAIN' | 'STRONG_WIND' | 'THUNDERSTORM';
    level: WeatherAlertLevel;
    message: string;
    value: number | null;
  }[];
  hourly: {
    time: string[];
    rain_mm: number[];
    gust_kmh: number[];
  };
  source: string;
  attribution: string;
  disclaimer: string;
  horizon_hours: number;
  fetched_at: string;
  stale: boolean;
}

export interface WeatherLocationForecast {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  rain_24h_mm: number;
  peak_rain_1h_mm: number;
  max_gust_kmh: number;
  alerts: {
    code: 'HEAVY_RAIN' | 'STRONG_WIND' | 'THUNDERSTORM';
    level: WeatherAlertLevel;
    message: string;
    value: number | null;
  }[];
  hourly: {
    time: string[];
    rain_mm: number[];
    gust_kmh: number[];
  };
}

export interface WeatherSnapshot {
  source: string;
  attribution: string;
  disclaimer: string;
  horizon_hours: number;
  fetched_at: string;
  stale: boolean;
  alert_count: number;
  locations: WeatherLocationForecast[];
}

// ==================== LOGISTICS (DONATIONS) ====================

export interface DonationDriveItem {
  item_id: string;
  name?: string;
  item_name?: string;
  item_type_code?: string;
  item_type_name?: string;
  unit_code: string;
  unit_name: string;
  scale?: number;
  target_quantity: string;
  accepted_total?: string;
  acceptance_note?: string;
}

export interface DonationDrive {
  id: string;
  title: string;
  description?: string;
  intake_warehouse_name?: string;
  address_note?: string;
  intake_location?: {
    warehouse_name: string;
    address_note?: string | null;
    location?: {
      type: 'Point';
      coordinates: [number, number];
    } | null;
  };
  opens_at?: string | null;
  closes_at?: string | null;
  status: 'OPEN';
  campaign_status?: 'ACTIVE' | 'PAUSED' | 'CLOSED' | null;
  campaign_status_at?: string | null;
  /** Only when the list was requested with a position; null when the warehouse hides its location. */
  distance_m?: number | null;
  items: DonationDriveItem[];
  accepted_total?: string;
  created_at?: string;
  generated_at?: string;
}

export interface DonationDeclarationPayload {
  donor_name: string;
  donor_phone: string;
  public_display_name?: boolean;
  lines: {
    item_id: string;
    declared_quantity: string;
  }[];
}

export type DonationDeliveryStatus =
  | 'DECLARED'
  | 'COUNTING'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'POSTED'
  | 'REJECTED'
  | 'CANCELLED';

export interface DonationRecountLine {
  item_id: string;
  item_name: string;
  unit_name: string;
  counted_quantity: string;
  accepted_quantity: string;
  original_quantity: string;
  booked_quantity: string;
}

export interface DonationTrackingDetail {
  id: string;
  public_code: string;
  can_manage: boolean;
  status: DonationDeliveryStatus;
  progress: { status: DonationDeliveryStatus };
  declaration: {
    revision: number | null;
    created_by_kind?: string | null;
    public_display_name?: boolean;
    lines: {
      item_id?: string;
      item_name?: string;
      unit_name?: string;
      declared_quantity: string;
    }[];
  };
  receipt?: {
    count_revision: number;
    recount?: DonationRecountLine[];
    lines: {
      item_id?: string;
      item_name?: string;
      unit_name?: string;
      declared_quantity?: string;
      counted_quantity?: string;
      accepted_quantity?: string;
      held_quantity?: string;
      rejected_quantity?: string;
      condition_note?: string | null;
    }[];
  } | null;
  disputes?: {
    id: string;
    status: string;
    reason: string;
    opened_at: string;
    resolution_note?: string | null;
  }[];
  attachments?: (DonationEvidenceReference & { dispute_id?: string | null })[];
}

export interface DonationEvidenceReference {
  id: string;
  state: 'READY';
  size_bytes: number;
  detected_mime: 'image/jpeg' | 'image/png' | 'video/mp4';
  created_at: string;
}

// Bằng chứng đa phương tiện (Ảnh / Video)
export interface EvidenceDownload {
  url: string;
  expires_in: number;
}

// Nhật ký sự kiện chi tiết của Yêu cầu cứu hộ
export interface ReporterEvent {
  event_type: string;
  public_text_code: string;
  occurred_at: string;
}

export interface ReporterEventPage {
  items: ReporterEvent[];
  more: boolean;
  cursor?: string;
}

// Báo cáo tổng hợp quyên góp công khai (Minh bạch)
export interface PublicDonationSummaryItem {
  item?: {
    id: string;
    name: string;
  };
  unit?: {
    code: string;
    display_name: string;
    scale: number;
  };
  accepted?: string;
  distributed?: string;
}

export interface PublicDonationReportSummary {
  view: string;
  filter_id: string;
  items: PublicDonationSummaryItem[];
  more: boolean;
  cursor?: string;
  generated_at: string;
}

// Danh sách đóng góp công khai theo đợt quyên góp (GET /logistics/public/donation-drives/:id/contributions)
export interface PublicDriveContributionLine {
  item_id: string;
  item_name: string;
  unit_name: string;
  accepted_quantity: string;
}

export interface PublicDriveContributionItem {
  donor_display_name: string;
  received_at: string;
  items: PublicDriveContributionLine[];
}

export interface PublicDriveContributionsPage {
  items: PublicDriveContributionItem[];
  more: boolean;
  cursor?: string;
  generated_at: string;
}

// Cập nhật lại bản khai quyên góp
export interface ReviseDonationDeclarationPayload {
  expected_version: number;
  public_display_name?: boolean;
  lines: {
    item_id: string;
    declared_quantity: string;
  }[];
}

// Chi tiết mở rộng của Đội cứu hộ
export type RescueTeamDetail = RescueTeam;

// ==================== REVIEWER (KIỂM ĐẾM & DUYỆT QUYÊN GÓP) ====================

export type ReceiptReviewDecision = 'APPROVE' | 'REJECT' | 'REQUEST_RECOUNT';

export type ReceiptLineFlag =
  | 'MATCH'
  | 'SHORT'
  | 'OVER'
  | 'UNEXPECTED_ITEM'
  | 'UNIT_OR_SCALE_ERROR'
  | 'EXPIRING_SOON';

export interface StaffDonationDeliveryItemSummary {
  item_name: string;
  unit_name: string;
  quantity: string;
}

export interface StaffDonationDelivery {
  id: string;
  drive_id: string;
  drive_title: string;
  campaign_id: string | null;
  intake_warehouse_id: string;
  warehouse_name: string;
  public_code: string;
  donor_name: string;
  donor_phone: string;
  status: DonationDeliveryStatus;
  version: number;
  receipt_id: string | null;
  created_at: string;
  declared_items?: StaffDonationDeliveryItemSummary[];
  accepted_items?: StaffDonationDeliveryItemSummary[];
}

export interface DonationReceiptLine {
  item_id: string;
  item_name: string;
  unit_code?: string;
  unit_name: string;
  unit_scale: number;
  declared_quantity?: string | null;
  counted_quantity?: string;
  accepted_quantity?: string;
  held_quantity?: string;
  rejected_quantity?: string;
  condition_note?: string | null;
  expiry_date?: string | null;
  has_count_line: boolean;
  flags?: ReceiptLineFlag[];
}

export interface DonationReceiptReview {
  decision: ReceiptReviewDecision;
  reason: string | null;
  reviewed_at: string;
}

export interface DonationReceiptDetail {
  id: string;
  delivery_id: string;
  warehouse_id: string;
  warehouse_name: string;
  drive_id: string;
  drive_title: string;
  public_code: string;
  donor_name: string;
  donor_phone: string;
  delivery_status: DonationDeliveryStatus;
  version: number;
  created_at: string;
  delivery: {
    id: string;
    drive_id: string;
    drive_title: string;
    public_code: string;
    donor_name: string;
    donor_phone: string;
    status: DonationDeliveryStatus;
  };
  count: {
    revision: number;
    declaration_revision: number;
    note?: string | null;
    is_own_count?: boolean;
    is_count_author?: boolean;
    lines: DonationReceiptLine[];
  } | null;
  review: DonationReceiptReview | null;
  recount?: DonationRecountLine[];
  can_release_held?: boolean;
  confirmation?: {
    matched: boolean;
    posted: boolean;
    mismatched_items: string[];
  };
  generated_at?: string;
}

export interface ReceiptCountLinePayload {
  item_id: string;
  counted_quantity: string;
  accepted_quantity: string;
  held_quantity: string;
  rejected_quantity: string;
  condition_note?: string;
  expiry_date?: string;
}

export interface DonationDisputeItem {
  id: string;
  delivery_id: string;
  status: 'OPEN' | 'RECOUNT_ALLOWED' | 'RESOLVED';
  opened_by_kind: string;
  reason: string;
  resolution_note: string | null;
  opened_at: string;
  resolved_at: string | null;
  recount_matched?: boolean | null;
  recount_allowed_by_me?: boolean;
  public_code: string;
  drive_id: string;
  drive_title: string;
  donor_phone: string;
}

export interface OperationsIntakeDashboard {
  intake?: {
    deliveries_by_status: Record<string, number>;
    awaiting_count_or_review: number;
    pending_review: number;
    open_disputes: number;
    drives_by_status: Record<string, number>;
    reviews_last_7d: Record<string, number>;
  };
}
