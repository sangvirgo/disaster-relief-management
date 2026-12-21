import { createHmac, timingSafeEqual } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { AppError } from '@c48/technical/errors/errors';
import { canonicalRequestHash } from '@c48/technical/idempotency/idempotency';
import type { TransferCommandDto } from './transfers.dto';
import { invalid, type Scope, type Transfer } from './transfer-rules';
import { handoverQrPath } from './slip-qr';

type Stage = 'PICKUP' | 'RECEIPT';
const LIMIT = 5;

export function revealStage(t: Transfer, s: Scope): Stage | null {
  if (!t.team_id || s.warehouses.includes(t.destination_warehouse_id)) return null;
  const source = !!t.source_warehouse_id && s.warehouses.includes(t.source_warehouse_id);
  const leader = s.teams.includes(t.team_id);
  if (t.status === 'ACCEPTED' && source && !leader) return 'PICKUP';
  if (['IN_TRANSIT', 'ARRIVED'].includes(t.status) && leader && !source && s.user !== t.issued_by && s.user !== t.dispatched_by)
    return 'RECEIPT';
  return null;
}

// Domain separation from donation credentials. The database only stores a random nonce.
// The transfer lock and live state determine which stage can be shown or verified.
function mac(purpose: string, value: string) {
  const key = process.env.SECRET_HASH_PEPPER_DONATION;
  if (!key || key.length < 32) throw new AppError('INTERNAL_ERROR', { status: 500 });
  return createHmac('sha256', key)
    .update('c48/transfer/v1/' + purpose + '\0')
    .update(value)
    .digest();
}

export function handoverCode(t: Transfer, nonce: string, stage: Stage): string {
  const context = [t.id, t.team_id, t.source_warehouse_id, t.destination_warehouse_id, nonce].join('/');
  const digits = (purpose: string) => String(mac(purpose, context).readUIntBE(0, 6) % 1_000_000).padStart(6, '0');
  const pickup = digits('PICKUP');
  if (stage === 'PICKUP') return pickup;
  // A receipt code must never be identical to the pickup code on the same trip.
  let attempt = 0;
  let receipt: string;
  do {
    receipt = digits('RECEIPT/' + attempt++);
  } while (receipt === pickup);
  return receipt;
}

export function transferRequestHash(id: string | null, dto: TransferCommandDto) {
  const { handover_code, reference, ...payload } = dto;
  if (!handover_code && !reference) return canonicalRequestHash({ id, dto });
  const proof = mac('command', JSON.stringify([id, handover_code, reference])).toString('hex');
  return canonicalRequestHash({ id, dto: payload }, proof);
}

async function readChallenge(db: EntityManager, id: string) {
  const [row] = await db.query(
    `SELECT nonce, (locked_until > clock_timestamp()) AS locked,
       CASE WHEN locked_until <= clock_timestamp() THEN 0 ELSE failures END AS failures
       FROM transfer_handover WHERE transfer_id=$1`,
    [id],
  );
  if (!row) throw new AppError('STATE_TRANSITION_INVALID', { status: 409 });
  return row as { nonce: string; locked: boolean | null; failures: number };
}

export async function revealHandover(db: EntityManager, t: Transfer, s: Scope) {
  const stage = revealStage(t, s);
  if (!stage) throw new AppError('FORBIDDEN', { status: 403 });
  const challenge = await readChallenge(db, t.id);
  if (challenge.locked) throw handoverError(429);
  const code = handoverCode(t, challenge.nonce, stage);
  return { stage, handover_code: code, qr_path: handoverQrPath(code) };
}

export function handoverError(status: number) {
  if (status === 429)
    return new AppError('RATE_LIMITED', { status, userMessage: 'Đã nhập sai quá nhiều lần. Vui lòng đợi 5 phút rồi thử lại.' });
  return new AppError('SUPPLY_CODE_MISMATCH', {
    status: 409,
    userMessage: 'Mã bàn giao hoặc chứng từ không đúng. Vui lòng kiểm tra lại với bên giao.',
  });
}

// Return failed attempts as idempotent outcomes. Throwing inside the write transaction
// would roll the counter back; an exact retry must not consume another attempt.
export async function checkHandover(db: EntityManager, t: Transfer, action: string, dto: TransferCommandDto) {
  const external = !t.team_id;
  const input = external ? dto.reference?.trim() : dto.handover_code;
  if (!input || (external ? dto.handover_code : dto.reference))
    invalid(external ? 'Vui lòng nhập mã chứng từ bàn giao.' : 'Vui lòng nhập mã bàn giao gồm 6 chữ số.');
  const current = await readChallenge(db, t.id);
  if (current.locked) return 429;
  const expected = external ? t.reference : handoverCode(t, current.nonce, action === 'pickup' ? 'PICKUP' : 'RECEIPT');
  if (expected && timingSafeEqual(mac('compare', input), mac('compare', expected))) return 200;
  const failures = current.failures + 1;
  await db.query(
    `UPDATE transfer_handover SET failures=$2,
    locked_until=CASE WHEN $2::smallint >= $3 THEN clock_timestamp()+interval '5 minutes' ELSE NULL END
    WHERE transfer_id=$1`,
    [t.id, failures, LIMIT],
  );
  return failures >= LIMIT ? 429 : 409;
}

export async function transitionHandover(db: EntityManager, t: Transfer, action: string) {
  if (action === 'accept' || (action === 'assign' && !t.team_id)) {
    await db.query('INSERT INTO transfer_handover(transfer_id) VALUES($1)', [t.id]);
  } else if (['receive', 'cancel', 'reject'].includes(action)) {
    await db.query('DELETE FROM transfer_handover WHERE transfer_id=$1', [t.id]);
  } else if (action === 'pickup' || action === 'dispatch') {
    await db.query('UPDATE transfer_handover SET failures=0,locked_until=NULL WHERE transfer_id=$1', [t.id]);
  }
}
