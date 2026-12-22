import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const string = (format) => ({ type: 'string', ...(format ? { format } : {}) });
const uuid = () => string('uuid');
const integer = () => ({ type: 'integer' });
const boolean = () => ({ type: 'boolean' });
const array = (items) => ({ type: 'array', items });
const object = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });
const text = string();
const dateTime = string('date-time');
const id = uuid();
const version = integer();
const reporterOutcome = { type: 'string', enum: ['SENT_BY_MISTAKE', 'SAFE'] };
const vehiclePlate = { anyOf: [{ type: 'string', maxLength: 20, pattern: '^(?=.*[0-9])[A-Za-z0-9][A-Za-z0-9 .-]*[A-Za-z0-9]$' }, { type: 'null' }] };
const teamContactPhone = { anyOf: [{ type: 'string', pattern: '^[+]?[0-9]{8,15}$' }, { type: 'null' }] };
const quantity = { type: 'string', description: 'Decimal quantity encoded as a string and validated against the unit scale.' };
const aliasList = { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 60 } };
const response = (schema, description = 'Documented response shape.', example, headers) => ({
  description,
  ...(headers ? { headers } : {}),
  content: { 'application/json': { schema, ...(example ? { example } : {}) } },
});
const request = (schema, example) => ({
  required: true,
  content: { 'application/json': { schema, ...(example ? { example } : {}) } },
});
const item = (properties, required = []) => array(object(properties, required));
const page = (rowProperties) => object({ items: item(rowProperties), more: boolean(), cursor: text });
const versionBody = (properties = {}, required = []) => object({ expected_version: version, ...properties }, ['expected_version', ...required]);
const point = object({
  type: { type: 'string', const: 'Point' },
  coordinates: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
}, ['type', 'coordinates']);
const teamViewSchema = object({
  id,
  name: text,
  kind: { type: 'string', enum: ['VOLUNTEER', 'MILITARY', 'GOVERNMENT', 'OTHER'] },
  reporting_mode: { type: 'string', enum: ['APP', 'COORDINATOR'] },
  availability: { type: 'string', enum: ['AVAILABLE', 'UNAVAILABLE'] },
  status: { type: 'string', enum: ['ACTIVE', 'INACTIVE'] },
  busy: { ...boolean(), description: 'Whether the team has an offered or active mission.' },
  skills: array(text),
  external_contact_note: { anyOf: [text, { type: 'null' }], description: 'Contact point of a coordinator-reported team; returned only to coordinators.' },
  vehicle_plate: vehiclePlate, vehicle_plates: { ...array(vehiclePlate.anyOf[0]), maxItems: 50, uniqueItems: true },
  contact_phone: { ...teamContactPhone, description: 'Shareable line returned here only to staff who manage this team. A valid SOS tracker may see it after acceptance.' },
  leader_name: { anyOf: [text, { type: 'null' }] },
  leader_phone: { ...teamContactPhone, description: 'Dispatch phone for the current roster leader, returned on team management views to authorized managers.' },
  has_leader: { ...boolean(), description: 'Whether the team has a current roster leader.' },
  position: { anyOf: [
    { type: 'null' },
    object({
      age_s: integer(),
      accuracy_m: { anyOf: [{ type: 'number' }, { type: 'null' }] },
      source: { type: 'string', enum: ['GPS', 'MANUAL_PIN', 'COORDINATOR_REPORTED'] },
      location: point,
    }, ['age_s', 'accuracy_m', 'source']),
  ] },
  version,
}, ['id', 'name', 'kind', 'reporting_mode', 'availability', 'status', 'skills', 'position', 'version']);
const teamListSchema = object({ items: array({ ...teamViewSchema, properties: {
  ...teamViewSchema.properties,
  distance_m: { ...integer(), description: 'Distance to the requested SOS when a team position is available.' },
  skill_eligible: { ...boolean(), description: 'Whether the team has all skills required for the SOS.' },
} }), more: boolean(), cursor: text });
const idempotentCommandResponseHeaders = {
  'Cache-Control': { $ref: '#/components/headers/CacheControlNoStore' },
  'Idempotent-Replay': { $ref: '#/components/headers/IdempotentReplay' },
};
const logisticsCommandResponseHeaders = {
  'Cache-Control': { description: 'Prevents storage of the Logistics API result.', schema: { type: 'string', enum: ['no-store'] } },
  'Idempotent-Replay': { description: 'Present as true when this response replays the original command result.', schema: { type: 'string', enum: ['true'] } },
};
const requestCampaignAssociationViewSchema = object({
  id, status: text, version,
  campaign_id: { anyOf: [id, { type: 'null' }] },
  campaign_match_state: { type: 'string', enum: ['UNMATCHED', 'AUTO_ATTACHED', 'CONFLICT', 'MANUAL'] },
  campaign_candidate_ids: { anyOf: [array(id), { type: 'null' }] },
}, ['id', 'status', 'version', 'campaign_id', 'campaign_match_state', 'campaign_candidate_ids']);
const requestClaimViewSchema = object({
  id, status: text, version,
  campaign_id: { anyOf: [id, { type: 'null' }] },
  handled_by: { anyOf: [id, { type: 'null' }] },
  handled_at: { anyOf: [dateTime, { type: 'null' }] },
}, ['id', 'status', 'version', 'campaign_id', 'handled_by', 'handled_at']);
const identityDetails = {
  listIdentityAuditLogs: {
    summary: 'Search append-only audit records.',
    description: 'Filters by entity type and optional UTC date-time bounds. `from` is inclusive and `to` is exclusive. Keyset cursors are bound to all active filters.',
    query: [
      { name: 'from', in: 'query', schema: { ...dateTime, description: 'Inclusive UTC lower bound for created_at.' } },
      { name: 'to', in: 'query', schema: { ...dateTime, description: 'Exclusive UTC upper bound for created_at.' } },
    ],
  },
  getIdentityUser: {
    summary: 'Get a user profile.',
  },
  registerCitizen: {
    summary: 'Start a citizen registration and send an email verification code.',
    description: 'Creates a pending registration request valid for ten minutes, without creating an account or reserving its username/email. The user object previews the prospective account UUID. A valid six-digit OTP creates the account and its CITIZEN grant atomically. Codes last five minutes, capped by the fixed registration deadline; resend never extends that deadline. Replaying an expired registration key returns REGISTRATION_EXPIRED; start again with a new key. WEB requests require the pre-session cookie and CSRF token; NATIVE requests send no cookies or Origin.',
  },
  identityAuthVerifyEmail: {
    summary: 'Verify a citizen email address.',
    description: 'A valid unconsumed code creates the account and CITIZEN grant in one transaction. Expired registration requests and expired, wrong or consumed codes never activate an account. Username/email conflicts are checked against existing accounts at verification time.',
    request: request(object({ challenge_id: id, code: { type: 'string', pattern: '^\\d{6}$' } }, ['challenge_id', 'code'])),
    response: response(object({ verified: { type: 'boolean', const: true }, user: object({ id, username: text, display_name: text }, ['id', 'username', 'display_name']) }, ['verified', 'user'])),
  },
  identityAuthResendEmailOtp: {
    summary: 'Resend the email verification code.',
    description: 'Rotates the challenge after the resend cooldown while the registration is still live. The new code expires after five minutes or at the original ten-minute registration deadline, whichever comes first. Unknown or expired requests return no usable challenge.',
    request: request(object({ challenge_id: id }, ['challenge_id'])),
    response: response(object({ challenge_id: { anyOf: [id, { type: 'null' }] }, email_sent: boolean() }, ['challenge_id', 'email_sent'])),
  },
  identityAuthRequestPasswordReset: {
    summary: 'Request a password-reset code by email.',
    description: 'Unknown, inactive, unverified, and eligible local-password accounts receive the same accepted response. An active, verified Google-only account returns 409 PASSWORD_RESET_GOOGLE_ONLY so the user can stay on the email step and continue with Google sign-in. Only active accounts with a verified email and an existing local password receive a six-digit code through the encrypted Identity email outbox. The code is purpose-bound, expires after five minutes, allows at most five attempts, and is invalidated when another reset request is created. WEB requests require the pre-session cookie and CSRF token; NATIVE requests send no cookies or Origin.',
    parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
    request: request(object({ email: { type: 'string', format: 'email', maxLength: 254 } }, ['email'])),
    response: response(object({ challenge_id: id }, ['challenge_id']), 'Accepted password-reset request. The response shape is shared by unknown, inactive, unverified, and eligible local-password accounts.'),
  },
  identityAuthConfirmPasswordReset: {
    summary: 'Confirm the password-reset code and set a new password.',
    description: 'The six-digit code can be used once and expires after five minutes. At most five code attempts are accepted. On success, the password is stored with Argon2id, all outstanding reset codes are invalidated, authz_version advances, and every active session family is revoked. WEB requests require the pre-session cookie and CSRF token; NATIVE requests send no cookies or Origin.',
    parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
    request: request(object({
      challenge_id: id,
      code: { type: 'string', pattern: '^\\d{6}$' },
      new_password: { type: 'string', minLength: 1, maxLength: 256 },
    }, ['challenge_id', 'code', 'new_password'])),
    noBody: true,
  },
  identityAuthGoogleLogin: {
    summary: 'Create a session using a verified Google identity.',
    description: 'The server verifies the Google ID token against configured client IDs. Accounts are matched by the stable Google subject; an existing account is never linked by email alone. WEB sessions use secure cookies; NATIVE sessions return tokens in JSON.',
    request: request(object({
      id_token: { type: 'string', minLength: 20, maxLength: 8192 },
      client_kind: { type: 'string', enum: ['WEB', 'NATIVE'] },
      first_time_username: { type: 'string', minLength: 3, maxLength: 64, pattern: '^[A-Za-z0-9._-]+$' },
    }, ['id_token', 'client_kind'])),
    response: response({ oneOf: [
      object({ user: { $ref: '#/components/schemas/AuthUser' }, session: object({ expires_at: dateTime }, ['expires_at']), must_change_password: { type: 'boolean', const: false } }, ['user', 'session', 'must_change_password']),
      object({ user: { $ref: '#/components/schemas/AuthUser' }, access_token: text, refresh_token: text, expires_in: integer(), must_change_password: { type: 'boolean', const: false } }, ['user', 'access_token', 'refresh_token', 'expires_in', 'must_change_password']),
    ] }, 'Verified Google login response; WEB returns cookies and NATIVE returns bearer tokens.'),
  },
  identityAuthLinkGoogle: {
    summary: 'Link a verified Google identity to the signed-in account.',
    request: request(object({ id_token: { type: 'string', minLength: 20, maxLength: 8192 } }, ['id_token'])),
    response: response(object({ linked: { type: 'boolean', const: true } }, ['linked'])),
  },
  identityInternalActiveUserCheck: {
    request: request(object({ user_id: id }, ['user_id'])),
    response: response({ oneOf: [
      object({ active: { type: 'boolean', const: true } }, ['active']),
      object({ active: { type: 'boolean', const: false }, reason: { type: 'string', enum: ['USER_NOT_FOUND', 'USER_INACTIVE'] } }, ['active', 'reason']),
    ] }),
  },
  identityInternalSearchActiveUsers: {
    summary: 'Search active accounts for a Response team roster.',
    description: 'Restricted to the Response service token. Searches active accounts by username or display-name prefix and returns only the fields needed by the team member picker. Results use a filter-bound keyset cursor and are not cached.',
    request: request(object({
      query: { type: 'string', minLength: 2, maxLength: 64 },
      cursor: { type: 'string', maxLength: 2048 },
      limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
    }, ['query'])),
    response: response(object({
      items: item({ id, username: text, display_name: text }, ['id', 'username', 'display_name']),
      more: boolean(), cursor: text,
    }, ['items', 'more']), 'Active account search results.', undefined, {
      'Cache-Control': { $ref: '#/components/headers/CacheControlNoStore' },
    }),
  },
  identityInternalTeamLeaderEligibility: {
    request: request(object({ user_id: id }, ['user_id'])),
    response: response({ oneOf: [object({ eligible: { type: 'boolean', const: true } }, ['eligible']), object({ eligible: { type: 'boolean', const: false }, reason: { type: 'string', enum: ['USER_NOT_FOUND', 'USER_INACTIVE', 'MEMBERSHIP_REQUIRED', 'VOLUNTEER_GRANT_REQUIRED'] } }, ['eligible', 'reason'])] }),
  },
};

const identityRoleCodes = [
  'WAREHOUSE_STAFF',
  'CITIZEN', 'VOLUNTEER', 'COORDINATOR',
  'OPERATIONS_MANAGER', 'REVIEWER', 'ADMIN',
];

const identityPaginationQueries = {
  listIdentityUsers: ['cursor', 'limit'],
  listIdentityUserGrants: ['cursor', 'limit'],
  listIdentityAuditLogs: ['cursor', 'limit'],
};

const campaignCenterSchema = object({
  lat: { type: 'number', minimum: -90, maximum: 90 },
  lng: { type: 'number', minimum: -180, maximum: 180 },
}, ['lat', 'lng']);
const campaignSpatialFields = {
  center: { anyOf: [campaignCenterSchema, { type: 'null' }] },
  radius_m: { anyOf: [{ type: 'integer', minimum: 500, maximum: 300000 }, { type: 'null' }] },
};
const campaignEngagementSchema = object({
  id, campaign_id: id, campaign_name: { anyOf: [text, { type: 'null' }] },
  campaign_status: { anyOf: [text, { type: 'null' }] }, user_id: id,
  started_at: dateTime, last_active_at: dateTime, ended_at: { anyOf: [dateTime, { type: 'null' }] },
  ended_reason: { anyOf: [{ type: 'string', enum: ['LEFT', 'EXPIRED', 'SWITCHED', 'CAMPAIGN_CLOSED'] }, { type: 'null' }] },
  active: boolean(),
}, ['id', 'campaign_id', 'user_id', 'started_at', 'last_active_at', 'ended_at', 'ended_reason', 'active']);
const campaignHistoryItemSchema = object({
  occurred_at: dateTime, event_type: text,
  actor: { anyOf: [object({ id, display_name: { anyOf: [text, { type: 'null' }] } }, ['id', 'display_name']), { type: 'null' }] },
  request_id: { anyOf: [id, { type: 'null' }] }, mission_id: { anyOf: [id, { type: 'null' }] },
  payload: { anyOf: [{ type: 'object', additionalProperties: true }, { type: 'null' }] },
}, ['occurred_at', 'event_type', 'actor', 'request_id', 'mission_id', 'payload']);

const requestQueueSearchBody = object({
  q: { type: 'string', minLength: 1, maxLength: 32 },
  cursor: { type: 'string', maxLength: 2000 },
  limit: { type: 'integer', minimum: 1, maximum: 100 },
  campaign_id: id,
  status: { type: 'string', enum: ['SUBMITTED', 'VERIFYING', 'VERIFIED', 'REJECTED', 'DUPLICATE', 'TRIAGED', 'DISPATCHED', 'IN_PROGRESS', 'RESOLVING', 'RESOLVED', 'CLOSED', 'CANCELLED'] },
  priority: { type: 'string', enum: ['P1', 'P2', 'P3', 'P4'] },
  attention: { type: 'string', enum: ['DANGER_WAITING', 'VERIFY_OVERDUE', 'AWAITING_TEAM', 'OFFER_OVERDUE'] },
  review_lane: { type: 'string', enum: ['NORMAL', 'RATE_LIMITED_REVIEW', 'PROXY_QUOTA_REVIEW', 'ALL'] },
  category: { type: 'string', pattern: '^[A-Z0-9_]{2,32}$' },
  from: dateTime,
  to: dateTime,
  bbox: { type: 'string', maxLength: 128, pattern: '^-?\\d+(?:\\.\\d+)?,-?\\d+(?:\\.\\d+)?,-?\\d+(?:\\.\\d+)?,-?\\d+(?:\\.\\d+)?$' },
  declared_danger: { type: 'string', enum: ['true', 'false'] },
  overdue: { type: 'string', enum: ['true', 'false'] },
  unassigned: { type: 'string', enum: ['true', 'false'] },
  campaign_match_state: { type: 'string', enum: ['UNMATCHED', 'AUTO_ATTACHED', 'CONFLICT', 'MANUAL'] },
}, ['q']);
const myRequestSearchBody = object({
  q: { type: 'string', minLength: 1, maxLength: 32 },
  cursor: { type: 'string', maxLength: 2000 },
  limit: { type: 'integer', minimum: 1, maximum: 100 },
}, ['q']);

const routedStopSchema = object({ id, sequence:integer(), kind:{type:'string',enum:['SOS','WAREHOUSE']}, request_id:{anyOf:[id,{type:'null'}]}, tracking_code:text, priority:text,work_cycle:integer(),request_work_cycle:integer(),request_status:text,
  latitude:{type:'number'},longitude:{type:'number'},location:object({latitude:{type:'number'},longitude:{type:'number'}}),status:text,outcome_note:{anyOf:[text,{type:'null'}]} });
const routePlanSchema = object({ provider:text,geometry:object({type:{type:'string',const:'LineString'},coordinates:array(array({type:'number'}))}),stops:array(routedStopSchema),
  distance_m:{type:'number'},duration_s:{type:'number'},calculated_at:dateTime,origin:object({latitude:{type:'number'},longitude:{type:'number'},captured_at:dateTime}),legs:array({type:'object'}),supply_plan:{type:['object','null']},attribution:text });
const missionDraftSchema = object({id,campaign_id:id,anchor_request_id:id,team_id:id,team_name:{type:['string','null']},auto_offer:boolean(),status:{type:'string',enum:['QUEUED','COMPUTING','READY','FAILED','OFFERED','CANCELLED']},version,error_code:{anyOf:[text,{type:'null'}]},mission_id:{anyOf:[id,{type:'null'}]},created_at:dateTime,
  requests:item({id,tracking_code:text,priority:text}),route:{anyOf:[routePlanSchema,{type:'null'}]} },['id','status','version','requests']);
const routedMissionViewSchema = object({mission_id:id,is_routed:boolean(),status:text,version,team_id:id,team:{anyOf:[object({name:text,contact_phone:{type:['string','null']},leader_name:{type:['string','null']},leader_phone:{type:['string','null']}}),{type:'null'}]},can_manage:boolean(),can_cancel:boolean(),can_closeout:boolean(),team_position:{anyOf:[object({latitude:{type:'number'},longitude:{type:'number'},captured_at:{type:'string',format:'date-time'}}),{type:'null'}]},route_state:{type:'string',enum:['READY','QUEUED','COMPUTING','FAILED']},route_error:{anyOf:[text,{type:'null'}]},route_revision:integer(),on_behalf:boolean(),route:routePlanSchema,initial_route:routePlanSchema,stops:array(routedStopSchema)},['mission_id','status','version','stops']);
const routePageQuery = [{name:'limit',in:'query',schema:{type:'integer',minimum:1,maximum:100}},{name:'cursor',in:'query',schema:text}];
const responseDetails = {
  responseMissionRoutingNearby:{summary:'Nearby same-category SOS in coordinator scope',query:routePageQuery,response:response(object({items:item({id,tracking_code:text,status:text,priority:{anyOf:[text,{type:'null'}]},version,distance_m:{type:'number'},selectable:boolean(),assigned:boolean(),pending_supplement:boolean(),approx_location:object({latitude:{type:'number'},longitude:{type:'number'}})}),more:boolean(),cursor:text}))},
  responseMissionRoutingCreate:{summary:'Prepare a durable route draft, optionally offering the mission when ready',request:request(object({anchor_request_id:id,request_ids:{...array(id),minItems:1,maxItems:5,uniqueItems:true},team_id:id,override_reason:text,
    delivery_priority: {
      type: 'string', enum: ['P1', 'P2', 'P3', 'P4'],
      description: 'Only for a pending follow-up delivery on the anchor SOS. At most one effective P1 is allowed per route.',
    },
    auto_offer:boolean()},['anchor_request_id','request_ids','team_id'])),response:response(missionDraftSchema)},
  responseMissionRoutingDetail:{response:response(missionDraftSchema)},
  responseMissionRoutingList:{query:[...routePageQuery,{name:'anchor_request_id',in:'query',schema:id}],response:response(object({items:array(missionDraftSchema),more:boolean(),cursor:text}))},
  responseMissionRoutingRetry:{request:request(versionBody()),response:response(missionDraftSchema)},
  responseMissionRoutingOffer:{request:request(versionBody()),response:response(object({id,status:text,version,team_id:id,is_routed:boolean()}))},
  responseMissionRoutingCloseout:{summary:"Close completed SOS in a terminal routed mission",request:request(versionBody()),response:response(object({mission_id:id,closed:integer(),pending:integer(),blocked:integer(),items:item({request_id:id,status:text,code:text,message:text})}))},
  responseMissionRoutingRoute:{response:response(routedMissionViewSchema)},
  responseMissionRoutingAction:{request:request(versionBody({action:{type:'string',enum:['ACCEPT','DECLINE','START','ARRIVE','COMPLETE_STOP','FAIL_STOP','CANCEL','RETRY_ROUTE']},stop_id:id,note:text,recorded_basis:{type:'string',enum:['PHONE','RADIO','IN_PERSON','OTHER']},reported_by:text},['action'])),response:response(object({id,status:text,version}))},
  listRequestQueue: {
    removeQuery: ['q'],
    query: [
      { name: 'campaign_id', in: 'query', schema: id },
      { name: 'campaign_match_state', in: 'query', schema: { type: 'string', enum: ['UNMATCHED', 'AUTO_ATTACHED', 'CONFLICT', 'MANUAL'] } },
    ],
  },
  listMyRequests: { removeQuery: ['q'] },
  responseRequestOperationsSearchQueue: {
    summary: 'Search scoped coordinator SOS requests',
    description: 'Search by tracking-code substring or exact normalized reporter phone. Search criteria are sent in the JSON body so SOS tracking codes never appear in URLs or request logs.',
    request: request(requestQueueSearchBody),
    response: response({ $ref: '#/components/schemas/RequestQueuePage' }, 'Matching requests within the caller\'s coordinator scope, newest first.', undefined, {
      'Cache-Control': { $ref: '#/components/headers/CacheControlNoStore' },
    }),
  },
  responseTrackingSearchMyRequests: {
    summary: 'Search requests owned by the active reporter account',
    description: 'Search by tracking-code substring or exact normalized reporter phone. The JSON body keeps tracking codes out of URLs and request logs; results remain scoped to the active reporter account.',
    request: request(myRequestSearchBody),
    response: response({ $ref: '#/components/schemas/MyRequestPage' }, 'Matching requests owned by the caller, newest first.', undefined, {
      'Cache-Control': { $ref: '#/components/headers/CacheControlNoStore' },
    }),
  },
  createCampaign: {
    summary: 'Create a campaign with an optional spatial matching area.',
    request: request(object({
      name: { type: 'string', minLength: 1 }, objective: { anyOf: [text, { type: 'null' }] },
      starts_at: { anyOf: [dateTime, { type: 'null' }] }, ends_at: { anyOf: [dateTime, { type: 'null' }] },
      ...campaignSpatialFields,
    }, ['name'])),
  },
  updateCampaign: {
    summary: 'Update campaign details and its optional spatial matching area.',
    request: request(versionBody({
      name: { type: 'string', minLength: 1 }, objective: { anyOf: [text, { type: 'null' }] },
      starts_at: { anyOf: [dateTime, { type: 'null' }] }, ends_at: { anyOf: [dateTime, { type: 'null' }] },
      ...campaignSpatialFields,
    })),
  },
  responseNoticesMarkAllRead: {
    noBody: true,
    summary: 'Mark all unread notices for the authenticated recipient as read',
    response: response(object({ count: { type: 'integer', minimum: 0 } }, ['count'])),
  },
  listCampaigns: {
    query: [
      { name: 'lat', in: 'query', schema: { type: 'number', minimum: -90, maximum: 90 }, description: 'With lng, orders campaigns nearest first, with centerless campaigns last.' },
      { name: 'lng', in: 'query', schema: { type: 'number', minimum: -180, maximum: 180 }, description: 'Longitude paired with lat for proximity ordering.' },
    ],
    response: response(page({
      id, name: text, objective: { anyOf: [text, { type: 'null' }] }, status: text, version,
      starts_at: { anyOf: [dateTime, { type: 'null' }] }, ends_at: { anyOf: [dateTime, { type: 'null' }] }, created_at: dateTime,
      ...campaignSpatialFields,
    }), 'Campaign page including optional spatial matching areas.'),
  },
  getCampaign: {
    response: response(object({
      id, name: text, objective: { anyOf: [text, { type: 'null' }] }, status: text, version,
      starts_at: { anyOf: [dateTime, { type: 'null' }] }, ends_at: { anyOf: [dateTime, { type: 'null' }] }, created_at: dateTime,
      ...campaignSpatialFields,
    }, ['id', 'name', 'status', 'version', 'center', 'radius_m']), 'Campaign detail including optional spatial matching area.'),
  },
  responseCampaignsTriage: {
    summary: 'List active campaigns ranked by deterministic SOS urgency counts.',
    description: 'Ranks campaigns by unhandled SOS priority counts, overdue SOS count, longest wait, fewer active coordinators, then campaign ID. No AI or automatic SOS priority is used.',
    response: response(object({ items: item({
      id, name: text, status: text,
      urgency: object({
        highest_priority: { anyOf: [{ type: 'string', enum: ['P1', 'P2', 'P3', 'P4'] }, { type: 'null' }] },
        highest_priority_unhandled_count: integer(),
        unhandled_priority_counts: object({ P1: integer(), P2: integer(), P3: integer(), P4: integer() }, ['P1', 'P2', 'P3', 'P4']),
        overdue_count: integer(), longest_wait_seconds: integer(), active_coordinator_count: integer(),
        reason_codes: array({ type: 'string', enum: ['P1_UNHANDLED', 'P2_UNHANDLED', 'P3_UNHANDLED', 'P4_UNHANDLED', 'OVERDUE', 'LONG_WAIT', 'NO_COORDINATOR', 'ROUTINE'] }),
      }, ['highest_priority', 'highest_priority_unhandled_count', 'unhandled_priority_counts', 'overdue_count', 'longest_wait_seconds', 'active_coordinator_count', 'reason_codes']),
      urgency_reasons_vi: array(text),
    }, ['id', 'name', 'status', 'urgency', 'urgency_reasons_vi']) }, ['items']), 'Active campaign triage order and reason labels.'),
  },
  responseCampaignsSosPreview: {
    summary: 'Preview approximate open SOS locations in an active campaign before engagement.',
    description: 'Authenticated primary/sub-coordinators only. No tracking codes, contacts, narratives or request access. Read-only, no-store; newest-first keyset pagination across review lanes.',
    response: response(page({
      id, status: text, priority: { anyOf: [text, { type: 'null' }] }, overdue: boolean(),
      approx_location: object({ latitude: { type: 'number' }, longitude: { type: 'number' } }, ['latitude', 'longitude']),
    })),
  },
  responseCampaignsOverview: {
    summary: 'Return campaign activity, SOS counts, effective claims, overdue SOS and common queue totals.',
    response: response(object({
      items: item({
        id, name: text, status: text, ...campaignSpatialFields,
        active_coordinators: item({ user_id: id, display_name: { anyOf: [text, { type: 'null' }] }, started_at: dateTime, last_active_at: dateTime }, ['user_id', 'display_name', 'started_at', 'last_active_at']),
        request_counts: { type: 'object', additionalProperties: integer() }, active_claim_count: integer(), overdue_count: integer(), has_active_coordinator: boolean(),
      }, ['id', 'name', 'status', 'center', 'radius_m', 'active_coordinators', 'request_counts', 'active_claim_count', 'overdue_count', 'has_active_coordinator']),
      common_queue: object({ unmatched: integer(), conflict: integer() }, ['unmatched', 'conflict']),
    }, ['items', 'common_queue']), 'Campaign overview for primary coordinators.'),
  },
  responseCampaignsMyEngagements: {
    response: response(object({ items: array(campaignEngagementSchema) }, ['items'])),
  },
  responseCampaignsEngage: {
    summary: 'Start or refresh the caller’s campaign coordination engagement.',
    description: 'Requires a SYSTEM COORDINATOR grant and an ACTIVE campaign. Calls are idempotent by Idempotency-Key; at most three campaigns may be active for one user.',
    response: response(campaignEngagementSchema, 'Engagement created or refreshed.', undefined, idempotentCommandResponseHeaders),
  },
  responseCampaignsDisengage: {
    summary: 'End the caller’s coordination engagement without deleting its history.',
    response: response({ oneOf: [
      object({ ...campaignEngagementSchema.properties, ended_at: dateTime, ended_reason: { type: 'string', enum: ['LEFT', 'EXPIRED', 'SWITCHED', 'CAMPAIGN_CLOSED'] }, active: { type: 'boolean', const: false } }, ['id', 'campaign_id', 'user_id', 'started_at', 'last_active_at', 'ended_at', 'ended_reason', 'active']),
      object({ campaign_id: id, active: { type: 'boolean', const: false } }, ['campaign_id', 'active']),
    ] }, 'Ended engagement or an idempotent no-op.', undefined, idempotentCommandResponseHeaders),
  },
  responseCampaignsHistory: {
    summary: 'Return a cursor-paginated campaign relief timeline.',
    query: [
      { name: 'view', in: 'query', schema: { type: 'string', enum: ['full', 'milestones'], default: 'full' }, description: 'Milestones selects rescue decisions and canonical mission transitions before pagination; full retains every audit event.' },
      { name: 'kind', in: 'query', schema: { type: 'string', enum: ['sos', 'mission', 'coordination'] }, description: 'Filter event category before pagination. Cursors are bound to the selected view and kind.' },
    ],
    response: response(page(campaignHistoryItemSchema.properties), 'Unified append-only coordination, request and mission history.'),
  },
  responseCampaignsHistorySummary: {
    response: response(object({
      completed_requests: integer(), cancelled_requests: integer(), open_requests: integer(), completed_missions: integer(),
      median_response_seconds: { anyOf: [{ type: 'number' }, { type: 'null' }] },
      coordinators: item({ user_id: id, display_name: { anyOf: [text, { type: 'null' }] }, total_seconds: integer() }, ['user_id', 'display_name', 'total_seconds']),
    }, ['completed_requests', 'cancelled_requests', 'open_requests', 'completed_missions', 'median_response_seconds', 'coordinators']), 'Campaign relief summary using recorded request and mission events.'),
  },
  responseCampaignsMyHistory: {
    response: response(object({ items: item({
      ...campaignEngagementSchema.properties, duration_seconds: integer(),
    }, ['id', 'campaign_id', 'user_id', 'started_at', 'last_active_at', 'ended_at', 'ended_reason', 'active', 'duration_seconds']) }, ['items'])),
  },
  getStaffRequestDetail: {
    summary: 'Get scoped SOS details, coordinator timeline, mission history and separate rules and Gemini advisories.',
    description: 'Returns exact contacts and coordinates only to staff authorized for this request. Backend and Gemini risk advisories are untrusted human-reviewed aids; neither sets official priority, reorders the queue, or dispatches a team. Seeder examples are labeled DEMO_FIXTURE.',
  },
  listTeamCandidates: {
    summary: 'Suggest eligible teams using distance bands and recent workload.',
    description: 'P1 orders by distance then worked hours. P2–P4 prefer fewer hours within 500 m (P2) or 2 km (P3/P4) of the closest non-resting, non-declining team, then distance outside. Supplies-only dispatch with campaign stock prefers APP teams. Teams needing rest and then declined teams follow, require an override reason and cannot be suggested. At most one team is suggested.',
    parameters: [
      { name: 'group_ids', in: 'query', required: false, style: 'form', explode: false, schema: { type: 'array', maxItems: 4, uniqueItems: true, items: id },
        description: 'Other SOS IDs in the same campaign and incident category. Rank using the highest-priority SOS, with the path SOS preferred on priority ties.' },
    ],
  },
  responseRequestOperationsReviewAiAdvisory: {
    summary: 'Record a human decision on an AI advisory.',
    description: 'Accepts, adjusts or rejects a completed advisory and appends a staff timeline event. The advisory must still match the current SOS facts and expected_version; stale decisions return VERSION_CONFLICT. It does not modify SOS facts, official priority, or team assignment. An ADJUSTED decision requires a note.',
    parameters: [
      { $ref: '#/components/parameters/RequestId' },
      { name: 'advisoryId', in: 'path', required: true, schema: id },
      { $ref: '#/components/parameters/IdempotencyKey' },
    ],
    request: request(object({ expected_version: { type: 'integer', minimum: 1 }, decision: { type: 'string', enum: ['ACCEPTED', 'ADJUSTED', 'REJECTED'] }, note: { type: 'string', maxLength: 1000 } }, ['expected_version', 'decision'])),
    response: response(object({ request_id: id, advisory_id: id, decision: { type: 'string', enum: ['ACCEPTED', 'ADJUSTED', 'REJECTED'] } }, ['request_id', 'advisory_id', 'decision'])),
  },
  responseRequestOperationsRequestAiAssessment: ['NOT_FOUND', 'STATE_TRANSITION_INVALID', 'VERSION_CONFLICT', 'FORBIDDEN', 'IDEMPOTENCY_KEY_INVALID', 'IDEMPOTENCY_KEY_REUSED'],
  responseRequestOperationsRetryAiAdvisory: {
    summary: 'Queue a coordinator-requested retry for a failed AI advisory.',
    description: 'Requires REQUEST_VERIFY scope, the current request expected_version, an idempotency key, a configured Gemini API key, and the latest advisory to be FAILED and fresh for current SOS facts. Resets that advisory retry budget, appends a staff timeline event, and returns 202. A stale or superseded advisory is not retried. This does not change request facts, official priority, or team assignment.',
    parameters: [
      { $ref: '#/components/parameters/RequestId' },
      { name: 'advisoryId', in: 'path', required: true, schema: id },
      { $ref: '#/components/parameters/IdempotencyKey' },
    ],
    request: request(versionBody()),
    response: response(object({ request_id: id, advisory_id: id, status: { type: 'string', const: 'QUEUED' } }, ['request_id', 'advisory_id', 'status']), 'AI advisory queued for a coordinator-requested retry.', undefined, idempotentCommandResponseHeaders),
  },
  responseTrackingUpdateReport: {
    summary: 'Update editable facts on an SOS report before verification.',
    description: 'Uses expected_version for concurrency control. Omitted facts retain their current values. The request must be owned by the signed-in reporter or accompanied by valid tracking credentials.',
    parameters: [
      { $ref: '#/components/parameters/RequestId' },
      { $ref: '#/components/parameters/IdempotencyKey' },
    ],
    request: request(object({
      expected_version: { type: 'integer', minimum: 1 },
      description: { type: ['string', 'null'], maxLength: 2000 },
      household_reference_note: { type: ['string', 'null'], maxLength: 500 },
      people_affected: { type: ['integer', 'null'], minimum: 1, maximum: 10000 },
      children_count: { type: ['integer', 'null'], minimum: 0, maximum: 10000 },
      elderly_count: { type: ['integer', 'null'], minimum: 0, maximum: 10000 },
      location: { $ref: '#/components/schemas/RequestLocation' },
      reporter_declared_danger: boolean(),
      needs_rescue: boolean(),
      needs_relief_supplies: boolean(),
    }, ['expected_version'])),
    response: response(object({ id, version }, ['id', 'version']), 'Updated SOS request identifier and new version.'),
  },
  responseTrackingReportOutcome: {
    summary: 'Tell the coordinator the SOS was sent by mistake or the reporter is safe.',
    description: 'Requires a valid tracking code or the live owner session. Records a reporter-visible event and a scoped coordinator notice without changing SOS or mission state. Closing and cancellation require a coordinator decision and all existing stock and mission guards.',
    parameters: [
      { $ref: '#/components/parameters/RequestId' },
      { $ref: '#/components/parameters/IdempotencyKey' },
    ],
    request: request(object({ outcome: reporterOutcome }, ['outcome'])),
    response: response(object({ outcome: reporterOutcome }, ['outcome']), 'Outcome reported.', undefined, idempotentCommandResponseHeaders),
  },
  responseRequestOperationsEvidence: {
    response: response(object({ items: item({ id, state: text, size_bytes: integer(), detected_mime: text, checksum: text, created_at: dateTime }), more: boolean(), cursor: text })),
  },
  responseRequestOperationsAttachCampaign: {
    parameters: [
      { $ref: '#/components/parameters/RequestId' },
      { $ref: '#/components/parameters/IdempotencyKey' },
    ],
    request: request(versionBody({ campaign_id: id }, ['campaign_id']), {
      campaign_id: '00000000-0000-4000-8000-000000000003', expected_version: 7,
    }),
    response: response(requestCampaignAssociationViewSchema, 'Request after campaign attachment.', {
      id: '00000000-0000-4000-8000-000000000001', status: 'TRIAGED', version: 8,
      campaign_id: '00000000-0000-4000-8000-000000000003',
    }, idempotentCommandResponseHeaders),
  },
  responseRequestOperationsClaim: {
    parameters: [
      { $ref: '#/components/parameters/RequestId' },
      { $ref: '#/components/parameters/IdempotencyKey' },
    ],
    response: response(requestClaimViewSchema, 'Request after claiming it for handling (nhận xử lý). The claim lasts 15 minutes without coordination activity.', {
      id: '00000000-0000-4000-8000-000000000001', status: 'VERIFIED', version: 8,
      campaign_id: '00000000-0000-4000-8000-000000000003',
      handled_by: '00000000-0000-4000-8000-000000000101', handled_at: '2026-11-14T10:00:00.000Z',
    }, idempotentCommandResponseHeaders),
  },
  responseRequestOperationsRelease: {
    parameters: [
      { $ref: '#/components/parameters/RequestId' },
      { $ref: '#/components/parameters/IdempotencyKey' },
    ],
    response: response(requestClaimViewSchema, 'Request after releasing the claim (nhả xử lý).', {
      id: '00000000-0000-4000-8000-000000000001', status: 'VERIFIED', version: 8,
      campaign_id: '00000000-0000-4000-8000-000000000003', handled_by: null, handled_at: null,
    }, idempotentCommandResponseHeaders),
  },
  responseRequestOperationsDetachCampaign: {
    parameters: [
      { $ref: '#/components/parameters/RequestId' },
      { $ref: '#/components/parameters/IdempotencyKey' },
    ],
    request: request(versionBody(), { expected_version: 8 }),
    response: response(requestCampaignAssociationViewSchema, 'Request after campaign detachment.', {
      id: '00000000-0000-4000-8000-000000000001', status: 'TRIAGED', version: 9,
      campaign_id: null,
    }, idempotentCommandResponseHeaders),
  },
  responseSupplyCandidatesList: {
    response: response(object({
      items: item({
        request_id: id,
        work_cycle: integer(),
        campaign_id: { anyOf: [id, { type: 'null' }] },
        status: { type: 'string', enum: ['VERIFIED', 'TRIAGED', 'DISPATCHED', 'IN_PROGRESS'] },
        people_affected: { anyOf: [integer(), { type: 'null' }] },
        children_count: { anyOf: [integer(), { type: 'null' }] },
        elderly_count: { anyOf: [integer(), { type: 'null' }] },
        relief_items_text: { anyOf: [{ type: 'string', maxLength: 500 }, { type: 'null' }] },
        item_lines: item({ name: text, category: text, quantity: text, unit: text }, ['name', 'category', 'quantity', 'unit']),
        extraction_revision: { type: 'string', pattern: '^[0-9a-f]{64}$' },
        verified_at: { anyOf: [dateTime, { type: 'null' }] },
      }, ['request_id', 'work_cycle', 'campaign_id', 'status', 'people_affected', 'children_count', 'elderly_count', 'relief_items_text', 'verified_at']),
      more: boolean(),
      cursor: text,
    }, ['items', 'more'])),
  },
  responseRequestResolutionInternalOperation: {
    response: response(object({ id, kind: text, state: text, request_id: id, work_cycle: integer(), request_status: text, campaign_id: { anyOf: [id, { type: 'null' }] }, outcome_basis: { anyOf: [text, { type: 'null' }] } })),
  },
  responseRequestAdmissionAdmit: {
    noBody: true,
    response: response(object({
      request_id: id, work_cycle: integer(), version, status: { type: 'string', enum: ['VERIFIED', 'TRIAGED', 'DISPATCHED', 'IN_PROGRESS'] },
      campaign_id: { anyOf: [id, { type: 'null' }] }, people_affected: { anyOf: [integer(), { type: 'null' }] },
      children_count: { anyOf: [integer(), { type: 'null' }] }, elderly_count: { anyOf: [integer(), { type: 'null' }] },
      needs_relief_supplies: boolean(),
    })),
  },
  responseMissionsInternal: {
    query: [
      { name: 'request_id', in: 'query', required: false, schema: id },
      { name: 'for_pickup', in: 'query', required: false, schema: boolean() },
      { name: 'for_supply_suggestion', in: 'query', required: false, schema: boolean() },
    ],
    response: response(object({
      id,
      status: text,
      request_id: id,
      campaign_id: { anyOf: [id, { type: 'null' }] },
      destination: {
        anyOf: [object({
          latitude: { type: 'number', minimum: -90, maximum: 90 },
          longitude: { type: 'number', minimum: -180, maximum: 180 },
        }, ['latitude', 'longitude']), { type: 'null' }],
        description: 'SOS location for a single mission, returned only to Logistics.',
      },
      team_id: id,
      team_name: text,
      work_cycle: integer(),
      member_user_ids: array(id),
      leader_user_ids: array(id),
      engaged_user_ids: array(id),
      blocked_pickup_request_ids: array(id),
      supply_categories: {
        ...array({ type: 'string', enum: ['WATER', 'FOOD'] }),
        description: 'Stated supply categories returned only to Logistics for a supply suggestion.',
      },
      external_team: boolean(),
      is_routed: boolean(),
      route_state: text,
      next_stop_kind: { anyOf: [text, { type: 'null' }] },
      stop_status: text,
      route_warehouse_id: id,
      supply_targets: item({ request_id: id, work_cycle: integer() }, ['request_id', 'work_cycle']),
    }, ['id', 'status', 'request_id', 'campaign_id', 'team_id', 'team_name', 'work_cycle', 'member_user_ids', 'leader_user_ids'])),
  },
  responseMissionsReviewFailure: {
    request: request(object({ expected_version: version, disposition: { type: 'string', enum: ['REPLACED', 'NO_FURTHER_ACTION', 'REFERRED'] }, reason: text, replacement_mission_id: id }, ['expected_version', 'disposition', 'reason'])),
    response: response(object({ mission_id: id, mission_version: version, request_version: version, disposition: text, reason: text, replacement_mission_id: id })),
  },
  responseRequestResolutionOperation: {
    response: response(object({ state: text, version })),
  },
  responseRequestResolutionAbortOperation: {
    request: request(object({ expected_version: version, reason: text }, ['expected_version', 'reason'])),
    response: response(object({ operation_id: id, state: text })),
  },
  responseRequestResolutionAdoptOperation: {
    request: request(object({ expected_version: version, reason: text }, ['expected_version', 'reason'])),
    response: response(object({ operation_id: id, state: text })),
  },
  responseRequestResolutionCancel: {
    description: 'Requires REQUEST_CANCEL, a reason and the current version. Before triage, cancellation also requires a reporter outcome from this work cycle and no active mission. The existing cancellation intent finalizes the operation.',
    request: request(object({ expected_version: version, reason: text }, ['expected_version', 'reason'])),
    response: response(object({ operation_id: id, state: text })),
  },
  responseRequestResolutionClose: {
    request: request(object({ expected_version: version }, ['expected_version'])),
    response: response(object({ id, status: text, version, work_cycle: integer() }, ['id', 'status', 'version', 'work_cycle'])),
  },
  responseRequestResolutionReopen: {
    request: request(object({ expected_version: version, reason: text, campaign_id: { anyOf: [id, { type: 'null' }] } }, ['expected_version', 'reason'])),
    response: response(object({ id, status: text, version, work_cycle: integer() }, ['id', 'status', 'version', 'work_cycle'])),
  },
  responseRequestResolutionResolve: {
    request: request(object({ expected_version: version, resolution_reason: text, close_after_resolution:boolean(), outcome_basis: { type: 'string', enum: ['RESCUE_COMPLETED', 'SUPPLY_ONLY', 'NO_ACTION_REQUIRED'] } }, ['expected_version', 'resolution_reason', 'outcome_basis'])),
    response: response(object({ operation_id: id, state: text })),
  },
  responseRequestResolutionAbortResolution: {
    request: request(object({ expected_version: version, reason: text }, ['expected_version', 'reason'])),
    response: response(object({ operation_id: id, state: text })),
  },
  responseIncidentCategoriesList: {
    response: response(object({ items: item({ code: text, display_name: text, version }, ['code', 'display_name', 'version']) }, ['items'])),
  },
  responseIncidentCategoriesSave: {
    parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
    request: request(object({ code: text, display_name: { ...text, maxLength: 120 }, expected_version: version }, ['display_name'])),
    response: response(object({ code: text, display_name: text, version })),
  },
  responseRequestOperationsChangeCategory: {
    parameters: [{ $ref: '#/components/parameters/RequestId' }, { $ref: '#/components/parameters/IdempotencyKey' }],
    request: request(versionBody({ incident_category_code: text }, ['incident_category_code'])),
    response: response(object({ id, status: text, version }, ['id', 'status', 'version'])),
  },
  responseTeamsSkills: {
    response: response(object({ items: item({ code: text, display_name: text }, ['code', 'display_name']) }, ['items'])),
  },
  responseTeamsList: {
    description: 'External teams for an in-scope SOS are ordered by distance before pagination. Teams busy with another SOS are excluded.',
    query: [
      ...['availability', 'status', 'reporting_mode', 'q'].map((name) => ({ name, in: 'query', required: false, schema: text })),
      { name: 'member_user_id', in: 'query', required: false, schema: id, description: 'Limit teams in the caller’s existing scope to those with this active member.' },
      { name: 'eligible_for_request_id', in: 'query', required: false, schema: id, description: 'SOS context for required skills and distance.' },
      { name: 'include_ineligible', in: 'query', required: false, schema: { ...text, const: 'true' }, description: 'Include teams missing required skills and give their eligibility in the result.' },
      { name: 'nearby_only', in: 'query', required: false, schema: { ...text, const: 'true' }, description: 'For external SOS dispatch, hide teams known to be more than 10 km away, except teams already assigned to this SOS.' },
    ],
    response: response(teamListSchema),
  },
  responseTeamsCreate: {
    description: 'TEAM_MANAGE_ANY may create teams. TEAM_MANAGE_EXTERNAL at SYSTEM scope may create only COORDINATOR-mode teams without leader_user_id; contact is mandatory. No roster management is granted.',
    request: request(object({ name: text, team_kind: text, reporting_mode: { type: 'string', enum: ['APP', 'COORDINATOR'] }, leader_user_id: id, external_contact_note: text, vehicle_plate: vehiclePlate, vehicle_plates: { ...array(vehiclePlate.anyOf[0]), maxItems: 50, uniqueItems: true }, contact_phone: teamContactPhone, skill_codes: array(text) }, ['name', 'team_kind', 'reporting_mode', 'skill_codes'])),
    response: response(teamViewSchema),
  },
  responseTeamsDetail: {
    response: response(teamViewSchema),
  },
  responseTeamsUpdate: {
    description: 'TEAM_MANAGE_EXTERNAL at SYSTEM scope manages only COORDINATOR teams. Status and contact changes are restricted to external-team managers or TEAM_MANAGE_ANY. INACTIVE archives the team without deleting history; any active mission blocks a status change. Version and idempotency guards apply.',
    request: request(object({ expected_version: version, name: text, skill_codes: array(text), availability: text, status: { type: 'string', enum: ['ACTIVE', 'INACTIVE'] }, external_contact_note: { type: 'string', minLength: 1, maxLength: 1000 }, vehicle_plate: vehiclePlate, vehicle_plates: { ...array(vehiclePlate.anyOf[0]), maxItems: 50, uniqueItems: true }, contact_phone: teamContactPhone, leader_phone: teamContactPhone }, ['expected_version'])),
    response: response(teamViewSchema),
  },
  responseTeamsListMembers: {
    summary: 'List active members of a rescue team.',
    description: 'Accessible to active team members, scoped TEAM_READ callers, and team managers. Returns display names resolved through Identity and a keyset page ordered by user ID.',
    response: response(object({
      team_id: id,
      can_manage_members: boolean(),
      items: item({ user_id: id, display_name: text, member_role: { type: 'string', enum: ['LEADER', 'MEMBER'] }, joined_at: dateTime }, ['user_id', 'display_name', 'member_role', 'joined_at']),
      more: boolean(), cursor: text,
    }, ['team_id', 'can_manage_members', 'items', 'more']), 'Active team member page.', undefined, {
      'Cache-Control': { $ref: '#/components/headers/CacheControlNoStore' },
    }),
  },
  responseTeamsListMemberCandidates: {
    summary: 'Search accounts that can be added to a rescue team.',
    description: 'Available only to the active team leader or a scoped TEAM_MANAGE_ANY caller. Searches ACTIVE Identity accounts by username or display-name prefix and excludes accounts already assigned to any active team. Any ACTIVE account remains eligible; the add command rechecks status and the one-active-team invariant.',
    query: [{ name: 'query', in: 'query', required: true, schema: { type: 'string', minLength: 2, maxLength: 64 } }],
    response: response(object({
      items: item({ user_id: id, username: text, display_name: text }, ['user_id', 'username', 'display_name']),
      more: boolean(), cursor: text,
    }, ['items', 'more']), 'Search results eligible for a team roster update.', undefined, {
      'Cache-Control': { $ref: '#/components/headers/CacheControlNoStore' },
    }),
  },
  responseTeamsAddMember: {
    parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
    request: request(object({ user_id: id }, ['user_id'])),
    response: response(object({ team_id: id, user_id: id, member_role: { type: 'string', enum: ['LEADER', 'MEMBER'] }, joined_at: dateTime }, ['team_id', 'user_id', 'member_role', 'joined_at'])),
  },
  responseTeamsRemoveMember: {
    parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
    noBody: true,
  },
  responseTeamsTransferLeader: {
    parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
    request: request(object({ user_id: id, expected_version: version, contact_phone: { type: 'string', pattern: '^[+]?[0-9]{8,15}$' } }, ['user_id', 'expected_version'])),
    response: response(object({ team_id: id, leader_user_id: id, version }, ['team_id', 'leader_user_id', 'version'])),
  },
};

const responsePaginationQueries = {
  responseSupplyCandidatesList: ['cursor', 'limit'],
  listRequestQueue: ['cursor', 'limit', 'unassigned'],
  listUnassignedRequests: ['cursor', 'limit'],
  listRequestContactAttempts: ['cursor', 'limit'],
  listRequestDuplicates: ['cursor', 'limit'],
  listRequestMissions: ['cursor', 'limit'],
  listReporterEvents: ['cursor', 'limit'],
  responseRequestOperationsEvidence: ['cursor', 'limit'],
  listMyRequests: ['status', 'cursor', 'limit'],
  listMyMissions: ['view', 'status', 'q', 'cursor', 'limit'],
  listOverdueMissionOffers: ['cursor', 'limit'],
  listNotices: ['q', 'cursor', 'limit'],
  responseTeamsList: ['cursor', 'limit'],
  responseTeamsListMembers: ['cursor', 'limit'],
  responseTeamsListMemberCandidates: ['cursor', 'limit'],
  listCampaigns: ['status', 'q', 'cursor', 'limit'],
  listPublicCampaigns: ['cursor', 'limit'],
  responseCampaignsHistory: ['cursor', 'limit'],
};

const transferLines = {
  ...array(object({ item_id: id, quantity, damaged_quantity: quantity }, ['item_id', 'quantity'])),
  minItems: 1, maxItems: 30,
};
const transferTeam = object({
  id, name: text, leader_name: { type: ['string', 'null'] }, phone: { type: ['string', 'null'] }, vehicle_plate: vehiclePlate,
}, ['id', 'name']);
const transferStatuses = ['REQUESTED', 'SELECTED', 'RESERVED', 'ASSIGNED', 'ACCEPTED', 'PICKED_UP',
  'IN_TRANSIT', 'ARRIVED', 'RECEIVED', 'DISCREPANCY', 'RECONCILED', 'CANCELLED'];
const transferActions = ['source', 'decline', 'issue', 'assign', 'accept', 'reject', 'pickup', 'dispatch', 'arrive', 'receive', 'resolve', 'cancel'];
const transferNullable = (schema) => ({ anyOf: [schema, { type: 'null' }] });
const transferView = object({
  group_code: text, split_count: integer(),
  unread: boolean(), supply_gap_id: transferNullable(id),
  id, code: text, can_reveal: transferNullable({ type: 'string', enum: ['PICKUP','RECEIPT'] }), version, status: { type: 'string', enum: transferStatuses },
  actions: array({ type: 'string', enum: transferActions }),
  destination_warehouse_id: id, destination_name: text, source_warehouse_id: transferNullable(id), source_name: transferNullable(text),
  team_id: transferNullable(id), team: transferNullable(transferTeam), contact: transferNullable(text),
  carrier_name: transferNullable(text), reference: transferNullable(text), note: transferNullable(text), reason: transferNullable(text),
  created_at: dateTime, updated_at: dateTime, dispatched_at: transferNullable(dateTime), received_at: transferNullable(dateTime),
  created_by: id, issued_by: transferNullable(id), dispatched_by: transferNullable(id), received_by: transferNullable(id),
  events: array(object({
    action: text, status: transferNullable(text), reason: transferNullable(text), created_at: dateTime,
  }, ['action', 'created_at'])),
  lines: array(object({
    id, transfer_id: id, item_id: id, item_name: text, unit_code: text, unit_name: text, unit_scale: integer(), quantity,
    issued_quantity: transferNullable(quantity), team_quantity: transferNullable(quantity), received_quantity: transferNullable(quantity),
    damaged_quantity: transferNullable(quantity), lost_quantity: transferNullable(quantity),
  }, ['item_id', 'item_name', 'unit_code', 'unit_name', 'unit_scale', 'quantity'])),
}, ['id', 'code', 'can_reveal', 'version', 'status', 'destination_warehouse_id', 'destination_name', 'actions', 'lines']);

const logisticsDetails = {
  logisticsTransfersSeen: { request: request(object({ expected_version: version }, ['expected_version'])), response: response(object({ seen_version: version }, ['seen_version'])) },
  logisticsTransfersPending: { response: response(object({ count: integer() }, ['count'])) },
  logisticsTransfersList: { response: response(object({ items: array(transferView), more: boolean(), cursor: id }, ['items', 'more'])) },
  logisticsTransfersDetail: { response: response(transferView) },
  logisticsTransfersHandoverCode: {
    description: 'Private, no-store. Only source staff at pickup or the assigned team leader after dispatch can view the current code.',
    response: response(object({stage: {type:'string',enum:['PICKUP','RECEIPT']}, handover_code: {type:'string', pattern:'^[0-9]{6}$'}, qr_path:text},['stage','handover_code','qr_path'])),
  },
  logisticsTransfersSources: { response: response(object({ items: array(object({
    id, name: text, distance_km: transferNullable({ type: 'number' }), approximate: boolean(), eligible: boolean(), reason: text,
    lines: array(object({ item_id: id, available: quantity, suggested: quantity }, ['item_id', 'available', 'suggested'])),
  }, ['id', 'name', 'eligible', 'approximate', 'lines'])) }, ['items'])) },
  logisticsTransfersTeams: { response: response(object({ items: array(transferTeam) }, ['items'])) },
  logisticsTransfersCreate: {
    request: request(object({ destination_warehouse_id: id, lines: transferLines, note: text }, ['destination_warehouse_id', 'lines'])),
    response: response(transferView),
  },
  logisticsTransfersAction: {
    parameters: [{ in: 'path', name: 'action', required: true, schema: { type: 'string', enum: transferActions } }],
    description: 'Use an action returned by the current scoped transfer view. See Logistics API §19 for per-action fields.',
    request: request(versionBody({ source_warehouse_id: id, team_id: id, carrier_name: text, contact: text,
      allocations: { ...array(object({ source_warehouse_id: id, lines: transferLines }, ['source_warehouse_id','lines'])), minItems: 1, maxItems: 30 },
      reference: text, reason: text, handover_code: {type:'string', pattern:'^[0-9]{6}$',writeOnly:true}, lines: transferLines })),
    response: response(transferView),
  },
  logisticsMissionSupplyRoutingPreview:{request:request(object({campaign_id:id,latitude:{type:'number'},longitude:{type:'number'},requests:{...item({request_id:id,work_cycle:integer()},['request_id','work_cycle']),minItems:1,maxItems:5}},['campaign_id','latitude','longitude','requests'])),response:response(object({warehouse:{type:['object','null']},targets:item({request_id:id,work_cycle:integer(),lines:item({item_id:id,quantity})})}))},
  logisticsMissionSupplyRoutingPickup:{response:response(object({ready:boolean(),unsettled:boolean(),targets:item({request_id:id,delivered:boolean()})}))},
  logisticsSupplyRequestsDeliver:{summary:'Confirm final delivery at the current SOS stop',request:request(versionBody({reason:text},['reason'])),response:response({type:'object',description:'Updated supply request with delivered_at; same scoped team projection as create.'})},
  logisticsSupplyRequestsRequestReturn: { summary: 'Team requests return of undelivered goods for a single mission or a failed routed SOS stop',
    request: request(versionBody({ request_id: id, reason: text }, ['request_id', 'reason'])) },
  logisticsSupplyRequestsConfirmReturn: { summary: 'Operations manager confirms physical return and credits the original warehouse',
    request: request(versionBody()) },
  logisticsSupplyRequestsReturnQueue: { description: 'Paginated warehouse queue of requested returns. Team, warehouse and goods only; no SOS, mission or pickup code.' },
  logisticsDrivesPublicContributions: {
    description: 'Returns paginated contributions for a public OPEN drive. Each row is one donation with quantities aggregated from posted receipt and held-release stock movements. Names appear only when the donor explicitly opted in; contact details and donation identifiers are omitted.',
  },
  logisticsCatalogCreateItemType: { request: request(object({ code: text, display_name: text }, ['code', 'display_name'])) },
  logisticsCatalogCreateUnit: { request: request(object({ code: text, display_name: text, scale: { type: 'integer', minimum: 0, maximum: 3 } }, ['code', 'display_name', 'scale'])) },
  logisticsCatalogCreateItem: { request: request(object({ item_type_code: text, unit_code: text, name: text, aliases: aliasList }, ['item_type_code', 'unit_code', 'name'])) },
  logisticsCatalogUpdateItemAliases: {
    description: 'Corrects an item name and/or replaces its aliases. Type and unit remain immutable to preserve stock history. Requires CATALOG_MANAGE (OPERATIONS_MANAGER, system scope).',
    request: request({ ...versionBody({ name: text, aliases: aliasList }), anyOf: [{ required: ['name'] }, { required: ['aliases'] }] }),
  },
  logisticsCatalogDeactivateItem: { request: request(object({ expected_version: version }, ['expected_version'])) },
  logisticsCatalogDeleteItem: {
    description: 'Deletes an unreferenced item. Foreign keys preserve all items used by stock, needs, donations, distributions, or norms. Requires CATALOG_MANAGE (OPERATIONS_MANAGER, system scope).',
    request: request(object({ expected_version: version }, ['expected_version'])),
  },
  logisticsAssetsCreateWarehouse: { request: request(object({ name: text, address_note: text, location: object({ type: { type: 'string', const: 'Point' }, coordinates: { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number' } } }), location_public: boolean(), service_radius_m: { type: 'integer', minimum: 1, maximum: 200000 } }, ['name'])) },
  logisticsAssetsPatchWarehouse: { request: request(versionBody({ name: text, address_note: { anyOf: [text, { type: 'null' }] }, location: { anyOf: [object({ type: { type: 'string', const: 'Point' }, coordinates: { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number' } } }), { type: 'null' }] }, location_public: boolean(), service_radius_m: { anyOf: [{ type: 'integer', minimum: 1, maximum: 200000 }, { type: 'null' }] } })) },
  logisticsAssetsDeactivateWarehouse: { request: request(object({ expected_version: version }, ['expected_version'])) },
  logisticsCampaignWarehousesSetPrimary: { request: request(object({ warehouse_id: id, expected_version: version, reason: { type: 'string', minLength: 1, maxLength: 500 } }, ['warehouse_id', 'expected_version', 'reason'])) },
  logisticsCampaignWarehousesReevaluate: { request: { content: { 'application/json': { schema: object({ clear_manual: boolean() }) } } } },
  logisticsSupplyRequestsCreate: {
    description: 'A team leader (VOLUNTEER grant, leader of the mission team) or a coordinator of the campaign (on behalf) asks for goods for a live mission (ACCEPTED, EN_ROUTE, ON_SCENE). The system confirms the SOS needs, picks one warehouse (campaign PRIMARY/BACKUP first, another active warehouse only when no campaign warehouse holds any goods), reserves what it holds and returns a six-digit pickup code. No approval step. Requires Idempotency-Key.',
    request: request(object({
      mission_id: id, request_id:id, warehouse_id:id,
      lines: { ...item({ item_id: id, quantity }, ['item_id', 'quantity']), minItems: 1, maxItems: 30 },
    }, ['mission_id', 'lines'])),
  },
  logisticsSupplyRequestsHandOver: {
    description: 'Warehouse staff (SUPPLY_REQUEST_HANDOVER) hand the reserved goods to the team that shows the matching pickup code. Issues the stock and counts it as delivered to the SOS needs in one step. Requires Idempotency-Key.',
    request: request(versionBody({ pickup_code: { type: 'string', pattern: '^[0-9]{6}$' } }, ['pickup_code'])),
  },
  logisticsSupplyRequestsCancel: {
    description: 'The team leader, a coordinator of the campaign or warehouse staff cancel an open request; the reservation is released. Requires Idempotency-Key.',
    request: request(versionBody({ reason: { type: 'string', minLength: 1, maxLength: 1000 } }, ['reason'])),
  },
  logisticsSupplyRequestsQueue: {
    description: 'Warehouse queue for SUPPLY_REQUEST_HANDOVER: team name and reserved goods only. Never returns the SOS, mission, request, people, location or pickup code. READY rows are oldest first; other statuses newest first.',
  },
  logisticsSupplyGapsApprove: {
    description: 'Requires SYSTEM SUPPLY_GAP_MANAGE. If the inventory or selected source changed, a 409 SUPPLY_GAP_STALE response includes the refreshed proposal in details.gap.',
    parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
    request: request(versionBody({
    quantity, source_warehouse_id: id, transfer_quantity: quantity,
    drive: object({ title: text, description: { type: ['string', 'null'] }, opens_at: dateTime, closes_at: dateTime }),
  })) },
  logisticsSupplyGapsUpdateParameters: {
    description: 'Requires SYSTEM SUPPLY_GAP_MANAGE. The minimum must be below the maximum and the 30-day history window is fixed.',
    parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
    request: request(object({
    expected_version: version, min_days: { type: 'integer', minimum: 1, maximum: 89 },
    max_days: { type: 'integer', minimum: 2, maximum: 90 },
    season_factor: { type: 'string', pattern: '^(?:[12]([.][0-9]{1,2})?|3(?:[.]0{1,2})?)$' },
  }, ['expected_version', 'min_days', 'max_days', 'season_factor'])) },
  logisticsSupplyGapsAccept: { request: request(object({ expected_version: version, overrides: object({ title: text, description: { anyOf: [text, { type: 'null' }] }, items: item({ item_id: id, target_quantity: quantity, acceptance_note: text }, ['item_id', 'target_quantity']), opens_at: dateTime, closes_at: dateTime }) }, ['expected_version'])) },
  logisticsSupplyGapsDismiss: { request: request(object({ expected_version: version, reason: { type: 'string', minLength: 1, maxLength: 500 }, dismissed_days: { type: 'integer', minimum: 1, maximum: 90 } }, ['expected_version', 'reason'])) },
  logisticsStockOpening: { request: request(object({ warehouse_id: id, lines: item({ item_id: id, quantity }, ['item_id', 'quantity']), note: text }, ['warehouse_id', 'lines', 'note'])) },
  logisticsStockCreateAdjustment: { request: request(object({ balance_id: id, delta_on_hand: quantity, reason: text, compensates_movement_id: id }, ['balance_id', 'delta_on_hand', 'reason'])) },
  logisticsStockReviewAdjustment: { request: request(object({ decision: { type: 'string', enum: ['APPROVE', 'REJECT'] }, note: text }, ['decision'])) },
  logisticsDrivesCreate: { request: request(object({ title: text, description: text, intake_warehouse_id: id, location: point, location_note: text, campaign_id: id, opens_at: dateTime, closes_at: dateTime, items: item({ item_id: id, target_quantity: quantity, acceptance_note: text }, ['item_id', 'target_quantity']) }, ['title', 'description', 'intake_warehouse_id', 'items'])) },
  logisticsDrivesPatch: { request: request(versionBody({ title: text, description: text, intake_warehouse_id: id, location: point, location_note: text, campaign_id: id, opens_at: dateTime, closes_at: dateTime, items: item({ item_id: id, target_quantity: quantity, acceptance_note: text }, ['item_id', 'target_quantity']) })) },
  logisticsDrivesOpen: { request: request(object({ expected_version: version }, ['expected_version'])) },
  logisticsDrivesPause: { request: request(object({ expected_version: version, reason: text }, ['expected_version', 'reason'])) },
  logisticsDrivesResume: { request: request(object({ expected_version: version }, ['expected_version'])) },
  logisticsDrivesClose: { request: request(object({ expected_version: version, reason: text }, ['expected_version', 'reason'])) },
  logisticsDonationsCreateDelivery: {
    description: 'Creates a donor declaration. The donor name is shown in the public contribution list only when public_display_name is true; otherwise the list uses an anonymous label. The phone number and declaration identifier are never returned by the contribution list.',
    request: request(object({ donor_name: text, donor_phone: text, public_display_name: { type: 'boolean', default: false }, lines: item({ item_id: id, declared_quantity: quantity }, ['item_id', 'declared_quantity']) }, ['donor_name', 'donor_phone', 'lines'])),
    response: response(object({ id, public_code: text, status: { type: 'string', const: 'DECLARED' }, declaration_revision: { type: 'integer', const: 1 } }), 'Created donor declaration representation.'),
  },
  logisticsDonationsUploadEvidence: {
    parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', format: 'uuid' } }],
    request: {
      required: true,
      content: { 'multipart/form-data': { schema: object({ file: { type: 'string', format: 'binary' } }, ['file']) } },
    },
    response: response(object({ id, state: { type: 'string', const: 'READY' }, size_bytes: integer(), detected_mime: { type: 'string', enum: ['image/jpeg', 'image/png', 'video/mp4'] }, checksum: text, created_at: dateTime }, ['id', 'state', 'size_bytes', 'detected_mime', 'checksum', 'created_at']), 'Stored private Logistics evidence metadata.', undefined, logisticsCommandResponseHeaders),
  },
  logisticsDonationsDownloadEvidence: {
    summary: 'EvidenceController.download',
    description: 'Rechecks the current evidence owner and authorization on every request before issuing a private-storage signed URL valid for 60 seconds. Donation/dispute evidence is readable by the delivery owner, a valid donation capability, or scoped DONATION_INTAKE/DONATION_REVIEW staff. Missing or non-READY evidence returns 404 NOT_FOUND. Invalid or missing donation capability without owner or staff access returns 400 DONATION_SECRET_INVALID.',
    response: response(object({ url: { type: 'string', format: 'uri' }, expires_in: { type: 'integer', const: 60 } }, ['url', 'expires_in']), 'Short-lived signed URL issued after each access check.', undefined, {
      'Cache-Control': { description: 'Prevents storage of the Logistics API result.', schema: { type: 'string', enum: ['no-store'] } },
    }),
  },
  logisticsDonationsReviseDeclaration: { request: request(object({ expected_version: version, public_display_name: boolean(), lines: item({ item_id: id, declared_quantity: quantity }, ['item_id', 'declared_quantity']) }, ['expected_version', 'lines'])) },
  logisticsDonationsOpenDispute: { request: request(object({ reason: text }, ['reason'])) },
  logisticsDonationsAssistedDeclaration: {
    request: request(object({ expected_version: version, lines: item({ item_id: id, declared_quantity: quantity }, ['item_id', 'declared_quantity']) }, ['expected_version', 'lines'])),
    response: response(object({ id, status: { type: 'string', const: 'DECLARED' }, declaration_revision: integer(), created_by_kind: { type: 'string', const: 'STAFF_ASSISTED' }, version })),
  },
  logisticsDonationsRevokeCapability: { noBody: true, response: response(object({ id, capability_revoked: boolean(), version })) },
  logisticsDonationsClaim: { noBody: true, response: response(object({ id, public_code: text, status: text, donor_user_id: id, version }, ['id', 'public_code', 'status', 'donor_user_id', 'version'])) },
  logisticsDonationReceiptsCreate: { request: request(object({ delivery_id: id, warehouse_id: id }, ['delivery_id', 'warehouse_id'])) },
  logisticsDonationReceiptsCount: { request: request(object({ expected_version: version, lines: item({ item_id: id, counted_quantity: quantity, accepted_quantity: quantity, held_quantity: quantity, rejected_quantity: quantity, condition_note: text, expiry_date: { type: 'string', format: 'date' } }, ['item_id', 'counted_quantity', 'accepted_quantity', 'held_quantity', 'rejected_quantity']), note: text }, ['expected_version', 'lines'])) },
  logisticsDonationReceiptsReview: { request: request(object({ expected_version: version, count_revision: integer(), declaration_revision: integer(), decision: { type: 'string', enum: ['APPROVE', 'REJECT', 'REQUEST_RECOUNT'] }, reason: text }, ['expected_version', 'count_revision', 'declaration_revision', 'decision'])) },
  logisticsDonationReceiptsPost: { request: request(object({ expected_version: version }, ['expected_version'])) },
  logisticsDonationReceiptsReleaseHeld: { request: request(object({ expected_version: version, count_revision: integer(), declaration_revision: integer(), reason: text }, ['expected_version', 'count_revision', 'declaration_revision', 'reason'])) },
  logisticsDonationReceiptsResolveDispute: {
    request: request(object({ decision: { type: 'string', enum: ['CLOSE', 'ALLOW_RECOUNT'] }, resolution_note: text }, ['resolution_note'])),
    response: response(object({ id, status: text, delivery_id: id, resolution_note: text, opened_at: dateTime, resolved_at: { anyOf: [dateTime, { type: 'null' }] }, recount_matched: { anyOf: [boolean(), { type: 'null' }] } }, ['id', 'status', 'delivery_id', 'resolution_note', 'opened_at'])),
  },
  logisticsDonationReceiptsRecountDispute: {
    request: request(object({ lines: item({ item_id: id, counted_quantity: quantity, accepted_quantity: quantity, held_quantity: quantity, rejected_quantity: quantity, condition_note: text, expiry_date: { type: 'string', format: 'date' } }, ['item_id', 'counted_quantity', 'accepted_quantity', 'held_quantity', 'rejected_quantity']), note: text }, ['lines'])),
    response: response(object({ id, status: text, delivery_id: id, resolution_note: text, opened_at: dateTime, resolved_at: dateTime, recount_matched: boolean() })),
  },
  logisticsNeedsCreate: {
    request: request(object({ request_id: id, work_cycle: integer(), item_id: id, quantity, reason: text }, ['request_id', 'work_cycle', 'item_id', 'quantity'])),
    response: response(object({
      id,
      cycle_id: id,
      request_id: id,
      work_cycle: integer(),
      campaign_id: { anyOf: [id, { type: 'null' }] },
      item_id: id,
      item: object({
        id,
        name: text,
        unit: object({ code: text, display_name: text, scale: integer() }, ['code', 'display_name', 'scale']),
      }, ['id', 'name', 'unit']),
      original_quantity: quantity,
      requested_quantity: quantity,
      cancelled_remaining: { anyOf: [quantity, { type: 'null' }] },
      status: { type: 'string', enum: ['OPEN', 'PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED'] },
      version,
      created_at: dateTime,
    }, ['id', 'cycle_id', 'request_id', 'work_cycle', 'campaign_id', 'item_id', 'item', 'original_quantity', 'requested_quantity', 'cancelled_remaining', 'status', 'version', 'created_at']), 'Created need projection returned by the needs query mapper.'),
  },
  logisticsNeedsIncrease: { request: request(object({ expected_version: version, quantity, reason: text }, ['expected_version', 'quantity', 'reason'])) },
  logisticsNeedsReduce: { request: request(object({ expected_version: version, quantity, reason: text }, ['expected_version', 'quantity', 'reason'])) },
  logisticsNeedsCancel: { request: request(object({ expected_version: version, reason: text }, ['expected_version', 'reason'])) },
  logisticsNeedsEstimate: {
    description: 'Requires OPERATIONS_MANAGER (NEED_ESTIMATE_CONFIRM) on the work cycle campaign. The SOS facts (people, children, elderly, relief flag) are read from Response admission, never from the body. One ESTIMATED line per category: BY_GROUP, PER_N_PEOPLE or PER_REQUEST norms, rounded up to the item unit scale. Without categories the bundle is every active norm marked in_default_bundle. An omitted item_id uses the norm default item. Refused unless the request is VERIFIED or later and needs relief supplies, and when the request already has a DECLARED or CONFIRMED need for the item. Estimated lines cannot be committed until confirmed.',
    request: request(object({
      request_id: id,
      work_cycle: integer(),
      categories: item({ category: { type: 'string' }, item_id: id }, ['category']),
    }, ['request_id', 'work_cycle'])),
    response: response(object({ items: item({
      id, cycle_id: id, request_id: id, work_cycle: integer(), item_id: id,
      source: { type: 'string', enum: ['ESTIMATED'] },
      status: { type: 'string', enum: ['OPEN', 'PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED'] },
      original_quantity: quantity, requested_quantity: quantity,
      estimate: { type: 'object', additionalProperties: true },
      reason_codes: array({ type: 'string' }),
    }, ['id', 'cycle_id', 'request_id', 'work_cycle', 'item_id', 'source', 'status', 'requested_quantity']) }, ['items'])),
  },
  logisticsNeedsConfirm: {
    description: 'Requires OPERATIONS_MANAGER (NEED_ESTIMATE_CONFIRM). Turns an ESTIMATED need into CONFIRMED. Changing the quantity, or swapping item_id to another ACTIVE item of the same item type, requires a reason. A swap re-expresses the quantity in the new unit scale, rounded up. Only OPEN cycles accept confirmation.',
    request: request(versionBody({ quantity, reason: text, item_id: id })),
  },
  logisticsNeedsListNorms: {
    description: 'Requires NEED_NORM_MANAGE (OPERATIONS_MANAGER at system scope). Lists the per-person norm table used by need estimates.',
  },
  logisticsNeedsUpdateNorm: {
    description: 'Requires NEED_NORM_MANAGE (OPERATIONS_MANAGER at system scope). Changes are version-checked and audited. Fields must match the quantity basis: BY_GROUP takes qty_adult, qty_child and qty_elderly; PER_N_PEOPLE takes people_per_unit; PER_REQUEST takes fixed_quantity. default_item_id must be an ACTIVE item of the norm item type.',
    request: request(versionBody({
      quantity_basis: { type: 'string', enum: ['BY_GROUP', 'PER_N_PEOPLE', 'PER_REQUEST'] },
      qty_adult: quantity,
      qty_child: quantity,
      qty_elderly: quantity,
      people_per_unit: { anyOf: [{ type: 'integer', minimum: 1, maximum: 10000 }, { type: 'null' }] },
      fixed_quantity: { anyOf: [quantity, { type: 'null' }] },
      default_item_id: { anyOf: [id, { type: 'null' }] },
      in_default_bundle: boolean(),
      active: boolean(),
    })),
  },
  logisticsFulfillmentCyclesFreeze: { request: request(object({ intent_id: id }, ['intent_id'])) },
  logisticsFulfillmentCyclesUnseal: { request: request(object({ intent_id: id }, ['intent_id'])) },
  logisticsFulfillmentCyclesSeal: { request: request(object({ intent_id: id, outcome_basis: { type: 'string', enum: ['RESCUE_COMPLETED', 'SUPPLY_ONLY', 'NO_ACTION_REQUIRED'] } }, ['intent_id', 'outcome_basis'])) },
};

const nullableValue = (schema) => ({ anyOf: [schema, { type: 'null' }] });
const catalogCodeSchema = object({ code: text, display_name: text });
const catalogUnitSchema = object({ code: text, display_name: text, scale: integer() });
const catalogItemSchema = object({
  id,
  item_type: catalogCodeSchema,
  unit: catalogUnitSchema,
  name: text,
  aliases: aliasList,
  status: { type: 'string', enum: ['ACTIVE', 'INACTIVE'] },
  version,
  created_at: dateTime,
});
const supplyWarehouseSchema = object({
  id, name: text, address_note: nullableValue(text),
  location: nullableValue(object({ lat: { type: 'number' }, lng: { type: 'number' } }, ['lat', 'lng'])),
}, ['id', 'name', 'address_note', 'location']);
const supplyStatusSchema = { type: 'string', enum: ['READY', 'HANDED_OVER', 'CANCELLED', 'EXPIRED'] };
const supplyTeamViewSchema = object({
  id, mission_id: id, team_id: id, team_name: text, status: supplyStatusSchema,
  pickup_code: { ...nullableValue({ type: 'string', pattern: '^[0-9]{6}$' }), description: 'Shown to the team while the request is READY; null afterwards.' },
  on_behalf: boolean(), warehouse: supplyWarehouseSchema,
  expires_at: dateTime, handed_over_at: nullableValue(dateTime), cancelled_at: nullableValue(dateTime), cancel_reason: nullableValue(text),
  version, created_at: dateTime, has_shortfall: boolean(),
  lines: item({
    item_id: id, item_name: text, unit_code: text, unit_name: text,
    requested_quantity: quantity, reserved_quantity: quantity, shortfall_quantity: quantity,
  }, ['item_id', 'item_name', 'unit_code', 'unit_name', 'requested_quantity', 'reserved_quantity', 'shortfall_quantity']),
  returns: item({ request_id: id, status: { type: 'string', enum: ['REQUESTED','CONFIRMED'] },
    requested_at: dateTime, confirmed_at: nullableValue(dateTime) }),
}, ['id', 'mission_id', 'team_id', 'team_name', 'status', 'pickup_code', 'on_behalf', 'warehouse', 'expires_at', 'version', 'created_at', 'lines', 'has_shortfall']);
const supplyQueueViewSchema = object({
  id, team_name: text, status: supplyStatusSchema, warehouse: object({ id, name: text }, ['id', 'name']),
  expires_at: dateTime, handed_over_at: nullableValue(dateTime), cancelled_at: nullableValue(dateTime), version, created_at: dateTime,
  lines: item({ item_id: id, item_name: text, unit_code: text, unit_name: text, quantity }, ['item_id', 'item_name', 'unit_code', 'unit_name', 'quantity']),
}, ['id', 'team_name', 'status', 'warehouse', 'expires_at', 'version', 'created_at', 'lines']);
const supplyReturnViewSchema = object({ id, supply_request_id: id, request_id: id,
  status: { type: 'string', enum: ['REQUESTED','CONFIRMED'] }, requested_at: dateTime,
  confirmed_at: nullableValue(dateTime), version }, ['id','supply_request_id','request_id','status','requested_at','version']);
const supplyReturnQueueViewSchema = object({ id, team_name: text,
  warehouse: object({ id, name: text }, ['id','name']), requested_at: dateTime, version,
  lines: item({ item_id: id, item_name: text, unit_name: text, quantity }, ['item_id','item_name','unit_name','quantity']) },
['id','team_name','warehouse','requested_at','version','lines']);
const needItemSchema = object({ id, name: text, unit: catalogUnitSchema });
const needValueSchema = object({
  id, cycle_id: id, request_id: id, work_cycle: integer(),
  campaign_id: nullableValue(id), item_id: id, item: needItemSchema, original_quantity: quantity,
  requested_quantity: quantity, cancelled_remaining: nullableValue(quantity),
  status: text, version, created_at: dateTime,
});
const needSummarySchema = object({
  id, item: object({ id, name: text }), unit: catalogUnitSchema, original: quantity, requested: quantity,
  committed_reserved: quantity, issued_unsettled: quantity, delivered: quantity,
  outstanding: quantity, cancelled_remaining: quantity, status: text,
});
const contributionSchema = object({
  id, warehouse_id: id, warehouse_name: text, quantity, reserved_remaining: quantity, issued_unsettled: quantity,
  delivered: quantity, returned: quantity, created_by_user_id: id, created_at: dateTime,
});
const driveItemSchema = object({
  item_id: id, item_name: text, item_type_name: text, unit_code: text, unit_name: text, scale: integer(),
  target_quantity: quantity, acceptance_note: nullableValue(text), accepted_total: quantity,
});
const driveCommandItemSchema = object({
  item_id: id, item_name: text, target_quantity: quantity, acceptance_note: nullableValue(text),
  item_type_name: text, unit_code: text, unit_name: text, scale: integer(),
});
const publicDriveViewSchema = object({
  id, title: text, description: nullableValue(text), status: text,
  campaign_status: nullableValue(text), campaign_status_at: nullableValue(dateTime),
  opens_at: nullableValue(dateTime), closes_at: nullableValue(dateTime),
  intake_location: object({ warehouse_name: text, address_note: nullableValue(text), location: nullableValue(point) }),
  distance_m: { anyOf: [integer(), { type: 'null' }], description: 'Only when lat and lng are sent; measured to the drive drop-off point, or to the warehouse when it publishes its location; null when neither is public.' },
  items: array(driveItemSchema), created_at: dateTime,
});
const publicDriveContributionSchema = object({
  donor_display_name: text,
  received_at: dateTime,
  items: array(object({ item_id: id, item_name: text, unit_name: text, accepted_quantity: quantity }, ['item_id', 'item_name', 'unit_name', 'accepted_quantity'])),
}, ['donor_display_name', 'received_at', 'items']);
const driveValueSchema = object({
  id, intake_warehouse_id: id, campaign_id: nullableValue(id),
  campaign_status: nullableValue(text), campaign_status_at: nullableValue(dateTime), status: text,
  title: text, description: nullableValue(text), opens_at: nullableValue(dateTime), closes_at: nullableValue(dateTime),
  location: nullableValue(point), location_note: nullableValue(text),
  version, created_at: dateTime, items: array(driveCommandItemSchema),
});
const assetCommonProperties = {
  id,
  status: { type: 'string', enum: ['ACTIVE', 'INACTIVE'] }, version, created_at: dateTime,
};
const warehouseCommandSchema = object({
  ...assetCommonProperties, name: text, location: nullableValue(point), location_public: boolean(), service_radius_m: nullableValue(integer()), address_note: nullableValue(text),
});
const campaignWarehouseViewSchema = object({
  campaign_id: id,
  campaign_status: { type: 'string', enum: ['DRAFT', 'ACTIVE', 'PAUSED', 'CLOSED'] },
  assignment_version: integer(),
  area: nullableValue(object({ center: object({ lat: { type: 'number' }, lng: { type: 'number' } }, ['lat', 'lng']), radius_m: integer() }, ['center', 'radius_m'])),
  primary: nullableValue(object({ warehouse_id: id, source: { type: 'string', enum: ['AUTO', 'MANUAL'] }, eligible: boolean() }, ['warehouse_id', 'source', 'eligible'])),
  warehouses: array(object({
    warehouse_id: id, name: text,
    role: nullableValue({ type: 'string', enum: ['PRIMARY', 'BACKUP'] }),
    source: nullableValue({ type: 'string', enum: ['AUTO', 'MANUAL'] }),
    distance_m: integer(), eligible: boolean(),
    stock: object({ open_needed_items: integer(), needed_items_in_stock: integer() }, ['open_needed_items', 'needed_items_in_stock']),
    open_supply_requests: integer(),
  }, ['warehouse_id', 'name', 'role', 'source', 'distance_m', 'eligible', 'stock', 'open_supply_requests'])),
  flags: array({ type: 'string', enum: ['NO_SERVING_WAREHOUSE', 'MANUAL_PRIMARY_INELIGIBLE', 'CAMPAIGN_AREA_MISSING'] }),
  // Present only when no PRIMARY is stored. Not persisted: the warehouse the next sync would assign, or null.
  proposed_primary_warehouse_id: { ...nullableValue(id), description: 'Non-persisted proposal; present only when no PRIMARY is stored.' },
  generated_at: dateTime,
}, ['campaign_id', 'campaign_status', 'assignment_version', 'area', 'primary', 'warehouses', 'flags', 'generated_at']);
const parameterFields = { min_days: integer(), max_days: integer(), history_days: { type: 'integer', const: 30 }, season_factor: quantity, version };
const replenishmentParameters = object({
  ...parameterFields, updated_by: nullableValue(id), updated_at: dateTime, updated_by_name: nullableValue(text),
}, [...Object.keys(parameterFields), 'updated_by', 'updated_at']);
const replenishmentCandidateFields = {
  id, name: text, distance_km: nullableValue({ type: 'number' }), approximate: boolean(), spare: quantity,
  eligible: boolean(), reason: nullableValue({ type: 'string', enum: ['INACTIVE', 'IN_ACTIVE_CAMPAIGN_AREA', 'NO_LOCATION', 'NO_SPARE'] }),
  available: quantity, incoming: quantity, demand: quantity, min: quantity, keep: quantity, free_after_transfer: quantity,
};
const replenishmentSplit = { source_warehouse_id: nullableValue(id), transfer_qty: quantity, drive_qty: quantity };
const replenishmentPlanFields = {
  available: quantity, pledges: quantity, transfers: quantity, incoming: quantity, demand: quantity,
  amc_total: quantity, min: quantity, max: quantity, stock_position: quantity, quantity, urgent: quantity, buffer: quantity,
  has_history: boolean(), in_season: boolean(), factor: quantity, parameters: object(parameterFields, Object.keys(parameterFields)),
  computed_at: dateTime, candidates: array(object(replenishmentCandidateFields, Object.keys(replenishmentCandidateFields))),
  chosen_source_id: nullableValue(id), transfer_qty: quantity, drive_qty: quantity,
};
const replenishmentPlan = object({
  ...replenishmentPlanFields, approved: object(replenishmentSplit, Object.keys(replenishmentSplit)),
}, Object.keys(replenishmentPlanFields));
const supplyGapViewSchema = object({
  id,
  status: { type: 'string', enum: ['OPEN', 'ACCEPTED', 'DISMISSED', 'EXPIRED'] },
  severity: { type: 'string', enum: ['YELLOW', 'RED'] },
  warehouse_id: id, warehouse_name: text, item_id: id, item_name: text, unit_code: text,
  scale: { type: 'integer', minimum: 0, maximum: 3 },
  demand: quantity, supply: quantity, pledged: quantity, gap_qty: quantity,
  forecast_demand: { ...quantity, description: 'ESTIMATED demand, shown for information only. Never part of demand or gap_qty.' },
  campaign_ids: array(id), backup_warehouse_ids: array(id), reason_codes: array({ type: 'string' }),
  reasons: array(object({ code: text, message: text }, ['code', 'message'])),
  draft: { type: 'object', description: 'Prefilled donation drive and legacy drive-only input.' },
  drive_id: nullableValue(id), transfer_id: nullableValue(id), plan: nullableValue(replenishmentPlan), dismissed_reason: nullableValue(text), dismissed_until: nullableValue(dateTime),
  computed_at: dateTime, version: integer(), created_at: dateTime, updated_at: dateTime,
}, ['id', 'status', 'severity', 'warehouse_id', 'warehouse_name', 'item_id', 'item_name', 'unit_code', 'scale', 'demand', 'supply', 'pledged', 'gap_qty', 'forecast_demand', 'campaign_ids', 'backup_warehouse_ids', 'reason_codes', 'reasons', 'draft', 'drive_id', 'transfer_id', 'plan', 'dismissed_reason', 'dismissed_until', 'computed_at', 'version', 'created_at', 'updated_at']);
const receiptLineSchema = object({
  item_id: id, item_name: text, unit_code: text, unit_name: text, declared_quantity: nullableValue(quantity),
  counted_quantity: quantity, accepted_quantity: quantity, held_quantity: quantity, rejected_quantity: quantity,
  condition_note: nullableValue(text), expiry_date: { type: 'string', format: 'date' }, flags: array(text),
  unit_scale: integer(), has_count_line: boolean(),
});
const receiptCountSchema = object({ revision: integer(), declaration_revision: integer(), note: nullableValue(text), lines: array(receiptLineSchema) });
const blindReceiptCountSchema = object({
  revision: integer(), declaration_revision: integer(), is_own_count: boolean(), is_count_author: boolean(),
  lines: item({ item_id: id, item_name: text, unit_name: text, unit_scale: integer(), has_count_line: boolean() }),
});
const receiptViewSchema = object({
  id, delivery_id: id, warehouse_id: id, version, created_at: dateTime, public_code: text,
  donor_name: text, donor_phone: text, delivery_status: text, drive_id: id, drive_title: text, warehouse_name: text,
  delivery: object({ id, drive_id: id, drive_title: text, public_code: text, donor_name: text, donor_phone: text, status: text }),
  count: nullableValue(receiptCountSchema),
  review: nullableValue(object({ decision: text, reason: nullableValue(text), reviewed_at: dateTime })),
});

const sharedLogisticsResponses = {
  logisticsNeedProposalsList: object({
    items: item({
      cycle_id: id,
      request_id: id,
      work_cycle: integer(),
      campaign_id: nullableValue(id),
      sos: nullableValue(object({ people: integer(), children: integer(), elderly: integer(), adults: integer() })),
      warehouse: nullableValue(object({ id })),
      lines: item({
        need_id: id,
        version: integer(),
        category: text,
        item: object({ id, name: text, unit: catalogUnitSchema }, ['id', 'name', 'unit']),
        quantity,
        available: nullableValue(quantity),
        shortfall: nullableValue(boolean()),
        reason_codes: array(text),
        reasons: item({ code: text, message: text }, ['code', 'message']),
      }, ['need_id', 'version', 'category', 'item', 'quantity', 'available', 'shortfall', 'reason_codes', 'reasons']),
      extraction: nullableValue(object({
        source: { type: 'string', enum: ['GEMINI', 'ALIAS', 'DEFAULT_BUNDLE'] },
        model: nullableValue(text),
        unmatched_terms: array(text),
        mentioned_items: item({ item_id: id, item_name: nullableValue(text), category: nullableValue(text) }, ['item_id']),
        reasons: item({ code: text, message: text }, ['code', 'message']),
      }, ['source', 'unmatched_terms', 'mentioned_items', 'reasons'])),
    }, ['cycle_id', 'request_id', 'work_cycle', 'campaign_id', 'sos', 'warehouse', 'lines', 'extraction']),
    more: boolean(),
    cursor: text,
    generated_at: dateTime,
  }, ['items', 'more', 'generated_at']),
  logisticsAuditList: object({
    items: item({
      id: text, actor_user_id: nullableValue(id), action: text, entity_type: text, entity_id: text,
      before_state: nullableValue({ type: 'object', additionalProperties: true }),
      after_state: nullableValue({ type: 'object', additionalProperties: true }),
      reason: nullableValue(text), correlation_id: nullableValue(id), created_at: dateTime,
    }, ['id', 'actor_user_id', 'action', 'entity_type', 'entity_id', 'before_state', 'after_state', 'reason', 'correlation_id', 'created_at']),
    next_cursor: nullableValue(text),
  }, ['items', 'next_cursor']),
  logisticsCatalogItemTypes: object({ items: array(catalogCodeSchema), next_cursor: nullableValue(text) }),
  logisticsCatalogUnits: object({ items: array(catalogUnitSchema), next_cursor: nullableValue(text) }),
  logisticsCatalogItems: object({ items: array(catalogItemSchema), next_cursor: nullableValue(text) }),
  logisticsCatalogCreateItemType: catalogCodeSchema,
  logisticsCatalogCreateUnit: catalogUnitSchema,
  logisticsCatalogCreateItem: catalogItemSchema,
  logisticsCatalogDeactivateItem: catalogItemSchema,
  logisticsCatalogDeleteItem: object({ id, deleted: boolean() }, ['id', 'deleted']),
  logisticsCatalogUpdateItemAliases: catalogItemSchema,
  logisticsDrivesList: object({
    items: item({ ...driveValueSchema.properties, cursor_created_at: text, warehouse_name: text, delivery_count: integer(), posted_delivery_count: integer(), items: array(object({ drive_id: id, ...driveCommandItemSchema.properties, accepted_total: quantity })) }),
    more: boolean(), cursor: text,
  }),
  logisticsDrivesPublicList: object({ items: array(publicDriveViewSchema), more: boolean(), cursor: text, generated_at: dateTime }),
  logisticsDrivesPublicDetail: object({ ...publicDriveViewSchema.properties, generated_at: dateTime }),
  logisticsDrivesPublicContributions: object({ items: array(publicDriveContributionSchema), more: boolean(), cursor: text, generated_at: dateTime }),
  logisticsDrivesCreate: driveValueSchema,
  logisticsDrivesPatch: driveValueSchema,
  logisticsDrivesOpen: driveValueSchema,
  logisticsDrivesPause: driveValueSchema,
  logisticsDrivesResume: driveValueSchema,
  logisticsDrivesClose: driveValueSchema,
  logisticsAssetsWarehouses: page({
    id,
    status: { type: 'string', enum: ['ACTIVE', 'INACTIVE'] },
    version,
    created_at: dateTime,
    name: text,
    location: { anyOf: [point, { type: 'null' }] },
    location_public: boolean(),
  }),
  logisticsAssetsWarehouseDetail: warehouseCommandSchema,
  logisticsAssetsCreateWarehouse: warehouseCommandSchema,
  logisticsAssetsPatchWarehouse: warehouseCommandSchema,
  logisticsAssetsDeactivateWarehouse: warehouseCommandSchema,
  logisticsCampaignWarehousesList: campaignWarehouseViewSchema,
  logisticsCampaignWarehousesSetPrimary: campaignWarehouseViewSchema,
  logisticsCampaignWarehousesReevaluate: campaignWarehouseViewSchema,
  logisticsSupplyGapsList: object({ items: array(supplyGapViewSchema), more: boolean(), cursor: text, generated_at: dateTime }, ['items', 'more', 'generated_at']),
  logisticsSupplyGapsDetail: supplyGapViewSchema,
  logisticsSupplyGapsRefresh: object({ warehouses: integer(), failed: integer() }, ['warehouses', 'failed']),
  logisticsSupplyRequestsForMission: object({ items: array(supplyTeamViewSchema), can_request: boolean(), can_settle: boolean(), more: boolean(), cursor: text }, ['items', 'can_request']),
  logisticsSupplyRequestsSuggestion: object({
    warehouse_preview: nullableValue(object({ id, name: text })),
    mission_id: id,
    lines: item({
      item_id: id, item_name: text, unit_code: text, unit_name: text, quantity,
      basis: { type: 'string', enum: ['AI_TEXT', 'NORM', 'CONFIRMED'], description: 'AI_TEXT: estimated from the SOS text; NORM: per-person norm; CONFIRMED: an already confirmed need.' },
    }, ['item_id', 'item_name', 'unit_code', 'unit_name', 'quantity', 'basis']),
  }, ['mission_id', 'lines']),
  logisticsSupplyRequestsQueue: page({ ...supplyQueueViewSchema.properties }),
  logisticsSupplyRequestsReturnQueue: page({ ...supplyReturnQueueViewSchema.properties }),
  logisticsSupplyRequestsCreate: supplyTeamViewSchema,
  logisticsSupplyRequestsHandOver: supplyQueueViewSchema,
  logisticsSupplyRequestsRequestReturn: supplyReturnViewSchema,
  logisticsSupplyRequestsConfirmReturn: supplyReturnViewSchema,
  logisticsSupplyRequestsCancel: { anyOf: [supplyTeamViewSchema, supplyQueueViewSchema], description: 'Team view for the team or coordinator; queue view for warehouse staff.' },
  logisticsSupplyGapsParameters: replenishmentParameters,
  logisticsSupplyGapsUpdateParameters: replenishmentParameters,
  logisticsSupplyGapsApprove: object({
    gap: supplyGapViewSchema, transfer_code: nullableValue(text), drive_id: nullableValue(id),
  }, ['gap', 'transfer_code', 'drive_id']),
  logisticsSupplyGapsAccept: supplyGapViewSchema,
  logisticsSupplyGapsDismiss: supplyGapViewSchema,
  logisticsDonationsTrack: object({
    id,
    public_code: text,
    status: text,
    declaration: object({
      revision: nullableValue(integer()),
      created_by_kind: nullableValue(text),
      public_display_name: boolean(),
      lines: item({ item_id: id, item_name: text, unit_name: text, declared_quantity: quantity }),
    }),
    receipt: nullableValue(object({
      count_revision: integer(),
      lines: item({
        item_id: id, declared_quantity: nullableValue(quantity), counted_quantity: quantity, accepted_quantity: quantity,
        held_quantity: quantity, rejected_quantity: quantity, condition_note: nullableValue(text),
      }),
    })),
    disputes: item({ id, status: text, reason: text, opened_at: dateTime, resolution_note: nullableValue(text) }),
    progress: object({ status: text }),
  }),
  logisticsDonationsReviseDeclaration: object({ id, status: text, declaration_revision: integer(), version }),
  logisticsDonationsOpenDispute: object({ id, status: text, reason: text, opened_at: dateTime }),
  logisticsDonationReceiptsDeliveries: page({
    id, drive_id: id, drive_title: text, public_code: text, donor_name: text, donor_phone: text,
    status: text, version, receipt_id: nullableValue(id), created_at: dateTime,
  }),
  logisticsDonationReceiptsReceipt: object({ ...receiptViewSchema.properties,
    count: { anyOf: [object({ ...receiptCountSchema.properties, is_own_count: boolean(), is_count_author: boolean() }), blindReceiptCountSchema, { type: 'null' }] },
    generated_at: dateTime }),
  logisticsDonationReceiptsDisputes: page({
    id, delivery_id: id, status: text, opened_by_kind: text, reason: text, resolution_note: nullableValue(text),
    opened_at: dateTime, resolved_at: nullableValue(dateTime), recount_matched: nullableValue(boolean()), recount_allowed_by_me: boolean(), public_code: text, drive_id: id, drive_title: text, donor_phone: text,
  }),
  logisticsDonationReceiptsCreate: receiptViewSchema,
  logisticsDonationReceiptsCount: receiptViewSchema,
  logisticsDonationReceiptsPost: receiptViewSchema,
  logisticsDonationReceiptsReleaseHeld: receiptViewSchema,
  logisticsDonationReceiptsReview: receiptViewSchema,
  logisticsNeedsList: page({
    ...needSummarySchema.properties, cycle_id: id, request_id: id, work_cycle: integer(), version, created_at: dateTime,
  }),
  logisticsNeedsFulfillment: object({
    needs: array(object({ ...needSummarySchema.properties, blocks_auto_resolution: boolean(), contributions: object({ items: array(contributionSchema), more: boolean() }) })),
    cycle_state: text, generated_at: dateTime,
  }),
  logisticsNeedsContributions: page({ id, warehouse_id: id, warehouse_name: text, quantity, reserved_remaining: quantity, issued_unsettled: quantity, delivered: quantity, returned: quantity, created_by_user_id: id, created_at: dateTime }),
  logisticsNeedsInternalFulfillment: object({ needs: array(needSummarySchema), cycle_state: text, generated_at: dateTime }),
  logisticsNeedsIncrease: needValueSchema,
  logisticsNeedsReduce: needValueSchema,
  logisticsNeedsCancel: needValueSchema,
  logisticsFulfillmentCyclesFreeze: object({ intent_id: id, request_id: id, work_cycle: integer(), cycle_state: text }),
  logisticsFulfillmentCyclesSeal: object({ intent_id: id, request_id: id, work_cycle: integer(), cycle_state: text }),
  logisticsFulfillmentCyclesAutomaticResolutionReadiness: object({ ready: boolean() }, ['ready']),
  logisticsFulfillmentCyclesUnseal: object({ intent_id: id, request_id: id, work_cycle: integer(), cycle_state: text }),
  logisticsStockBalances: page({
    balance_id: id, warehouse_id: id, item_id: id, item_name: text, item_type: text, unit_code: text,
    unit: text, scale: integer(), on_hand: quantity, reserved: quantity, available: quantity,
  }),
  logisticsStockMovements: object({
    balance_id: id,
    items: item({ id, movement_type: text, delta_on_hand: quantity, delta_reserved: quantity, created_at: dateTime }),
    more: boolean(),
    cursor: text,
  }),
  logisticsStockAdjustments: page({
    id, balance_id: id, warehouse_id: id, item_id: id, item_name: text, unit_code: text,
    delta_on_hand: quantity, status: text, requested_at: dateTime, reviewed_at: nullableValue(dateTime),
  }),
  logisticsStockCreateAdjustment: object({ id, balance_id: id, delta_on_hand: quantity, reason: text, status: text, review_note: nullableValue(text), requested_at: dateTime, reviewed_at: nullableValue(dateTime) }),
  logisticsStockReviewAdjustment: object({ id, balance_id: id, delta_on_hand: quantity, reason: text, status: text, review_note: nullableValue(text), requested_at: dateTime, reviewed_at: nullableValue(dateTime) }),
  logisticsStockOpening: object({ warehouse_id: id, items: item({ balance_id: id, item_id: id, on_hand: quantity, reserved: quantity, available: quantity }) }),
  logisticsReportsStockSummary: page({ warehouse_id: id, item: object({ id, name: text }), unit: object({ code: text, display_name: text, scale: integer() }), on_hand: quantity, reserved: quantity, available: quantity, held: quantity }),
  logisticsReportsFulfillmentSummary: page({
    id, request_id: id, cycle_id: id, work_cycle: integer(), campaign_id: nullableValue(id),
    item: object({ id, name: text }), unit: catalogUnitSchema, original: quantity, reduced: quantity,
    cancelled_remaining: quantity, active_requested: quantity, delivered: quantity, active_outstanding: quantity, status: text,
  }),
  logisticsReportsReconciliationSummary: page({
    item: object({ id, name: text }), unit: catalogUnitSchema, intake_accepted: quantity, posted_movements: quantity,
    posted_reserved_movements: quantity, reserved: quantity, delivered: quantity,
    flags: object({ balance_mismatch: boolean(), commitment_counter_mismatch: boolean() }),
  }),
  logisticsReportsPublicDonationSummary: object({ view: text, filter_id: text, items: array({ oneOf: [object({ item: object({ id, name: text }), unit: object({ code: text, display_name: text, scale: integer() }), accepted: quantity }), object({ item: object({ id, name: text }), unit: object({ code: text, display_name: text, scale: integer() }), distributed: quantity })] }), more: boolean(), cursor: text, generated_at: dateTime }),
};

const logisticsQueries = {
  logisticsTransfersList: ['status', 'q', 'cursor', 'limit'],
  logisticsNeedProposalsList: ['cursor', 'limit'],
  logisticsDonationsUploadEvidence: ['dispute_id'],
  logisticsAuditList: ['entity_type', 'entity_id', 'cursor', 'limit'],
  logisticsCatalogItemTypes: ['cursor', 'limit'], logisticsCatalogUnits: ['cursor', 'limit'],
  logisticsCatalogItems: ['type', 'status', 'query', 'cursor', 'limit'], logisticsAssetsWarehouses: ['status', 'q', 'cursor', 'limit'],
  logisticsDrivesList: ['status', 'q', 'cursor', 'limit'], logisticsDrivesPublicList: ['q', 'from', 'to', 'lat', 'lng', 'cursor', 'limit'],
  logisticsDrivesPublicContributions: ['cursor', 'limit'],
  logisticsSupplyGapsList: ['status', 'warehouse_id', 'q', 'cursor', 'limit'],
  logisticsSupplyRequestsForMission: ['mission_id', 'request_id', 'cursor', 'limit'], logisticsSupplyRequestsSuggestion: ['mission_id', 'request_id'],
  logisticsSupplyRequestsQueue: ['status', 'warehouse_id', 'q', 'cursor', 'limit'],
  logisticsSupplyRequestsReturnQueue: ['warehouse_id', 'cursor', 'limit'],
  logisticsDonationReceiptsDeliveries: ['drive_id', 'campaign_id', 'warehouse_id', 'status', 'q', 'cursor', 'limit'], logisticsDonationReceiptsDisputes: ['status', 'q', 'cursor', 'limit'],
  logisticsNeedsList: ['request_id', 'work_cycle', 'cursor', 'limit'], logisticsNeedsContributions: ['cursor', 'limit'],
  logisticsNeedsFulfillment: ['work_cycle', 'stated_categories'], logisticsNeedsInternalFulfillment: ['work_cycle'], logisticsRequestsFulfillment: ['work_cycle'],
  logisticsFulfillmentCyclesAutomaticResolutionReadiness: ['routed_mission_id', 'stated_categories'],
  logisticsStockBalances: ['warehouse_id', 'item_id', 'status', 'q', 'cursor', 'limit'],
  logisticsStockMovements: ['cursor', 'limit'], logisticsStockAdjustments: ['status', 'cursor', 'limit'],
  logisticsReportsStockSummary: ['warehouse_id', 'cursor', 'limit'], logisticsReportsFulfillmentSummary: ['campaign_id', 'from', 'to', 'cursor', 'limit'],
  logisticsReportsReconciliationSummary: ['warehouse_id', 'item_id', 'cursor', 'limit'],
  logisticsReportsPublicDonationSummary: ['drive_id', 'campaign_id', 'warehouse_id', 'cursor', 'limit'],
};

const logisticsRequiredQueries = {
  logisticsSupplyRequestsForMission: ['mission_id'],
  logisticsSupplyRequestsSuggestion: ['mission_id'],
  logisticsAuditList: ['entity_type'],
  logisticsReportsReconciliationSummary: ['warehouse_id'],
  logisticsReportsFulfillmentSummary: ['campaign_id', 'from', 'to'],
};

const logisticsQueryConstraints = {
  logisticsReportsPublicDonationSummary: 'Exactly one of drive_id, campaign_id, or warehouse_id is required.',
};

const logisticsQuerySchemas = {
  logisticsTransfersList: { status: { type: 'string', enum: transferStatuses }, cursor: id, q: text },
  logisticsFulfillmentCyclesAutomaticResolutionReadiness: {
    routed_mission_id: id,
    stated_categories: { type: 'string', pattern: '^(WATER|FOOD)(,(WATER|FOOD))*$', description: 'Comma-separated categories stated by the reporter.' },
  },
  logisticsNeedsFulfillment: {
    stated_categories: { type: 'string', pattern: '^(WATER|FOOD)(,(WATER|FOOD))*$', description: 'Comma-separated categories stated by the reporter.' },
  },
  logisticsDrivesPublicList: {
    q: { type: 'string', maxLength: 100, description: 'Case-insensitive substring of the drive title, description, or intake warehouse name.' },
    from: { ...dateTime, description: 'Inclusive lower bound for opens_at.' },
    to: { ...dateTime, description: 'Exclusive upper bound for opens_at.' },
    lat: { type: 'number', minimum: -90, maximum: 90, description: 'Caller latitude; with lng, orders drives nearest first.' },
    lng: { type: 'number', minimum: -180, maximum: 180, description: 'Caller longitude; with lat, orders drives nearest first.' },
  },
  logisticsDrivesPublicContributions: {
    cursor: { type: 'string', maxLength: 2048 },
    limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
  },
  logisticsAuditList: {
    entity_type: { type: 'string', minLength: 2, maxLength: 64, pattern: '^[a-z][a-z0-9_]{1,63}$' },
    entity_id: { type: 'string', maxLength: 200 },
    cursor: { type: 'string', maxLength: 2048 },
  },
};

const errorCatalogPath = fileURLToPath(new URL('../../../docs/backend/07-error-catalog.md', import.meta.url));
const errorCatalog = new Map([...fs.readFileSync(errorCatalogPath, 'utf8').matchAll(/^\|\s*`([A-Z][A-Z0-9_]+)`\s*\|\s*(\d{3})\s*\|\s*[^|]+\|\s*([^|]+?)\s*\|\s*$/gmu)]
  .map(([, code, status, message]) => [code, { status, message }]));

const routeErrorCodes = {
  logisticsNeedProposalsList: ['CURSOR_INVALID', 'FORBIDDEN'],
  responseSupplyCandidatesList: ['CURSOR_INVALID'],
  identityInternalActiveUserCheck: ['FORBIDDEN'],
  identityInternalSearchActiveUsers: ['FORBIDDEN', 'CURSOR_INVALID', 'VALIDATION_FAILED'],
  identityInternalTeamLeaderEligibility: ['FORBIDDEN'],
  registerCitizen: ['USERNAME_TAKEN', 'EMAIL_TAKEN', 'PASSWORD_WEAK', 'EMAIL_OTP_UNAVAILABLE', 'REGISTRATION_EXPIRED', 'RATE_LIMITED', 'CSRF_INVALID'],
  login: ['INVALID_CREDENTIALS', 'RATE_LIMITED', 'CSRF_INVALID'],
  identityAuthVerifyEmail: ['EMAIL_OTP_INVALID', 'EMAIL_OTP_UNAVAILABLE', 'USERNAME_TAKEN', 'EMAIL_TAKEN', 'RATE_LIMITED', 'CSRF_INVALID'],
  identityAuthResendEmailOtp: ['EMAIL_OTP_INVALID', 'EMAIL_OTP_UNAVAILABLE', 'RATE_LIMITED', 'CSRF_INVALID'],
  identityAuthRequestPasswordReset: ['PASSWORD_RESET_GOOGLE_ONLY', 'EMAIL_OTP_UNAVAILABLE', 'RATE_LIMITED', 'VALIDATION_FAILED', 'IDEMPOTENCY_KEY_INVALID', 'IDEMPOTENCY_KEY_REUSED', 'CSRF_INVALID'],
  identityAuthConfirmPasswordReset: ['PASSWORD_RESET_CODE_INVALID', 'EMAIL_OTP_UNAVAILABLE', 'PASSWORD_WEAK', 'RATE_LIMITED', 'VALIDATION_FAILED', 'IDEMPOTENCY_KEY_INVALID', 'IDEMPOTENCY_KEY_REUSED', 'CSRF_INVALID'],
  identityAuthGoogleLogin: ['GOOGLE_TOKEN_INVALID', 'GOOGLE_LOGIN_UNAVAILABLE', 'GOOGLE_ACCOUNT_LINK_REQUIRED', 'USERNAME_TAKEN', 'RATE_LIMITED', 'CSRF_INVALID'],
  identityAuthLinkGoogle: ['GOOGLE_TOKEN_INVALID', 'GOOGLE_LOGIN_UNAVAILABLE', 'GOOGLE_IDENTITY_IN_USE', 'GOOGLE_ALREADY_LINKED', 'SESSION_REAUTH_REQUIRED', 'CSRF_INVALID'],
  refreshSession: ['SESSION_EXPIRED', 'REFRESH_REUSED', 'REFRESH_RACE', 'CSRF_INVALID'],
  changePassword: ['INVALID_CREDENTIALS', 'PASSWORD_WEAK', 'CSRF_INVALID'],
  createIdentityUser: ['USERNAME_TAKEN', 'PASSWORD_WEAK'],
  disableIdentityUser: ['LAST_ADMIN'],
  enableIdentityUser: ['LAST_ADMIN'],
  resetIdentityPassword: ['LAST_ADMIN', 'PASSWORD_WEAK'],
  createIdentityUserGrant: ['GRANT_EXISTS', 'SCOPE_INVALID', 'RESPONSE_UNAVAILABLE'],
  revokeIdentityGrant: ['LAST_ADMIN'],
  createSelfRequest: ['VALIDATION_FAILED', 'TRACKING_SECRET_INVALID', 'TRACKING_SECRET_IN_USE', 'IDEMPOTENCY_KEY_REUSED', 'SOS_RATE_CEILING'],
  createProxyRequest: ['VALIDATION_FAILED', 'IDENTITY_UNAVAILABLE', 'SESSION_EXPIRED'],
  trackSelfRequest: ['NOT_FOUND', 'RATE_LIMITED'],
  responseTrackingSearchMyRequests: ['CURSOR_INVALID', 'VALIDATION_FAILED'],
  responseRequestOperationsSearchQueue: ['CURSOR_INVALID', 'VALIDATION_FAILED'],
  listReporterEvents: ['NOT_FOUND'],
  supplementSelfRequest: ['STATE_TRANSITION_INVALID', 'VERSION_CONFLICT'],
  responseTrackingUpdateReport: ['NOT_FOUND', 'VALIDATION_FAILED', 'STATE_TRANSITION_INVALID', 'VERSION_CONFLICT', 'IDEMPOTENCY_KEY_INVALID', 'IDEMPOTENCY_KEY_REUSED'],
  responseTrackingReportOutcome: ['NOT_FOUND', 'RATE_LIMITED', 'VALIDATION_FAILED', 'STATE_TRANSITION_INVALID', 'IDENTITY_UNAVAILABLE', 'IDEMPOTENCY_KEY_INVALID', 'IDEMPOTENCY_KEY_REUSED'],
  responseRequestOperationsReviewAiAdvisory: ['REQUEST_CLAIM_REQUIRED', 'NOT_FOUND', 'VALIDATION_FAILED', 'STATE_TRANSITION_INVALID', 'VERSION_CONFLICT', 'IDEMPOTENCY_KEY_INVALID', 'IDEMPOTENCY_KEY_REUSED'],
  responseRequestOperationsRetryAiAdvisory: ['NOT_FOUND', 'STATE_TRANSITION_INVALID', 'VERSION_CONFLICT', 'FORBIDDEN', 'IDEMPOTENCY_KEY_INVALID', 'IDEMPOTENCY_KEY_REUSED'],
  claimSelfRequest: ['ALREADY_CLAIMED', 'SESSION_EXPIRED'],
  uploadRequestEvidence: ['EVIDENCE_LIMIT_REACHED', 'PAYLOAD_TOO_LARGE', 'LENGTH_REQUIRED', 'UNSUPPORTED_MEDIA', 'STORAGE_UNAVAILABLE'],
  uploadMissionEvidence: ['EVIDENCE_LIMIT_REACHED', 'PAYLOAD_TOO_LARGE', 'LENGTH_REQUIRED', 'UNSUPPORTED_MEDIA', 'STORAGE_UNAVAILABLE'],
  acceptMission: ['TEAM_BUSY', 'TEAM_NOT_ELIGIBLE', 'STATE_TRANSITION_INVALID', 'VERSION_CONFLICT', 'CAMPAIGN_PAUSED'],
  verifyRequest: ['VERIFICATION_BASIS_REQUIRED', 'SECOND_COORDINATOR_REQUIRED', 'PENDING_SUPPLEMENT_REVIEW'],
  rejectRequest: ['REJECT_THRESHOLD_NOT_MET'],
  responseRequestOperationsFastTrack: ['FAST_TRACK_NOT_ELIGIBLE', 'REASON_REQUIRED', 'STATE_TRANSITION_INVALID', 'VERSION_CONFLICT', 'NOT_FOUND', 'VALIDATION_FAILED', 'IDEMPOTENCY_KEY_INVALID', 'IDEMPOTENCY_KEY_REUSED'],
  markRequestDuplicate: ['CANONICAL_INVALID', 'CANONICAL_HAS_DUPLICATES'],
  createMissionOffer: ['TEAM_BUSY', 'TEAM_NOT_ELIGIBLE', 'OVERRIDE_REASON_REQUIRED', 'CAMPAIGN_PAUSED', 'TEAM_HAS_ACTIVE_MISSION', 'CAMPAIGN_NOT_ACTIVE'],
  recordMissionOnBehalf: ['RECORDED_BASIS_REQUIRED', 'MISSION_NOT_LEADER', 'STATE_TRANSITION_INVALID'],
  createCampaign: ['FORBIDDEN', 'VERSION_CONFLICT', 'VALIDATION_FAILED', 'IDEMPOTENCY_KEY_INVALID', 'IDEMPOTENCY_KEY_REUSED'],
  updateCampaign: ['FORBIDDEN', 'VERSION_CONFLICT', 'VALIDATION_FAILED', 'IDEMPOTENCY_KEY_INVALID', 'IDEMPOTENCY_KEY_REUSED'],
  closeCampaign: ['CAMPAIGN_HAS_OPEN_REQUESTS', 'VERSION_CONFLICT'],
  responseCampaignsTriage: ['FORBIDDEN'],
  responseCampaignsSosPreview: ['FORBIDDEN', 'NOT_FOUND', 'CURSOR_INVALID'],
  responseCampaignsOverview: ['FORBIDDEN'],
  responseCampaignsMyEngagements: ['FORBIDDEN'],
  responseCampaignsMyHistory: ['FORBIDDEN'],
  responseCampaignsEngage: ['FORBIDDEN', 'NOT_FOUND', 'CAMPAIGN_NOT_ACTIVE', 'ENGAGEMENT_LIMIT_REACHED', 'IDEMPOTENCY_KEY_INVALID', 'IDEMPOTENCY_KEY_REUSED'],
  responseCampaignsDisengage: ['FORBIDDEN', 'IDEMPOTENCY_KEY_INVALID', 'IDEMPOTENCY_KEY_REUSED'],
  responseCampaignsHistory: ['FORBIDDEN', 'NOT_FOUND', 'CURSOR_INVALID', 'VALIDATION_FAILED'],
  responseCampaignsHistorySummary: ['FORBIDDEN', 'NOT_FOUND'],
  responseRequestOperationsAttachCampaign: ['NOT_FOUND', 'CAMPAIGN_NOT_ACTIVE', 'VERSION_CONFLICT', 'VALIDATION_FAILED', 'IDEMPOTENCY_KEY_REUSED', 'IDEMPOTENCY_KEY_INVALID', 'REQUEST_ALREADY_CLAIMED', 'FORBIDDEN'],
  responseRequestOperationsClaim: ['NOT_FOUND', 'FORBIDDEN', 'REQUEST_ALREADY_CLAIMED', 'IDEMPOTENCY_KEY_REUSED', 'IDEMPOTENCY_KEY_INVALID'],
  responseRequestOperationsRelease: ['NOT_FOUND', 'FORBIDDEN', 'IDEMPOTENCY_KEY_REUSED', 'IDEMPOTENCY_KEY_INVALID'],
  responseRequestOperationsDetachCampaign: ['NOT_FOUND', 'VERSION_CONFLICT', 'IDEMPOTENCY_KEY_REUSED', 'IDEMPOTENCY_KEY_INVALID', 'FORBIDDEN'],
  getRequestHeatmap: ['TOO_MANY_CELLS', 'VALIDATION_FAILED'],
  responseRequestAdmissionAdmit: ['ATTRIBUTION_LOCKED', 'PENDING_SUPPLEMENT_REVIEW', 'REQUEST_NOT_VERIFIED'],
  responseMissionsReviewFailure: ['REASON_REQUIRED', 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID'],
  responseRequestResolutionResolve: ['RESOLUTION_BLOCKED', 'RESOLUTION_BASIS_INVALID', 'PENDING_SUPPLEMENT_REVIEW', 'LOGISTICS_UNAVAILABLE'],
  responseRequestResolutionClose: ['VERSION_CONFLICT', 'STATE_TRANSITION_INVALID'],
  responseRequestResolutionReopen: ['CAMPAIGN_NOT_ACTIVE', 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID'],
  responseTeamsListMembers: ['NOT_FOUND', 'CURSOR_INVALID', 'IDENTITY_UNAVAILABLE', 'VALIDATION_FAILED'],
  responseTeamsListMemberCandidates: ['NOT_FOUND', 'CURSOR_INVALID', 'IDENTITY_UNAVAILABLE', 'VALIDATION_FAILED'],
  responseTeamsAddMember: ['NOT_FOUND', 'IDENTITY_UNAVAILABLE', 'USER_IN_OTHER_TEAM', 'STATE_TRANSITION_INVALID'],
  responseTeamsRemoveMember: ['NOT_FOUND', 'LEADER_REQUIRED'],
  responseTeamsTransferLeader: ['NOT_FOUND', 'STATE_TRANSITION_INVALID', 'VERSION_CONFLICT', 'IDENTITY_UNAVAILABLE'],
  logisticsAuditList: ['CURSOR_INVALID', 'VALIDATION_FAILED'],
  logisticsCatalogCreateItem: ['ITEM_NAME_TAKEN', 'VALIDATION_FAILED'],
  logisticsCatalogUpdateItemAliases: ['VALIDATION_FAILED', 'VERSION_CONFLICT', 'ITEM_NAME_TAKEN', 'NOT_FOUND'],
  logisticsCatalogDeleteItem: ['VALIDATION_FAILED', 'VERSION_CONFLICT', 'ITEM_IN_USE', 'NOT_FOUND'],
  logisticsNeedsCreate: ['QUANTITY_OVER_LIMIT', 'QUANTITY_SCALE_INVALID', 'CYCLE_FROZEN', 'CYCLE_SEALED', 'VALIDATION_FAILED', 'NEED_EXISTS'],
  logisticsNeedsEstimate: ['VALIDATION_FAILED', 'NEED_NORM_NOT_FOUND', 'NEED_ITEM_REQUIRED', 'NEED_ITEM_TYPE_MISMATCH', 'NEED_ALREADY_DECLARED', 'NEED_RELIEF_NOT_REQUESTED', 'NEED_PEOPLE_MISSING', 'NEED_EXISTS', 'NOT_FOUND', 'CYCLE_FROZEN', 'CYCLE_SEALED', 'STATE_TRANSITION_INVALID', 'REQUEST_NOT_VERIFIED', 'RESPONSE_UNAVAILABLE'],
  logisticsNeedsConfirm: ['QUANTITY_OVER_LIMIT', 'VALIDATION_FAILED', 'NEED_NOT_ESTIMATED', 'NEED_ITEM_TYPE_MISMATCH', 'NEED_EXISTS', 'NOT_FOUND', 'CYCLE_FROZEN', 'CYCLE_SEALED', 'STATE_TRANSITION_INVALID', 'VERSION_CONFLICT', 'BELOW_PROTECTED_QUANTITY', 'QUANTITY_SCALE_INVALID'],
  logisticsNeedsUpdateNorm: ['VALIDATION_FAILED', 'VERSION_CONFLICT', 'NOT_FOUND', 'NEED_NORM_SHAPE_INVALID', 'NEED_DEFAULT_ITEM_INVALID'],
  logisticsNeedsIncrease: ['QUANTITY_OVER_LIMIT', 'QUANTITY_SCALE_INVALID', 'CYCLE_FROZEN', 'CYCLE_SEALED', 'STATE_TRANSITION_INVALID', 'NEED_ESTIMATE_NOT_CONFIRMED', 'VERSION_CONFLICT'],
  logisticsNeedsReduce: ['QUANTITY_SCALE_INVALID', 'CYCLE_FROZEN', 'CYCLE_SEALED', 'STATE_TRANSITION_INVALID', 'NEED_ESTIMATE_NOT_CONFIRMED', 'BELOW_PROTECTED_QUANTITY', 'VERSION_CONFLICT'],
  logisticsNeedsCancel: ['CYCLE_SEALED', 'STATE_TRANSITION_INVALID', 'UNSETTLED_ISSUED_GOODS', 'VERSION_CONFLICT'],
  logisticsFulfillmentCyclesFreeze: ['CYCLE_FROZEN', 'CYCLE_SEALED', 'STATE_TRANSITION_INVALID'],
  logisticsFulfillmentCyclesSeal: ['CYCLE_NOT_SETTLED', 'UNSETTLED_ISSUED_GOODS', 'CYCLE_FROZEN', 'CYCLE_SEALED', 'STATE_TRANSITION_INVALID'],
  logisticsFulfillmentCyclesUnseal: ['CYCLE_SEALED', 'STATE_TRANSITION_INVALID'],
  logisticsDrivesCreate: ['QUANTITY_SCALE_INVALID', 'CAMPAIGN_NOT_ACTIVE', 'RESPONSE_UNAVAILABLE', 'DRIVE_LOCATION_OUTSIDE_AREA'],
  logisticsCampaignWarehousesList: ['CAMPAIGN_NOT_ACTIVE', 'RESPONSE_UNAVAILABLE'],
  logisticsCampaignWarehousesSetPrimary: ['VALIDATION_FAILED', 'NOT_FOUND', 'CAMPAIGN_NOT_ACTIVE', 'RESPONSE_UNAVAILABLE', 'CAMPAIGN_AREA_MISSING', 'WAREHOUSE_NOT_ELIGIBLE', 'VERSION_CONFLICT'],
  logisticsCampaignWarehousesReevaluate: ['CAMPAIGN_NOT_ACTIVE', 'RESPONSE_UNAVAILABLE'],
  logisticsSupplyGapsList: ['CURSOR_INVALID'],
  logisticsSupplyGapsDetail: ['NOT_FOUND'],
  logisticsSupplyRequestsForMission: ['VALIDATION_FAILED', 'SUPPLY_MISSION_NOT_FOUND', 'RESPONSE_UNAVAILABLE', 'FORBIDDEN'],
  logisticsSupplyRequestsSuggestion: ['VALIDATION_FAILED', 'SUPPLY_MISSION_NOT_FOUND', 'RESPONSE_UNAVAILABLE', 'FORBIDDEN'],
  logisticsSupplyRequestsQueue: ['VALIDATION_FAILED', 'CURSOR_INVALID', 'FORBIDDEN'],
  logisticsSupplyRequestsReturnQueue: ['VALIDATION_FAILED', 'CURSOR_INVALID', 'FORBIDDEN'],
  logisticsSupplyRequestsRequestReturn: ['VALIDATION_FAILED', 'NOT_FOUND', 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID', 'RESPONSE_UNAVAILABLE', 'FORBIDDEN', 'IDEMPOTENCY_KEY_INVALID'],
  logisticsSupplyRequestsConfirmReturn: ['VALIDATION_FAILED', 'NOT_FOUND', 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID', 'SELF_REVIEW_FORBIDDEN', 'CYCLE_FROZEN', 'FORBIDDEN', 'IDEMPOTENCY_KEY_INVALID'],
  logisticsSupplyRequestsCreate: ['QUANTITY_OVER_LIMIT', 'EXTERNAL_TEAM_SELF_SUPPLIED', 'VALIDATION_FAILED', 'QUANTITY_SCALE_INVALID', 'SUPPLY_DUPLICATE_ITEM', 'SUPPLY_MISSION_NOT_FOUND', 'SUPPLY_MISSION_NOT_ACTIVE', 'SUPPLY_REQUEST_EXISTS', 'SUPPLY_NO_STOCK', 'SUPPLY_CODE_BUSY', 'ITEM_NOT_ACTIVE', 'INSUFFICIENT_STOCK', 'CYCLE_FROZEN', 'CYCLE_SEALED', 'REQUEST_NOT_VERIFIED', 'PENDING_SUPPLEMENT_REVIEW', 'RESPONSE_UNAVAILABLE', 'FORBIDDEN', 'IDEMPOTENCY_KEY_INVALID'],
  logisticsSupplyRequestsHandOver: ['VALIDATION_FAILED', 'NOT_FOUND', 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID', 'SUPPLY_REQUEST_EXPIRED', 'SUPPLY_CODE_MISMATCH', 'SUPPLY_NOTHING_TO_HAND_OVER', 'CYCLE_FROZEN', 'CYCLE_SEALED', 'INSUFFICIENT_STOCK', 'FORBIDDEN', 'IDEMPOTENCY_KEY_INVALID'],
  logisticsSupplyRequestsCancel: ['VALIDATION_FAILED', 'NOT_FOUND', 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID', 'SUPPLY_MISSION_NOT_FOUND', 'RESPONSE_UNAVAILABLE', 'FORBIDDEN', 'IDEMPOTENCY_KEY_INVALID'],
  logisticsSupplyGapsApprove: ['VALIDATION_FAILED', 'NOT_FOUND', 'SUPPLY_GAP_STALE', 'SUPPLY_GAP_NOT_OPEN', 'SUPPLY_GAP_WARNING_ONLY', 'QUANTITY_SCALE_INVALID', 'CAMPAIGN_NOT_ACTIVE', 'RESPONSE_UNAVAILABLE'],
  logisticsSupplyGapsUpdateParameters: ['VALIDATION_FAILED', 'VERSION_CONFLICT'],
  logisticsSupplyGapsAccept: ['VALIDATION_FAILED', 'NOT_FOUND', 'VERSION_CONFLICT', 'SUPPLY_GAP_NOT_OPEN', 'SUPPLY_GAP_WARNING_ONLY', 'QUANTITY_SCALE_INVALID', 'CAMPAIGN_NOT_ACTIVE', 'RESPONSE_UNAVAILABLE'],
  logisticsSupplyGapsDismiss: ['VALIDATION_FAILED', 'NOT_FOUND', 'VERSION_CONFLICT', 'SUPPLY_GAP_NOT_OPEN'],
  logisticsDrivesPatch: ['DRIVE_LOCATION_OUTSIDE_AREA', 'QUANTITY_SCALE_INVALID', 'CAMPAIGN_NOT_ACTIVE', 'VALIDATION_FAILED', 'RESPONSE_UNAVAILABLE', 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID'],
  logisticsDrivesOpen: ['CAMPAIGN_NOT_ACTIVE', 'RESPONSE_UNAVAILABLE', 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID'],
  logisticsDrivesPause: ['VERSION_CONFLICT', 'STATE_TRANSITION_INVALID'],
  logisticsDrivesResume: ['CAMPAIGN_NOT_ACTIVE', 'RESPONSE_UNAVAILABLE', 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID'],
  logisticsDrivesClose: ['VERSION_CONFLICT', 'STATE_TRANSITION_INVALID'],
  logisticsDonationsCreateDelivery: ['QUANTITY_SCALE_INVALID', 'DRIVE_NOT_OPEN', 'DRIVE_WINDOW_CLOSED', 'ITEM_NOT_ON_DRIVE', 'DONATION_SECRET_INVALID', 'DONATION_SECRET_IN_USE', 'RATE_LIMITED'],
  logisticsDonationsUploadEvidence: ['NOT_FOUND', 'DONATION_SECRET_INVALID', 'EVIDENCE_LIMIT_REACHED', 'LENGTH_REQUIRED', 'PAYLOAD_TOO_LARGE', 'UNSUPPORTED_MEDIA', 'STORAGE_UNAVAILABLE', 'RATE_LIMITED', 'VALIDATION_FAILED', 'IDEMPOTENCY_KEY_INVALID'],
  logisticsDonationsDownloadEvidence: ['NOT_FOUND', 'UNAUTHENTICATED', 'DONATION_SECRET_INVALID', 'FORBIDDEN', 'STORAGE_UNAVAILABLE', 'VALIDATION_FAILED'],
  logisticsDonationsTrack: ['DONATION_SECRET_INVALID'],
  logisticsDonationsReviseDeclaration: ['QUANTITY_SCALE_INVALID', 'DONATION_SECRET_INVALID', 'DECLARATION_LOCKED', 'STALE_REVISION', 'VERSION_CONFLICT'],
  logisticsDonationsAssistedDeclaration: ['QUANTITY_SCALE_INVALID', 'VERSION_CONFLICT'],
  logisticsDonationsClaim: ['ALREADY_CLAIMED', 'DONATION_SECRET_INVALID'],
  logisticsDonationsOpenDispute: ['DONATION_SECRET_INVALID', 'DISPUTE_LIMIT_REACHED'],
  logisticsDonationReceiptsCreate: ['STATE_TRANSITION_INVALID'],
  logisticsDonationReceiptsCount: ['QUANTITY_SCALE_INVALID', 'COUNT_SPLIT_MISMATCH', 'STALE_REVISION', 'VERSION_CONFLICT'],
  logisticsDonationReceiptsReview: ['SELF_REVIEW_FORBIDDEN', 'STALE_REVISION', 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID'],
  logisticsDonationReceiptsPost: ['RECEIPT_NOT_APPROVED', 'ALREADY_POSTED', 'VERSION_CONFLICT'],
  logisticsDonationReceiptsReleaseHeld: ['STALE_REVISION', 'RECEIPT_NOT_APPROVED', 'VERSION_CONFLICT'],
  logisticsDonationReceiptsResolveDispute: ['DISPUTE_CONFLICT_OF_INTEREST', 'STATE_TRANSITION_INVALID'],
  logisticsDonationReceiptsRecountDispute: ['DISPUTE_CONFLICT_OF_INTEREST', 'COUNT_SPLIT_MISMATCH', 'QUANTITY_SCALE_INVALID', 'STATE_TRANSITION_INVALID'],
  logisticsCatalogDeactivateItem: ['VERSION_CONFLICT'],
  logisticsStockReviewAdjustment: ['STOCK_INSUFFICIENT', 'ADJUSTMENT_VIOLATES_RESERVED', 'STATE_TRANSITION_INVALID'],
  logisticsAssetsPatchWarehouse: ['WAREHOUSE_NAME_TAKEN', 'VERSION_CONFLICT'],
  logisticsAssetsDeactivateWarehouse: ['WAREHOUSE_HAS_STOCK', 'VERSION_CONFLICT'],
  logisticsReportsPublicDonationSummary: ['VALIDATION_FAILED'],
  logisticsDrivesPublicDetail: ['NOT_FOUND'],
  logisticsDrivesPublicContributions: ['NOT_FOUND'],
  logisticsStockCreateAdjustment: ['STOCK_INSUFFICIENT', 'QUANTITY_SCALE_INVALID'],
  logisticsStockOpening: ['QUANTITY_SCALE_INVALID'],
  triageRequest: ['PENDING_SUPPLEMENT_REVIEW'],
  setTeamPosition: ['POSITION_IMPLAUSIBLE'],
  responseTeamsCreate: ['TEAM_NAME_TAKEN'],
  responseTeamsUpdate: ['TEAM_NAME_TAKEN'],
  logisticsCatalogCreateUnit: ['UNIT_CODE_TAKEN'],
  logisticsAssetsCreateWarehouse: ['WAREHOUSE_NAME_TAKEN'],
};

const routeErrorCodesToRemove = {
  responseTeamsAddMember: ['TEAM_NOT_ELIGIBLE'],
  responseTeamsTransferLeader: ['TEAM_NOT_ELIGIBLE', 'LEADER_REQUIRED'],
};

const serviceSecuritySchemes = {
  identity: {
    WebAccessCookie: { type: 'apiKey', in: 'cookie', name: 'c48_access' },
    WebRefreshCookie: { type: 'apiKey', in: 'cookie', name: 'c48_refresh' },
    WebPreSessionCookie: { type: 'apiKey', in: 'cookie', name: 'c48_pre' },
    NativeBearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    IdentityServiceBearer: { type: 'http', scheme: 'bearer', bearerFormat: '5-minute RS256 service JWT' },
    CsrfToken: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token' },
  },
  response: {
    WebAccessCookie: { type: 'apiKey', in: 'cookie', name: 'c48_access' },
    NativeBearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    ServiceToken: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    CsrfToken: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token' },
    TrackingSecret: { type: 'apiKey', in: 'header', name: 'X-Tracking-Secret' },
    TrackingCode: { type: 'apiKey', in: 'header', name: 'X-Tracking-Code' },
    ActorAuthorization: { type: 'apiKey', in: 'header', name: 'X-Actor-Authorization', description: 'Bearer token issued by Identity for the acting user.' },
  },
  logistics: {
    WebAccessCookie: { type: 'apiKey', in: 'cookie', name: 'c48_access' },
    NativeBearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    ServiceToken: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    CsrfToken: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token' },
    DonationSecret: { type: 'apiKey', in: 'header', name: 'X-Donation-Secret' },
    RecoveryCode: { type: 'apiKey', in: 'header', name: 'X-Recovery-Code' },
  },
};

function sessionSecurity(service, write) {
  const bearer = service === 'identity' ? 'NativeBearer' : service === 'logistics' ? 'NativeBearer' : 'NativeBearer';
  const cookie = { WebAccessCookie: [] };
  if (write) cookie.CsrfToken = [];
  return [{ [bearer]: [] }, cookie];
}

function capabilitySecurity(capability, session = true, write = false) {
  const requirements = [{ [capability]: [] }];
  if (session) requirements.push(...sessionSecurity('response', write));
  return requirements;
}

function routeSecurity(service, routePath, method, operationId) {
  const write = method !== 'get';
  if (service === 'identity') {
    if (routePath === '/auth/csrf') return [];
    if (['/auth/register', '/auth/login', '/auth/google', '/auth/email/verify', '/auth/email/resend', '/auth/password-reset/request', '/auth/password-reset/confirm'].includes(routePath)) {
      return [{ WebPreSessionCookie: [], CsrfToken: [] }, {}];
    }
    if (routePath === '/auth/refresh') {
      return [{ WebRefreshCookie: [], WebPreSessionCookie: [], CsrfToken: [] }, {}];
    }
    if (routePath.startsWith('/internal/')) return [{ IdentityServiceBearer: [] }];
    return sessionSecurity(service, write);
  }
  if (service === 'response') {
    if (routePath === '/public/campaigns' || operationId === 'responseIncidentCategoriesList') return [];
    if (routePath === '/requests/track/updates') return [{ TrackingCode: [] }, ...sessionSecurity(service, false)];
    if (operationId === 'createSelfRequest') return [
      { TrackingSecret: [] }, ...sessionSecurity(service, true),
    ];
    if (operationId === 'trackSelfRequest') return [
      { TrackingSecret: [], TrackingCode: [] },
      ...sessionSecurity(service, false).map((requirement) => ({ ...requirement, TrackingCode: [] })),
    ];
    if (operationId === 'responseTrackingReportOutcome') return [
      { TrackingCode: [] }, ...sessionSecurity(service, true),
    ];
    if (operationId === 'listReporterEvents' || operationId === 'supplementSelfRequest' || operationId === 'responseTrackingUpdateReport' || operationId === 'uploadRequestEvidence') {
      return [
        { TrackingSecret: [], TrackingCode: [] },
        ...sessionSecurity(service, write).map((requirement) => ({ ...requirement, TrackingCode: [] })),
      ];
    }
    if (operationId === 'claimSelfRequest') return sessionSecurity(service, true).map((requirement) => ({ ...requirement, TrackingSecret: [] }));
    if (routePath.startsWith('/internal/')) {
      return operationId === 'responseRequestAdmissionAdmit'
        ? [{ ServiceToken: [], ActorAuthorization: [] }]
        : [{ ServiceToken: [] }];
    }
    return sessionSecurity(service, write);
  }

  if (operationId === 'logisticsDrivesPublicList' || operationId === 'logisticsDrivesPublicDetail' || operationId === 'logisticsDrivesPublicContributions' || operationId === 'logisticsReportsPublicDonationSummary') return [];
  if (operationId === 'logisticsDonationsCreateDelivery') return [
    { DonationSecret: [] }, ...sessionSecurity(service, true),
  ];
  if (operationId === 'logisticsDonationsTrack' || operationId === 'logisticsDonationsReviseDeclaration' || operationId === 'logisticsDonationsOpenDispute') {
    return capabilitySecurity('DonationSecret', true, write);
  }
  if (operationId === 'logisticsDonationsClaim') return sessionSecurity(service, true).map((requirement) => ({ ...requirement, DonationSecret: [] }));
  if (operationId === 'logisticsDonationsUploadEvidence') return capabilitySecurity('DonationSecret', true, true);
  if (operationId === 'logisticsDonationsDownloadEvidence') return capabilitySecurity('DonationSecret', true, false);
  if (routePath.startsWith('/internal/')) return [{ ServiceToken: [] }];
  return sessionSecurity(service, write);
}

function requiresExactSecurity(service, routePath, operationId) {
  if (service === 'identity') return routePath.startsWith('/internal/') || ['/auth/csrf', '/auth/register', '/auth/login', '/auth/refresh', '/auth/google', '/auth/email/verify', '/auth/email/resend', '/auth/password-reset/request', '/auth/password-reset/confirm'].includes(routePath);
  if (service === 'response') {
    return routePath.startsWith('/internal/') || routePath === '/public/campaigns' || [
      'responseIncidentCategoriesList', 'createSelfRequest', 'trackSelfRequest', 'listReporterEvents', 'supplementSelfRequest',
      'responseTrackingUpdateReport', 'responseTrackingReportOutcome', 'uploadRequestEvidence', 'claimSelfRequest',
    ].includes(operationId);
  }
  return routePath.startsWith('/internal/') || [
    'logisticsDrivesPublicList', 'logisticsDrivesPublicDetail', 'logisticsDrivesPublicContributions', 'logisticsReportsPublicDonationSummary',
    'logisticsDonationsCreateDelivery', 'logisticsDonationsTrack', 'logisticsDonationsReviseDeclaration',
    'logisticsDonationsClaim', 'logisticsDonationsOpenDispute', 'logisticsDonationsUploadEvidence',
    'logisticsDonationsDownloadEvidence',
  ].includes(operationId);
}

function responseForCode(document, operation, code) {
  const catalogEntry = errorCatalog.get(code);
  if (!catalogEntry) throw new Error(`Undocumented OpenAPI error code: ${code}`);
  const status = catalogEntry.status;
  let errorResponse = operation.responses[status];
  if (errorResponse?.$ref?.startsWith('#/components/responses/')) {
    const componentName = errorResponse.$ref.split('/').at(-1);
    errorResponse = structuredClone(document.components?.responses?.[componentName] ?? {});
    operation.responses[status] = errorResponse;
  }
  if (!errorResponse) {
    errorResponse = {
      description: 'Documented error response; clients branch on the stable code.',
      content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
    };
    operation.responses[status] = errorResponse;
  }
  errorResponse.content ??= {};
  errorResponse.content['application/json'] ??= { schema: { $ref: '#/components/schemas/ErrorEnvelope' } };
  const json = errorResponse.content['application/json'];
  json.examples ??= {};
  json.examples[code] = {
    summary: code,
    value: { code, message: catalogEntry.message, correlation_id: '00000000-0000-4000-8000-000000000000' },
  };
}

const identityConditionalSecurity = {
  registerCitizen: {
    access_token_required: false,
    web: { required: ['Origin allowed by Identity', 'cookie c48_pre', 'header X-CSRF-Token'] },
    native: { required: [], forbidden: ['Cookie', 'Origin'] },
  },
  login: {
    access_token_required: false,
    web: { required: ['Origin allowed by Identity', 'cookie c48_pre', 'header X-CSRF-Token'] },
    native: { required: ['JSON body client_kind=NATIVE'], forbidden: ['Cookie', 'Origin'] },
  },
  identityAuthVerifyEmail: {
    access_token_required: false,
    web: { required: ['Origin allowed by Identity', 'cookie c48_pre', 'header X-CSRF-Token'] },
    native: { required: [], forbidden: ['Cookie', 'Origin'] },
  },
  identityAuthResendEmailOtp: {
    access_token_required: false,
    web: { required: ['Origin allowed by Identity', 'cookie c48_pre', 'header X-CSRF-Token'] },
    native: { required: [], forbidden: ['Cookie', 'Origin'] },
  },
  identityAuthRequestPasswordReset: {
    access_token_required: false,
    web: { required: ['Origin allowed by Identity', 'cookie c48_pre', 'header X-CSRF-Token'] },
    native: { required: [], forbidden: ['Cookie', 'Origin'] },
  },
  identityAuthConfirmPasswordReset: {
    access_token_required: false,
    web: { required: ['Origin allowed by Identity', 'cookie c48_pre', 'header X-CSRF-Token'] },
    native: { required: [], forbidden: ['Cookie', 'Origin'] },
  },
  identityAuthGoogleLogin: {
    access_token_required: false,
    web: { required: ['Origin allowed by Identity', 'cookie c48_pre', 'header X-CSRF-Token'] },
    native: { required: ['JSON body client_kind=NATIVE'], forbidden: ['Cookie', 'Origin'] },
  },
  refreshSession: {
    access_token_required: false,
    web: { required: ['Origin allowed by Identity', 'cookie c48_refresh', 'cookie c48_pre', 'header X-CSRF-Token'] },
    native: { required: ['JSON body refresh_token'], forbidden: ['Cookie', 'Origin'] },
  },
};

function removeErrorExamples(document, operation, codesToRemove) {
  if (!codesToRemove.length) return;
  for (const [status, response] of Object.entries(operation.responses ?? {})) {
    let target = response;
    if (target?.$ref?.startsWith('#/components/responses/')) {
      const name = target.$ref.split('/').at(-1);
      target = structuredClone(document.components?.responses?.[name] ?? {});
      operation.responses[status] = target;
    }
    const examples = target?.content?.['application/json']?.examples;
    if (!examples) continue;
    for (const code of codesToRemove) delete examples[code];
    if (!Object.keys(examples).length) delete target.content['application/json'].examples;
  }
}

function resolveParameter(document, parameter) {
  if (!parameter?.$ref?.startsWith('#/components/parameters/')) return parameter;
  return document.components?.parameters?.[parameter.$ref.split('/').at(-1)];
}

function applyErrorDetails(document, operation, service, method) {
  const codes = new Set(routeErrorCodes[operation.operationId] ?? []);
  const identityTransportRoute = service === 'identity' && Object.hasOwn(identityConditionalSecurity, operation.operationId);
  if (!identityTransportRoute && operation.security.some((requirement) => Object.keys(requirement).length > 0)) {
    codes.add('UNAUTHENTICATED');
    codes.add('SESSION_EXPIRED');
    codes.add('FORBIDDEN');
  }
  if (method === 'get' && (operation.parameters ?? []).some((parameter) => {
    const resolved = resolveParameter(document, parameter);
    return resolved?.in === 'query' && resolved.name === 'cursor';
  })) codes.add('CURSOR_INVALID');
  if (operation.security.some((requirement) => Object.hasOwn(requirement, 'CsrfToken'))) codes.add('CSRF_INVALID');
  for (const code of codes) responseForCode(document, operation, code);
  removeErrorExamples(document, operation, routeErrorCodesToRemove[operation.operationId] ?? []);
  if (identityTransportRoute) removeErrorExamples(document, operation, ['UNAUTHENTICATED']);
  if (service === 'logistics' && operation.operationId === 'logisticsDistributionsReviewLoss') {
    removeErrorExamples(document, operation, ['LOSS_REVIEW_REQUIRED']);
  }
}

export function applyOpenApiDetails(document, service) {
  const details = service === 'identity' ? identityDetails : service === 'response' ? responseDetails : service === 'logistics' ? logisticsDetails : {};
  document.components ??= {};
  document.components.schemas ??= {};
  document.components.securitySchemes ??= {};
  document.components.schemas.ErrorEnvelope ??= {
    type: 'object',
    properties: {
      code: { type: 'string', description: 'Stable machine-readable error code.' },
      message: { type: 'string', description: 'Vietnamese human-readable error message.' },
      field_errors: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } },
      details: { type: 'object', additionalProperties: true },
      correlation_id: { type: 'string', format: 'uuid' },
    },
    required: ['code', 'message', 'correlation_id'],
    additionalProperties: false,
  };
  Object.assign(document.components.securitySchemes, serviceSecuritySchemes[service] ?? {});
  if (service === 'identity') {
    document.components.parameters ??= {};
    document.components.parameters.IdempotencyKey ??= {
      name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', format: 'uuid' },
    };
    for (const name of ['MeGrant', 'Grant', 'CreateGrantRequest']) {
      const role = document.components.schemas[name]?.properties?.role_code;
      if (role) {
        role.enum = identityRoleCodes;
        const properties = document.components.schemas[name].properties;
        properties.warehouse_id = { type: 'string', format: 'uuid', nullable: true };
        if (properties.scope_type?.enum) properties.scope_type.enum = ['SYSTEM','CAMPAIGN','WAREHOUSE'];
      }
    }
    const registerRequest = document.components.schemas.RegisterRequest;
    if (registerRequest) {
      registerRequest.required = [...new Set([...(registerRequest.required ?? []), 'email'])];
      registerRequest.properties = {
        ...registerRequest.properties,
        email: { type: 'string', format: 'email', maxLength: 254 },
      };
    }
    const registerResponse = document.components.schemas.RegisterResponse;
    if (registerResponse) {
      registerResponse.required = [...new Set([...(registerResponse.required ?? []), 'verification', 'email_sent'])];
      registerResponse.properties = {
        ...registerResponse.properties,
        verification: object({ challenge_id: id }, ['challenge_id']),
        email_sent: boolean(),
      };
    }
  }
  if (service === 'response') {
    if(document.components.schemas.MissionStatus?.enum) document.components.schemas.MissionStatus.enum=[...new Set([...document.components.schemas.MissionStatus.enum,'PARTIALLY_COMPLETED'])];
    if(document.components.schemas.MissionView) document.components.schemas.MissionView.properties.is_routed=boolean();
    if (document.components.schemas.MissionView) document.components.schemas.MissionView.properties.category_label = nullableValue(text);
    for (const name of ['RequestQueueItem', 'StaffRequestDetail']) {
      const schema = document.components.schemas[name];
      if (schema?.properties) schema.properties.reported_incident = nullableValue(text);
    }
    const missionDetail = document.components.schemas.MissionDetail?.allOf?.[1] ?? document.components.schemas.MissionDetail;
    if (missionDetail) {
      const missionView = document.components.schemas.MissionView;
      document.components.schemas.MissionDetail = {
        ...object({ ...missionView.properties, ...missionDetail.properties,
          can_record_on_behalf: boolean(),
          request_evidence: { ...object({ items: { type: 'array', items: { $ref: '#/components/schemas/Evidence' } } }, ['items']),
            description: 'READY SOS photos and videos for the active volunteer leader of the assigned team or already-scoped request staff. Omitted for ordinary members; does not grant access to another team request. Signed downloads recheck current leadership and assignment.' },
          team: object({ id, name: text, reporting_mode: { type: 'string', enum: ['APP', 'COORDINATOR'] },
            external_contact_note: { anyOf: [text, { type: 'null' }], description: 'External contact returned only to staff authorized for this mission request.' } }, ['id', 'name', 'reporting_mode']),
        }, [...new Set([...missionView.required, ...missionDetail.required, 'can_record_on_behalf', 'team'])]),
        additionalProperties: false,
      };
    }
    const countFields = {
      children_count: { type: ['integer', 'null'], minimum: 0, maximum: 10000 },
      elderly_count: { type: ['integer', 'null'], minimum: 0, maximum: 10000 },
    };
    const needsFields = {
      needs_rescue: { type: 'boolean', default: true },
      needs_relief_supplies: { type: 'boolean', default: false },
      relief_items_text: { anyOf: [{ type: 'string', maxLength: 500 }, { type: 'null' }] },
    };
    for (const name of ['CreateSelfRequest', 'CreateProxyRequest']) {
      const schema = document.components.schemas[name];
      if (schema) schema.properties = { ...schema.properties, reported_incident: { ...text, maxLength: 60 }, ...countFields, ...needsFields };
    }
    const proxyIntake = document.components.schemas.CreateProxyRequest;
    if (proxyIntake) {
      const optionalDetails = {
        relationship: 'Omit or pass null when unknown. The stored relationship will say it is unknown.',
        information_source: 'Omit or pass null when the information source is unknown.',
        last_known_situation_at: 'Omit or pass null when the time is unknown. Supplied timestamps must be in UTC and cannot be in the future.',
      };
      proxyIntake.required = proxyIntake.required.filter((field) => !Object.hasOwn(optionalDetails, field));
      for (const [field, description] of Object.entries(optionalDetails)) {
        proxyIntake.properties[field] = { ...proxyIntake.properties[field], type: ['string', 'null'], description };
      }
    }
    const reporterSupplement = document.components.schemas.RequestSupplement;
    if (reporterSupplement) {
      reporterSupplement.properties = {
        ...reporterSupplement.properties,
        ...countFields,
        needs_rescue: boolean(),
        needs_relief_supplies: boolean(),
      };
    }
    const splitNeed = { type: 'string', enum: ['RESCUE', 'RELIEF'] };
    const reporterSplitLink = object({ tracking_code: text, status: text, need: splitNeed }, ['tracking_code', 'status', 'need']);
    const staffSplitLink = object({ id, tracking_code: text, status: text, need: splitNeed }, ['id', 'tracking_code', 'status', 'need']);
    const progressBranch = object({ status: text, stage: { type: 'integer', minimum: 0, maximum: 5 }, label: text }, ['status', 'stage', 'label']);
    const reporterTracking = document.components.schemas.ReporterTracking;
    if (reporterTracking) {
      reporterTracking.required = [...new Set([...(reporterTracking.required ?? []), 'can_claim', 'can_report_outcome'])];
      reporterTracking.properties = {
        ...reporterTracking.properties,
        can_claim: { ...boolean(), description: 'Whether the signed-in caller can claim this SOS with the supplied tracking code. No owner identity is returned.' },
        can_report_outcome: boolean(),
        assigned_team: { ...object({ name: text, contact_phone: teamContactPhone, leader_name: nullableValue(text) }, ['name', 'contact_phone']),
          description: 'The first assigned team with an active accepted mission in the current work cycle. Only returned on authorized SOS tracking.' },
        original_description: { anyOf: [text, { type: 'null' }], description: 'Original text preserved before the first description supplement, when available.' },
        current_household_reference_note: { anyOf: [text, { type: 'null' }] },
        current_people_affected: { type: ['integer', 'null'], minimum: 1, maximum: 10000 },
        current_children_count: countFields.children_count,
        current_elderly_count: countFields.elderly_count,
        current_reporter_declared_danger: boolean(),
        current_needs_rescue: boolean(),
        current_needs_relief_supplies: boolean(),
        branch_progress: {
          ...object({ rescue: progressBranch, relief: progressBranch, complete: boolean(), summary: text }, ['rescue', 'relief', 'complete', 'summary']),
          description: 'Intake groups only. Independent milestones from 1 to 5, 0 for stopped or unavailable. No child identifiers.',
        },
        current_location: { $ref: '#/components/schemas/RequestLocation' },
        split_from: { anyOf: [reporterSplitLink, { type: 'null' }], description: 'The SOS this one was split from when a coordinator separated rescue from relief.' },
        split_requests: { ...array(reporterSplitLink), description: 'SOS split from this one; each carries a single need.' },
        mission_evidence: {
          type: 'array', maxItems: 6, items: { $ref: '#/components/schemas/Evidence' },
          description: 'Newest READY evidence for this SOS, including only its own stop on a routed mission. Downloads accept this SOS tracking code.',
        },
      };
    }
    const nullableAdvisory = (schema) => ({ anyOf: [schema, { type: 'null' }] });
    const priorityAdvisory = object({
      outcome: { type: 'string', enum: ['SUGGESTION', 'INSUFFICIENT_DATA'] },
      score: nullableAdvisory({ type: 'integer', minimum: 0, maximum: 100 }),
      level: nullableAdvisory({ type: 'string', enum: ['CRITICAL', 'HIGH', 'ELEVATED', 'STANDARD'] }),
      reason_codes: array(text),
      source: { type: 'string', const: 'BACKEND_RULES' },
      rules_version: text,
    }, ['outcome', 'score', 'level', 'reason_codes', 'source', 'rules_version']);
    const aiPriorityAdvisory = object({
      status: { type: 'string', enum: ['QUEUED', 'PROCESSING', 'COMPLETED', 'SKIPPED', 'FAILED', 'STALE', 'UNKNOWN'] },
      suggested_priority: { anyOf: [{ type: 'string', enum: ['P1', 'P2', 'P3', 'P4'] }, { type: 'null' }] },
      score: { anyOf: [{ type: 'integer', minimum: 0, maximum: 100 }, { type: 'null' }] },
      level: { anyOf: [{ type: 'string', enum: ['CRITICAL', 'HIGH', 'ELEVATED', 'STANDARD'] }, { type: 'null' }] },
      reasons: array(text),
      confidence: { anyOf: [{ type: 'number', minimum: 0, maximum: 1 }, { type: 'null' }] },
      source: { type: 'string', enum: ['GEMINI', 'DEMO_FIXTURE'] },
      human_review_required: { type: 'boolean', const: true },
      review_status: { anyOf: [{ type: 'string', enum: ['ACCEPTED', 'ADJUSTED', 'REJECTED'] }, { type: 'null' }] },
    }, ['status', 'suggested_priority', 'score', 'level', 'reasons', 'confidence', 'source', 'human_review_required', 'review_status']);
    const authorityReferral = document.components.schemas.AuthorityReferralRequest;
    if (authorityReferral) {
      authorityReferral.required = [...new Set([...(authorityReferral.required ?? []), 'expected_version'])];
      authorityReferral.properties.expected_version = { type: 'integer', minimum: 1 };
    }
    const verifyRequest = document.components.schemas.VerifyRequest;
    if (verifyRequest) {
      verifyRequest.properties.description = nullableValue({ type: 'string', maxLength: 2000 });
      verifyRequest.properties.relief_items_text = nullableValue({ type: 'string', maxLength: 500 });
    }
    const queueItem = document.components.schemas.RequestQueueItem;
    if (queueItem) {
      queueItem.required = [...new Set([...(queueItem.required ?? []), 'campaign_id', 'campaign_match_state', 'campaign_candidate_ids', 'priority_advisory', 'ai_priority_advisory', 'handled_by', 'handled_at', 'handled_by_name', 'needs_rescue', 'needs_relief_supplies'])];
      queueItem.properties = {
        ...queueItem.properties,
        relief_items_text: nullableValue(text),
        campaign_id: nullableValue(id),
        campaign_match_state: { type: 'string', enum: ['UNMATCHED', 'AUTO_ATTACHED', 'CONFLICT', 'MANUAL'] },
        campaign_candidate_ids: nullableValue(array(id)),
        priority_advisory: priorityAdvisory,
        ai_priority_advisory: nullableAdvisory(aiPriorityAdvisory),
        handled_by: nullableValue(id),
        handled_at: nullableValue(dateTime),
        handled_by_name: nullableValue(text),
        needs_rescue: boolean(),
        needs_relief_supplies: boolean(),
      };
    }
    const staffDetail = document.components.schemas.StaffRequestDetail;
    if (staffDetail) {
      staffDetail.required = [...new Set([...(staffDetail.required ?? []), 'campaign_id', 'campaign_match_state', 'campaign_candidate_ids', 'priority_advisory', 'ai_priority_advisory', 'handled_by', 'handled_at', 'handled_by_name', 'supply_categories'])];
      staffDetail.properties = {
        ...staffDetail.properties,
        reporter_outcome: object({
          event_type: { type: 'string', enum: ['REPORTER_SENT_BY_MISTAKE', 'REPORTER_SAFE'] }, occurred_at: dateTime,
        }, ['event_type', 'occurred_at']),
        campaign_id: nullableValue(id),
        campaign_match_state: { type: 'string', enum: ['UNMATCHED', 'AUTO_ATTACHED', 'CONFLICT', 'MANUAL'] },
        campaign_candidate_ids: nullableValue(array(id)),
        handled_by: nullableValue(id),
        handled_at: nullableValue(dateTime),
        handled_by_name: nullableValue(text),
        report_mode: text,
        category: text,
        description: { anyOf: [text, { type: 'null' }] },
        received_at: dateTime,
        declared_danger: boolean(),
        needs_rescue: boolean(),
        needs_relief_supplies: boolean(),
        relief_items_text: nullableValue(text),
        relief_items: array(object({
          name: text, category: text, shortage: text, evidence: text,
          quantity: text, unit: text, supply_access: text, access_evidence: text,
        }, ['name', 'category', 'shortage', 'evidence', 'quantity', 'unit', 'supply_access', 'access_evidence'])),
        relief_priority_reasons: array(text),
        supply_categories: { type: 'array', items: { type: 'string', enum: ['WATER', 'FOOD'] } },
        description_supply_terms: { ...array(text), description: 'Supplies that a rescue-only SOS asks for in its description, while the need can still be corrected. A reminder only.' },
        split_from: { anyOf: [staffSplitLink, { type: 'null' }], description: 'The SOS this one was split from at verification.' },
        split_requests: { ...array(staffSplitLink), description: 'SOS split from this one at verification: a verified SOS serves either rescue or relief.' },
        priority_advisory: priorityAdvisory,
        ai_priority_advisory: nullableAdvisory(aiPriorityAdvisory),
        mission_history: object({
          items: array(object({
            id, status: text, mission_kind: { type: 'string', enum: ['RESCUE', 'DELIVERY', 'COMBINED'] },
            created_at: dateTime, team_id: id, team_name: text, leader_name: nullableValue(text), team_contact_phone: teamContactPhone,
            suggested_team_id: { anyOf: [id, { type: 'null' }] },
            override_reason: { anyOf: [text, { type: 'null' }] },
            last_status: { anyOf: [text, { type: 'null' }] },
            last_occurred_at: { anyOf: [dateTime, { type: 'null' }] },
            last_reason: { anyOf: [text, { type: 'null' }] },
            recorded_basis: { anyOf: [text, { type: 'null' }] },
            reported_by: { anyOf: [text, { type: 'null' }] },
          })), more: boolean(), has_completed_mission_in_current_cycle: boolean(),
        }, ['items', 'more', 'has_completed_mission_in_current_cycle']),
        ai_advisory: { anyOf: [
          { type: 'null' },
          object({
            id, model: text, status: { type: 'string', enum: ['QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'SKIPPED', 'STALE'] },
            risk_score: { anyOf: [integer(), { type: 'null' }] }, reason_codes: array(text),
            extracted_json: { anyOf: [{ type: 'object', additionalProperties: true }, { type: 'null' }] },
            review_status: { anyOf: [{ type: 'string', enum: ['ACCEPTED', 'ADJUSTED', 'REJECTED'] }, { type: 'null' }] },
            review_note: { anyOf: [text, { type: 'null' }] }, error_code: { anyOf: [text, { type: 'null' }] },
            human_review_required: { type: 'boolean', const: true },
          }, ['id', 'model', 'status', 'reason_codes', 'human_review_required']),
        ] },
      };
      staffDetail.properties.subject = {
        ...staffDetail.properties.subject,
        properties: {
          ...staffDetail.properties.subject?.properties,
          people_affected: { anyOf: [integer(), { type: 'null' }] },
          ...countFields,
          reporter_relationship: { anyOf: [text, { type: 'null' }] },
          beneficiary_contact_phone: { anyOf: [text, { type: 'null' }] },
          alternate_contact: object({ name: { anyOf: [text, { type: 'null' }] }, phone: { anyOf: [text, { type: 'null' }] } }),
          information_source: { anyOf: [text, { type: 'null' }] },
          last_known_situation_at: { anyOf: [dateTime, { type: 'null' }] },
          contactability: { anyOf: [text, { type: 'null' }] },
          household_reference_note: { anyOf: [text, { type: 'null' }] },
        },
        additionalProperties: true,
      };
    }
    const recentHistory = array(object({
      id, status: text, mission_kind: { type: 'string', enum: ['RESCUE', 'DELIVERY', 'COMBINED'] }, created_at: dateTime,
      last_status: { anyOf: [text, { type: 'null' }] }, last_occurred_at: { anyOf: [dateTime, { type: 'null' }] },
      recorded_basis: { anyOf: [text, { type: 'null' }] }, reported_by: { anyOf: [text, { type: 'null' }] },
    }));
    for (const name of ['TeamCandidate', 'UnknownPositionTeamCandidate']) {
      const schema = document.components.schemas[name];
      if (schema) {
        schema.required = [...new Set([...(schema.required ?? []), 'recent_missions_7d', 'recent_history', 'declined_for_request', 'worked_hours_24h', 'needs_rest'])];
        schema.properties = {
          ...schema.properties,
          recent_missions_7d: { type: 'integer', minimum: 0 },
          recent_history: recentHistory,
          worked_hours_24h: { type: 'number', minimum: 0, description: 'Hours from acceptance to terminal event or query time within the last 24 hours, rounded to one decimal.' },
          needs_rest: { type: 'boolean', description: 'Worked hours meet or exceed shift_cap_hours.' },
          declined_for_request: { type: 'boolean', description: 'The team declined a mission for at least one selected SOS in its current work cycle. It remains manually assignable if eligible.' },
        };
      }
    }
    const candidateTeam = document.components.schemas.CandidateTeam;
    if (candidateTeam?.properties) candidateTeam.properties.contact_phone = teamContactPhone;
    const candidate = document.components.schemas.TeamCandidate;
    if (candidate?.properties) {
      candidate.properties.leader_name = { anyOf: [text, { type: 'null' }], description: 'Display name of the assigned roster leader, visible only with MISSION_ASSIGN for this SOS.' };
      candidate.properties.leader_phone = { ...teamContactPhone, description: 'Configured dispatch number for this leader, visible only with MISSION_ASSIGN for this SOS.' };
    }
    const parameters = document.components.schemas.TeamCandidateParameters;
    if (parameters?.properties) {
      parameters.required = [...new Set([...(parameters.required ?? []), 'shift_cap_hours'])];
      parameters.properties.shift_cap_hours = { const: 16 };
      parameters.properties.reference_request_id = id;
      if (parameters.properties.radius_m) parameters.properties.radius_m.maximum = 10_000;
    }
  }
  if (service === 'logistics') {
    document.components.parameters ??= {};
    document.components.parameters.IdempotencyKey ??= {
      name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', format: 'uuid' },
    };
    document.components.headers ??= {};
    document.components.headers.IdempotentReplay ??= {
      description: 'Present as true when this response replays the original command result.',
      schema: { type: 'string', enum: ['true'] },
    };
    document.components.headers.CacheControlNoStore ??= {
      description: 'Prevents storage of the Logistics API result.',
      schema: { type: 'string', enum: ['no-store'] },
    };
  }
  for (const [routePath, pathItem] of Object.entries(document.paths ?? {})) {
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!operation || typeof operation !== 'object' || !operation.operationId) continue;
      if (requiresExactSecurity(service, routePath, operation.operationId) || !Array.isArray(operation.security)) {
        operation.security = routeSecurity(service, routePath, method, operation.operationId);
      }
      if (service === 'identity' && identityConditionalSecurity[operation.operationId]) {
        operation['x-c48-conditional-security'] = identityConditionalSecurity[operation.operationId];
      }
      const detail = details[operation.operationId] ?? {};
      if (service==='response' && operation.operationId==='uploadMissionEvidence') (detail.query ??= []).push({name:'stop_id',in:'query',schema:id});
      const paginationQueries = [
        ...(identityPaginationQueries[operation.operationId] ?? []),
        ...(responsePaginationQueries[operation.operationId] ?? []),
      ];
      const managedQueryNames = new Set([
        ...(detail.query ?? []).map((parameter) => parameter.name),
        ...(detail.removeQuery ?? []),
        ...paginationQueries,
        ...(logisticsQueries[operation.operationId] ?? []),
      ]);
      const configuredQueries = [
        ...(detail.query ?? []).map((parameter) => ({
          ...parameter,
          required: parameter.required ?? false,
          schema: parameter.schema ?? { type: 'string' },
        })),
        ...paginationQueries.map((name) => ({
          name,
          in: 'query',
          required: false,
          schema: name === 'limit' ? { type: 'integer', minimum: 1, maximum: 100, default: 50 } : text,
        })),
        ...(service === 'logistics' ? (logisticsQueries[operation.operationId] ?? []).map((name) => {
          const required = logisticsRequiredQueries[operation.operationId] ?? [];
          return {
            name,
            in: 'query',
            required: required.includes(name),
            schema: logisticsQuerySchemas[operation.operationId]?.[name] ?? (name === 'limit' ? { type: 'integer', minimum: 1, maximum: 100, default: 50 } :
              name === 'work_cycle' ? { type: 'integer', minimum: 1 } :
              ['from', 'to'].includes(name) ? dateTime :
                ['drive_id', 'campaign_id', 'warehouse_id', 'item_id', 'request_id', 'dispute_id'].includes(name) ? id : text),
          };
        }) : []),
      ];
      const configuredParameters = detail.parameters ?? [];
      const originalParameters = operation.parameters ?? [];
      const configuredParameterKeys = new Set(configuredParameters.flatMap((parameter) => {
        const resolved = resolveParameter(document, parameter);
        return resolved?.in && resolved?.name ? [`${resolved.in}:${resolved.name}`] : [];
      }));
      const existingManagedRefs = new Set(originalParameters.flatMap((parameter) => {
        const resolved = resolveParameter(document, parameter);
        return parameter?.$ref && resolved?.in === 'query' && managedQueryNames.has(resolved.name) ? [resolved.name] : [];
      }));
      const parameters = originalParameters.filter((parameter) => {
        const resolved = resolveParameter(document, parameter);
        const key = resolved?.in && resolved?.name ? `${resolved.in}:${resolved.name}` : null;
        if (key && configuredParameterKeys.has(key)) return false;
        if (resolved?.in !== 'query' || !managedQueryNames.has(resolved.name)) return true;
        return Boolean(parameter?.$ref);
      });
      const seenParameters = new Set();
      operation.parameters = [...parameters, ...configuredParameters, ...configuredQueries.filter((parameter) => !existingManagedRefs.has(parameter.name))].filter((parameter) => {
        const resolved = resolveParameter(document, parameter);
        const key = resolved?.in && resolved?.name ? `${resolved.in}:${resolved.name}` : `$ref:${parameter?.$ref}`;
        if (seenParameters.has(key)) return false;
        seenParameters.add(key);
        return true;
      });
      if (!operation.parameters.length) delete operation.parameters;
      if (service === 'logistics') {
        for (const parameter of operation.parameters ?? []) {
          const resolved = resolveParameter(document, parameter);
          if (resolved?.in === 'query' && resolved.name === 'limit') {
            resolved.schema = { ...resolved.schema, minimum: 1, maximum: 100, default: 50 };
          }
        }
      }
      applyErrorDetails(document, operation, service, method);
      if (service === 'response' && routePath === '/requests/track/updates') {
        operation.summary = 'Stream SOS tracking invalidations';
        operation.description = 'X-Tracking-Code selects one SOS. Without it, a live session selects the owner list. Read the authorized snapshot after ready or changed.';
        operation.responses['200'] = {
          description: 'SSE data frames containing ready or changed. No record content.',
          content: { 'text/event-stream': { schema: { type: 'string' } } },
        };
        continue;
      }
      if (!operation['x-c48-contract-source']) continue;
      if (detail.summary) operation.summary = detail.summary;
      if (detail.description) operation.description = detail.description;
      delete operation['x-c48-contract-gap'];
      if (detail.request) operation.requestBody = detail.request;
      if (logisticsQueryConstraints[operation.operationId]) operation['x-c48-query-constraints'] = logisticsQueryConstraints[operation.operationId];
      const responseSchema = detail.response?.content?.['application/json']?.schema ?? sharedLogisticsResponses[operation.operationId];
      const success = Object.keys(operation.responses ?? {}).find((status) => status.startsWith('2'));
      if (responseSchema && success) {
        const description = detail.response?.description ?? 'Documented response projection; see the source API specification for visibility and pagination rules.';
        const documentedResponse = detail.response ?? response(responseSchema, description);
        operation.responses[success] = {
          ...documentedResponse,
          description: documentedResponse.description ?? description,
          content: {
            ...(documentedResponse.content ?? {}),
            'application/json': {
              ...(documentedResponse.content?.['application/json'] ?? {}),
              schema: responseSchema,
            },
          },
        };
      }
      const gaps = detail.gap ? [detail.gap] : [];
      if (!detail.request && !detail.noBody && method !== 'get' && !['post'].includes(method)) gaps.push('The API specification does not define this operation’s JSON request body.');
      if (method === 'post' && !detail.request && !detail.noBody && !['identityInternalTeamLeaderEligibility'].includes(operation.operationId)) {
        gaps.push('The API specification does not define this operation’s JSON request body.');
      }
      if (!responseSchema && success !== '204') gaps.push('The API specification does not define this operation’s success response body.');
      if (gaps.length) operation['x-c48-contract-gap'] = gaps.join(' ');
    }
  }
  return document;
}
