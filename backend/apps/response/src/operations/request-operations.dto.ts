import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayUnique, Equals, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID,
  Matches, Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';

const statuses = ['SUBMITTED', 'VERIFYING', 'VERIFIED', 'REJECTED', 'DUPLICATE', 'TRIAGED', 'DISPATCHED', 'IN_PROGRESS', 'RESOLVING', 'RESOLVED', 'CLOSED', 'CANCELLED'];
const priorities = ['P1', 'P2', 'P3', 'P4'];
const reviewLanes = ['NORMAL', 'RATE_LIMITED_REVIEW', 'PROXY_QUOTA_REVIEW', 'ALL'];
const campaignMatchStates = ['UNMATCHED', 'AUTO_ATTACHED', 'CONFLICT', 'MANUAL'];
const bboxPattern = /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/;

export class RequestOperationPageDto {
  @IsOptional() @IsString() @MaxLength(2_000)
  declare cursor?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  declare limit?: number;
}

export class TeamCandidatesQueryDto {
  @IsOptional() @IsIn(priorities)
  declare delivery_priority?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  declare radius_m?: number;

  @IsOptional() @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.toLowerCase().split(',') : value)
  @IsArray() @ArrayMaxSize(4) @ArrayUnique() @IsUUID('all', { each: true })
  declare group_ids?: string[];
}

export class RequestQueueQueryDto extends RequestOperationPageDto {
  @IsOptional() @IsUUID('all')
  declare campaign_id?: string;

  @IsOptional() @IsIn(statuses)
  declare status?: string;

  @IsOptional() @IsIn(['true', 'false'])
  declare open_only?: string;

  @IsOptional() @IsIn(['DANGER_WAITING', 'VERIFY_OVERDUE', 'AWAITING_TEAM', 'OFFER_OVERDUE'])
  declare attention?: string;

  @IsOptional() @IsIn(priorities)
  declare priority?: string;

  @IsOptional() @IsIn(reviewLanes)
  declare review_lane?: string;

  @IsOptional() @IsString() @Matches(/^[A-Z0-9_]{2,32}$/u)
  declare category?: string;

  @IsOptional() @IsDateString()
  declare from?: string;

  @IsOptional() @IsDateString()
  declare to?: string;

  @IsOptional() @IsString() @MaxLength(128) @Matches(bboxPattern)
  declare bbox?: string;

  @IsOptional() @IsIn(['true', 'false'])
  declare declared_danger?: string;

  @IsOptional() @IsIn(['true', 'false'])
  declare overdue?: string;

  @IsOptional() @IsIn(['true', 'false'])
  declare unassigned?: string;

  @IsOptional() @IsIn(campaignMatchStates)
  declare campaign_match_state?: string;

  // RESCUE: needs a rescue team only; RELIEF: needs supplies only; BOTH: needs both.
  @IsOptional() @IsIn(['RESCUE', 'RELIEF', 'BOTH'])
  declare need?: string;
}

export class RequestQueueSearchDto extends RequestQueueQueryDto {
  @IsString() @MinLength(1) @MaxLength(32) @Matches(/\S/u)
  q!: string;
}

export class RequestVersionDto {
  @Type(() => Number) @IsInt() @Min(1)
  expected_version!: number;
}

export class AttachCampaignDto extends RequestVersionDto {
  @IsUUID('all')
  campaign_id!: string;
}

export class ContactAttemptDto {
  @IsIn(['REPORTER', 'BENEFICIARY', 'ALTERNATE', 'AUTHORITY'])
  contact_target!: string;

  @IsIn(['REACHED', 'NO_ANSWER', 'WRONG_NUMBER', 'OTHER'])
  outcome!: string;

  @IsOptional() @IsString() @MaxLength(1000)
  declare note?: string;
}

export class VerificationSourceRefsDto {
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUUID('all', { each: true })
  declare contact_attempt_ids?: string[];

  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUUID('all', { each: true })
  declare evidence_ids?: string[];

  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUUID('all', { each: true })
  declare request_ids?: string[];
}

export class ChangeCategoryDto extends RequestVersionDto {
  @IsString() @Matches(/^[A-Z0-9_]{2,40}$/u)
  incident_category_code!: string;
}

export class VerifyRequestDto extends RequestVersionDto {
  @IsIn(['CONTACT_CONFIRMED', 'CORROBORATED', 'EVIDENCE_REVIEWED', 'TWO_COORDINATOR_JUDGMENT'])
  basis!: string;

  @IsOptional() @IsString() @MaxLength(1000)
  declare reason?: string;

  @IsOptional() @IsObject() @ValidateNested() @Type(() => VerificationSourceRefsDto)
  declare source_refs?: VerificationSourceRefsDto;

  @IsOptional() @IsString() @MaxLength(1000)
  declare source_note?: string;

  @IsOptional() @IsUUID('all')
  declare concurrence_event_id?: string;

  /** The needs the coordinator confirmed, when they differ from the report. BOTH still splits into two SOS. */
  @IsOptional() @IsIn(['RESCUE', 'RELIEF', 'BOTH'])
  declare need?: 'RESCUE' | 'RELIEF' | 'BOTH';

  @IsOptional() @IsString() @MaxLength(2000)
  declare description?: string | null;

  @IsOptional() @IsString() @MaxLength(500)
  declare relief_items_text?: string | null;
}

export class ConcurRequestDto extends RequestVersionDto {
  @IsString() @MaxLength(1000) @Matches(/\S/u)
  note!: string;
}

export class RejectRequestDto extends RequestVersionDto {
  @IsString() @MaxLength(1000) @Matches(/\S/u)
  reason!: string;

  @IsOptional() @IsIn(['CLEARLY_INVALID', 'UNREACHABLE', 'OTHER'])
  declare reason_kind?: string;
}

export class DuplicateRequestDto extends RequestVersionDto {
  @IsUUID('all')
  canonical_request_id!: string;

  @IsString() @MaxLength(1000) @Matches(/\S/u)
  reason!: string;
}

export class TriageRequestDto extends RequestVersionDto {
  @IsIn(priorities)
  priority!: string;

  @IsIn(['COMPLETE', 'INCOMPLETE_INFO'])
  priority_basis!: string;

  @IsOptional() @IsString() @MaxLength(1000)
  declare reason?: string;
}

export class AuthorityReferralDto {
  @Type(() => Number) @IsInt() @Min(1)
  expected_version!: number;

  @IsString() @MaxLength(200) @Matches(/\S/u)
  referred_body!: string;

  @IsString() @MaxLength(1000) @Matches(/\S/u)
  note!: string;
}

export class SupplementReviewDto extends RequestVersionDto {
  @IsIn(['ACCEPT', 'REJECT'])
  decision!: string;

  @IsString() @MaxLength(1000) @Matches(/\S/u)
  reason!: string;

  @IsOptional() @IsObject() @ValidateNested() @Type(() => VerificationSourceRefsDto)
  declare source_refs?: VerificationSourceRefsDto;

  @IsOptional() @IsString() @MaxLength(1000)
  declare source_note?: string;
}

export class AiAdvisoryReviewDto extends RequestVersionDto {
  @IsIn(['ACCEPTED', 'ADJUSTED', 'REJECTED'])
  decision!: 'ACCEPTED' | 'ADJUSTED' | 'REJECTED';

  @IsOptional() @IsString() @MaxLength(1000) @Matches(/\S/u)
  declare note?: string;
}

export class FastTrackRequestDto extends RequestVersionDto {
  /** The coordinator's attestation that they reviewed the record and agree with the suggestion. */
  @IsBoolean() @Equals(true)
  confirmed!: boolean;

  /** Optional override of the suggested priority; a note is required when it differs from the suggestion. */
  @IsOptional() @IsIn(priorities)
  declare priority?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  declare note?: string;
}
