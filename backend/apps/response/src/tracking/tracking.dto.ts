import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { RequestLocationDto } from '../requests/request-intake.dto';

const trackingCode = /^[0-9A-HJKMNP-TV-Z]{10,16}$/;

export class TrackingCodeHeaderDto {
  @IsString() @Matches(trackingCode)
  tracking_code!: string;
}

export class ClaimRequestDto {
  @IsString() @Matches(trackingCode)
  tracking_code!: string;
}

export class ReportOutcomeDto {
  @IsIn(['SENT_BY_MISTAKE', 'SAFE'])
  outcome!: 'SENT_BY_MISTAKE' | 'SAFE';
}

export class MineQueryDto {
  @IsOptional() @IsString() @MaxLength(2_000)
  declare cursor?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  declare limit?: number;

  @IsOptional() @IsIn(['SUBMITTED', 'VERIFYING', 'VERIFIED', 'TRIAGED', 'DISPATCHED', 'IN_PROGRESS', 'RESOLVING', 'RESOLVED', 'CLOSED', 'REJECTED', 'DUPLICATE', 'CANCELLED'])
  declare status?: string;
}

export class MineSearchDto extends MineQueryDto {
  @IsString() @MinLength(1) @MaxLength(32) @Matches(/\S/u)
  q!: string;
}

export class RequestEventsQueryDto {
  @IsOptional() @IsString() @MaxLength(2_000)
  declare cursor?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  declare limit?: number;
}

export class SupplementRequestDto {
  @IsInt() @Min(1)
  expected_version!: number;

  @IsOptional() @IsString() @MaxLength(2000)
  declare description?: string;

  @IsOptional() @IsString() @MaxLength(500)
  declare household_reference_note?: string;

  @IsOptional() @IsInt() @Min(1) @Max(10000)
  declare people_affected?: number | null;

  @IsOptional() @IsInt() @Min(0) @Max(10000)
  declare children_count?: number | null;

  @IsOptional() @IsInt() @Min(0) @Max(10000)
  declare elderly_count?: number | null;

  @IsOptional() @IsObject() @ValidateNested() @Type(() => RequestLocationDto)
  declare location?: RequestLocationDto;

  @IsOptional() @IsBoolean()
  declare reporter_declared_danger?: boolean;

  @IsOptional() @IsBoolean()
  declare needs_rescue?: boolean;

  @IsOptional() @IsBoolean()
  declare needs_relief_supplies?: boolean;

  @IsOptional() @IsString() @MaxLength(500) @Matches(/\S/u)
  declare relief_items_text?: string;
}

export class RevokeTrackingSecretDto {
  @IsInt() @Min(1)
  expected_version!: number;
}

export class EvidenceIdDto {
  @IsUUID('all')
  id!: string;
}
