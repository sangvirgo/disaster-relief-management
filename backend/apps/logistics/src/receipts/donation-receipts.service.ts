import { lockTopUpRequests, topUpSupplyRequests } from '../supply-requests/supply-reservation';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Request } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { canonicalRequestHash, IdempotencyService, IdempotentResult, ResourceRef } from '@c48/technical/idempotency/idempotency';
import { LogisticsSessionService } from '../auth/logistics-session.service';
import { hasPermission } from '@c48/identity-contracts/permissions';
import { requireWarehousePermission, hasWarehouseScope } from '../stock/stock.scope';
import { decimalFromUnits } from '../common/quantity';
import {
  CreateDonationReceiptDto, RecordReceiptCountDto, ReleaseHeldDonationDto, ResolveDonationDisputeDto,
  ReviewDonationReceiptDto, PostDonationReceiptDto, ReceiptCountLineDto, ConfirmReceiptCountDto, RecountDonationDisputeDto,
} from './donation-receipts.dto';
import {
  assertHeldReleaseConserved, assertUniqueCountItems, involvedInDeliverySql, ReceiptLineFacts, receiptQuantityUnits, validateCountSplit,
} from './donation-receipts.helpers';
import { readReceiptLines, readReceiptView } from './donation-receipts.read';
import { cleanDriveText } from '../drives/drives.helpers';
import { requireIdempotencyKey as key } from '@c48/technical/http/response-headers';

type ReceiptRequest = Request & { idempotencyKey?: string };

interface ReceiptContext {
  id: string;
  delivery_id: string;
  warehouse_id: string;
  version: number | string;
  delivery_status: string;
  donor_user_id: string | null;
  campaign_id: string | null;
  drive_id: string;
}

interface DeliveryCreateContext {
  id: string;
  status: string;
  version: number | string;
  drive_id: string;
  drive_status: string;
  campaign_id: string | null;
  intake_warehouse_id: string;
  selected_warehouse_id: string | null;
  selected_warehouse_status: string | null;
}

interface CountLine extends ReceiptLineFacts {
  unit_scale: number;
}

function requireReceiptPermission(
  grants: Parameters<typeof hasWarehouseScope>[0],
  permission: 'DONATION_INTAKE' | 'DONATION_REVIEW',
  scope: Pick<ReceiptContext, 'campaign_id'>,
): void {
  if (!hasWarehouseScope(grants, scope)) throw new AppError('NOT_FOUND', { status: 404 });
  requireWarehousePermission(grants, permission, scope);
}

/** Counting is open to warehouse staff and to reviewers; independence is still enforced by the review guards. */
function requireCountPermission(grants: Parameters<typeof hasWarehouseScope>[0], scope: Pick<ReceiptContext, 'campaign_id'>): void {
  if (!hasWarehouseScope(grants, scope)) throw new AppError('NOT_FOUND', { status: 404 });
  if (!hasPermission(grants, 'DONATION_INTAKE', { campaignId: scope.campaign_id })) {
    requireWarehousePermission(grants, 'DONATION_REVIEW', scope);
  }
}

function compareCounts(
  recorded: ReadonlyArray<ReceiptLineFacts & { unit_scale: number }>,
  confirmed: readonly ReceiptCountLineDto[],
  scales: Map<string, number>,
): string[] {
  const fields = ['counted_quantity', 'accepted_quantity', 'held_quantity', 'rejected_quantity'] as const;
  const byItem = new Map(recorded.map((line) => [line.item_id, line]));
  const different = new Set<string>();
  for (const line of confirmed) {
    const first = byItem.get(line.item_id);
    const scale = scales.get(line.item_id) ?? first?.unit_scale ?? 0;
    if (!first || fields.some((field) => receiptQuantityUnits(first[field], scale) !== receiptQuantityUnits(line[field], scale))) different.add(line.item_id);
  }
  for (const line of recorded) if (!confirmed.some((candidate) => candidate.item_id === line.item_id)) different.add(line.item_id);
  return [...different];
}

function expectVersion(actual: number | string, expected: number): void {
  if (Number(actual) !== expected) {
    throw new AppError('VERSION_CONFLICT', { status: 409, details: { current_version: Number(actual) } });
  }
}

@Injectable()
export class DonationReceiptsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly idempotency: IdempotencyService,
    private readonly sessions: LogisticsSessionService,
  ) {}

  async create(dto: CreateDonationReceiptDto, request: ReceiptRequest): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const initial = await this.deliveryForCreate(this.dataSource, dto.delivery_id, dto.warehouse_id);
    this.assertCreateScope(session.grants, initial);

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.donation-receipts.create',
      key: key(request),
      requestHash: canonicalRequestHash(dto),
      execute: async (manager) => {
        const delivery = await this.deliveryForCreate(manager, dto.delivery_id, dto.warehouse_id, true);
        this.assertCreateScope(session.grants, delivery);
        if (delivery.status !== 'DECLARED') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const existing = await manager.query('SELECT id FROM donation_receipt WHERE delivery_id=$1', [dto.delivery_id]) as Array<{ id: string }>;
        if (existing[0]) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const inserted = await manager.query(
          'INSERT INTO donation_receipt (delivery_id,warehouse_id) VALUES ($1,$2) RETURNING id',
          [dto.delivery_id, dto.warehouse_id],
        ) as Array<{ id: string }>;
        const id = inserted[0]!.id;
        await manager.query("UPDATE donation_delivery SET status='COUNTING',version=version+1 WHERE id=$1", [dto.delivery_id]);
        await this.audit(manager, session.userId, 'DONATION_RECEIPT_CREATED', 'donation_receipt', id, null, { delivery_id: dto.delivery_id });
        return { status: 201, value: (await readReceiptView(manager, id)).value, resource: { type: 'donation_receipt', id } };
      },
      replay: async (manager, resource) => this.replayReceipt(manager, resource),
    });
  }

  async recordCount(id: string, dto: RecordReceiptCountDto, request: ReceiptRequest): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const receipt = await this.receiptContext(this.dataSource, id);
    requireCountPermission(session.grants, receipt);
    const itemIds = assertUniqueCountItems(dto.lines);
    const scales = await this.itemScales(this.dataSource, itemIds);
    this.validateLines(dto.lines, scales);
    const note = cleanDriveText(dto.note);
    const lines: ReceiptCountLineDto[] = dto.lines.map((line) => {
      const conditionNote = cleanDriveText(line.condition_note);
      return { ...line, ...(conditionNote === null ? {} : { condition_note: conditionNote }) };
    });

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.donation-receipts.counts',
      key: key(request),
      requestHash: canonicalRequestHash({ receipt_id: id, dto }),
      execute: async (manager) => {
        const current = await this.receiptContext(manager, id, true);
        requireCountPermission(session.grants, current);
        expectVersion(current.version, dto.expected_version);
        if (['REJECTED', 'CANCELLED'].includes(current.delivery_status)) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const currentScales = await this.itemScales(manager, itemIds);
        this.validateLines(lines, currentScales);
        const rows = await manager.query('SELECT COALESCE(max(revision),0)::int AS revision FROM receipt_count WHERE receipt_id=$1', [id]) as Array<{ revision: number }>;
        const revision = Number(rows[0]?.revision ?? 0) + 1;
        if (current.delivery_status === 'POSTED') {
          const nextLines: CountLine[] = lines.map((line) => ({
            ...line,
            declared_quantity: null,
            expiry_date: line.expiry_date ?? null,
            unit_scale: currentScales.get(line.item_id)!,
            has_count_line: true,
          }));
          assertHeldReleaseConserved(await this.countLines(manager, id, revision - 1), nextLines);
        }
        await manager.query('INSERT INTO receipt_count (receipt_id,revision,counted_by_user_id,note) VALUES ($1,$2,$3,$4)',
          [id, revision, session.userId, note]);
        for (const line of lines) {
          await manager.query(
            `INSERT INTO receipt_count_line
               (receipt_id,revision,item_id,counted_quantity,accepted_quantity,held_quantity,rejected_quantity,condition_note,expiry_date)
             VALUES ($1,$2,$3,$4::numeric,$5::numeric,$6::numeric,$7::numeric,$8,$9::date)`,
            [id, revision, line.item_id, line.counted_quantity, line.accepted_quantity, line.held_quantity,
              line.rejected_quantity, line.condition_note, line.expiry_date ?? null],
          );
        }
        if (current.delivery_status === 'POSTED') {
          const posted = await this.postedQuantities(manager, id);
          const deltas = lines.flatMap((line) => {
            const scale = currentScales.get(line.item_id)!;
            const amount = receiptQuantityUnits(line.accepted_quantity, scale) -
              receiptQuantityUnits(posted.get(line.item_id) ?? '0', scale);
            if (amount < 0n) throw new AppError('VALIDATION_FAILED', { status: 400 });
            return amount > 0n ? [{ item_id: line.item_id, amount: decimalFromUnits(amount, scale), unit_scale: scale }] : [];
          });
          if (deltas.length) {
            await this.postAccepted(manager, id, current.warehouse_id, deltas, session.userId, revision, note, true);
          }
          await this.advanceReceiptVersion(manager, id, dto.expected_version);
          await this.audit(manager, session.userId, 'DONATION_COUNT_RECORDED', 'donation_receipt', id,
            { version: Number(current.version), delivery_status: current.delivery_status }, { version: Number(current.version) + 1, count_revision: revision });
          if (deltas.length) {
            await this.audit(manager, session.userId, 'DONATION_HELD_RELEASED', 'donation_receipt', id,
              { version: Number(current.version) }, { version: Number(current.version) + 1, count_revision: revision }, note);
            await this.notifyDonor(manager, current.donor_user_id, id, revision, 'DONATION_HELD_RELEASED',
              'Hàng được giữ lại đã được kiểm tra và ghi nhận bổ sung vào kho.');
          }
        } else {
          const hasAccepted = lines.some((line) => receiptQuantityUnits(line.accepted_quantity, currentScales.get(line.item_id)!) > 0n);
          const hasHeld = lines.some((line) => receiptQuantityUnits(line.held_quantity, currentScales.get(line.item_id)!) > 0n);
          const hasRejected = lines.some((line) => receiptQuantityUnits(line.rejected_quantity, currentScales.get(line.item_id)!) > 0n);
          const allRejected = !hasAccepted && !hasHeld && hasRejected;
          const declarationRows = await manager.query(
            'SELECT max(revision)::int AS declaration FROM donation_declaration WHERE delivery_id=$1',
            [current.delivery_id],
          ) as Array<{ declaration: number | null }>;
          const declarationRevision = Number(declarationRows[0]?.declaration ?? 1);
          if (allRejected) {
            await this.setDeliveryStatus(manager, current.delivery_id, 'REJECTED');
            await this.advanceReceiptVersion(manager, id, dto.expected_version);
            await this.notifyReceiptDifference(manager, current, revision, declarationRevision);
            await this.notifyDonor(manager, current.donor_user_id, id, 1, 'DONATION_RECEIPT_REJECTED',
              'Hàng quyên góp không đạt điều kiện tiếp nhận và đã bị từ chối.');
            await this.audit(manager, session.userId, 'DONATION_COUNT_RECORDED', 'donation_receipt', id,
              { version: Number(current.version), delivery_status: current.delivery_status },
              { version: Number(current.version) + 1, count_revision: revision, delivery_status: 'REJECTED' }, note);
          } else {
            const acceptedForPost = lines.map((line) => ({
              item_id: line.item_id,
              accepted_quantity: line.accepted_quantity,
              unit_scale: currentScales.get(line.item_id)!,
            }));
            await this.postAccepted(manager, id, current.warehouse_id, acceptedForPost, session.userId, revision);
            await this.setDeliveryStatus(manager, current.delivery_id, 'POSTED');
            await this.advanceReceiptVersion(manager, id, dto.expected_version);
            await this.notifyReceiptDifference(manager, current, revision, declarationRevision);
            await this.notifyDonor(manager, current.donor_user_id, id, 1, 'DONATION_RECEIPT_POSTED',
              'Hàng quyên góp đã được kiểm đếm và ghi nhận vào kho.');
            await this.audit(manager, session.userId, 'DONATION_COUNT_RECORDED', 'donation_receipt', id,
              { version: Number(current.version), delivery_status: current.delivery_status },
              { version: Number(current.version) + 1, count_revision: revision, delivery_status: 'POSTED' }, note);
            await this.audit(manager, session.userId, 'DONATION_RECEIPT_POSTED', 'donation_receipt', id,
              { version: Number(current.version), delivery_status: current.delivery_status },
              { version: Number(current.version) + 1, count_revision: revision });
          }
        }
        return { status: 200, value: (await readReceiptView(manager, id)).value, resource: { type: 'donation_receipt', id } };
      },
      replay: async (manager, resource) => this.replayReceipt(manager, resource),
    });
  }

  async review(id: string, dto: ReviewDonationReceiptDto, request: ReceiptRequest): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const receipt = await this.receiptContext(this.dataSource, id);
    requireReceiptPermission(session.grants, 'DONATION_REVIEW', receipt);
    const reason = cleanDriveText(dto.reason, dto.decision !== 'APPROVE');

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.donation-receipts.review',
      key: key(request),
      requestHash: canonicalRequestHash({ receipt_id: id, dto }),
      execute: async (manager) => {
        const current = await this.receiptContext(manager, id, true);
        requireReceiptPermission(session.grants, 'DONATION_REVIEW', current);
        expectVersion(current.version, dto.expected_version);
        const revisions = await this.currentRevisions(manager, id, current.delivery_id);
        if (revisions.count !== dto.count_revision || revisions.declaration !== dto.declaration_revision) {
          throw new AppError('STALE_REVISION', { status: 409 });
        }
        const prior = await manager.query(
          `SELECT decision FROM receipt_review WHERE receipt_id=$1 AND count_revision=$2 AND declaration_revision=$3 LIMIT 1`,
          [id, revisions.count, revisions.declaration],
        ) as Array<{ decision: string }>;
        if (prior[0]) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const counted = await manager.query(
          'SELECT 1 FROM receipt_count WHERE receipt_id=$1 AND counted_by_user_id=$2 LIMIT 1', [id, session.userId],
        ) as unknown[];
        if (counted.length) throw new AppError('SELF_REVIEW_FORBIDDEN', { status: 403 });

        await manager.query(
          `INSERT INTO receipt_review (receipt_id,delivery_id,count_revision,declaration_revision,reviewer_user_id,decision,reason)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [id, current.delivery_id, revisions.count, revisions.declaration, session.userId, dto.decision, reason],
        );
        if (current.delivery_status !== 'POSTED') {
          const status = dto.decision === 'APPROVE' ? 'APPROVED' : dto.decision === 'REJECT' ? 'REJECTED' : 'COUNTING';
          await this.setDeliveryStatus(manager, current.delivery_id, status);
        }
        await this.advanceReceiptVersion(manager, id, dto.expected_version);
        if (dto.decision === 'APPROVE') await this.notifyReceiptDifference(manager, current, revisions.count, revisions.declaration);
        await this.audit(manager, session.userId, 'DONATION_RECEIPT_REVIEWED', 'donation_receipt', id,
          { version: Number(current.version) }, { version: Number(current.version) + 1, count_revision: revisions.count,
            declaration_revision: revisions.declaration, decision: dto.decision }, reason);
        return { status: 200, value: (await readReceiptView(manager, id)).value, resource: { type: 'donation_receipt', id } };
      },
      replay: async (manager, resource) => this.replayReceipt(manager, resource),
    });
  }

  /**
   * Second, independent count by a reviewer who did not count the receipt. Matching figures record an APPROVE review;
   * any difference records REQUEST_RECOUNT so the goods are counted again. The confirmer's figures are kept in the audit log.
   */
  async confirmCount(id: string, dto: ConfirmReceiptCountDto, request: ReceiptRequest): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const receipt = await this.receiptContext(this.dataSource, id);
    requireReceiptPermission(session.grants, 'DONATION_REVIEW', receipt);
    const itemIds = assertUniqueCountItems(dto.lines);
    this.validateLines(dto.lines, await this.itemScales(this.dataSource, itemIds));

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.donation-receipts.confirmations',
      key: key(request),
      requestHash: canonicalRequestHash({ receipt_id: id, dto }),
      execute: async (manager) => {
        const current = await this.receiptContext(manager, id, true);
        requireReceiptPermission(session.grants, 'DONATION_REVIEW', current);
        expectVersion(current.version, dto.expected_version);
        if (current.delivery_status !== 'PENDING_REVIEW') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const revisions = await this.currentRevisions(manager, id, current.delivery_id);
        if (revisions.count !== dto.count_revision || revisions.declaration !== dto.declaration_revision) {
          throw new AppError('STALE_REVISION', { status: 409 });
        }
        const prior = await manager.query(
          'SELECT 1 FROM receipt_review WHERE receipt_id=$1 AND count_revision=$2 AND declaration_revision=$3 LIMIT 1',
          [id, revisions.count, revisions.declaration],
        ) as unknown[];
        if (prior.length) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const counted = await manager.query(
          'SELECT 1 FROM receipt_count WHERE receipt_id=$1 AND counted_by_user_id=$2 LIMIT 1', [id, session.userId],
        ) as unknown[];
        if (counted.length) throw new AppError('SELF_REVIEW_FORBIDDEN', { status: 403 });

        const scales = await this.itemScales(manager, itemIds);
        this.validateLines(dto.lines, scales);
        const recorded = await this.countLines(manager, id, revisions.count);
        const mismatches = compareCounts(recorded, dto.lines, scales);
        const matched = mismatches.length === 0;
        const reason = matched
          ? 'Hai lần kiểm đếm độc lập trùng khớp; đã duyệt và ghi sổ.'
          : `Hai lần kiểm đếm độc lập không khớp ở ${mismatches.length} vật phẩm; cần đếm lại.`;
        await manager.query(
          `INSERT INTO receipt_review (receipt_id,delivery_id,count_revision,declaration_revision,reviewer_user_id,decision,reason)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [id, current.delivery_id, revisions.count, revisions.declaration, session.userId, matched ? 'APPROVE' : 'REQUEST_RECOUNT', reason],
        );
        await this.setDeliveryStatus(manager, current.delivery_id, matched ? 'APPROVED' : 'COUNTING');
        await this.advanceReceiptVersion(manager, id, dto.expected_version);
        if (matched) await this.notifyReceiptDifference(manager, current, revisions.count, revisions.declaration);
        await this.audit(manager, session.userId, 'DONATION_COUNT_CONFIRMED', 'donation_receipt', id,
          { version: Number(current.version) }, { version: Number(current.version) + 1, count_revision: revisions.count,
            declaration_revision: revisions.declaration, matched, mismatched_items: mismatches, confirmation_lines: dto.lines }, reason);
        if (matched) await this.postApproved(manager, current, dto.expected_version + 1, session.userId);
        return { status: 200, value: { ...(await readReceiptView(manager, id)).value, confirmation: { matched, posted: matched, mismatched_items: mismatches } },
          resource: { type: 'donation_receipt', id } };
      },
      replay: async (manager, resource) => this.replayReceipt(manager, resource),
    });
  }

  async post(id: string, dto: PostDonationReceiptDto, request: ReceiptRequest): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const receipt = await this.receiptContext(this.dataSource, id);
    requireReceiptPermission(session.grants, 'DONATION_REVIEW', receipt);

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.donation-receipts.post',
      key: key(request),
      requestHash: canonicalRequestHash({ receipt_id: id, dto }),
      execute: async (manager) => {
        const current = await this.receiptContext(manager, id, true);
        requireReceiptPermission(session.grants, 'DONATION_REVIEW', current);
        if (current.delivery_status === 'POSTED') throw new AppError('ALREADY_POSTED', { status: 409 });
        expectVersion(current.version, dto.expected_version);
        if (current.delivery_status !== 'APPROVED') throw new AppError('RECEIPT_NOT_APPROVED', { status: 409 });
        await this.postApproved(manager, current, dto.expected_version, session.userId);
        return { status: 200, value: (await readReceiptView(manager, id)).value, resource: { type: 'donation_receipt', id } };
      },
      replay: async (manager, resource) => this.replayReceipt(manager, resource),
    });
  }

  /** Posts an APPROVED receipt to stock; shared by the explicit post step and by an auto-approving confirmation. */
  private async postApproved(manager: EntityManager, current: ReceiptContext, expectedVersion: number, userId: string): Promise<void> {
    const id = current.id;
    const revisions = await this.currentRevisions(manager, id, current.delivery_id);
    await this.assertApproved(manager, id, current.delivery_id, revisions);
    await this.assertNeverCounted(manager, id, userId);
    const lines = await this.acceptedLines(manager, id, revisions.count);
    await this.postAccepted(manager, id, current.warehouse_id, lines, userId, revisions.count);
    await this.setDeliveryStatus(manager, current.delivery_id, 'POSTED');
    await this.advanceReceiptVersion(manager, id, expectedVersion);
    await this.audit(manager, userId, 'DONATION_RECEIPT_POSTED', 'donation_receipt', id,
      { version: expectedVersion, delivery_status: 'APPROVED' }, { version: expectedVersion + 1, count_revision: revisions.count });
    await this.notifyDonor(manager, current.donor_user_id, id, 1, 'DONATION_RECEIPT_POSTED', 'Hàng quyên góp đã được ghi nhận vào kho.');
  }

  async releaseHeld(id: string, dto: ReleaseHeldDonationDto, request: ReceiptRequest): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const receipt = await this.receiptContext(this.dataSource, id);
    requireReceiptPermission(session.grants, 'DONATION_REVIEW', receipt);
    const reason = cleanDriveText(dto.reason, true)!;

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.donation-receipts.release-held',
      key: key(request),
      requestHash: canonicalRequestHash({ receipt_id: id, dto }),
      execute: async (manager) => {
        const current = await this.receiptContext(manager, id, true);
        requireReceiptPermission(session.grants, 'DONATION_REVIEW', current);
        expectVersion(current.version, dto.expected_version);
        if (current.delivery_status !== 'POSTED') throw new AppError('RECEIPT_NOT_APPROVED', { status: 409 });
        const revisions = await this.currentRevisions(manager, id, current.delivery_id);
        if (revisions.count !== dto.count_revision || revisions.declaration !== dto.declaration_revision) {
          throw new AppError('STALE_REVISION', { status: 409 });
        }
        await this.assertApproved(manager, id, current.delivery_id, revisions);
        await this.assertNeverCounted(manager, id, session.userId);
        if (revisions.count < 2) throw new AppError('VALIDATION_FAILED', { status: 400 });
        const previous = await this.countLines(manager, id, revisions.count - 1);
        const latest = await this.countLines(manager, id, revisions.count);
        assertHeldReleaseConserved(previous, latest);
        const accepted = await this.acceptedLines(manager, id, revisions.count);
        const posted = await this.postedQuantities(manager, id);
        const deltas = accepted.flatMap((line) => {
          const amount = receiptQuantityUnits(line.accepted_quantity, line.unit_scale) -
            receiptQuantityUnits(posted.get(line.item_id) ?? '0', line.unit_scale);
          if (amount < 0n) throw new AppError('VALIDATION_FAILED', { status: 400 });
          return amount > 0n ? [{ ...line, amount: decimalFromUnits(amount, line.unit_scale) }] : [];
        });
        if (deltas.length) {
          await this.postAccepted(manager, id, current.warehouse_id, deltas, session.userId, revisions.count, reason, true);
          await this.advanceReceiptVersion(manager, id, dto.expected_version);
          await this.audit(manager, session.userId, 'DONATION_HELD_RELEASED', 'donation_receipt', id,
            { version: Number(current.version) }, { version: Number(current.version) + 1, count_revision: revisions.count }, reason);
          await this.notifyDonor(manager, current.donor_user_id, id, revisions.count, 'DONATION_HELD_RELEASED', 'Hàng được giữ lại đã được duyệt bổ sung và ghi nhận vào kho.');
        }
        return { status: 200, value: (await readReceiptView(manager, id)).value, resource: { type: 'donation_receipt', id } };
      },
      replay: async (manager, resource) => this.replayReceipt(manager, resource),
    });
  }

  /**
   * Resolves a dispute. The resolver must be unrelated to the delivery (never counted, reviewed, posted or opened it).
   * CLOSE finishes it; ALLOW_RECOUNT moves it to RECOUNT_ALLOWED so ONE independent recount can finish it (see recountDispute).
   */
  async resolveDispute(id: string, dto: ResolveDonationDisputeDto, request: ReceiptRequest): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const initial = await this.disputeContext(this.dataSource, id);
    requireReceiptPermission(session.grants, 'DONATION_REVIEW', initial);
    const resolutionNote = cleanDriveText(dto.resolution_note, true)!;
    const decision = dto.decision ?? 'CLOSE';

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.donation-disputes.resolve',
      key: key(request),
      requestHash: canonicalRequestHash({ dispute_id: id, dto: { ...dto, decision } }),
      execute: async (manager) => {
        const dispute = await this.disputeContext(manager, id, true);
        requireReceiptPermission(session.grants, 'DONATION_REVIEW', dispute);
        if (dispute.status !== 'OPEN') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const receipts = await manager.query('SELECT id FROM donation_receipt WHERE delivery_id=$1', [dispute.delivery_id]) as Array<{ id: string }>;
        for (const receipt of receipts) await this.assertNeverCounted(manager, receipt.id, session.userId, 'dispute');
        await this.assertUnrelatedToDelivery(manager, dispute.delivery_id, session.userId);
        if (decision === 'ALLOW_RECOUNT') {
          const counts = await manager.query(
            `SELECT 1 FROM receipt_count rc JOIN donation_receipt r ON r.id=rc.receipt_id WHERE r.delivery_id=$1 LIMIT 1`, [dispute.delivery_id],
          ) as unknown[];
          if (!counts.length) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
          const [rows] = await manager.query(
            `UPDATE donation_dispute SET status='RECOUNT_ALLOWED',resolution_note=$2,recount_allowed_by_user_id=$3,recount_allowed_at=now()
              WHERE id=$1 AND status='OPEN' RETURNING id,status,delivery_id,resolution_note,opened_at,resolved_at`,
            [id, resolutionNote, session.userId],
          ) as [Array<Record<string, unknown> & { id: string }>, number];
          if (!rows[0]) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
          await this.notifyDonor(manager, dispute.donor_user_id, id, 1, 'DONATION_DISPUTE_RECOUNT_ALLOWED', 'Khiếu nại đã được chấp nhận: hàng sẽ được đếm lại một lần.');
          await this.audit(manager, session.userId, 'DONATION_DISPUTE_RECOUNT_ALLOWED', 'donation_dispute', id,
            { status: 'OPEN' }, { status: 'RECOUNT_ALLOWED' }, resolutionNote);
          return { status: 200, value: { ...rows[0], resolved_at: null }, resource: { type: 'donation_dispute', id } };
        }
        const [updatedRows] = await manager.query(
          `UPDATE donation_dispute SET status='RESOLVED',resolution_note=$2,resolved_by_user_id=$3,resolved_at=now()
            WHERE id=$1 AND status='OPEN' RETURNING id,status,delivery_id,resolution_note,opened_at,resolved_at`,
          [id, resolutionNote, session.userId],
        ) as [Array<Record<string, unknown> & { id: string; delivery_id: string; resolved_at: Date | string }>, number];
        const disputeRow = updatedRows[0];
        if (!disputeRow) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        await this.notifyDonor(manager, dispute.donor_user_id, id, 1, 'DONATION_DISPUTE_RESOLVED', 'Ý kiến về phiếu nhận đã được xử lý.');
        await this.audit(manager, session.userId, 'DONATION_DISPUTE_RESOLVED', 'donation_dispute', id,
          { status: 'OPEN' }, { status: 'RESOLVED' }, resolutionNote);
        const value = { ...disputeRow, resolved_at: new Date(disputeRow.resolved_at).toISOString() };
        return { status: 200, value, resource: { type: 'donation_dispute', id } };
      },
      replay: async (manager, resource) => this.replayDispute(manager, resource),
    });
  }

  /**
   * The single recount allowed by a dispute: one person unrelated to the delivery counts the goods again. No second
   * confirmation is needed and the recount is the final figure: for a posted donation the difference is booked as an
   * ADJUSTMENT movement (requested by the person who allowed the recount, approved by the recounter). The original
   * count and receipt movements are never rewritten.
   */
  async recountDispute(id: string, dto: RecountDonationDisputeDto, request: ReceiptRequest): Promise<IdempotentResult<Record<string, unknown>>> {
    const session = await this.sessions.require(request);
    const initial = await this.disputeContext(this.dataSource, id);
    requireReceiptPermission(session.grants, 'DONATION_REVIEW', initial);
    const itemIds = assertUniqueCountItems(dto.lines);
    this.validateLines(dto.lines, await this.itemScales(this.dataSource, itemIds));
    const note = cleanDriveText(dto.note);

    return this.idempotency.execute(this.dataSource, {
      scopeKey: `user:${session.userId}`,
      command: 'logistics.donation-disputes.recount',
      key: key(request),
      requestHash: canonicalRequestHash({ dispute_id: id, dto }),
      execute: async (manager) => {
        const dispute = await this.disputeContext(manager, id, true);
        requireReceiptPermission(session.grants, 'DONATION_REVIEW', dispute);
        if (dispute.status !== 'RECOUNT_ALLOWED') throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        await this.assertUnrelatedToDelivery(manager, dispute.delivery_id, session.userId);
        const allowed = await manager.query('SELECT recount_allowed_by_user_id FROM donation_dispute WHERE id=$1', [id]) as Array<{ recount_allowed_by_user_id: string }>;
        const allowedBy = allowed[0]!.recount_allowed_by_user_id;
        const receipts = await manager.query('SELECT id FROM donation_receipt WHERE delivery_id=$1', [dispute.delivery_id]) as Array<{ id: string }>;
        const receiptId = receipts[0]?.id;
        if (!receiptId) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        // Disputes on the same receipt must calculate against one committed stock position.
        await manager.query('SELECT id FROM donation_receipt WHERE id=$1 FOR UPDATE', [receiptId]);
        const revisionRows = await manager.query('SELECT max(revision)::int AS revision FROM receipt_count WHERE receipt_id=$1', [receiptId]) as Array<{ revision: number | null }>;
        const revision = Number(revisionRows[0]?.revision ?? 0);
        if (!revision) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        const scales = await this.itemScales(manager, itemIds);
        this.validateLines(dto.lines, scales);
        const recorded = await this.countLines(manager, receiptId, revision);
        const mismatches = compareCounts(recorded, dto.lines, scales);
        const matched = mismatches.length === 0;
        const stock = await this.applyRecount(manager, { disputeId: id, receiptId, recorded, lines: dto.lines, requestedBy: allowedBy, reviewedBy: session.userId });
        const outcome = matched
          ? 'Đếm lại một lần: số liệu trùng khớp với kết quả đã ghi sổ.'
          : [`Đếm lại một lần: có chênh lệch ở ${mismatches.length} vật phẩm.`,
            stock.adjusted ? `Đã điều chỉnh tồn kho ${stock.adjusted} vật phẩm theo số đếm lại.` : '',
            stock.manual ? `${stock.manual} vật phẩm cần kho đối soát thủ công (hàng đang tạm giữ, đã xuất hoặc đã giữ chỗ).` : '',
          ].filter(Boolean).join(' ');
        const resolutionNote = note ? `${outcome} ${note}` : outcome;
        const [rows] = await manager.query(
          `UPDATE donation_dispute SET status='RESOLVED',resolution_note=$2,resolved_by_user_id=$3,resolved_at=now(),recount_matched=$4
            WHERE id=$1 AND status='RECOUNT_ALLOWED' RETURNING id,status,delivery_id,resolution_note,opened_at,resolved_at,recount_matched`,
          [id, resolutionNote, session.userId, matched],
        ) as [Array<Record<string, unknown> & { id: string; resolved_at: Date | string }>, number];
        const row = rows[0];
        if (!row) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
        await this.notifyDonor(manager, dispute.donor_user_id, id, 2, 'DONATION_DISPUTE_RESOLVED',
          matched ? 'Hàng đã được đếm lại: số liệu trùng khớp.' : 'Hàng đã được đếm lại: có chênh lệch đã được ghi nhận.');
        await this.audit(manager, session.userId, 'DONATION_DISPUTE_RECOUNTED', 'donation_dispute', id,
          { status: 'RECOUNT_ALLOWED' }, { status: 'RESOLVED', matched, mismatched_items: mismatches, recount_lines: dto.lines }, resolutionNote);
        return { status: 200, value: { ...row, resolved_at: new Date(row.resolved_at).toISOString() }, resource: { type: 'donation_dispute', id } };
      },
      replay: async (manager, resource) => this.replayDispute(manager, resource),
    });
  }

  /** Books recounted accepted quantity minus posted quantity. Items that cannot be corrected safely are left for staff. */
  private async applyRecount(manager: EntityManager, input: {
    disputeId: string; receiptId: string; recorded: ReadonlyArray<ReceiptLineFacts>; lines: readonly ReceiptCountLineDto[];
    requestedBy: string; reviewedBy: string;
  }): Promise<{ adjusted: number; manual: number }> {
    const posted = await manager.query(
      `WITH receipt_movements AS (
         SELECT balance_id,delta_on_hand FROM stock_movement WHERE receipt_id=$1
         UNION ALL
         SELECT m.balance_id,m.delta_on_hand
           FROM donation_dispute d
           JOIN stock_adjustment a ON a.reason='Đếm lại theo khiếu nại ' || d.id::text
           JOIN stock_movement m ON m.adjustment_id=a.id AND m.movement_type='ADJUSTMENT'
          WHERE d.delivery_id=(SELECT delivery_id FROM donation_receipt WHERE id=$1)
       )
       SELECT b.id AS balance_id,b.item_id,SUM(m.delta_on_hand)::text AS quantity,r.warehouse_id
         FROM receipt_movements m JOIN stock_balance b ON b.id=m.balance_id
         JOIN donation_receipt r ON r.id=$1
        GROUP BY b.id,b.item_id,r.warehouse_id`,
      [input.receiptId],
    ) as Array<{ balance_id: string; item_id: string; quantity: string; warehouse_id: string }>;
    const result = { adjusted: 0, manual: 0 };
    // Nothing was posted (for example a rejected donation): there is no stock to correct.
    if (!posted.length) return result;
    const itemIds = [...new Set([...posted.map((row) => row.item_id), ...input.lines.map((line) => line.item_id)])].sort();
    const scales = await this.itemScales(manager, itemIds);
    for (const itemId of itemIds) {
      const scale = scales.get(itemId)!;
      const before = posted.find((row) => row.item_id === itemId);
      const line = input.lines.find((candidate) => candidate.item_id === itemId);
      const held = [line, input.recorded.find((candidate) => candidate.item_id === itemId)]
        .some((facts) => facts && Number(facts.held_quantity) > 0);
      const delta = Number((Number(line?.accepted_quantity ?? 0) - Number(before?.quantity ?? 0)).toFixed(scale));
      if (delta === 0) continue;
      if (held) { result.manual += 1; continue; }
      let balanceId = before?.balance_id;
      if (!balanceId) {
        await manager.query('INSERT INTO stock_balance (warehouse_id,item_id) VALUES ($1,$2) ON CONFLICT (warehouse_id,item_id) DO NOTHING', [posted[0]!.warehouse_id, itemId]);
        const rows = await manager.query('SELECT id FROM stock_balance WHERE warehouse_id=$1 AND item_id=$2', [posted[0]!.warehouse_id, itemId]) as Array<{ id: string }>;
        balanceId = rows[0]!.id;
      }
      const enough = await manager.query('SELECT on_hand+$2::numeric>=reserved AS ok FROM stock_balance WHERE id=$1', [balanceId, delta]) as Array<{ ok: boolean }>;
      if (!enough[0]?.ok) { result.manual += 1; continue; }
      const inserted = await manager.query(
        'INSERT INTO stock_adjustment (balance_id,delta_on_hand,reason,requested_by_user_id) VALUES ($1,$2::numeric,$3,$4) RETURNING id',
        [balanceId, delta, `Đếm lại theo khiếu nại ${input.disputeId}`, input.requestedBy],
      ) as Array<{ id: string }>;
      const adjustmentId = inserted[0]!.id;
      await manager.query("UPDATE stock_adjustment SET status='APPROVED',reviewed_by_user_id=$2,reviewed_at=now() WHERE id=$1", [adjustmentId, input.reviewedBy]);
      await manager.query(
        `INSERT INTO stock_movement (balance_id,movement_type,delta_on_hand,delta_reserved,adjustment_id,operation_ref,actor_user_id)
         VALUES ($1,'ADJUSTMENT',$2::numeric,0,$3,'ADJ:'||$4::text,$5)`,
        [balanceId, delta, adjustmentId, adjustmentId, input.reviewedBy],
      );
      result.adjusted += 1;
    }
    return result;
  }

  private async assertUnrelatedToDelivery(manager: EntityManager, deliveryId: string, userId: string): Promise<void> {
    const rows = await manager.query(`SELECT ${involvedInDeliverySql('$1::uuid', '$2::uuid')} AS involved`, [deliveryId, userId]) as Array<{ involved: boolean }>;
    if (rows[0]?.involved) throw new AppError('DISPUTE_CONFLICT_OF_INTEREST', { status: 403 });
  }

  private assertCreateScope(grants: Parameters<typeof hasWarehouseScope>[0], delivery: DeliveryCreateContext): void {
    const target = delivery.selected_warehouse_id;
    if (!target) {
      throw new AppError('VALIDATION_FAILED', { status: 400 });
    }
    if (delivery.selected_warehouse_status !== 'ACTIVE' && delivery.selected_warehouse_id !== delivery.intake_warehouse_id) {
      throw new AppError('VALIDATION_FAILED', { status: 400 });
    }
    if (!hasWarehouseScope(grants, delivery)) throw new AppError('NOT_FOUND', { status: 404 });
    requireCountPermission(grants, delivery);
  }

  private async deliveryForCreate(query: Pick<DataSource | EntityManager, 'query'>, deliveryId: string, warehouseId: string, lock = false): Promise<DeliveryCreateContext> {
    const rows = await query.query(
      `SELECT dd.id,dd.status,dd.version,d.id AS drive_id,d.status AS drive_status,d.campaign_id,
              d.intake_warehouse_id,tw.id AS selected_warehouse_id,
              tw.status AS selected_warehouse_status
         FROM donation_delivery dd JOIN donation_drive d ON d.id=dd.drive_id
         JOIN warehouse iw ON iw.id=d.intake_warehouse_id LEFT JOIN warehouse tw ON tw.id=$2
        WHERE dd.id=$1${lock ? ' FOR UPDATE OF dd' : ''}`,
      [deliveryId, warehouseId],
    ) as DeliveryCreateContext[];
    if (!rows[0]) throw new AppError('NOT_FOUND', { status: 404 });
    return rows[0];
  }

  private async receiptContext(query: Pick<DataSource | EntityManager, 'query'>, id: string, lock = false): Promise<ReceiptContext> {
    const rows = await query.query(
      `SELECT r.id,r.delivery_id,r.warehouse_id,r.version,dd.status AS delivery_status,dd.donor_user_id,
              d.campaign_id,d.id AS drive_id
         FROM donation_receipt r JOIN donation_delivery dd ON dd.id=r.delivery_id
         JOIN donation_drive d ON d.id=dd.drive_id JOIN warehouse w ON w.id=r.warehouse_id
        WHERE r.id=$1${lock ? ' FOR UPDATE OF r' : ''}`,
      [id],
    ) as ReceiptContext[];
    if (!rows[0]) throw new AppError('NOT_FOUND', { status: 404 });
    return rows[0];
  }

  private async disputeContext(query: Pick<DataSource | EntityManager, 'query'>, id: string, lock = false): Promise<ReceiptContext & { status: string }> {
    const rows = await query.query(
      `SELECT dis.id,dis.status,dd.id AS delivery_id,dd.donor_user_id,d.campaign_id,d.id AS drive_id
         FROM donation_dispute dis JOIN donation_delivery dd ON dd.id=dis.delivery_id
         JOIN donation_drive d ON d.id=dd.drive_id JOIN warehouse w ON w.id=d.intake_warehouse_id
        WHERE dis.id=$1${lock ? ' FOR UPDATE OF dis,dd' : ''}`,
      [id],
    ) as Array<ReceiptContext & { status: string }>;
    if (!rows[0]) throw new AppError('NOT_FOUND', { status: 404 });
    return rows[0];
  }

  private async itemScales(query: Pick<DataSource | EntityManager, 'query'>, ids: string[]): Promise<Map<string, number>> {
    const rows = await query.query('SELECT i.id,u.scale FROM item i JOIN unit u ON u.code=i.unit_code WHERE i.id=ANY($1::uuid[])', [ids]) as Array<{ id: string; scale: number }>;
    if (rows.length !== ids.length) throw new AppError('VALIDATION_FAILED', { status: 400 });
    return new Map(rows.map((row) => [row.id, Number(row.scale)]));
  }

  private validateLines(lines: readonly ReceiptCountLineDto[], scales: Map<string, number>): void {
    for (const line of lines) {
      const scale = scales.get(line.item_id);
      if (scale === undefined) throw new AppError('VALIDATION_FAILED', { status: 400 });
      validateCountSplit(line, scale);
    }
  }

  private async currentRevisions(query: Pick<DataSource | EntityManager, 'query'>, receiptId: string, deliveryId: string): Promise<{ count: number; declaration: number }> {
    const rows = await query.query(
      `SELECT (SELECT max(revision) FROM receipt_count WHERE receipt_id=$1) AS count,
              (SELECT max(revision) FROM donation_declaration WHERE delivery_id=$2) AS declaration`, [receiptId, deliveryId],
    ) as Array<{ count: number | null; declaration: number | null }>;
    const value = rows[0];
    if (!value?.count || !value.declaration) throw new AppError('RECEIPT_NOT_APPROVED', { status: 409 });
    return { count: Number(value.count), declaration: Number(value.declaration) };
  }

  private async assertApproved(
    manager: EntityManager,
    receiptId: string,
    deliveryId: string,
    revisions: { count: number; declaration: number },
  ): Promise<void> {
    const rows = await manager.query(
      `SELECT 1 FROM receipt_review WHERE receipt_id=$1 AND delivery_id=$2 AND count_revision=$3
         AND declaration_revision=$4 AND decision='APPROVE' LIMIT 1`,
      [receiptId, deliveryId, revisions.count, revisions.declaration],
    ) as unknown[];
    if (!rows.length) throw new AppError('RECEIPT_NOT_APPROVED', { status: 409 });
  }

  private async assertNeverCounted(manager: EntityManager, receiptId: string, actorId: string, context: 'receipt' | 'dispute' = 'receipt'): Promise<void> {
    const rows = await manager.query('SELECT 1 FROM receipt_count WHERE receipt_id=$1 AND counted_by_user_id=$2 LIMIT 1', [receiptId, actorId]) as unknown[];
    if (rows.length) throw new AppError('SELF_REVIEW_FORBIDDEN', { status: 403, ...(context === 'dispute' ? { userMessage: 'Người kiểm đếm không được giải quyết khiếu nại của phiếu mình.' } : {}) });
  }

  private async acceptedLines(manager: EntityManager, receiptId: string, revision: number): Promise<Array<{ item_id: string; accepted_quantity: string; unit_scale: number }>> {
    return manager.query(
      `SELECT rcl.item_id,rcl.accepted_quantity::text AS accepted_quantity,u.scale AS unit_scale
         FROM receipt_count_line rcl JOIN item i ON i.id=rcl.item_id JOIN unit u ON u.code=i.unit_code
        WHERE rcl.receipt_id=$1 AND rcl.revision=$2 ORDER BY rcl.item_id`, [receiptId, revision],
    ) as Promise<Array<{ item_id: string; accepted_quantity: string; unit_scale: number }>>;
  }

  private async countLines(manager: EntityManager, receiptId: string, revision: number): Promise<CountLine[]> {
    return manager.query(
      `SELECT rcl.item_id,rcl.counted_quantity::text AS counted_quantity,rcl.accepted_quantity::text AS accepted_quantity,
              rcl.held_quantity::text AS held_quantity,rcl.rejected_quantity::text AS rejected_quantity,
              rcl.expiry_date,rcl.condition_note,u.scale AS unit_scale,NULL::text AS declared_quantity,true AS has_count_line
         FROM receipt_count_line rcl JOIN item i ON i.id=rcl.item_id JOIN unit u ON u.code=i.unit_code
        WHERE rcl.receipt_id=$1 AND rcl.revision=$2 ORDER BY rcl.item_id`, [receiptId, revision],
    ) as Promise<CountLine[]>;
  }

  private async postedQuantities(manager: EntityManager, receiptId: string): Promise<Map<string, string>> {
    const rows = await manager.query(
      `SELECT b.item_id,COALESCE(sum(sm.delta_on_hand),0)::text AS quantity
         FROM stock_movement sm JOIN stock_balance b ON b.id=sm.balance_id
        WHERE sm.receipt_id=$1 AND sm.movement_type IN ('RECEIPT','RECEIPT_HELD_RELEASE') GROUP BY b.item_id`,
      [receiptId],
    ) as Array<{ item_id: string; quantity: string }>;
    return new Map(rows.map((row) => [row.item_id, row.quantity]));
  }

  private async postAccepted(
    manager: EntityManager,
    receiptId: string,
    warehouseId: string,
    lines: Array<{ item_id: string; accepted_quantity?: string; amount?: string; unit_scale: number }>,
    actorId: string,
    revision: number,
    reason: string | null = null,
    heldRelease = false,
  ): Promise<void> {
    const amounts = lines.map((line) => ({
      item_id: line.item_id, quantity: line.amount ?? line.accepted_quantity!, unit_scale: line.unit_scale,
    })).filter((line) => receiptQuantityUnits(line.quantity, line.unit_scale) > 0n);
    if (!amounts.length) return;
    amounts.sort((a, b) => a.item_id.localeCompare(b.item_id));
    const requests = await lockTopUpRequests(manager, warehouseId, amounts.map(line => line.item_id));
    for (const line of amounts) {
      await manager.query(
        'INSERT INTO stock_balance (warehouse_id,item_id) VALUES ($1,$2) ON CONFLICT (warehouse_id,item_id) DO NOTHING',
        [warehouseId, line.item_id],
      );
    }
    const balances = await manager.query(
      `SELECT id,item_id FROM stock_balance WHERE warehouse_id=$1 AND item_id=ANY($2::uuid[]) ORDER BY warehouse_id,item_id`,
        [warehouseId, amounts.map((line) => line.item_id).sort()],
    ) as Array<{ id: string; item_id: string }>;
    const balanceByItem = new Map(balances.map((balance) => [balance.item_id, balance.id]));
    for (const line of amounts) {
      const balanceId = balanceByItem.get(line.item_id);
      if (!balanceId) throw new AppError('INTERNAL_ERROR', { status: 500 });
      await manager.query(
        `INSERT INTO stock_movement (balance_id,movement_type,delta_on_hand,delta_reserved,receipt_id,operation_ref,actor_user_id,reason)
         VALUES ($1,$2,$3::numeric,0,$4,$5,$6,$7)`,
        [balanceId, heldRelease ? 'RECEIPT_HELD_RELEASE' : 'RECEIPT', line.quantity, receiptId,
          heldRelease ? `RCPT_HELD:${receiptId}:${revision}:${line.item_id}` : `RCPT:${receiptId}:${line.item_id}`,
          actorId, heldRelease ? reason : null],
      );
    }
    await topUpSupplyRequests(manager, warehouseId, amounts, actorId, requests);
  }

  private async advanceReceiptVersion(manager: EntityManager, id: string, expectedVersion: number): Promise<void> {
    const rows = await manager.query(
      'UPDATE donation_receipt SET version=version+1 WHERE id=$1 AND version=$2 RETURNING version', [id, expectedVersion],
    ) as Array<{ version: number }>;
    if (!rows[0]) {
      const current = await manager.query('SELECT version FROM donation_receipt WHERE id=$1', [id]) as Array<{ version: number }>;
      throw new AppError('VERSION_CONFLICT', { status: 409, details: { current_version: Number(current[0]?.version) } });
    }
  }

  private async setDeliveryStatus(manager: EntityManager, deliveryId: string, status: string): Promise<void> {
    await manager.query('UPDATE donation_delivery SET status=$2,version=version+1 WHERE id=$1 AND status<>$2', [deliveryId, status]);
  }

  private async notifyReceiptDifference(manager: EntityManager, receipt: ReceiptContext, countRevision: number, declarationRevision: number): Promise<void> {
    const lines = await readReceiptLines(manager, receipt.delivery_id, receipt.id);
    const flags = [...new Set(lines.flatMap((line) => line.flags as string[]).filter((flag) => flag !== 'MATCH'))];
    if (flags.length) {
      await this.notifyDonor(manager, receipt.donor_user_id, receipt.id, countRevision, 'DONATION_RECEIPT_DIFFERENCE',
        'Kết quả kiểm đếm có điểm cần lưu ý. Vui lòng xem thông tin cập nhật.',
        { flags, count_revision: countRevision, declaration_revision: declarationRevision });
    }
  }

  private async notifyDonor(
    manager: EntityManager,
    donorId: string | null,
    sourceId: string,
    sourceVersion: number,
    noticeType: string,
    message: string,
    details: Record<string, unknown> = {},
  ): Promise<void> {
    if (!donorId) return;
    await manager.query(
      `INSERT INTO notice (recipient_user_id,source_id,source_version,notice_type,payload)
       VALUES ($1,$2,$3,$4,$5::jsonb) ON CONFLICT (source_id,source_version,recipient_user_id,notice_type) DO NOTHING`,
      [donorId, sourceId, sourceVersion, noticeType, JSON.stringify({ message, ...details })],
    );
  }

  private async audit(
    manager: EntityManager,
    actorId: string,
    action: string,
    entityType: string,
    entityId: string,
    before: Record<string, unknown> | null,
    after: Record<string, unknown>,
    reason: string | null = null,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO audit_log (actor_user_id,action,entity_type,entity_id,before_state,after_state,reason)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)`,
      [actorId, action, entityType, entityId, before ? JSON.stringify(before) : null, JSON.stringify(after), reason],
    );
  }

  private async replayReceipt(manager: EntityManager, resource: ResourceRef | null): Promise<Record<string, unknown>> {
    if (!resource || resource.type !== 'donation_receipt') throw new AppError('INTERNAL_ERROR', { status: 500 });
    return (await readReceiptView(manager, resource.id)).value;
  }

  private async replayDispute(manager: EntityManager, resource: ResourceRef | null): Promise<Record<string, unknown>> {
    if (!resource || resource.type !== 'donation_dispute') throw new AppError('INTERNAL_ERROR', { status: 500 });
    const rows = await manager.query(
      'SELECT id,delivery_id,status,resolution_note,opened_at,resolved_at,recount_matched FROM donation_dispute WHERE id=$1', [resource.id],
    ) as Array<Record<string, unknown> & { resolved_at: Date | string | null }>;
    const dispute = rows[0];
    if (!dispute) throw new AppError('NOT_FOUND', { status: 404 });
    return { ...dispute, opened_at: new Date(dispute.opened_at as Date | string).toISOString(),
      resolved_at: dispute.resolved_at ? new Date(dispute.resolved_at).toISOString() : null };
  }
}
