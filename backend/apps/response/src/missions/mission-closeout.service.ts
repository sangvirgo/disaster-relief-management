import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import type { DataSource } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { RequestResolutionService } from '../resolution/request-resolution.service';
import { RequestResolutionStateService } from '../resolution/request-resolution-state.service';
import { MissionRoutingService } from './mission-routing.service';

@Injectable()
export class MissionCloseoutService {
  constructor(
    private readonly routing: MissionRoutingService,
    private readonly resolutions: RequestResolutionService,
    private readonly states: RequestResolutionStateService,
    @InjectDataSource() private readonly db: DataSource,
  ) {}

  async closeout(id: string, expectedVersion: number, key: string, request: Request) {
    const view = await this.routing.route(id, request);
    if (!view.can_closeout) throw new AppError('FORBIDDEN', { status: 403 });
    if (view.version !== expectedVersion) throw new AppError('VERSION_CONFLICT', { status: 409 });
    if (!['COMPLETED', 'PARTIALLY_COMPLETED'].includes(view.status))
      throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
    const items = [];
    // Only completed stops close. A failed SOS returns to the queue and remains open for another team.
    for (const stop of view.stops.filter((s: {kind: string; status: string}) => s.kind === 'SOS' && s.status === 'COMPLETED')) {
      const requestId = String(stop.request_id);
      const commandKey = (stage: string) => {
        const hash = createHash('sha256').update(`${key}:${id}:${requestId}:${stage}`).digest('hex');
        return `${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-8${hash.slice(17,20)}-${hash.slice(20,32)}`;
      };
      try {
        let [row] = await this.db.query('SELECT id,status,version,work_cycle,needs_rescue FROM assistance_request WHERE id=$1', [requestId]);
        if (!row || Number(row.work_cycle) !== Number(stop.work_cycle))
          throw new AppError('VERSION_CONFLICT', { status: 409 });
        if (stop.deferred_supply && !['CLOSED', 'RESOLVED', 'RESOLVING'].includes(row.status)) {
          items.push({ request_id: requestId, status: 'BLOCKED', code: 'CYCLE_NOT_SETTLED',
            message: 'Còn thiếu hàng. Hãy giao bổ sung hoặc xác nhận nhu cầu đã kết thúc trong hồ sơ SOS.' });
          continue;
        }
        if (!['CLOSED', 'RESOLVED', 'RESOLVING'].includes(row.status)) {
          // A follow-up delivery can belong to either a rescue or a goods-only SOS.
          const basis = row.needs_rescue === false ? 'SUPPLY_ONLY' : 'RESCUE_COMPLETED';
          await this.resolutions.resolve(requestId, {
            expected_version: Number(row.version), outcome_basis: basis,
            resolution_reason: 'Điều phối viên kết thúc xử lý nhiệm vụ, xác nhận kết quả tại SOS: ' + (stop.outcome_note || 'Đã hoàn thành hỗ trợ.'),
            close_after_resolution: true,
          }, commandKey('resolve:' + basis), request);
          [row] = await this.db.query('SELECT id,status,version,work_cycle FROM assistance_request WHERE id=$1', [requestId]);
        }
        if (row.status === 'RESOLVED') {
          await this.states.close(requestId, { expected_version: Number(row.version) }, commandKey('close'), request);
          row.status = 'CLOSED';
        }
        items.push({ request_id: requestId, status: row.status });
      } catch (cause) {
        if (!(cause instanceof AppError)) throw cause;
        items.push({ request_id: requestId, status: 'BLOCKED', code: cause.code,
          message: cause.userMessage || 'SOS chưa đủ điều kiện kết thúc. Kiểm tra nhiệm vụ khác, bổ sung hồ sơ và hàng chưa quyết toán.' });
      }
    }
    return { mission_id: id, items, closed: items.filter(s => s.status === 'CLOSED').length,
      pending: items.filter(s => s.status === 'RESOLVING').length,
      blocked: items.filter(s => s.status === 'BLOCKED').length };
  }
}
