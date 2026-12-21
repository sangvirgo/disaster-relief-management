import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { SearchTerm } from '@c48/technical/pagination/search';

const skillCodePattern = /^[A-Z0-9_]{2,40}$/u;
const teamPhonePattern = /^\+?[0-9]{8,15}$/u;

export class TeamPageQueryDto {
  @IsOptional() @IsString() @MaxLength(2_000)
  declare cursor?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  declare limit?: number;

  @IsOptional() @IsIn(['AVAILABLE', 'UNAVAILABLE'])
  declare availability?: 'AVAILABLE' | 'UNAVAILABLE';

  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE'])
  declare status?: 'ACTIVE' | 'INACTIVE';

  /** COORDINATOR lists teams without accounts (police, army, local groups) whose updates a coordinator records. */
  @IsOptional() @IsIn(['APP', 'COORDINATOR'])
  declare reporting_mode?: 'APP' | 'COORDINATOR';

  /** Matches the team name, external contact note, or an active member (when the caller holds TEAM_READ). */
  @SearchTerm()
  declare q?: string;

  /** Filters to the active team containing this user. */
  @IsOptional() @IsUUID('all')
  declare member_user_id?: string;

  /** Only teams holding every skill required by this request's incident category. */
  @IsOptional() @IsUUID('all')
  declare eligible_for_request_id?: string;

  /** Keep visible teams in the page and explain missing incident skills instead of hiding them. */
  @IsOptional() @IsIn(['true'])
  declare include_ineligible?: 'true';

  /** For external SOS dispatch, omit known distances beyond 10 km except teams already assigned to this SOS. */
  @IsOptional() @IsIn(['true'])
  declare nearby_only?: 'true';
}

export class TeamMembersPageQueryDto {
  @IsOptional() @IsString() @MaxLength(2_048)
  declare cursor?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  declare limit?: number;
}

export class TeamMemberCandidatesQueryDto extends TeamMembersPageQueryDto {
  @IsOptional()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MaxLength(64)
  declare query?: string;
}

export class CreateTeamDto {
  @IsString() @MaxLength(200) @Matches(/\S/u)
  name!: string;

  @IsIn(['VOLUNTEER', 'MILITARY', 'GOVERNMENT', 'OTHER'])
  team_kind!: 'VOLUNTEER' | 'MILITARY' | 'GOVERNMENT' | 'OTHER';

  @IsIn(['APP', 'COORDINATOR'])
  reporting_mode!: 'APP' | 'COORDINATOR';

  @IsOptional() @IsUUID('all')
  declare leader_user_id?: string;

  @IsOptional() @IsString() @MaxLength(1_000) @Matches(/\S/u)
  declare external_contact_note?: string;

  @IsOptional() @IsString() @Matches(teamPhonePattern)
  declare contact_phone?: string | null;

  @Transform(({ value }) => typeof value === 'string' ? value.trim().toUpperCase() : value)
  @IsOptional() @IsString() @MaxLength(20) @Matches(/^(?=.*[0-9])[A-Z0-9][A-Z0-9 .-]*[A-Z0-9]$/u)
  declare vehicle_plate?: string | null;

  @Transform(({ value }) => Array.isArray(value) ? value.map((v: unknown) => typeof v === 'string' ? v.trim().toUpperCase() : v) : value)
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ArrayUnique((v: unknown) => typeof v === 'string' ? v.replace(/[ .-]/g, '') : v)
  @IsString({ each: true }) @MaxLength(20, { each: true }) @Matches(/^(?=.*[0-9])[A-Z0-9][A-Z0-9 .-]*[A-Z0-9]$/u, { each: true })
  declare vehicle_plates?: string[];

  @IsOptional() @IsArray() @ArrayMaxSize(50) @ArrayUnique() @Matches(skillCodePattern, { each: true })
  declare skill_codes?: string[];
}

export class UpdateTeamDto {
  @Type(() => Number) @IsInt() @Min(1)
  expected_version!: number;

  @IsOptional() @IsString() @MaxLength(200) @Matches(/\S/u)
  declare name?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(50) @ArrayUnique() @Matches(skillCodePattern, { each: true })
  declare skill_codes?: string[];

  @IsOptional() @IsIn(['AVAILABLE', 'UNAVAILABLE'])
  declare availability?: 'AVAILABLE' | 'UNAVAILABLE';

  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE'])
  declare status?: 'ACTIVE' | 'INACTIVE';

  @IsOptional() @IsString() @MaxLength(1_000) @Matches(/\S/u)
  declare external_contact_note?: string;

  @IsOptional() @IsString() @Matches(teamPhonePattern)
  declare contact_phone?: string | null;

  @Transform(({ value }) => typeof value === 'string' ? value.trim().toUpperCase() : value)
  @IsOptional() @IsString() @MaxLength(20) @Matches(/^(?=.*[0-9])[A-Z0-9][A-Z0-9 .-]*[A-Z0-9]$/u)
  declare vehicle_plate?: string | null;

  @Transform(({ value }) => Array.isArray(value) ? value.map((v: unknown) => typeof v === 'string' ? v.trim().toUpperCase() : v) : value)
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ArrayUnique((v: unknown) => typeof v === 'string' ? v.replace(/[ .-]/g, '') : v)
  @IsString({ each: true }) @MaxLength(20, { each: true }) @Matches(/^(?=.*[0-9])[A-Z0-9][A-Z0-9 .-]*[A-Z0-9]$/u, { each: true })
  declare vehicle_plates?: string[];

  @IsOptional() @IsString() @Matches(teamPhonePattern)
  declare leader_phone?: string | null;
}

export class AddTeamMemberDto {
  @IsUUID('all')
  user_id!: string;
}

export class TransferTeamLeaderDto {
  @IsUUID('all')
  user_id!: string;

  /** The new leader's line. Replaces the team's number so callers do not reach the previous leader. */
  @IsOptional() @IsString() @Matches(teamPhonePattern)
  declare contact_phone?: string;

  @Type(() => Number) @IsInt() @Min(1)
  expected_version!: number;
}

export class TeamPositionLocationDto {
  @IsIn(['Point'])
  type!: 'Point';

  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(2) @IsNumber({}, { each: true })
  coordinates!: [number, number];

  @IsOptional() @IsIn(['GPS', 'MANUAL_PIN', 'COORDINATOR_REPORTED'])
  declare source?: 'GPS' | 'MANUAL_PIN' | 'COORDINATOR_REPORTED';
}

export class SetTeamPositionDto {
  @IsObject() @ValidateNested() @Type(() => TeamPositionLocationDto)
  location!: TeamPositionLocationDto;

  @IsOptional() @IsNumber() @Min(0) @Max(9_999_999.9)
  declare accuracy_m?: number | null;

  @IsDateString({ strict: true, strictSeparator: true }) @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u)
  captured_at!: string;

  @IsOptional() @IsString() @MaxLength(1_000)
  declare note?: string;
}
