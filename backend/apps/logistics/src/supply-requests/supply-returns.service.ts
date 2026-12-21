import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { canonicalRequestHash, IdempotencyService, type IdempotentResult } from '@c48/technical/idempotency/idempotency';
import { requireIdempotencyKey } from '@c48/technical/http/response-headers';
import { decimalFromUnits, quantityUnits } from '../common/quantity';
import { LogisticsSessionService } from '../auth/logistics-session.service';
import { LogisticsResponseMissionClient } from '../integrations/response/response-mission.client';
import { RequestSupplyReturnDto, SupplyRequestVersionDto } from './supply-requests.dto';
import { loadSupplyRequest, requireHandover, supplyActor, type SupplyRequestCommand, writeSupplyAudit } from './supply-requests.helpers';

type ReturnRow = {
  id: string; supply_request_id: string; request_id: string; status: 'REQUESTED' | 'CONFIRMED';
  requested_by: string; requested_at: Date | string; reason: string;
  confirmed_by: string | null; confirmed_at: Date | string | null; version: number | string;
};
type ReturnLine = {
  commitment_id: string; need_id: string; cycle_id: string; balance_id: string;
  item_id: string; warehouse_id: string; scale: number | string;
  issued: string; delivered: string; returned: string;
};

@Injectable()
export class SupplyReturnsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly idempotency: IdempotencyService,
    private readonly sessions: LogisticsSessionService,
    private readonly missions: LogisticsResponseMissionClient,
  ) {}

  private view(row: ReturnRow): Record<string, unknown> {
    return { id: row.id, supply_request_id: row.supply_request_id, request_id: row.request_id,
      status: row.status, requested_at: new Date(row.requested_at).toISOString(),
      confirmed_at: row.confirmed_at ? new Date(row.confirmed_at).toISOString() : null,
      version: Number(row.version) };
  }

  private async read(manager: Pick<EntityManager | DataSource, 'query'>, id: string): Promise<ReturnRow> {
    const rows = await manager.query('SELECT * FROM supply_return WHERE id=$1', [id]) as ReturnRow[];
    if (!rows[0]) throw new AppError('NOT_FOUND', { status: 404 });
    return rows[0];
  }

  async requestReturn(id: string, dto: RequestSupplyReturnDto, request: SupplyRequestCommand): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const supply = await loadSupplyRequest(this.db, id);
    const mission = await this.missions.getMission(supply.mission_id, dto.request_id);
    supplyActor(session.grants, session.userId, mission);
    const returnable = mission.is_routed
      ? mission.stop_status === 'CANCELLED' ||
        (['PARTIALLY_COMPLETED', 'FAILED'].includes(mission.status) && mission.stop_status === 'FAILED')
      : ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE', 'COMPLETED', 'FAILED', 'CANCELLED'].includes(mission.status);
    if (!returnable || supply.status !== 'HANDED_OVER') throw new AppError('STATE_TRANSITION_INVALID', { status: 409,
      userMessage: 'Chỉ yêu cầu trả phần hàng đã nhận nhưng chưa giao cho người dân.' });
    const key = requireIdempotencyKey(request);
    return this.idempotency.execute(this.db, {
      scopeKey: `user:${session.userId}`, command: 'logistics.supply-return.request', key,
      requestHash: canonicalRequestHash({ id, dto }),
      execute: async (manager) => {
        const locked = await loadSupplyRequest(manager, id, true);
        if (Number(locked.version) !== dto.expected_version) throw new AppError('VERSION_CONFLICT', { status: 409 });
        if (locked.status !== 'HANDED_OVER') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const targets = await manager.query(
          'SELECT delivered_at FROM supply_request_target WHERE supply_request_id=$1 AND request_id=$2 FOR UPDATE',
          [id, dto.request_id],
        ) as Array<{ delivered_at: Date | null }>;
        if (!targets[0] || targets[0].delivered_at) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const [existing] = await manager.query('SELECT id FROM supply_return WHERE supply_request_id=$1 AND request_id=$2',
          [id, dto.request_id]) as Array<{ id: string }>;
        if (existing) throw new AppError('STATE_TRANSITION_INVALID', { status: 409,
          userMessage: 'Phần hàng này đã được yêu cầu trả về kho.' });
        const [quantity] = await manager.query(
          `SELECT COALESCE(SUM(cm.issued_quantity-cm.delivered_quantity-cm.returned_quantity),0)::text AS outstanding
             FROM supply_request_line l JOIN relief_need n ON n.id=l.relief_need_id
             JOIN fulfillment_cycle c ON c.id=n.cycle_id JOIN commitment cm ON cm.id=l.commitment_id
            WHERE l.supply_request_id=$1 AND c.request_id=$2`, [id, dto.request_id],
        ) as Array<{ outstanding: string }>;
        if (!quantity || Number(quantity.outstanding) <= 0) throw new AppError('STATE_TRANSITION_INVALID', { status: 409,
          userMessage: 'Không có hàng chưa giao cần trả về kho.' });
        const [created] = await manager.query(
          `INSERT INTO supply_return(supply_request_id,request_id,requested_by,reason)
           VALUES($1,$2,$3,$4) RETURNING *`, [id, dto.request_id, session.userId, dto.reason.trim()],
        ) as ReturnRow[];
        if (!created) throw new AppError('INTERNAL_ERROR', { status: 500 });
        await manager.query('UPDATE supply_request SET version=version+1,updated_at=now() WHERE id=$1', [id]);
        await writeSupplyAudit(manager, session.userId, 'SUPPLY_RETURN_REQUESTED', id,
          { return_id: null }, { return_id: created.id, request_id: dto.request_id, status: 'REQUESTED' }, dto.reason.trim());
        return { status: 201, value: this.view(created), resource: { type: 'supply_return', id: created.id } };
      },
      replay: async (manager, resource) => this.view(await this.read(manager, resource!.id)),
    });
  }

  async confirm(id: string, dto: SupplyRequestVersionDto, request: SupplyRequestCommand): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const before = await this.read(this.db, id);
    const supply = await loadSupplyRequest(this.db, before.supply_request_id);
    requireHandover(session.grants, supply.campaign_id, supply.warehouse_id);
    if (before.requested_by === session.userId) throw new AppError('SELF_REVIEW_FORBIDDEN', { status: 403,
      userMessage: 'Người yêu cầu trả hàng không được tự xác nhận nhận lại hàng.' });
    const key = requireIdempotencyKey(request);
    return this.idempotency.execute(this.db, {
      scopeKey: `user:${session.userId}`, command: 'logistics.supply-return.confirm', key,
      requestHash: canonicalRequestHash({ id, dto }),
      execute: async (manager) => {
        const lockedSupply = await loadSupplyRequest(manager, before.supply_request_id, true);
        const row = await this.read(manager, id);
        await manager.query('SELECT id FROM supply_return WHERE id=$1 FOR UPDATE', [id]);
        if (Number(row.version) !== dto.expected_version) throw new AppError('VERSION_CONFLICT', { status: 409 });
        if (row.status !== 'REQUESTED' || lockedSupply.status !== 'HANDED_OVER') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const [target] = await manager.query(
          'SELECT delivered_at FROM supply_request_target WHERE supply_request_id=$1 AND request_id=$2 FOR UPDATE',
          [row.supply_request_id, row.request_id],
        ) as Array<{ delivered_at: Date | null }>;
        if (!target || target.delivered_at) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const lines = await manager.query(
          `SELECT cm.id AS commitment_id,n.id AS need_id,c.id AS cycle_id,b.id AS balance_id,
                  cm.item_id,cm.warehouse_id,u.scale,cm.issued_quantity::text AS issued,
                  cm.delivered_quantity::text AS delivered,cm.returned_quantity::text AS returned
             FROM supply_request_line l JOIN relief_need n ON n.id=l.relief_need_id
             JOIN fulfillment_cycle c ON c.id=n.cycle_id JOIN commitment cm ON cm.id=l.commitment_id
             JOIN item i ON i.id=cm.item_id JOIN unit u ON u.code=i.unit_code
             JOIN stock_balance b ON b.warehouse_id=cm.warehouse_id AND b.item_id=cm.item_id
            WHERE l.supply_request_id=$1 AND c.request_id=$2
            ORDER BY c.id,n.id,cm.id`, [row.supply_request_id, row.request_id],
        ) as ReturnLine[];
        let returned = 0;
        const auditLines: Array<{ item_id: string; quantity: string }> = [];
        for (const line of lines) {
          const [cycle] = await manager.query('SELECT state FROM fulfillment_cycle WHERE id=$1 FOR UPDATE', [line.cycle_id]) as Array<{ state: string }>;
          // Physical returns can settle issued stock after cancellation freezes the need cycle.
          if (!cycle || cycle.state === 'SEALED') throw new AppError('CYCLE_SEALED', { status: 409 });
          await manager.query('SELECT id FROM relief_need WHERE id=$1 FOR UPDATE', [line.need_id]);
          const [current] = await manager.query(
            `SELECT issued_quantity::text AS issued,delivered_quantity::text AS delivered,
                    returned_quantity::text AS returned FROM commitment WHERE id=$1 FOR UPDATE`, [line.commitment_id],
          ) as Array<{ issued: string; delivered: string; returned: string }>;
          if (!current || line.warehouse_id !== lockedSupply.warehouse_id) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
          const scale = Number(line.scale);
          const units = quantityUnits(current.issued, scale) - quantityUnits(current.delivered, scale) - quantityUnits(current.returned, scale);
          if (units <= 0n) continue;
          const quantity = decimalFromUnits(units, scale);
          await manager.query('UPDATE commitment SET returned_quantity=returned_quantity+$2::numeric,version=version+1 WHERE id=$1',
            [line.commitment_id, quantity]);
          await manager.query(
            `INSERT INTO stock_movement(balance_id,movement_type,delta_on_hand,delta_reserved,commitment_id,supply_return_id,operation_ref,actor_user_id)
             VALUES($1,'RETURN',$2::numeric,0,$3,$4,$5,$6)`,
            [line.balance_id, quantity, line.commitment_id, id, `SUPPLY_RETURN:${id}:${line.commitment_id}`, session.userId],
          );
          returned += 1;
          auditLines.push({ item_id: line.item_id, quantity });
        }
        if (!returned) throw new AppError('STATE_TRANSITION_INVALID', { status: 409,
          userMessage: 'Không còn hàng chưa giao để nhận lại.' });
        const [confirmedRows] = await manager.query(
          `UPDATE supply_return SET status='CONFIRMED',confirmed_by=$2,confirmed_at=now(),version=version+1
            WHERE id=$1 AND status='REQUESTED' RETURNING *`, [id, session.userId],
        ) as [ReturnRow[], number];
        const confirmed = confirmedRows?.[0];
        if (!confirmed) throw new AppError('VERSION_CONFLICT', { status: 409 });
        await manager.query('UPDATE supply_request SET version=version+1,updated_at=now() WHERE id=$1', [row.supply_request_id]);
        await writeSupplyAudit(manager, session.userId, 'SUPPLY_RETURN_CONFIRMED', row.supply_request_id,
          { return_id: id, status: 'REQUESTED' }, { return_id: id, status: 'CONFIRMED', lines: auditLines });
        return { status: 200, value: this.view(confirmed), resource: { type: 'supply_return', id } };
      },
      replay: async (manager, resource) => this.view(await this.read(manager, resource!.id)),
    });
  }
}
