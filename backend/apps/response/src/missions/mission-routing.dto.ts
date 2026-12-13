import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { MissionPageQueryDto } from './missions.dto';

export class MissionDraftDto {
  @IsUUID() anchor_request_id!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @ArrayUnique() @IsUUID('all', { each: true }) request_ids!: string[];
  @IsUUID() team_id!: string;
  @IsOptional() @IsIn(['P1', 'P2', 'P3', 'P4']) delivery_priority?: string;
  @IsOptional() @IsBoolean() auto_offer?: boolean;
  @IsOptional() @IsString() @MaxLength(1000) override_reason?: string;
}
export class DraftPageDto extends MissionPageQueryDto {
  @IsOptional() @IsUUID() anchor_request_id?: string;
}
export class DraftVersionDto {
  @Type(() => Number) @IsInt() @Min(1) expected_version!: number;
}
export class RouteActionDto extends DraftVersionDto {
  @IsIn(['ACCEPT', 'DECLINE', 'START', 'ARRIVE', 'COMPLETE_STOP', 'FAIL_STOP', 'CANCEL', 'RETRY_ROUTE']) action!: string;
  @IsOptional() @IsUUID() stop_id?: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
  @IsOptional() @IsIn(['RADIO', 'PHONE', 'IN_PERSON', 'OTHER']) recorded_basis?: string;
  @IsOptional() @IsString() @MaxLength(200) reported_by?: string;
}
