import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { adoptCycleCampaigns } from '../fulfillment-cycles/cycle-campaign-adoption';
import {extractNeedLines} from '../need-extraction/need-extraction.logic';
import {loadExtractionCatalog,loadExtractionNorms} from '../need-extraction/need-extraction.repository';
import {lockCycle,persistEstimateBatch} from '../needs/need-estimate-batch';
import { AppError } from '@c48/technical/errors/errors';
import { LogisticsServiceTokenGuard } from '../auth/logistics-service-token.guard';
import { LogisticsResponseMissionClient } from '../integrations/response/response-mission.client';
import { chooseWarehouse, loadWarehouseCandidates, lockMissionSupply } from './supply-requests.helpers';
import { quantityUnits, decimalFromUnits } from '../common/quantity';

class SupplyTargetDto {
  @IsOptional() @IsInt() @Min(1) @Max(10000) people_affected?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10000) children_count?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10000) elderly_count?: number;
  @IsOptional() @IsString() @MaxLength(500) relief_items_text?: string;
  @IsUUID() request_id!: string;
  @IsInt() @Min(1) work_cycle!: number;
}
class RouteSupplyPreviewDto {
  @IsUUID() campaign_id!: string;
  @IsNumber() @Min(-90) @Max(90) latitude!: number;
  @IsNumber() @Min(-180) @Max(180) longitude!: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => SupplyTargetDto) requests!: SupplyTargetDto[];
}

@Controller('internal/mission-routing')
@UseGuards(LogisticsServiceTokenGuard)
export class MissionSupplyRoutingController {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly missions: LogisticsResponseMissionClient,
  ) {}
  @Post('preview')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async preview(@Body() dto: RouteSupplyPreviewDto) {
    const targets: { request_id: string; work_cycle: number; lines: { item_id: string; quantity: string; scale: number }[] }[] = [];
    const totals = new Map<string, { units: bigint; scale: number }>();
    for (const target of dto.requests) {
      // Route preparation must not wait for the five-minute extraction sweep.
      // These are approved Response facts; this creates proposals, never confirms or reserves goods.
      if(target.people_affected){
        const [existing]=await this.db.query(`SELECT 1 FROM fulfillment_cycle c JOIN relief_need n ON n.cycle_id=c.id WHERE c.request_id=$1 AND c.work_cycle=$2 LIMIT 1`,[target.request_id,target.work_cycle]);
        if(!existing){
          const [catalog,norms]=await Promise.all([loadExtractionCatalog(this.db),loadExtractionNorms(this.db)]);
          const extraction=await extractNeedLines({text:target.relief_items_text,catalog,norms},{gemini:null,takeGeminiQuota:async()=>false});
          await this.db.transaction(async manager=>{
            const admission={request_id:target.request_id,work_cycle:target.work_cycle,campaign_id:dto.campaign_id,people_affected:target.people_affected!,children_count:target.children_count ?? 0,elderly_count:target.elderly_count ?? 0};
            const cycle=await lockCycle(manager,admission);
            const found=await manager.query('SELECT 1 FROM relief_need WHERE cycle_id=$1 LIMIT 1',[cycle.id]);
            if(!found.length)await persistEstimateBatch(manager,{admission,lines:extraction.lines,actor:{userId:null,grants:null},extraction:extraction.basis});
          });
        }
      }
      const loadNeeds = async () => (await this.db.query(
        `SELECT n.item_id,n.source,u.scale,(n.requested_quantity-coalesce(sum(cm.delivered_quantity),0)
          -coalesce(sum(cm.quantity-cm.released_quantity-cm.issued_quantity),0))::text AS quantity
        FROM fulfillment_cycle c JOIN relief_need n ON n.cycle_id=c.id JOIN item i ON i.id=n.item_id JOIN unit u ON u.code=i.unit_code
        LEFT JOIN commitment cm ON cm.relief_need_id=n.id WHERE c.request_id=$1 AND c.work_cycle=$2 AND c.campaign_id=$3
          AND c.state='OPEN' AND n.status IN ('OPEN','PARTIALLY_FULFILLED','FULFILLED') AND i.status='ACTIVE'
        GROUP BY n.id,u.code ORDER BY n.item_id`,
        [target.request_id, target.work_cycle, dto.campaign_id],
      )) as { item_id: string; source: string; scale: number; quantity: string }[];
      let rows = await loadNeeds();
      // A proposal may predate campaign attachment. Apply the same guarded adoption as
      // lockCycle before the background sweep has had a chance to copy the campaign.
      if (!rows.length && await adoptCycleCampaigns(this.db, [{ ...target, campaign_id: dto.campaign_id }])) {
        rows = await loadNeeds();
      }
      if (!rows.length)
        throw new AppError('SUPPLY_NEEDS_UNCONFIRMED', {
          status: 409,
          userMessage: 'Đang chuẩn bị đề xuất hàng cho SOS. Vui lòng tính lại tuyến sau ít phút.',
        });
      const lines = rows
        .filter((r) => quantityUnits(r.quantity, Number(r.scale)) > 0n)
        .map((r) => ({ item_id: r.item_id, quantity: r.quantity, scale: Number(r.scale) }));
      if (!lines.length) continue;
      targets.push({ request_id: target.request_id, work_cycle: target.work_cycle, lines });
      for (const line of lines) {
        const previous = totals.get(line.item_id)?.units ?? 0n;
        totals.set(line.item_id, { scale: line.scale, units: previous + quantityUnits(line.quantity, line.scale) });
      }
    }
    if (!targets.length) return { warehouse: null, targets: [] };
    const candidates = await loadWarehouseCandidates(this.db, dto.campaign_id,
      new Map([...totals].map(([itemId, value]) => [itemId, value.scale])),
      { latitude: dto.latitude, longitude: dto.longitude }, 30_000);
    const chosen = chooseWarehouse(
      candidates,
      [...totals].map(([item_id, value]) => ({ item_id, units: value.units })),
    );
    if (!chosen?.location)
      throw new AppError('SUPPLY_NO_STOCK', { status: 409 });
    return {
      // Internal only. Response persists just the selected warehouse and recipient lines.
      candidates: candidates.filter(c => c.location).map(c => ({
        id: c.id, name: c.name, location: c.location,
        available: Object.fromEntries([...c.free].map(([item, units]) =>
          [item, decimalFromUnits(units, totals.get(item)!.scale)])),
      })),
      warehouse: {
        id: chosen.id,
        name: chosen.name,
        location: chosen.location,
      },
      targets: targets.map((t) => ({
        ...t,
        lines: t.lines.map((l) => ({ item_id: l.item_id, quantity: decimalFromUnits(quantityUnits(l.quantity, l.scale), l.scale) })),
      })),
    };
  }
  @Get(':id/pickup-state')
  @Header('Cache-Control', 'no-store')
  async pickup(@Param('id', new ParseUUIDPipe()) id: string) {
    const mission = await this.missions.getMission(id);
    const targets = mission.is_routed ? mission.supply_targets || [] : [{ request_id: mission.request_id }];
    const rows = await this.db.transaction(async (manager) => {
      await lockMissionSupply(manager, id);
      return manager.query(
        `SELECT t.request_id,s.status,t.delivered_at,
        EXISTS (SELECT 1 FROM supply_request_line l JOIN relief_need n ON n.id=l.relief_need_id
          JOIN fulfillment_cycle c ON c.id=n.cycle_id WHERE l.supply_request_id=s.id
          AND c.request_id=t.request_id AND l.requested_quantity>l.reserved_quantity) AS shortfall,
        EXISTS (SELECT 1 FROM supply_request_line l JOIN commitment cm ON cm.id=l.commitment_id
          WHERE l.supply_request_id=s.id AND cm.issued_quantity-cm.delivered_quantity-cm.returned_quantity>0) AS outstanding
      FROM supply_request s
      LEFT JOIN supply_request_target t ON t.supply_request_id=s.id
      WHERE s.mission_id=$1 AND (s.routed_delivery OR s.status='READY') AND s.status IN ('READY','HANDED_OVER') ORDER BY s.created_at DESC`,
        [id],
      );
    });
    return {
      targets: targets.map((t) => ({
        request_id: t.request_id,
        shortfall: rows.some((r: { request_id: string; shortfall: boolean }) => r.request_id === t.request_id && r.shortfall),
        delivered: rows.some((r: { request_id: string; delivered_at: unknown }) => r.request_id === t.request_id && !!r.delivered_at),
      })),
      ready:
        targets.length > 0 &&
        targets.every((t) =>
          rows.some((r: { request_id: string; status: string }) => r.request_id === t.request_id && r.status === 'HANDED_OVER'),
        ),
      unsettled: rows.some((r: { status: string; outstanding: boolean }) => r.status === 'HANDED_OVER' && r.outstanding),
      open_request: rows.some((r: { status: string }) => r.status === 'READY'),
    };
  }

  @Get('requests/:id/stock-available')
  @Header('Cache-Control', 'no-store')
  async stockAvailable(@Param('id', new ParseUUIDPipe()) id: string) {
    const rows = await this.db.query(`SELECT 1 FROM fulfillment_cycle c JOIN relief_need n ON n.cycle_id=c.id
      JOIN campaign_warehouse cw ON cw.campaign_id=c.campaign_id JOIN warehouse w ON w.id=cw.warehouse_id
      JOIN stock_balance b ON b.warehouse_id=w.id AND b.item_id=n.item_id
      WHERE c.request_id=$1 AND c.state='OPEN' AND n.status IN ('OPEN','PARTIALLY_FULFILLED')
        AND w.status='ACTIVE' AND b.on_hand>b.reserved LIMIT 1`, [id]) as unknown[];
    return { available: rows.length > 0 };
  }
}
