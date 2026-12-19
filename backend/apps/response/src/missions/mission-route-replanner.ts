import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import type { DataSource, EntityManager } from 'typeorm';
import { RoadRouter } from './road-router';
import { checkedRoad, arrivalForecast } from './rescue-order';
import { optimizeRoute, type RoutePoint } from './route-optimizer';
import { finishedStop, routedOutcome } from './mission-route-state';

type SupplyPlan = { warehouse: { id: string }; targets: { request_id: string; work_cycle: number; lines: unknown[] }[] };
type Plan = { stops: (RoutePoint & { sequence: number })[]; supply_plan?: SupplyPlan | null; [key: string]: unknown };
type Mission = { id: string; team_id: string; version: number; route_revision: number; route_plan: Plan; route_attempts: number };
type Stop = {
  completed_at: Date | null;
  id: string;
  request_id: string | null;
  warehouse_id: string | null;
  kind: 'SOS' | 'WAREHOUSE';
  status: string;
  priority: string | null;
  sequence: number;
  version: number;
  location: { latitude: number; longitude: number };
};

@Injectable()
export class MissionRouteReplanner {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly roads: RoadRouter,
  ) {}
  async enqueue(manager: EntityManager, id: string) {
    await manager.query(
      `UPDATE mission SET route_state='QUEUED',route_error=NULL,route_claim_token=NULL,route_attempts=0,route_retry_at=NULL WHERE id=$1`,
      [id],
    );
  }
  async tick(): Promise<boolean> {
    const token = randomUUID();
    const [rows] = (await this.db.query(
      `UPDATE mission SET route_state='COMPUTING',route_claim_token=$1,route_claimed_at=now(),route_attempts=route_attempts+1
      WHERE id=(SELECT id FROM mission WHERE is_routed AND status IN ('ACCEPTED','EN_ROUTE','ON_SCENE')
      AND ((route_state='QUEUED' AND (route_retry_at IS NULL OR route_retry_at<=now())) OR (route_state='COMPUTING' AND route_claimed_at<now()-interval '3 minutes'))
      ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`,
      [token],
    )) as [Mission[], number];
    const mission = rows[0];
    if (!mission) return false;
    try {
      const [position] = await this.db.query(
        `SELECT ST_Y(location::geometry) AS latitude,ST_X(location::geometry) AS longitude,captured_at FROM team_position
        WHERE team_id=$1 AND captured_at BETWEEN now()-interval '30 minutes' AND now()`,
        [mission.team_id],
      );
      const stops = (await this.db.query('SELECT * FROM mission_stop WHERE mission_id=$1 ORDER BY sequence', [mission.id])) as Stop[];
      // A team that just completed an SOS is standing there; that beats an older (or missing) position report.
      const [served] = stops
        .filter((s) => s.kind === 'SOS' && s.status === 'COMPLETED' && s.completed_at)
        .sort((a, b) => b.completed_at!.getTime() - a.completed_at!.getTime());
      const origin =
        served && (!position || served.completed_at! > position.captured_at)
          ? { ...served.location, captured_at: served.completed_at }
          : position;
      if (!origin) throw new Error('ROUTE_ORIGIN_REQUIRED');
      let active = stops.filter((s) => !finishedStop(s.status));
      const targets = (mission.route_plan.supply_plan?.targets || []).filter((t) => active.some((s) => s.request_id === t.request_id));
      const warehouse = active.find((s) => s.kind === 'WAREHOUSE');
      const skippedWarehouse = warehouse && !targets.length ? warehouse : undefined;
      if (skippedWarehouse) active = active.filter((s) => s.id !== skippedWarehouse.id);
      const points = active.map((s) => ({
        ...mission.route_plan.stops?.find(p => p.id === (s.request_id || s.warehouse_id)),
        id: s.request_id || s.warehouse_id!,
        kind: s.kind,
        priority: s.priority,
        ...s.location,
        needsPickup: !!warehouse && !skippedWarehouse && s.kind === 'SOS' && targets.some((t) => t.request_id === s.request_id),
      }));
      if (!points.length) {
        await this.db.transaction(async manager=>{
          await manager.query('SELECT id FROM assistance_request WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[stops.flatMap(s=>s.request_id?[s.request_id]:[])]);
          const [current]=await manager.query('SELECT * FROM mission WHERE id=$1 FOR UPDATE',[mission.id]);
          if(current.route_claim_token!==token)return;
          if(current.version!==mission.version){
            await this.enqueue(manager,mission.id);
            return;
          }
          if(skippedWarehouse) {
            await manager.query(`UPDATE mission_stop SET status='CANCELLED',outcome_note='Không còn SOS cần lấy hàng tại kho này.',version=version+1,completed_at=now() WHERE id=$1`,[skippedWarehouse.id]);
            await manager.query(`INSERT INTO mission_stop_event(mission_id,stop_id,actor_user_id,from_status,to_status,note)
              SELECT $1,$2,coordinator_user_id,$3,'CANCELLED','Không còn SOS cần lấy hàng tại kho này.' FROM mission WHERE id=$1`,[mission.id,skippedWarehouse.id,skippedWarehouse.status]);
          }
          const result=routedOutcome(stops);
          await manager.query(`UPDATE mission SET status=$2,route_state='READY',route_error=NULL,version=version+1 WHERE id=$1`,[mission.id,result]);
          await manager.query(`INSERT INTO mission_event(mission_id,actor_user_id,from_status,to_status,reason)
            SELECT id,coordinator_user_id,$2,$3,'Đã xử lý hết các điểm SOS; không còn nhu cầu ghé kho.' FROM mission WHERE id=$1`,[mission.id,current.status,result]);
        });
        return true;
      }
      // Preserve an already started leg; after a failed stop every remaining stop is PENDING.
      const pinned = active.some((s) => ['EN_ROUTE', 'ON_SCENE'].includes(s.status));
      const normalCompletion = served && !stops.some(s => ['FAILED', 'CANCELLED'].includes(s.status));
      // Only pending pure rescue routes with persisted windows can be
      // re-optimized after a normal completion. Keep legacy and pickup flows intact.
      const timed = points.every(p => p.needs_rescue && p.rescue_window && !p.needsPickup && !p.deferred_supply);
      const refresh = !pinned && points.length > 1 && (timed || !normalCompletion);
      const result = refresh ? optimizeRoute(points, await this.roads.matrix([origin, ...points]), timed) : null;
      const proposed = result?.rescueStops ?? result?.order.map(i => points[i]!) ?? points;
      const { chosen, road } = await checkedRoad(proposed, result?.baseline, path => this.roads.route([origin, ...path]));
      const ordered = chosen.map(p => active[points.findIndex(q => q.id === p.id)]!);
      await this.db.transaction(async (manager) => {
        await manager.query('SELECT id FROM assistance_request WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [
          stops.flatMap((s) => (s.request_id ? [s.request_id] : [])),
        ]);
        const [current] = await manager.query('SELECT * FROM mission WHERE id=$1 FOR UPDATE', [mission.id]);
        if (current.route_claim_token !== token) return;
        const latest = (await manager.query('SELECT id,version FROM mission_stop WHERE mission_id=$1 ORDER BY id FOR UPDATE', [
          mission.id,
        ])) as { id: string; version: number }[];
        if (current.version !== mission.version || latest.some((s) => stops.find((old) => old.id === s.id)?.version !== s.version)) {
          await manager.query(`UPDATE mission SET route_state='QUEUED',route_claim_token=NULL WHERE id=$1`, [mission.id]);
          return;
        }
        await manager.query(`INSERT INTO mission_route_revision(mission_id,revision,plan) VALUES($1,$2,$3::jsonb) ON CONFLICT DO NOTHING`, [
          mission.id,
          mission.route_revision,
          JSON.stringify(mission.route_plan),
        ]);
        if (skippedWarehouse) {
          await manager.query(
            `UPDATE mission_stop SET status='CANCELLED',outcome_note='Không còn SOS cần lấy hàng tại kho này.',version=version+1,completed_at=now() WHERE id=$1`,
            [skippedWarehouse.id],
          );
          await manager.query(
            `INSERT INTO mission_stop_event(mission_id,stop_id,actor_user_id,from_status,to_status,note)
            SELECT $1,$2,coordinator_user_id,$3,'CANCELLED','Không còn SOS cần lấy hàng tại kho này.' FROM mission WHERE id=$1`,
            [mission.id, skippedWarehouse.id, skippedWarehouse.status],
          );
        }
        const done = stops.filter((s) => finishedStop(s.status) || s.id === skippedWarehouse?.id);
        const all = [...done, ...ordered];
        for (const [i, s] of all.entries())
          if (s.sequence !== i + 1) await manager.query('UPDATE mission_stop SET sequence=$2,version=version+1 WHERE id=$1', [s.id, i + 1]);
        const plan = {
          ...road,
          origin,
          calculated_at: new Date().toISOString(),
          supply_plan: mission.route_plan.supply_plan ? { ...mission.route_plan.supply_plan, targets } : null,
          stops: arrivalForecast(chosen, road.legs).map((point, i) => ({ ...point, sequence: done.length + i + 1 })),
        };
        await manager.query(`INSERT INTO mission_route_revision(mission_id,revision,plan) VALUES($1,$2,$3::jsonb)`, [
          mission.id,
          mission.route_revision + 1,
          JSON.stringify(plan),
        ]);
        await manager.query(
          `UPDATE mission SET route_plan=$2::jsonb,route_state='READY',route_error=NULL,route_revision=route_revision+1,version=version+1 WHERE id=$1`,
          [mission.id, JSON.stringify(plan)],
        );
      });
    } catch (cause) {
      const code = cause instanceof Error && /^[A-Z_]+$/.test(cause.message) ? cause.message : 'ROUTING_UNAVAILABLE';
      await this.db.query(
        `UPDATE mission SET route_state=CASE WHEN route_attempts<3 AND $3='ROUTING_UNAVAILABLE' THEN 'QUEUED' ELSE 'FAILED' END,
        route_error=$3,route_retry_at=now()+interval '20 seconds',version=version+1 WHERE id=$1 AND route_claim_token=$2`,
        [mission.id, token, code],
      );
    }
    return true;
  }
}
