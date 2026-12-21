import { lockTopUpRequests, topUpSupplyRequests } from '../supply-requests/supply-reservation';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import type { Request } from 'express';
import { AppError } from '@c48/technical/errors/errors';
import { IdempotencyService } from '@c48/technical/idempotency/idempotency';
import { requireIdempotencyKey } from '@c48/technical/http/response-headers';
import { LogisticsSessionService } from '../auth/logistics-session.service';
import { quantityUnits } from '../common/quantity';
import { actions, actorScope, count, invalid, reconcile, type Scope, type Transfer } from './transfer-rules';
import { readEvents, readLines, writeMovement } from './transfer-ledger';
import { TransferRoutingService } from './transfer-routing.service';
import { RequestTransferDto, TransferCommandDto, TransferQueryDto } from './transfers.dto';
import { checkHandover, handoverError, revealHandover, revealStage, transferRequestHash, transitionHandover } from './transfer-handover';
import { loadWarehouseInput, readReplenishmentParameters } from '../supply-gaps/replenishment-input';
import { calculateWarehouseGaps } from '../supply-gaps/supply-gap.calculator';
import { selectSources } from './transfer-split';

const select = `SELECT t.*,src.name AS source_name,dst.name AS destination_name,
  COALESCE(t.root_code,t.code) AS group_code,
  (SELECT count(*)::int FROM stock_transfer sibling WHERE
     COALESCE(sibling.root_code,sibling.code)=COALESCE(t.root_code,t.code)) AS split_count
  FROM stock_transfer t
  JOIN warehouse dst ON dst.id=t.destination_warehouse_id LEFT JOIN warehouse src ON src.id=t.source_warehouse_id`;
const visible = `($1::boolean OR ($2::boolean AND t.issued_by IS NOT NULL)
  OR t.destination_warehouse_id=ANY($3::uuid[]) OR t.source_warehouse_id=ANY($3::uuid[])
  OR t.team_id=ANY($4::uuid[]))`;
const params = (s: Scope) => [s.manager, s.coordinator, s.warehouses, s.teams];
// Only one unread badge per slip and account. Each new handover makes the slip visible again.
const relevant = `(
  ($1 AND t.status IN ('REQUESTED','DISCREPANCY'))
  OR ($2 AND t.status='RESERVED')
  OR (t.team_id=ANY($4::uuid[]) AND t.status IN ('ASSIGNED','IN_TRANSIT'))
  OR (t.source_warehouse_id=ANY($3::uuid[]) AND
      (t.status IN ('SELECTED','ASSIGNED','ACCEPTED','PICKED_UP','DISCREPANCY')))
  OR (t.destination_warehouse_id=ANY($3::uuid[]) AND
      t.status IN ('RESERVED','ASSIGNED','ACCEPTED','IN_TRANSIT','ARRIVED'))
)`;
const unread = (user: string) => `(${relevant} AND NOT EXISTS (
  SELECT 1 FROM transfer_read_state r WHERE r.user_id=${user} AND r.transfer_id=t.id AND r.seen_version>=t.version))`;
function forbidden(): never {
  throw new AppError('FORBIDDEN', { status: 403 });
}
function view(t: Transfer, s: Scope) {
  return { ...t, reference: t.received_by ? t.reference : null, actions: actions(t, s), can_reveal: revealStage(t,s) };
}

@Injectable()
export class TransfersService implements OnModuleInit, OnModuleDestroy {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly sessions: LogisticsSessionService,
    private readonly idem: IdempotencyService,
    private readonly routing: TransferRoutingService,
  ) {}

  // Persist release intent in the same commit as rejection, cancellation or receipt.
  // Response release is idempotent and scoped to the exact assignment.
  private timer?: NodeJS.Timeout;
  onModuleInit() {
    this.timer = setInterval(() => void this.flushReleases().catch(() => undefined), 30000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  private async flushReleases(id?: string) {
    const rows = (await this.db.query('SELECT * FROM transfer_release WHERE ($1::uuid IS NULL OR transfer_id=$1) LIMIT 30', [
      id ?? null,
    ])) as { transfer_id: string; team_id: string }[];
    for (const r of rows) {
      // Claim each pending release once. Rollback restores it for the next poll.
      // A second poll must never release a subsequent assignment of the same team.
      await this.db.transaction(async (db) => {
        const [claim] = await db.query('SELECT id FROM stock_transfer WHERE id=$1 FOR UPDATE SKIP LOCKED', [r.transfer_id]);
        if (!claim) return;
        const [pending] = await db.query('SELECT team_id FROM transfer_release WHERE transfer_id=$1 AND team_id=$2', [
          r.transfer_id,
          r.team_id,
        ]);
        if (!pending) return;
        await this.routing.release(r.transfer_id, r.team_id);
        await db.query('DELETE FROM transfer_release WHERE transfer_id=$1 AND team_id=$2', [r.transfer_id, r.team_id]);
      });
    }
  }

  private async scope(req: Request) {
    const session = await this.sessions.require(req);
    const teams = session.grants.some((g) => g.role_code === 'VOLUNTEER') ? await this.routing.teamForLeader(session.userId) : [];
    const s = actorScope(session, teams);
    if (!s.manager && !s.coordinator && !teams.length && !s.warehouses.length && !session.grants.some((g) => g.role_code === 'VOLUNTEER'))
      forbidden();
    return s;
  }

  async pending(req: Request) {
    const s = await this.scope(req);
    const [row] = await this.db.query(`SELECT count(*)::int AS count FROM stock_transfer t
      WHERE ${visible} AND ${unread('$5')}`, [...params(s), s.user]);
    return row;
  }

  async seen(req: Request, id: string, version: number) {
    const s = await this.scope(req);
    // A delayed acknowledgement can never consume a later arrival notice.
    const rows = await this.db.query(`INSERT INTO transfer_read_state (user_id,transfer_id,seen_version)
      SELECT $6,t.id,$7::int FROM stock_transfer t WHERE ${visible} AND t.id=$5 AND t.version>=$7
      ON CONFLICT (user_id,transfer_id) DO UPDATE
      SET seen_version=greatest(transfer_read_state.seen_version,EXCLUDED.seen_version)
      RETURNING seen_version`, [...params(s),id,s.user,version]);
    if (!rows.length) throw new AppError('NOT_FOUND',{status:404});
    return rows[0];
  }

  async list(req: Request, q: TransferQueryDto) {
    const s = await this.scope(req);
    const limit = q.limit ?? 50;
    const rows = (await this.db.query(
      `SELECT t.*, ${unread('$9')} AS unread FROM (${select} WHERE ${visible}
      AND ($5::text IS NULL OR t.status=$5) AND ($6::text IS NULL OR t.code=$6)
      AND ($7::uuid IS NULL OR (t.updated_at,t.id)<(SELECT updated_at,id FROM stock_transfer WHERE id=$7))
      ORDER BY t.updated_at DESC,t.id DESC LIMIT $8) t ORDER BY t.updated_at DESC,t.id DESC`,
      [...params(s), q.status || null, q.q?.trim().toUpperCase() || null, q.cursor ?? null, limit + 1,s.user],
    )) as Transfer[];
    const more = rows.length > limit;
    if (more) rows.pop();
    const [lines, timelines] = await Promise.all([
      readLines(
        this.db.manager,
        rows.map((r) => r.id),
      ),
      readEvents(this.db.manager, rows),
    ]);
    return {
      items: rows.map((r) => view({ ...r, lines: lines.get(r.id)!, ...timelines.get(r.id) }, s)),
      more,
      ...(more ? { cursor: rows.at(-1)!.id } : {}),
    };
  }

  private async load(db: EntityManager, id: string, s: Scope, lock = false) {
    const [row] = (await db.query(`${select} WHERE t.id=$5 AND ${visible} ${lock ? 'FOR UPDATE OF t' : ''}`, [
      ...params(s),
      id,
    ])) as Transfer[];
    if (!row) throw new AppError('NOT_FOUND', { status: 404 });
    row.lines = (await readLines(db, [id])).get(id)!;
    if (!lock) Object.assign(row, (await readEvents(db, [row])).get(id));
    return row;
  }

  async detail(req: Request, id: string) {
    const s = await this.scope(req);
    return view(await this.load(this.db.manager, id, s), s);
  }

  async handoverCode(req: Request, id: string) {
    const s = await this.scope(req);
    return this.db.transaction(async db => {
      const row = await this.load(db,id,s,true);
      return revealHandover(db,row,s);
    });
  }

  async candidates(req: Request, id: string, action: 'source' | 'assign') {
    const t = await this.detail(req, id);
    if (!t.actions.includes(action)) forbidden();
    return {
      items:
        action === 'source'
          ? await this.routing.sources(t.destination_warehouse_id, t.lines)
          : await this.routing.teams(t.source_warehouse_id!),
    };
  }

  async command(
    req: Request & { idempotencyKey?: string },
    id: string | null,
    action: string,
    dto: RequestTransferDto | TransferCommandDto,
  ) {
    const s = await this.scope(req);
    if (!/^(create|source|issue|decline|assign|accept|reject|pickup|dispatch|arrive|receive|resolve|cancel)$/.test(action))
      invalid('Thao tác điều chuyển không hợp lệ.');
    const key = requireIdempotencyKey(req);
    const cmd = dto as TransferCommandDto;
    const prepared =
      id && s.coordinator && action === 'assign' && cmd.team_id
        ? await this.prepareAssignment(id, cmd.team_id, cmd.expected_version)
        : false;
    try {
      const result = await this.idem.execute<Record<string, unknown>>(this.db, {
        key,
        scopeKey: 'user:' + s.user,
        command: 'logistics.transfer.' + action,
        requestHash: transferRequestHash(id,cmd),
        databaseErrorMappings: { check: { stock_balance_check: 'INSUFFICIENT_STOCK' } },
        execute: async (db) => {
          let row: Transfer;
          let before: string | null = null;
          if (!id) row = await this.create(db, dto as RequestTransferDto, s);
          else {
            row = await this.load(db, id, s, true);
            if (row.version !== cmd.expected_version) throw new AppError('VERSION_CONFLICT', { status: 409 });
            if (!actions(row, s).includes(action)) forbidden();
            before = row.status;
            if (action === 'pickup' || action === 'receive') {
              const status = await checkHandover(db,row,action,cmd);
              if (status !== 200) return { status, value: {}, resource: {type:'stock_transfer',id} };
            }
            if (action === 'assign' && cmd.team_id) {
              const pending =
                prepared && (await db.query('SELECT 1 FROM transfer_release WHERE transfer_id=$1 AND team_id=$2', [id, cmd.team_id]));
              if (!pending || !pending.length)
                throw new AppError('STATE_TRANSITION_INVALID', {
                  status: 409,
                  userMessage: 'Đang đồng bộ phân công vận chuyển. Vui lòng thử lại.',
                });
              // Only a committed assignment consumes the release intent. A crash restores it.
              await db.query('DELETE FROM transfer_release WHERE transfer_id=$1 AND team_id=$2', [id, cmd.team_id]);
            }
            await this.apply(db, row, s, action, cmd);
            await transitionHandover(db,row,action);
            await db.query(
              `UPDATE stock_transfer SET status=$2,source_warehouse_id=$3,team_id=$4,team=$5,
              carrier_name=$6,contact=$7,reference=$8,reason=$9,issued_by=$10,dispatched_by=$11,received_by=$12,
              version=version+1,updated_at=clock_timestamp() WHERE id=$1`,
              [
                row.id,
                row.status,
                row.source_warehouse_id,
                row.team_id,
                row.team,
                row.carrier_name,
                row.contact,
                row.reference,
                row.reason,
                row.issued_by,
                row.dispatched_by,
                row.received_by,
              ],
            );
            row = await this.loadUnscoped(db, row.id);
          }
          await db.query(
            `INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,before_state,after_state,reason)
             VALUES($1,$2,'stock_transfer',$3,$4,$5,$6)`,
            [
              s.user,
              'TRANSFER_' + action.toUpperCase(),
              row.id,
              before ? { status: before } : null,
              {
                status: row.status,
                version: row.version,
                team_id: row.team_id,
                source: row.source_warehouse_id,
                destination: row.destination_warehouse_id,
                lines: row.lines,
              },
              row.reason,
            ],
          );
          Object.assign(row, (await readEvents(db, [row])).get(row.id));
          return { value: view(row, s), status: id ? 200 : 201, resource: { type: 'stock_transfer', id: row.id } };
        },
        replay: async (db, ref, status) => status >= 400 ? {} : view(await this.load(db, ref!.id, s), s),
      });
      if (result.status >= 400) throw handoverError(result.status);
      if (id && ['reject', 'receive', 'cancel'].includes(action)) await this.flushReleases(id).catch(() => undefined);
      return result;
    } catch (err) {
      if (id && prepared) await this.flushReleases(id).catch(() => undefined);
      throw err;
    }
  }

  private async loadUnscoped(db: EntityManager, id: string) {
    const [row] = (await db.query(select + ' WHERE t.id=$1', [id])) as Transfer[];
    row!.lines = (await readLines(db, [id])).get(id)!;
    return row!;
  }

  // Stage compensation before locking a Response team. Stale/repeated commands still go
  // through the idempotency service so an already committed key can be replayed.
  private async prepareAssignment(id: string, teamId: string, version: number): Promise<boolean> {
    return this.db.transaction(async (db) => {
      const [current] = await db.query("SELECT id FROM stock_transfer WHERE id=$1 AND version=$2 AND status='RESERVED' FOR UPDATE", [
        id,
        version,
      ]);
      if (!current) return false;
      const [created] = await db.query(
        'INSERT INTO transfer_release(transfer_id,team_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING transfer_id',
        [id, teamId],
      );
      return !!created;
    });
  }

  private async create(db: EntityManager, d: RequestTransferDto, s: Scope) {
    if (!s.warehouses.includes(d.destination_warehouse_id)) forbidden();
    const [warehouse] = await db.query("SELECT id FROM warehouse WHERE id=$1 AND status='ACTIVE' FOR SHARE", [d.destination_warehouse_id]);
    if (!warehouse) invalid('Kho nhận không hoạt động.');
    const items = (await db.query(
      `SELECT i.id,u.scale FROM item i JOIN unit u ON i.unit_code=u.code
      WHERE i.id=ANY($1::uuid[]) AND i.status='ACTIVE' FOR SHARE OF i`,
      [d.lines.map((l) => l.item_id)],
    )) as { id: string; scale: number }[];
    if (items.length !== d.lines.length) invalid('Mỗi vật phẩm phải đang hoạt động và chỉ xuất hiện một lần.');
    const [created] = await db.query('INSERT INTO stock_transfer(destination_warehouse_id,created_by,note) VALUES($1,$2,$3) RETURNING id', [
      d.destination_warehouse_id,
      s.user,
      d.note?.trim() || null,
    ]);
    for (const line of d.lines) {
      const item = items.find((i) => i.id === line.item_id);
      if (!item) invalid('Vật phẩm không hợp lệ.');
      count(line.quantity, Number(item.scale));
      await db.query('INSERT INTO stock_transfer_line(transfer_id,item_id,quantity) VALUES($1,$2,$3)', [
        created.id,
        item.id,
        line.quantity,
      ]);
    }
    return this.load(db, created.id, s);
  }

  private async apply(db: EntityManager, t: Transfer, s: Scope, action: string, d: TransferCommandDto) {
    const reason = d.reason?.trim();
    if (['cancel', 'resolve', 'reject', 'decline'].includes(action)) {
      if (!reason) invalid('Vui lòng nhập lý do.');
      t.reason = reason;
    }
    if (action === 'issue' || action === 'dispatch') {
      const warehouses = await db.query("SELECT id FROM warehouse WHERE id=ANY($1::uuid[]) AND status='ACTIVE' ORDER BY id FOR SHARE", [
        [t.source_warehouse_id, t.destination_warehouse_id],
      ]);
      if (warehouses.length !== 2) invalid('Kho xuất hoặc kho nhận đã ngừng hoạt động.');
      const items = await db.query("SELECT id FROM item WHERE id=ANY($1::uuid[]) AND status='ACTIVE' ORDER BY id FOR SHARE", [
        t.lines.map((line) => line.item_id),
      ]);
      if (items.length !== t.lines.length) invalid('Có vật phẩm đã ngừng sử dụng. Vui lòng kiểm tra lại phiếu.');
    }
    if (['issue', 'pickup', 'receive'].includes(action)) {
      if (!d.lines || t.lines.length !== d.lines.length) invalid('Vui lòng kiểm đếm đủ các vật phẩm trong phiếu.');
      const topUp = action === 'receive'
        ? await lockTopUpRequests(db, t.destination_warehouse_id, t.lines.map(line => line.item_id)) : [];
      let difference = false;
      for (const l of t.lines) {
        const entry = d.lines.find((v) => v.item_id === l.item_id);
        if (!entry) invalid('Vật phẩm không khớp với phiếu.');
        const value = entry.quantity;
        const units = count(value, l.unit_scale, action !== 'issue', Boolean(t.supply_gap_id));
        if (action === 'issue') {
          if (units > quantityUnits(l.quantity, l.unit_scale)) invalid('Không thể cấp vượt số lượng đề nghị.');
          l.issued_quantity = value;
          await db.query('UPDATE stock_transfer_line SET issued_quantity=$2 WHERE id=$1', [l.id, value]);
          await writeMovement(db, t, l, s.user, 'RESERVE');
        } else if (action === 'pickup') {
          difference ||= units !== quantityUnits(l.issued_quantity!, l.unit_scale);
          await db.query('UPDATE stock_transfer_line SET team_quantity=$2 WHERE id=$1', [l.id, value]);
        } else {
          Object.assign(l, reconcile(l, value, entry.damaged_quantity ?? '0', Boolean(t.supply_gap_id)));
          difference ||= Number(l.lost_quantity) > 0 || Number(l.damaged_quantity) > 0;
          await db.query('UPDATE stock_transfer_line SET received_quantity=$2,damaged_quantity=$3,lost_quantity=$4 WHERE id=$1', [
            l.id,
            l.received_quantity,
            l.damaged_quantity,
            l.lost_quantity,
          ]);
          await writeMovement(db, t, l, s.user, 'TRANSFER_IN');
        }
      }
      if (action === 'issue') {
        // RESERVE has locked the balances. Check the remainder once, including concurrent issues.
        // Throwing here rolls back the entire slip, including its ledger entries.
        const ids = t.lines.map(line => line.item_id);
        const policy = await readReplenishmentParameters(db);
        const input = await loadWarehouseInput(db, t.source_warehouse_id!, policy, new Date(), ids);
        const { positions } = calculateWarehouseGaps(input);
        if (ids.some(id => (positions.get(id)?.spare ?? -1n) < 0n)) {
          throw new AppError('INSUFFICIENT_STOCK', { status: 409,
            userMessage: 'Kho cần giữ hàng cho nhu cầu tại chỗ và mức tồn tối thiểu. Vui lòng giảm số lượng cấp hoặc chọn lại kho.' });
        }
        t.issued_by = s.user;
        t.status = 'RESERVED';
      } else if (action === 'pickup') {
        t.status = difference ? 'ACCEPTED' : 'PICKED_UP';
        t.reason = difference ? 'Số lượng đội nhận chưa khớp. Vui lòng kiểm đếm lại.' : null;
      } else {
        if (difference && !reason) invalid('Vui lòng ghi rõ nguyên nhân chênh lệch hoặc tình trạng chưa xác định.');
        t.received_by = s.user;
        t.reason = reason || null;
        t.status = difference ? 'DISCREPANCY' : 'RECEIVED';
        await topUpSupplyRequests(db, t.destination_warehouse_id,
          t.lines.map(line => ({ ...line, quantity: line.received_quantity! })), s.user, topUp);
      }
    }
    if (t.team_id && ['reject', 'cancel', 'receive'].includes(action)) {
      await db.query('INSERT INTO transfer_release VALUES($1,$2)', [t.id, t.team_id]);
    }
    switch (action) {
      case 'source': {
        const candidates = await this.routing.sources(t.destination_warehouse_id, t.lines, db);
        await selectSources(db,t,d,candidates,s.user);
        break;
      }
      case 'decline':
        t.source_warehouse_id = null;
        t.status = 'REQUESTED';
        break;
      case 'assign':
        if ((await db.query('SELECT 1 FROM transfer_release WHERE transfer_id=$1', [t.id])).length)
          throw new AppError('STATE_TRANSITION_INVALID', { status: 409, userMessage: 'Đang giải phóng đội cũ. Vui lòng thử lại sau.' });
        if (d.team_id) {
          t.team = await this.routing.assign(t.id, d.team_id);
          t.team_id = t.team.id;
          t.status = 'ASSIGNED';
        } else {
          if (!d.carrier_name?.trim() || !d.contact?.trim()) invalid('Vui lòng ghi rõ đơn vị vận chuyển và người liên hệ.');
          t.carrier_name = d.carrier_name.trim();
          t.contact = d.contact.trim();
          t.status = 'ACCEPTED';
        }
        t.reason = null;
        break;
      case 'accept':
        t.status = 'ACCEPTED';
        break;
      case 'reject':
        t.team = null;
        t.team_id = null;
        t.status = 'RESERVED';
        await db.query('UPDATE stock_transfer_line SET team_quantity=NULL WHERE transfer_id=$1', [t.id]);
        break;
      case 'dispatch':
        if (!t.team_id && !d.reference?.trim()) invalid('Vui lòng nhập số chứng từ bàn giao.');
        t.reference = t.team_id ? null : d.reference!.trim();
        for (const l of t.lines) await writeMovement(db, t, l, s.user, 'TRANSFER_OUT');
        t.dispatched_by = s.user;
        t.status = 'IN_TRANSIT';
        break;
      case 'arrive':
        t.status = 'ARRIVED';
        break;
      case 'resolve':
        t.status = 'RECONCILED';
        break;
      case 'cancel':
        if (t.issued_by) for (const l of t.lines) await writeMovement(db, t, l, s.user, 'RELEASE');
        t.status = 'CANCELLED';
        break;
    }
  }
}
