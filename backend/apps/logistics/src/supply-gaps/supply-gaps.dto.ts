import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength,
  ValidateNested,
} from 'class-validator';
import { DriveItemDto } from '../drives/drives.dto';
import { SearchTerm } from '@c48/technical/pagination/search';

export class SupplyGapQueryDto {
  @IsOptional() @IsIn(['OPEN', 'ACCEPTED', 'DISMISSED', 'EXPIRED'])
  status?: 'OPEN' | 'ACCEPTED' | 'DISMISSED' | 'EXPIRED';

  /** Matches the item or warehouse name. */
  @SearchTerm()
  q?: string;

  @IsOptional() @IsUUID('all')
  warehouse_id?: string;

  @IsOptional() @IsString() @MaxLength(2048)
  cursor?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number;
}

/** Manager edits applied to the suggested draft before the existing drive rules validate it. */
export class SupplyGapDriveDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) @Matches(/\S/u)
  title?: string;

  @IsOptional() @IsString() @MaxLength(5000)
  description?: string | null;

  @IsOptional() @IsDateString({ strict: true })
  opens_at?: string;

  @IsOptional() @IsDateString({ strict: true })
  closes_at?: string;
}

export class AcceptSupplyGapOverridesDto extends SupplyGapDriveDto {
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => DriveItemDto)
  items?: DriveItemDto[];
}

export class AcceptSupplyGapDto {
  @IsInt() @Min(1)
  expected_version!: number;

  @IsOptional() @ValidateNested() @Type(() => AcceptSupplyGapOverridesDto)
  overrides?: AcceptSupplyGapOverridesDto;
}

export class DismissSupplyGapDto {
  @IsInt() @Min(1)
  expected_version!: number;

  @IsString() @MinLength(1) @MaxLength(500) @Matches(/\S/u)
  reason!: string;

  /** Cooldown length in days (1..90, default 7). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90)
  dismissed_days?: number;
}

export class AddPrepareWarningDto {
  @IsUUID('all')
  warehouse_id!: string;

  @IsUUID('all')
  item_id!: string;
}

export class ApproveSupplyGapDto {
  @IsInt() @Min(1)
  expected_version!: number;

  @IsOptional() @IsString() @Matches(/^(0|[1-9][0-9]{0,14})(\.[0-9]{1,3})?$/u)
  quantity?: string;

  @IsOptional() @IsUUID('all')
  source_warehouse_id?: string;

  @IsOptional() @IsString() @Matches(/^(0|[1-9][0-9]{0,14})(\.[0-9]{1,3})?$/u)
  transfer_quantity?: string;

  @IsOptional() @ValidateNested() @Type(() => SupplyGapDriveDto)
  drive?: SupplyGapDriveDto;
}

export class UpdateReplenishmentParametersDto {
  @IsInt() @Min(1)
  expected_version!: number;

  @IsInt() @Min(1) @Max(89)
  min_days!: number;

  @IsInt() @Min(2) @Max(90)
  max_days!: number;

  @IsString() @Matches(/^(?:[12](\.[0-9]{1,2})?|3(?:\.0{1,2})?)$/u)
  season_factor!: string;
}
