import type { EntityManager } from 'typeorm';
import { AppError } from '../errors/errors';

/** Serialize same-name writes without rewriting existing names or deleting historical duplicates. */
export async function assertUniqueName(manager: Pick<EntityManager, 'query'>,
  table: 'item' | 'warehouse' | 'rescue_team', name: string, code: string, id: string | null = null, unit: string | null = null): Promise<void> {
  const normalized = name.normalize('NFD').replace(/[\u0300-\u036f]/gu, '').replace(/[đĐ]/gu, 'd').toLowerCase().replace(/\s+/gu, ' ').trim();
  await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`${table}:${normalized}:${unit ?? ''}`]);
  const rows = await manager.query(`SELECT id FROM ${table}
    WHERE lower(regexp_replace(regexp_replace(translate(normalize(btrim(name),NFD),'đĐ','dD'),U&'[\\0300-\\036f]','','g'),'\\s+',' ','g'))=$1
      AND ($2::uuid IS NULL OR id<>$2) ${table === 'item' ? 'AND unit_code=$3' : ''} LIMIT 1`,
  table === 'item' ? [normalized, id, unit] : [normalized, id]) as unknown[];
  if (rows.length) throw new AppError(code, { status: 409 });
}
