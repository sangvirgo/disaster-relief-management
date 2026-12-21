import { splitAtIntake } from './request-branch';
import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { canonicalRequestHash, IdempotencyService } from '@c48/technical/idempotency/idempotency';
import { AppError } from '@c48/technical/errors/errors';
import { enqueueAiAdvisory } from '../ai/ai-advisory-input';
import { hashPurposeBoundSecret, PepperSet } from '@c48/technical/security/secret-hash';
import { CreateProxyRequestDto, CreateSelfRequestDto } from './request-intake.dto';
import { loadReporterTokenConfig, ReporterTokenConfig } from './reporter-token';
import { CAMPAIGN_CONFLICT_NOTIFIER, CampaignConflictNotifier } from './campaign-conflict-notifier.token';
import { applyAutomaticCampaignMatch } from '../operations/request-campaign-attribution';
import { clientRateKey } from '@c48/technical/http/client-rate-key';
import { repeatedDigitPhoneMessage, repeatedDigitPhonePattern } from '@c48/technical/http/contact-phone';

export const REQUEST_INTAKE_CONFIG = Symbol('REQUEST_INTAKE_CONFIG');
const trackingAlphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const trackingSecretPattern = /^[A-Za-z0-9_-]{43}$/;
const utcTimestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

export interface RequestIntakeConfig {
  auth: ReporterTokenConfig;
  peppers: PepperSet;
  /** SOS per minute from one client (IPv4 address or IPv6 /64) before the next one is held for review. */
  softLimitPerMinute: number;
  /** SOS per minute from one reporter phone before the next one is held for review. */
  softLimitPerPhonePerMinute: number;
  proxyOpenCap: number;
  proxyDailySoftLimit: number;
}

export interface CreatedRequest {
  repeat_sos_warning?: boolean;
  id: string;
  tracking_code: string;
  status: 'SUBMITTED';
  received_at: string;
  review_lane: 'NORMAL' | 'RATE_LIMITED_REVIEW' | 'PROXY_QUOTA_REVIEW';
}

interface ProxyFacts {
  relationship: string;
  beneficiaryContactPhone: string | null;
  alternateContactName: string | null;
  alternateContactPhone: string | null;
  informationSource: string | null;
  lastKnownSituationAt: string | null;
  contactability: 'REACHABLE' | 'UNREACHABLE' | 'UNKNOWN';
}

const proxyActivityWindowHours = 24;
const proxyDistinctLocationThreshold = 3;

function validUtcTimestamp(value: string): boolean {
  if (!utcTimestampPattern.test(value)) return false;
  const timestamp = new Date(value);
  return Number.isFinite(timestamp.getTime()) && timestamp.toISOString().startsWith(value.slice(0, 19));
}

function positiveInteger(env: Record<string, string | undefined>, name: string, fallback: number): number {
  const value = Number(env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1 || value > 1_000_000) throw new Error(`Invalid Response configuration: ${name}`);
  return value;
}

export function loadRequestIntakeConfig(env: Record<string, string | undefined> = process.env): RequestIntakeConfig {
  const pepper = env.SECRET_HASH_PEPPER_SOS ?? '';
  if (pepper.length < 32) throw new Error('Invalid Response configuration: SECRET_HASH_PEPPER_SOS');
  return {
    auth: requireReporterConfig(env),
    peppers: { v1: pepper },
    softLimitPerMinute: positiveInteger(env, 'SOS_SOFT_LIMIT_PER_IP', 30),
    softLimitPerPhonePerMinute: positiveInteger(env, 'SOS_SOFT_LIMIT_PER_PHONE', 5),
    proxyOpenCap: positiveInteger(env, 'PROXY_OPEN_CAP', 3),
    proxyDailySoftLimit: positiveInteger(env, 'PROXY_DAILY_SOFT_LIMIT', 10),
  };
}

function requireReporterConfig(env: Record<string, string | undefined>): ReporterTokenConfig {
  return loadReporterTokenConfig(env);
}

export function generateTrackingCode(): string {
  let value = BigInt(`0x${randomBytes(7).toString('hex')}`) & ((1n << 50n) - 1n);
  const code = Array.from({ length: 10 }, () => '0');
  for (let index = code.length - 1; index >= 0; index--) {
    code[index] = trackingAlphabet[Number(value & 31n)]!;
    value >>= 5n;
  }
  return code.join('');
}

function invalidField(field: string, code: string): AppError {
  return new AppError('VALIDATION_FAILED', { status: 400, fieldErrors: { [field]: [code] } });
}

export function validatePoint(coordinates: readonly number[]): void {
  if (coordinates.length !== 2 || !Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1]) ||
      coordinates[0]! < -180 || coordinates[0]! > 180 || coordinates[1]! < -90 || coordinates[1]! > 90) {
    throw invalidField('location.coordinates', 'COORDINATES_OUT_OF_RANGE');
  }
}

export function normalizeReporterPhone(value: string, field = 'reporter_contact_phone'): string {
  const normalized = value.trim().replace(/[ ()-]/g, '');
  if (!/^\+?[0-9]{8,15}$/.test(normalized)) throw invalidField(field, 'PHONE_INVALID');
  if (repeatedDigitPhonePattern.test(normalized)) throw invalidField(field, repeatedDigitPhoneMessage);
  return normalized;
}

function validateSelfRequest(dto: CreateSelfRequestDto): void {
  validatePoint(dto.location.coordinates);
  const people = dto.people_affected;
  if (people !== undefined && people !== null && (!Number.isInteger(people) || people < 1 || people > 10_000)) {
    throw invalidField('people_affected', 'PEOPLE_AFFECTED_OUT_OF_RANGE');
  }
  const children = dto.children_count ?? 0;
  const elderly = dto.elderly_count ?? 0;
  if (!Number.isInteger(children) || children < 0 || children > 10_000) {
    throw invalidField('children_count', 'VALIDATION_FAILED');
  }
  if (!Number.isInteger(elderly) || elderly < 0 || elderly > 10_000) throw invalidField('elderly_count', 'VALIDATION_FAILED');
  if (people != null && children + elderly > people) {
    throw invalidField('children_count', 'VULNERABLE_COUNT_EXCEEDS_TOTAL');
  }
  if ((dto.needs_rescue ?? true) === false && (dto.needs_relief_supplies ?? false) === false) {
    throw invalidField('needs_rescue', 'AT_LEAST_ONE_NEED_REQUIRED');
  }
  if (dto.location.source === 'GPS' && (dto.location.accuracy_m === undefined || dto.location.accuracy_m === null || dto.location.captured_at === undefined || dto.location.captured_at === null)) {
    throw invalidField('location', 'ACCURACY_REQUIRED');
  }
  if (dto.location.accuracy_m !== undefined && dto.location.accuracy_m !== null &&
      (!Number.isFinite(dto.location.accuracy_m) || dto.location.accuracy_m < 0 || dto.location.accuracy_m > 9_999_999.9)) {
    throw invalidField('location.accuracy_m', 'VALIDATION_FAILED');
  }
  if (dto.location.source === 'MANUAL_PIN' && Object.hasOwn(dto.location, 'accuracy_m')) {
    throw invalidField('location.accuracy_m', 'VALIDATION_FAILED');
  }
  if (dto.reporter_name != null && (dto.reporter_name.trim() === '' || dto.reporter_name !== dto.reporter_name.normalize('NFC'))) {
    throw invalidField('reporter_name', 'VALIDATION_FAILED');
  }
}

export function validateProxyRequest(dto: CreateProxyRequestDto): void {
  validateSelfRequest(dto);
  for (const [field, value] of [
    ['relationship', dto.relationship],
    ['information_source', dto.information_source],
    ['alternate_contact.name', dto.alternate_contact?.name],
  ] as const) {
    if (value != null && (value.trim() === '' || value !== value.normalize('NFC'))) throw invalidField(field, 'VALIDATION_FAILED');
  }
  if (dto.last_known_situation_at != null &&
      (!validUtcTimestamp(dto.last_known_situation_at) || new Date(dto.last_known_situation_at).getTime() > Date.now())) {
    throw invalidField('last_known_situation_at', 'VALIDATION_FAILED');
  }
  if (!['REACHABLE', 'UNREACHABLE', 'UNKNOWN'].includes(dto.contactability)) throw invalidField('contactability', 'VALIDATION_FAILED');
}

function trackingSecretHash(secret: string | undefined, config: RequestIntakeConfig): string | null {
  if (secret === undefined) return null;
  if (!trackingSecretPattern.test(secret) || Buffer.from(secret, 'base64url').length !== 32 || Buffer.from(secret, 'base64url').toString('base64url') !== secret) {
    throw new AppError('TRACKING_SECRET_INVALID', { status: 400 });
  }
  return hashPurposeBoundSecret(secret, 'sos-tracking', config.peppers, 'v1');
}

function createdResponse(row: { id: string; tracking_code: string; received_at: Date | string; review_lane: string }): CreatedRequest {
  if (!['NORMAL', 'RATE_LIMITED_REVIEW', 'PROXY_QUOTA_REVIEW'].includes(row.review_lane)) throw new AppError('INTERNAL_ERROR', { status: 500 });
  return { id: row.id, tracking_code: row.tracking_code, status: 'SUBMITTED', received_at: new Date(row.received_at).toISOString(), review_lane: row.review_lane as CreatedRequest['review_lane'] };
}

@Injectable()
export class RequestIntakeService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly idempotency: IdempotencyService,
    @Inject(REQUEST_INTAKE_CONFIG) private readonly config: RequestIntakeConfig,
    @Optional() @Inject(CAMPAIGN_CONFLICT_NOTIFIER) private readonly conflictNotifier?: CampaignConflictNotifier,
  ) {}

  async createSelf(
    dto: CreateSelfRequestDto,
    idempotencyKey: string,
    reporterUserId: string | null,
    trackingSecret: string | undefined,
    remoteIp: string,
  ): Promise<{ status: number; value: CreatedRequest; replay: boolean }> {
    validateSelfRequest(dto);
    const secretHash = trackingSecretHash(trackingSecret, this.config);
    if (!reporterUserId && !secretHash) throw new AppError('TRACKING_SECRET_INVALID', { status: 400 });
    return this.create(dto, idempotencyKey, reporterUserId, secretHash, remoteIp);
  }

  async createProxy(
    dto: CreateProxyRequestDto,
    idempotencyKey: string,
    reporterUserId: string,
    remoteIp: string,
  ): Promise<{ status: number; value: CreatedRequest; replay: boolean }> {
    validateProxyRequest(dto);
    const proxy: ProxyFacts = {
      relationship: dto.relationship ?? 'Chưa rõ',
      beneficiaryContactPhone: dto.beneficiary_contact_phone == null ? null : normalizeReporterPhone(dto.beneficiary_contact_phone, 'beneficiary_contact_phone'),
      alternateContactName: dto.alternate_contact?.name ?? null,
      alternateContactPhone: dto.alternate_contact?.phone == null ? null : normalizeReporterPhone(dto.alternate_contact.phone, 'alternate_contact.phone'),
      informationSource: dto.information_source ?? null,
      lastKnownSituationAt: dto.last_known_situation_at == null ? null : new Date(dto.last_known_situation_at).toISOString(),
      contactability: dto.contactability,
    };
    return this.create(dto, idempotencyKey, reporterUserId, null, remoteIp, proxy);
  }

  private async create(
    dto: CreateSelfRequestDto,
    idempotencyKey: string,
    reporterUserId: string | null,
    secretHash: string | null,
    remoteIp: string,
    proxy: ProxyFacts | null = null,
  ): Promise<{ status: number; value: CreatedRequest; replay: boolean }> {
    const phone = dto.reporter_contact_phone == null ? null : normalizeReporterPhone(dto.reporter_contact_phone);
    const reportedIncident = dto.reported_incident?.trim();
    if (reportedIncident && dto.incident_category_code !== 'OTHER') {
      throw new AppError('VALIDATION_FAILED', { status: 400, userMessage: 'Chỉ nhập tên sự cố khi chọn nhập loại sự cố mới.' });
    }
    const categories = await this.dataSource.query('SELECT 1 FROM incident_category WHERE code = $1', [dto.incident_category_code]) as unknown[];
    if (categories.length === 0) throw invalidField('incident_category_code', 'CATEGORY_UNKNOWN');

    const location = dto.location;
    const needsRescue = dto.needs_rescue !== false;
    const needsReliefSupplies = dto.needs_relief_supplies === true;
    const childrenCount = dto.children_count ?? null;
    const elderlyCount = dto.elderly_count ?? null;
    if (!needsRescue && !needsReliefSupplies) throw invalidField('needs_rescue', 'AT_LEAST_ONE_NEED_REQUIRED');
    if (dto.people_affected != null && (childrenCount ?? 0) + (elderlyCount ?? 0) > dto.people_affected) {
      throw invalidField('children_count', 'VULNERABLE_COUNT_EXCEEDS_TOTAL');
    }
    const canonicalPayload = {
      report_mode: proxy ? 'PROXY' : 'SELF',
      reporter_user_id: reporterUserId,
      incident_category_code: dto.incident_category_code,
      ...(reportedIncident ? { reported_incident: reportedIncident } : {}),
      description: dto.description ?? null,
      people_affected: dto.people_affected ?? null,
      reporter_name: dto.reporter_name ?? null,
      reporter_contact_phone: phone,
      reporter_declared_danger: dto.reporter_declared_danger ?? false,
      needs_rescue: needsRescue,
      needs_relief_supplies: needsReliefSupplies,
      relief_items_text: needsReliefSupplies ? (dto.relief_items_text?.trim() || null) : null,
      children_count: childrenCount,
      elderly_count: elderlyCount,
      location: {
        type: 'Point', coordinates: location.coordinates, source: location.source,
        accuracy_m: location.accuracy_m ?? null, captured_at: location.captured_at ?? null,
      },
      ...(proxy ? { proxy } : {}),
    };
    const requestHash = canonicalRequestHash(canonicalPayload, secretHash ?? undefined);
    const sourceIpHash = hashPurposeBoundSecret(clientRateKey(remoteIp), 'sos-source-ip', this.config.peppers, 'v1');
    const scopeKey = proxy ? `response.requests.proxy:${reporterUserId}` : 'response.requests.self';
    const command = proxy ? 'response.requests.create-proxy' : 'response.requests.create-self';

    return this.idempotency.execute(this.dataSource, {
      scopeKey,
      command,
      key: idempotencyKey,
      requestHash,
      databaseErrorMappings: { unique: { request_secret_uq: 'TRACKING_SECRET_IN_USE' } },
      execute: async (manager) => {
        // Keep old accepted guest commands replayable after introducing this requirement.
        if (!proxy && !reporterUserId && !dto.reporter_contact_phone?.trim()) {
          throw invalidField('reporter_contact_phone', 'PHONE_REQUIRED_FOR_GUEST');
        }
        if (!reporterUserId && phone) await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`sos-phone:${phone}`]);
        const throttleRows = await manager.query(
          `WITH intake_time AS MATERIALIZED (SELECT clock_timestamp() AS at)
           SELECT intake_time.at AS received_at,
                  (SELECT count(*) FROM assistance_request p WHERE p.split_from_request_id IS NULL AND $1::text IS NOT NULL AND p.reporter_contact_phone = $1 AND p.received_at >= intake_time.at - interval '1 minute') AS phone_count,
                  (SELECT count(*) FROM assistance_request i WHERE i.split_from_request_id IS NULL AND i.source_ip_hash = $2 AND i.received_at >= intake_time.at - interval '1 minute') AS ip_count
             FROM intake_time`,
          [phone, sourceIpHash],
        ) as Array<{ received_at: Date; phone_count: string; ip_count: string }>;
        const throttle = throttleRows[0];
        if (!throttle) throw new AppError('INTERNAL_ERROR', { status: 500 });
        if (!reporterUserId && Number(throttle.phone_count) >= 8) throw new AppError('SOS_RATE_CEILING', { status: 429,
          retryAfterSeconds: 60, userMessage: 'Số điện thoại này đã gửi nhiều SOS liên tiếp. Vui lòng theo dõi yêu cầu đã gửi hoặc thử lại sau một phút.' });
        const repeats = phone ? await manager.query(`SELECT 1 FROM assistance_request r JOIN request_subject s ON s.request_id=r.id
          WHERE r.split_from_request_id IS NULL AND r.reporter_contact_phone=$1 AND r.received_at>=clock_timestamp()-interval '3 minutes'
            AND ST_DWithin(s.location,ST_SetSRID(ST_MakePoint($2,$3),4326)::geography,100) LIMIT 1`,
        [phone, location.coordinates[0], location.coordinates[1]]) as unknown[] : [];
        let proxyQuotaReached = false;
        if (proxy) {
          const proxyCounts = await manager.query(
            `SELECT count(*) FILTER (WHERE status IN ('SUBMITTED','VERIFYING'))::int AS open_count,
                    count(*) FILTER (WHERE received_at >= $2::timestamptz - interval '24 hours')::int AS daily_count
               FROM assistance_request WHERE split_from_request_id IS NULL AND report_mode='PROXY' AND reporter_user_id=$1`,
            [reporterUserId, throttle.received_at],
          ) as Array<{ open_count: number; daily_count: number }>;
          const counts = proxyCounts[0];
          if (!counts) throw new AppError('INTERNAL_ERROR', { status: 500 });
          proxyQuotaReached = counts.open_count >= this.config.proxyOpenCap || counts.daily_count >= this.config.proxyDailySoftLimit;
        }
        // A system-wide surge is expected during a disaster and is not a spam signal, so only the same client or the
        // same phone repeating itself holds an SOS for review. Surges are watched by the SosIntakeSurge alert instead.
        const rateLimited = Number(throttle.ip_count) >= this.config.softLimitPerMinute ||
          Number(throttle.phone_count) >= this.config.softLimitPerPhonePerMinute;
        const reviewLane = proxy && proxyQuotaReached ? 'PROXY_QUOTA_REVIEW' : rateLimited ? 'RATE_LIMITED_REVIEW' : 'NORMAL';
        let request: { id: string; tracking_code: string; status: string; received_at: Date | string; review_lane: string; version: number } | undefined;
        for (let attempt = 0; attempt < 5 && !request; attempt++) {
          const rows = await manager.query(
            `INSERT INTO assistance_request
              (tracking_code, tracking_secret_hash, incident_category_code, report_mode, reporter_user_id,
               reporter_name, reporter_contact_phone, source_ip_hash, description,
               review_lane, reporter_declared_danger, needs_rescue, needs_relief_supplies, received_at, relief_items_text, reported_incident)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
             ON CONFLICT (tracking_code) DO NOTHING
             RETURNING id, tracking_code, status, received_at, review_lane, version`,
            [generateTrackingCode(), secretHash, dto.incident_category_code, proxy ? 'PROXY' : 'SELF', reporterUserId,
              dto.reporter_name ?? null, phone, sourceIpHash, dto.description ?? null,
              reviewLane, dto.reporter_declared_danger ?? false, needsRescue, needsReliefSupplies, throttle.received_at,
              needsReliefSupplies ? (dto.relief_items_text?.trim() || null) : null, reportedIncident ?? null],
          ) as Array<{ id: string; tracking_code: string; status: string; received_at: Date | string; review_lane: string; version: number }>;
          request = rows[0];
        }
        if (!request) throw new AppError('INTERNAL_ERROR', { status: 500 });
        const [longitude, latitude] = location.coordinates;
        await manager.query(
          `INSERT INTO request_subject
            (request_id, people_affected, children_count, elderly_count, location, location_source, location_accuracy_m, location_captured_at,
             reporter_relationship, beneficiary_contact_phone, alternate_contact_name, alternate_contact_phone,
             information_source, last_known_situation_at, contactability)
           VALUES ($1,$2,$3,$4,ST_SetSRID(ST_MakePoint($5,$6),4326)::geography,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
          [request.id, dto.people_affected ?? null, childrenCount, elderlyCount, longitude, latitude, location.source,
            location.source === 'GPS' ? location.accuracy_m : null, location.captured_at ?? null,
            proxy?.relationship ?? null, proxy?.beneficiaryContactPhone ?? null, proxy?.alternateContactName ?? null,
            proxy?.alternateContactPhone ?? null, proxy?.informationSource ?? null, proxy?.lastKnownSituationAt ?? null,
            proxy?.contactability ?? null],
        );
        await manager.query(
          `INSERT INTO request_event (request_id, actor_user_id, event_type, visibility, from_status, to_status, payload)
           VALUES ($1,$2,'REQUEST_SUBMITTED','REPORTER',NULL,'SUBMITTED',$3::jsonb)`,
          [request.id, reporterUserId, JSON.stringify({ public_text_code: 'RECEIVED', review_lane: request.review_lane, repeat_sos_warning: repeats.length > 0 })],
        );
        await applyAutomaticCampaignMatch(manager, {
          requestId: request.id, trackingCode: request.tracking_code, status: request.status, version: request.version,
        }, this.conflictNotifier);
        if (needsRescue && needsReliefSupplies) await splitAtIntake(manager, request.id, generateTrackingCode);
        await enqueueAiAdvisory(manager, request.id);
        if (proxy) await this.recordProxyActivityFlag(manager, request.id, reporterUserId!, phone, throttle.received_at);
        const value = createdResponse(request);
        value.repeat_sos_warning = repeats.length > 0;
        return { status: 201, value, resource: { type: 'assistance_request', id: request.id } };
      },
      replay: async (manager: EntityManager, resource) => {
        if (!resource || resource.type !== 'assistance_request') throw new AppError('INTERNAL_ERROR', { status: 500 });
        const rows = await manager.query(
          `SELECT r.id, r.tracking_code, r.received_at, COALESCE(e.payload->>'review_lane', r.review_lane) AS review_lane,
                  (e.payload->>'repeat_sos_warning')::boolean AS repeat_sos_warning
             FROM assistance_request r JOIN request_event e ON e.request_id = r.id
            WHERE r.id = $1 AND e.event_type = 'REQUEST_SUBMITTED'`,
          [resource.id],
        ) as Array<{ id: string; tracking_code: string; received_at: Date | string; review_lane: string }>;
        if (!rows[0]) throw new AppError('INTERNAL_ERROR', { status: 500 });
        return { ...createdResponse(rows[0]), repeat_sos_warning: (rows[0] as typeof rows[0] & { repeat_sos_warning?: boolean }).repeat_sos_warning === true };
      },
    });
  }

  private async recordProxyActivityFlag(
    manager: EntityManager,
    requestId: string,
    reporterUserId: string,
    reporterPhone: string | null,
    receivedAt: Date,
  ): Promise<void> {
    const rows = await manager.query(
      `WITH reports AS MATERIALIZED (
         SELECT r.id, r.status, r.report_mode, r.received_at,
                round(ST_X(s.location::geometry)::numeric,3) AS longitude_cell,
                round(ST_Y(s.location::geometry)::numeric,3) AS latitude_cell
           FROM assistance_request r JOIN request_subject s ON s.request_id = r.id
          WHERE r.reporter_user_id = $1 OR ($2::text IS NOT NULL AND r.reporter_contact_phone = $2)
       ), proxy_reports AS MATERIALIZED (
         SELECT * FROM reports WHERE report_mode = 'PROXY'
       ), recent_cells AS (
         SELECT longitude_cell, latitude_cell FROM proxy_reports
          WHERE received_at >= $3::timestamptz - interval '24 hours'
          GROUP BY longitude_cell, latitude_cell
       )
       SELECT (SELECT count(*)::int FROM recent_cells) AS distinct_locations,
              (SELECT count(*)::int FROM reports WHERE status='REJECTED') AS rejected_count,
              (SELECT COALESCE(jsonb_agg(id), '[]'::jsonb) FROM (
                 SELECT id FROM proxy_reports WHERE received_at >= $3::timestamptz - interval '24 hours'
                  ORDER BY received_at DESC, id DESC LIMIT 10
               ) recent) AS recent_request_ids,
              (SELECT COALESCE(jsonb_agg(id), '[]'::jsonb) FROM (
                 SELECT id FROM reports WHERE status='REJECTED' ORDER BY received_at DESC, id DESC LIMIT 10
               ) rejected) AS rejected_request_ids`,
      [reporterUserId, reporterPhone, receivedAt],
    ) as Array<{ distinct_locations: number; rejected_count: number; recent_request_ids: string[]; rejected_request_ids: string[] }>;
    const activity = rows[0];
    if (!activity) throw new AppError('INTERNAL_ERROR', { status: 500 });
    const flags = [
      ...(activity.distinct_locations >= proxyDistinctLocationThreshold ? ['MULTIPLE_REPORTED_LOCATIONS'] : []),
      ...(activity.rejected_count > 0 ? ['PRIOR_REJECTIONS'] : []),
    ];
    if (flags.length === 0) return;
    await manager.query(
      `INSERT INTO request_event (request_id, actor_user_id, event_type, visibility, payload)
       VALUES ($1,NULL,'PROXY_ACTIVITY_FLAG','STAFF',$2::jsonb)`,
      [requestId, JSON.stringify({
        flags,
        window_hours: proxyActivityWindowHours,
        distinct_locations_approx_100m: activity.distinct_locations,
        recent_request_ids: activity.recent_request_ids,
        rejected_count: activity.rejected_count,
        rejected_request_ids: activity.rejected_request_ids,
      })],
    );
  }
}
