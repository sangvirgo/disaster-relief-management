import { Body, Controller, Get, HttpCode, Post, Req, Res, UseInterceptors } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import type { DataSource } from 'typeorm';
import { IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { AppError } from '@c48/technical/errors/errors';
import { canonicalRequestHash, IdempotencyService } from '@c48/technical/idempotency/idempotency';
import { IdempotencyKeyInterceptor } from '@c48/technical/idempotency/idempotency.interceptor';
import { noStore, requireIdempotencyKey, markIdempotentReplay } from '@c48/technical/http/response-headers';
import { ReporterSessionService } from './reporter-session';

export class SaveIncidentCategoryDto {
  @IsOptional() @IsString() @Matches(/^[A-Z0-9_]{2,40}$/)
  declare code?: string;

  @IsOptional() @IsInt() @Min(1)
  declare expected_version?: number;

  @IsString() @MaxLength(120) @Matches(/^[^\r\n]*[\p{L}\p{N}][^\r\n]*$/u)
  display_name!: string;
}

const visible = "code NOT IN ('OTHER','UNKNOWN')";
const columns = 'code,display_name,version';
type Category = { code: string; display_name: string; version: number };

@Controller('incident-categories')
export class IncidentCategoriesController {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly sessions: ReporterSessionService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  async list(@Res({ passthrough: true }) response: Response) {
    noStore(response);
    return { items: await this.db.query(`SELECT ${columns} FROM incident_category WHERE ${visible} ORDER BY display_name,code`) as Category[] };
  }

  @Post()
  @HttpCode(200)
  @UseInterceptors(IdempotencyKeyInterceptor)
  async save(@Body() dto: SaveIncidentCategoryDto, @Req() request: Request & { idempotencyKey?: string },
    @Res({ passthrough: true }) response: Response) {
    noStore(response);
    const session = await this.sessions.require(request);
    if (!session.grants.some(g => g.scope_type === 'SYSTEM' && (g.role_code === 'ADMIN' || g.role_code === 'COORDINATOR'))) {
      throw new AppError('FORBIDDEN', { status: 403 });
    }
    const name = dto.display_name.trim().normalize('NFC');
    if (Boolean(dto.code) !== Boolean(dto.expected_version)) throw new AppError('VALIDATION_FAILED', { status: 400 });
    const result = await this.idempotency.execute(this.db, {
      scopeKey: 'response.incident-categories:' + session.userId, command: 'response.incident-categories.save',
      key: requireIdempotencyKey(request), requestHash: canonicalRequestHash(dto),
      execute: async manager => {
        await manager.query("SELECT pg_advisory_xact_lock(hashtext('incident_category'))");
        const code = dto.code || 'INC_' + randomUUID().replaceAll('-', '').slice(0, 20).toUpperCase();
        const [before] = await manager.query(`SELECT ${columns} FROM incident_category WHERE code=$1 AND ${visible} FOR UPDATE`, [code]) as Category[];
        if (dto.code && !before) throw new AppError('NOT_FOUND', { status: 404 });
        if (before && before.version !== dto.expected_version) throw new AppError('VERSION_CONFLICT', { status: 409 });
        const duplicate = await manager.query('SELECT 1 FROM incident_category WHERE lower(display_name)=lower($1) AND code<>$2', [name, code]) as unknown[];
        if (duplicate.length) throw new AppError('VALIDATION_FAILED', { status: 400, userMessage: 'Tên loại sự cố đã tồn tại.' });
        if (before) await manager.query('UPDATE incident_category SET display_name=$2,version=version+1 WHERE code=$1', [code, name]);
        else await manager.query('INSERT INTO incident_category(code,display_name) VALUES ($1,$2)', [code, name]);
        const value = { code, display_name: name, version: (before?.version ?? 0) + 1 };
        await manager.query(`INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,before_state,after_state)
          VALUES ($1,'INCIDENT_CATEGORY_SAVED','incident_category',$2,$3,$4)`, [session.userId,code,before ?? null,value]);
        const [record] = await manager.query('SELECT catalog_id FROM incident_category WHERE code=$1', [code]) as [{ catalog_id: string }];
        return { status: 200, value, resource: { type: 'incident_category', id: record.catalog_id } };
      },
      replay: async (manager, resource) => {
        if (!resource) throw new AppError('NOT_FOUND', { status: 404 });
        const [item] = await manager.query(`SELECT ${columns} FROM incident_category WHERE catalog_id=$1`, [resource.id]) as Category[];
        if (!item) throw new AppError('NOT_FOUND', { status: 404 });
        return item;
      },
    });
    markIdempotentReplay(response, result.replay);
    return result.value;
  }
}
