import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength,
  Min, MinLength, ValidateNested,
} from 'class-validator';
import { SearchTerm } from '@c48/technical/pagination/search';

const decimalPattern = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/u;

export class DonationLineDto {
  @IsUUID('all')
  item_id!: string;

  @IsString() @Matches(decimalPattern)
  declared_quantity!: string;
}

export class CreateDonationDeliveryDto {
  @IsString() @MinLength(1) @MaxLength(200) @Matches(/\S/u)
  donor_name!: string;

  @IsString() @Matches(/^\+?[0-9]{8,15}$/u)
  donor_phone!: string;

  @IsOptional() @IsBoolean()
  public_display_name?: boolean;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => DonationLineDto)
  lines!: DonationLineDto[];
}

export class DeclarationRevisionDto {
  @IsInt() @Min(1)
  expected_version!: number;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => DonationLineDto)
  lines!: DonationLineDto[];

  @IsOptional() @IsBoolean()
  public_display_name?: boolean;
}

export class OpenDonationDisputeDto {
  @IsString() @MinLength(1) @MaxLength(2000) @Matches(/\S/u)
  reason!: string;
}

export class DonationRecoveryIssueDto {
  @IsInt() @Min(1)
  expected_version!: number;

  @IsString() @MinLength(1) @MaxLength(1000) @Matches(/\S/u)
  reason!: string;

  @IsString() @MinLength(1) @MaxLength(1000) @Matches(/\S/u)
  confirmation_basis!: string;

  @IsOptional() @IsString() @MaxLength(1000)
  declare source_note?: string;
}

export class DonationRecoveryRedeemDto {
  @IsString() @Matches(/^[0-9A-HJKMNP-TV-Z]{8,16}$/u)
  public_code!: string;
}

export class DonationPageQueryDto {
  @IsOptional() @IsDateString()
  from?: string;

  @IsOptional() @IsDateString()
  to?: string;

  @IsOptional() @IsUUID('all')
  drive_id?: string;

  @IsOptional() @IsUUID('all')
  campaign_id?: string;

  @IsOptional() @IsUUID('all')
  warehouse_id?: string;

  @IsOptional() @IsIn(['DECLARED', 'COUNTING', 'PENDING_REVIEW', 'APPROVED', 'POSTED', 'REJECTED', 'CANCELLED'])
  status?: string;

  /** Matches the public code, donor name or drive title (not the masked phone). */
  @SearchTerm()
  q?: string;

  @IsOptional() @IsString() @MaxLength(2048)
  cursor?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number;
}

export class MyDonationPageQueryDto {
  @IsOptional() @IsIn(['DECLARED', 'COUNTING', 'PENDING_REVIEW', 'APPROVED', 'POSTED', 'REJECTED', 'CANCELLED'])
  status?: string;

  @IsOptional() @IsString() @MaxLength(120)
  q?: string;

  @IsOptional() @IsString() @MaxLength(2048)
  cursor?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number;
}

export class GuestDonationLookupItemDto {
  @IsUUID('all')
  id!: string;

  @IsString() @Matches(/^[A-Za-z0-9_-]{43,128}$/u)
  secret!: string;
}

export class GuestDonationLookupDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => GuestDonationLookupItemDto)
  items!: GuestDonationLookupItemDto[];
}
