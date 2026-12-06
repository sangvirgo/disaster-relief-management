import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID,
  Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { SearchTerm } from '@c48/technical/pagination/search';

const decimalValue = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/u;

export class DonationDisputePageQueryDto {
  @IsOptional() @IsDateString()
  from?: string;

  @IsOptional() @IsDateString()
  to?: string;

  @IsOptional() @IsIn(['OPEN', 'RECOUNT_ALLOWED', 'RESOLVED'])
  status?: 'OPEN' | 'RECOUNT_ALLOWED' | 'RESOLVED';

  /** Matches the delivery public code, the drive title or the dispute reason. */
  @SearchTerm()
  q?: string;

  @IsOptional() @IsString() @MaxLength(2_048)
  cursor?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number;
}

export class CreateDonationReceiptDto {
  @IsUUID('all')
  delivery_id!: string;

  @IsUUID('all')
  warehouse_id!: string;
}

export class ReceiptCountLineDto {
  @IsUUID('all')
  item_id!: string;

  @IsString() @Matches(decimalValue)
  counted_quantity!: string;

  @IsString() @Matches(decimalValue)
  accepted_quantity!: string;

  @IsString() @Matches(decimalValue)
  held_quantity!: string;

  @IsString() @Matches(decimalValue)
  rejected_quantity!: string;

  @IsOptional() @IsString() @MaxLength(1_000)
  condition_note?: string;

  @IsOptional() @IsDateString({ strict: true })
  expiry_date?: string;
}

export class RecordReceiptCountDto {
  @IsInt() @Min(1)
  expected_version!: number;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ReceiptCountLineDto)
  lines!: ReceiptCountLineDto[];

  @IsOptional() @IsString() @MaxLength(1_000)
  note?: string;
}

export class ConfirmReceiptCountDto {
  @IsInt() @Min(1)
  expected_version!: number;

  @IsInt() @Min(1)
  count_revision!: number;

  @IsInt() @Min(1)
  declaration_revision!: number;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ReceiptCountLineDto)
  lines!: ReceiptCountLineDto[];
}

export class ReviewDonationReceiptDto {
  @IsInt() @Min(1)
  expected_version!: number;

  @IsInt() @Min(1)
  count_revision!: number;

  @IsInt() @Min(1)
  declaration_revision!: number;

  @IsIn(['APPROVE', 'REJECT', 'REQUEST_RECOUNT'])
  decision!: 'APPROVE' | 'REJECT' | 'REQUEST_RECOUNT';

  @IsOptional() @IsString() @MaxLength(1_000)
  reason?: string;
}

export class PostDonationReceiptDto {
  @IsInt() @Min(1)
  expected_version!: number;
}

export class ReleaseHeldDonationDto {
  @IsInt() @Min(1)
  expected_version!: number;

  @IsInt() @Min(1)
  count_revision!: number;

  @IsInt() @Min(1)
  declaration_revision!: number;

  @IsString() @MaxLength(1_000) @Matches(/\S/u)
  reason!: string;
}

export class ResolveDonationDisputeDto {
  /** CLOSE resolves the dispute now; ALLOW_RECOUNT lets one independent person count the goods again. */
  @IsOptional() @IsIn(['CLOSE', 'ALLOW_RECOUNT'])
  decision?: 'CLOSE' | 'ALLOW_RECOUNT';

  @IsString() @MaxLength(2_000) @Matches(/\S/u)
  resolution_note!: string;
}

export class RecountDonationDisputeDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ReceiptCountLineDto)
  lines!: ReceiptCountLineDto[];

  @IsOptional() @IsString() @MaxLength(1_000)
  note?: string;
}
