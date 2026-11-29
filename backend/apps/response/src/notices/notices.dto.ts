import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { SearchTerm } from '@c48/technical/pagination/search';

export class NoticePageQueryDto {
  @IsOptional() @IsString() @MaxLength(2_000)
  declare cursor?: string;

  @IsOptional() @IsIn(['true', 'false'])
  declare unread?: 'true' | 'false';

  /** Matches the tracking code of the SOS the notice refers to (directly or through its mission). */
  @SearchTerm()
  declare q?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  declare limit?: number;
}
