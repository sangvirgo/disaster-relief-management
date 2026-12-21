import { Type } from 'class-transformer';
import {
  IsString,
  IsUUID,
  IsInt,
  IsOptional,
  IsArray,
  Min,
  Max,
  MaxLength,
  Matches,
  ValidateNested,
  ArrayMinSize,
  ArrayMaxSize,
  ArrayUnique,
} from 'class-validator';

export class TransferLineDto {
  @IsUUID('all') item_id!: string;
  @IsString() @Matches(/^\d{1,15}(\.\d{1,3})?$/) quantity!: string;
  @IsOptional() @IsString() @Matches(/^\d{1,15}(\.\d{1,3})?$/) damaged_quantity?: string;
}

class Lines {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ArrayUnique((l: TransferLineDto) => l?.item_id)
  @ValidateNested({ each: true })
  @Type(() => TransferLineDto)
  lines!: TransferLineDto[];
}

export class RequestTransferDto extends Lines {
  @IsUUID('all') destination_warehouse_id!: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class TransferAllocationDto extends Lines {
  @IsUUID('all') source_warehouse_id!: string;
}

export class TransferCommandDto {
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ArrayUnique((a: TransferAllocationDto) => a?.source_warehouse_id)
  @ValidateNested({ each: true })
  @Type(() => TransferAllocationDto)
  allocations?: TransferAllocationDto[];
  @IsInt() @Min(1) @Max(2147483647) expected_version!: number;
  @IsOptional() @IsUUID('all') source_warehouse_id?: string;
  @IsOptional() @IsUUID('all') team_id?: string;
  @IsOptional() @IsString() @MaxLength(150) carrier_name?: string;
  @IsOptional() @IsString() @MaxLength(150) contact?: string;
  @IsOptional() @IsString() @MaxLength(250) reference?: string;
  @IsOptional() @IsString() @MaxLength(1000) reason?: string;
  @IsOptional() @IsString() @Matches(/^[0-9]{6}$/) handover_code?: string;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ArrayUnique((l: TransferLineDto) => l?.item_id)
  @ValidateNested({ each: true })
  @Type(() => TransferLineDto)
  lines?: TransferLineDto[];
}

export class TransferQueryDto {
  @IsOptional() @IsString() @MaxLength(30) status?: string;
  @IsOptional() @IsString() @MaxLength(30) q?: string;
  @IsOptional() @IsUUID('all') cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
