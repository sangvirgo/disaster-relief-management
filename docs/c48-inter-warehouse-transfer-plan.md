# C48 inter-warehouse transfers

**Status** — Proposal, revised 2026-12-21 for a short, mostly automated flow. Implementation and acceptance tests are pending. Nothing in this document has been run.

The [delivery plan](c48-technology-and-delivery-plan.md) deferred transfers under FR-LOG-02 (Section 8.3 keeps the state machine, TC-17 the retry case). This proposal brings a minimal version back for stock accountability under UR-05/UR-10. Donations and Logistics remain supporting capabilities (scope direction 2026-10-27), so the flow is kept to **three human actions** and reuses what already exists:

- The supply-gap job already finds the shortage and the backup warehouses that can cover it (`backup_warehouse_ids`, [04-logistics-api.md](backend/04-logistics-api.md) "Supply gaps").
- The stock ledger, balance locking, `Idempotency-Key` and `expected_version` rules stay as they are.
- The [SOS supply request contract](backend/04-logistics-api.md) is unchanged. A transfer never touches Response, an SOS, a mission, a team, a need or a commitment.

The 2026-12-21 first draft (destination request, manager selection, coordinator transport assignment, team count, slip revisions and manual discrepancy review) is superseded. Its parts that are still useful are listed as deferred in Section 7.

## 1. Flow

```mermaid
flowchart TD
    A["Supply-gap job: Huế is short 400 cases of water.<br/>Backup Đà Nẵng has enough available"] --> B["Operations manager clicks<br/>'Điều chuyển từ Đà Nẵng'<br/>(source and quantity prefilled)"]
    B --> C["RESERVED: source stock held once<br/>slip DC-000123 and QR issued<br/>Huế sees incoming goods"]
    C --> D["Source clicks 'Xuất kho'<br/>(quantities prefilled, editable down)"]
    C -.->|"cancel before dispatch"| X["CANCELLED: hold released"]
    D --> E["IN_TRANSIT: source debited once"]
    E --> F["Destination scans QR or types the code<br/>clicks 'Nhận hàng' (quantities prefilled)"]
    F --> G{"Received = dispatched?"}
    G -->|Yes| H["RECEIVED: destination credited once"]
    G -->|No| I["RECONCILED: credit received,<br/>difference recorded as transit loss with reason"]
```

| Step | Who | Human input | System does |
| --- | --- | --- | --- |
| 0 | Supply-gap scheduler (every 15 min) or `POST /supply-gaps/refresh` | None | Computes the gap and the backup warehouses, as today. Adds a transfer suggestion: first backup by available quantity, quantity = `gap` |
| 1 | Operations manager | One click on the gap row ("Điều chuyển"), optional edits to source and quantity | Creates the transfer in `RESERVED`, reserves source stock, issues the slip code and QR, notifies the destination |
| 2 | Operations manager at the source | One click "Xuất kho". Quantities are prefilled with the reserved amount and may only be lowered. Optional free-text carrier note (who or which vehicle carries it) | `TRANSFER_OUT` debits on-hand and reserved once; any unshipped remainder is released; state `IN_TRANSIT` |
| 3 | Operations manager at the destination | Scan the QR or type the code, check prefilled quantities, click "Nhận hàng" | `TRANSFER_IN` credits the received quantity once. A shortfall is written to the line as `lost_quantity` with the required reason; state `RECEIVED` or `RECONCILED` |

No step needs a coordinator, a team, a mobile app or a second approval. Routine steps have no confirmation dialog (demo decision 2026-12-09); only cancel asks for confirmation.

The system only suggests. It never creates or dispatches a transfer by itself, consistent with the supply-gap rule that a human accepts every suggestion.

## 2. States

The Section 8.3 machine is used with `DRAFT` skipped, because step 1 reserves at once.

```text
RESERVED --dispatch--> IN_TRANSIT --receive (all lines equal)--> RECEIVED
    |                       \--receive (any shortfall)------> RECONCILED
    +--cancel--> CANCELLED (before dispatch only)
```

- Commands check state, permission, scope and `expected_version`. Clients never PATCH status.
- After dispatch the transfer cannot be cancelled. Goods that come back to the source are a separate stock adjustment.
- Per line: `dispatched = received + lost`. A receipt above the dispatched quantity is refused (`TRANSFER_RECEIVE_EXCEEDS`); surplus goods go through the normal stock adjustment.

## 3. Stock effects

| Event | Source balance | Destination balance | Ledger movement |
| --- | --- | --- | --- |
| Create (step 1) | `reserved += q` | Unchanged; shown as incoming | `RESERVE` (transfer line) |
| Cancel | `reserved -= q` | Unchanged | `RELEASE` (transfer line) |
| Dispatch d ≤ q (step 2) | `on_hand -= d`, `reserved -= d`; remainder `q - d` released | Unchanged | `TRANSFER_OUT`, plus `RELEASE` for the remainder |
| Receive r ≤ d (step 3) | Unchanged | `on_hand += r` | `TRANSFER_IN`; `d - r` stored as `lost_quantity`, no movement |

**Simulated example** — Đà Nẵng holds 2,000 cases with nothing reserved; Huế holds 100 and the gap is 400. Step 1 reserves 400 (Đà Nẵng available 1,600). Step 2 dispatches 400 (Đà Nẵng on-hand 1,600). Step 3 counts 390: Huế on-hand 490, 10 recorded as lost with a reason, state `RECONCILED`. A clean receipt gives Huế 500 and state `RECEIVED`.

**Supply-gap interaction** — Quantities on `RESERVED` and `IN_TRANSIT` transfers to W count as `incoming` supply for W, so the same gap is not suggested again while goods are on the way. At the source they are already excluded from `available` by the reservation.

## 4. API (Logistics)

Every non-GET carries `Idempotency-Key`; every command on an existing transfer carries `expected_version`. Lists are keyset-paginated. Messages are Vietnamese; clients branch on codes.

| Method & path | Permission | Behaviour |
| --- | --- | --- |
| `POST /supply-gaps/{id}/transfer` (Idem · Ver) | `TRANSFER_MANAGE` | `{ expected_version, source_warehouse_id?, quantity? }`. Only an `OPEN` RED gap. Defaults come from the suggestion. Locks the source balance, checks `available ≥ quantity` (`INSUFFICIENT_STOCK` 409), creates the transfer and line, writes `RESERVE`. Returns the transfer with `code` (`DC-` + zero-padded sequence) and the QR payload (the code only). The gap stays open and its next recompute sees the incoming quantity |
| `POST /transfers` (Idem) | `TRANSFER_MANAGE` | `{ source_warehouse_id, destination_warehouse_id, lines:[{ item_id, quantity }], note? }` for a transfer without a gap. Same checks; `SAME_WAREHOUSE` 422 when source = destination |
| `POST /transfers/{id}/dispatch` (Idem · Ver) | `TRANSFER_MANAGE` | `{ expected_version, lines:[{ item_id, dispatched_quantity }], carrier_note? }`. `0 < dispatched ≤ reserved` per line (`TRANSFER_DISPATCH_EXCEEDS`); a line with 0 releases its hold. All lines 0 is refused (use cancel) |
| `POST /transfers/{id}/receive` (Idem · Ver) | `TRANSFER_MANAGE` | `{ expected_version, lines:[{ item_id, received_quantity }], loss_reason? }`. `0 ≤ received ≤ dispatched`; `loss_reason` required when any line is short (`LOSS_REASON_REQUIRED` 422). Credits once per line |
| `POST /transfers/{id}/cancel` (Idem · Ver) | `TRANSFER_MANAGE` | `{ expected_version, reason }`. Only `RESERVED` (`TRANSFER_ALREADY_DISPATCHED` 409) |
| `GET /transfers?status=&warehouse_id=&direction=IN\|OUT&cursor=&limit=` | `TRANSFER_MANAGE` or `REPORT_READ` | Keyset page, newest first |
| `GET /transfers/{id}`, `GET /transfers/by-code/{code}` | same | Detail with lines, actors and timestamps. The code only finds the record; it authorizes nothing |

State errors: `TRANSFER_STATE_CONFLICT` 409, `VERSION_CONFLICT` 409. An exact replay under the same key returns the original result; a replay under a new key cannot move stock twice because of the unique indexes below.

## 5. Data and permissions

- New tables `stock_transfer` (`id, code UNIQUE, source_warehouse_id, destination_warehouse_id, supply_gap_id?, status, carrier_note, loss_reason, created_by, dispatched_by/at, received_by/at, cancelled_by/at, cancel_reason, version`) and `stock_transfer_line` (`transfer_id, item_id, quantity, dispatched_quantity, received_quantity, lost_quantity`, `UNIQUE (transfer_id, item_id)`, checks `dispatched ≤ quantity`, `received + lost = dispatched` once received).
- `stock_movement`: add `transfer_line_id`, add `TRANSFER_OUT` (`delta_on_hand < 0 AND delta_reserved = delta_on_hand`) and `TRANSFER_IN` (`delta_on_hand > 0 AND delta_reserved = 0`), and allow `RESERVE`/`RELEASE` to reference `transfer_line_id` as their single source. Unique indexes on `(transfer_line_id)` for `TRANSFER_OUT` and for `TRANSFER_IN` give TC-17 at the database level. The ledger stays append-only.
- Balances are locked in `(warehouse_id, item_id)` order, as in receipt posting.
- New permission `TRANSFER_MANAGE`, granted to `OPERATIONS_MANAGER` with SYSTEM scope only, like `SUPPLY_GAP_MANAGE`, because a transfer spans warehouses and campaigns. No new role and no warehouse-scoped grant is introduced.
- Each step records its actor and time; the same manager may perform all three steps in the demo. The audit log records `TRANSFER_CREATED`, `TRANSFER_DISPATCHED`, `TRANSFER_RECEIVED`, `TRANSFER_CANCELLED`.

## 6. Web

- Operations manager, "Thiếu hụt hàng" screen: a RED gap row with a backup warehouse gets a "Điều chuyển" action next to the existing drive action. It opens a small form with source and quantity prefilled.
- New "Điều chuyển kho" page: a data table (`#`/mã phiếu, từ kho, đến kho, mặt hàng, số lượng, trạng thái, cập nhật, "Thao tác") with the shared `Pager`; the row action is the next step ("Xuất kho" or "Nhận hàng"). A code field and QR scan open the receive form directly.
- Warehouse stock view shows "Đang chuyển đến" next to on-hand for the destination.
- Mobile is not changed.

## 7. Deferred

Kept out to stay fast; each can be added later without changing the ledger rules above:

- A warehouse-staff role and warehouse-scoped grants (the matrix in the first draft). Until then `OPERATIONS_MANAGER` with SYSTEM scope does every step.
- Coordinator transport assignment, internal team pickup, team count and mobile scanning. External carriers and internal teams are both just a `carrier_note`.
- Slip revisions after issue, destination-initiated requests and source decline. The manager cancels and creates a new transfer instead.
- Manual discrepancy review, damaged/excess classification and return-to-source while in transit.
- Partial sourcing from several warehouses for one gap, several slips on one trip, and automatic creation without a human click.

## 8. Delivery and acceptance checks

| Phase | Work | Acceptance check (planned) |
| --- | --- | --- |
| 1. Schema | Migration for the two tables, movement types, unique indexes, `TRANSFER_MANAGE` in the shared permission map | Ledger CHECKs refuse a `TRANSFER_IN` with reserved change; a second `TRANSFER_IN` for one line fails |
| 2. Commands | `transfers` module in Logistics: create (from gap and manual), dispatch, receive, cancel, reads | Example of Section 3 yields Huế 490, Đà Nẵng 1,600, lost 10. Receive retried with the same key and with a new key credits once (TC-17). Cancel after dispatch is refused. Insufficient source stock is refused |
| 3. Supply gaps | Suggestion field and `incoming` supply in the calculator; `POST /supply-gaps/{id}/transfer` | After step 1 the same gap is not re-suggested; a dismissed gap is unaffected |
| 4. Web | Gap action, transfer table with pager, code/QR receive, incoming column | All labels, errors and empty states in Vietnamese; a non-manager account gets the Vietnamese permission error |
| 5. Regression | Smoke script against the main stack, OpenAPI and `04-logistics-api.md` update | A transfer creates no SOS, mission, need, commitment or supply request; transferred stock can then serve a normal relief supply request at the destination |
