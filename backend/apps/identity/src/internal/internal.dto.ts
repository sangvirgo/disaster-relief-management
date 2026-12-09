import { Type, Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { ServiceName } from '../auth/service-tokens';

export class ServiceTokenDto {
  @IsString()
  @MinLength(3)
  @MaxLength(64)
  client_id!: string;

  @IsString()
  @MinLength(32)
  @MaxLength(256)
  client_secret!: string;

  @IsIn(['identity', 'response', 'logistics'])
  audience!: ServiceName;
}

export class IntrospectDto {
  @IsUUID('all')
  sid!: string;

  @IsUUID('all')
  sub!: string;
}

export class LookupUsersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  ids!: string[];
}

export class SearchActiveUsersDto {
  @IsOptional() @IsIn(['VOLUNTEER'])
  role_code?: 'VOLUNTEER';

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @IsIn(['VOLUNTEER', 'CITIZEN'], { each: true })
  role_codes?: Array<'VOLUNTEER' | 'CITIZEN'>;

  @IsOptional()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MaxLength(64)
  query?: string;

  @IsOptional() @IsString() @MaxLength(2_048)
  cursor?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number;
}

export class GrantVolunteerRoleDto {
  @IsUUID('all')
  user_id!: string;

  @IsUUID('all')
  actor_user_id!: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(500) @Matches(/\S/u)
  reason!: string;
}

export class ActiveUserCheckDto {
  @IsUUID('all')
  user_id!: string;
}

export class TeamLeaderEligibilityDto {
  @IsUUID('all')
  user_id!: string;
}

export class RequestCoordinatorQueryDto {
  @IsOptional() @IsUUID('all')
  campaign_id?: string;
}
