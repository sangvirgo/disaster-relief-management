import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Longest keyword accepted by list endpoints' `q` parameter. */
export const SEARCH_TERM_MAX_LENGTH = 100;

/** Optional `q` keyword for list endpoints: trimmed, NFC-normalized, blank treated as absent. */
export function SearchTerm(): PropertyDecorator {
  return applyDecorators(
    IsOptional(),
    Transform(({ value }) => typeof value === 'string' ? value.trim().normalize('NFC') || undefined : value),
    IsString(),
    MaxLength(SEARCH_TERM_MAX_LENGTH),
  );
}

/** Case-insensitive substring pattern for `ILIKE $n ESCAPE '!'`, or null when there is no keyword. */
export function searchPattern(term: string | undefined | null): string | null {
  const trimmed = term?.trim();
  return trimmed ? `%${trimmed.replace(/[!%_]/gu, '!$&')}%` : null;
}
