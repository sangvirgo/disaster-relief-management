# C48 inter-warehouse transfers

**Status** — Agreed business flow for planning. Implementation and acceptance tests are pending.

The [delivery plan](c48-technology-and-delivery-plan.md) deferred transfers under FR-LOG-02. This document records the agreed extension for stock accountability under UR-10. It leaves the existing [SOS supply request contract](backend/04-logistics-api.md) unchanged.

## 1. Agreed workflow

A destination warehouse requests stock. The operations manager selects a source and stops there. The source warehouse issues the transfer slip. A coordinator then assigns transport. The example uses simulated quantities.

```mermaid
flowchart TD
    A["Huế warehouse requests 500 cases of water"] --> B["Operations manager selects Đà Nẵng warehouse"]
    B --> C{"Can Đà Nẵng supply the goods?"}
    C -->|No| D["Return the request with a reason"]
    D --> B
    C -->|Yes| E["Source counts goods and issues slip DC-001"]
    E --> F["Reserve stock once and share the slip"]
    F --> G["Huế sees expected quantities in advance"]
    F --> H["Coordinator chooses transport"]
    H -->|Internal| I{"Assigned team accepts?"}
    I -->|No| H
    I -->|Yes| J["Source shows DC-001. Team scans QR or enters slip code"]
    J --> K{"Team count matches the source declaration?"}
    K -->|No| L["Stop dispatch and recount or revise the slip"]
    L --> J
    K -->|Yes| M["Team confirms receipt and source confirms release"]
    H -->|External| N["Record carrier and handover document"]
    N --> O["Source confirms goods handed to carrier"]
    M --> P["Freeze dispatched quantities. Debit source and record goods in transit"]
    O --> P
    P --> Q["Carrier presents DC-001 at Huế"]
    Q --> R["Destination scans QR or enters code and counts goods"]
    G -.-> R
    R --> S{"Counts and condition match dispatch?"}
    S -->|Yes| T["Credit accepted goods once"]
    S -->|No| U["Credit confirmed usable goods and record discrepancy"]
    U --> V["Operations manager resolves discrepancy"]
    T --> W["Close transfer and retain history"]
    V --> W
```

## 2. Agreed responsibilities

| Actor | Responsibility | Boundary |
| --- | --- | --- |
| Destination warehouse staff | Request replenishment, view incoming slips, count and receive goods | Expected goods remain unavailable until receipt |
| Operations manager | Select the supplying warehouse and resolve discrepancies | Selecting a warehouse neither reserves stock nor assigns transport |
| Source warehouse staff | Verify availability, prepare goods, issue the slip and confirm handover | May decline with a reason before dispatch |
| Coordinator | Assign an available internal team or record an external carrier | Reassign a declined task against the same slip |
| Internal team leader | Accept the task, open the assigned slip, enter the actual count, confirm pickup and present the same slip on arrival | Cannot edit the source declaration |
| External carrier | Carry the goods and present the same slip | Source staff record documented handover without requiring a carrier account |

### 2.1 Warehouse staff permissions

The agreed boundary is the assigned warehouse. The matrix below specifies the proposed minimum access for that role alone. Deny unlisted operations by default. Do not copy the full operations manager permission set. The role code and grant storage remain open design choices.

| Area | Allowed at the assigned warehouse | Outside the role |
| --- | --- | --- |
| Warehouse overview | View local stock, movements, shortage alerts and local activity reports | All-warehouse map, other warehouses' balances, system-wide reports, warehouse administration and staff assignments |
| Donation drives | Create, publish, edit, pause and close local drives. Fix the receiving warehouse to the assignment. Allow campaign links only for eligible active campaigns associated with this warehouse | Move a drive to another warehouse, manage another warehouse's drive, create campaigns or change campaign warehouse assignments |
| Donation intake | Receive goods, count and post accepted quantities through the normal intake flow | Resolve donation disputes, perform independent recounts or grant reviewer privileges |
| Stock corrections | Request a reasoned correction for a local balance | Approve corrections, set opening balances, overwrite stock or alter ledger history |
| Relief team pickup and return | View the local queue, verify pickup codes supplied by teams, issue goods and confirm physical returns | Read stored pickup codes, SOS details, citizen data or mission routes, create a team request or dispatch a team |
| Replenishment | Request goods for this warehouse and track its requests | Select a supplying warehouse or approve a network allocation |
| Outgoing transfer | Respond to a request assigned to this source, decline with a reason, prepare the slip, record counts and confirm release | Pick the carrier, confirm on behalf of the team, receive at the other end or edit dispatched quantities |
| Incoming transfer | Preview an addressed slip, count goods, accept usable quantities and report discrepancies | Confirm the source release, overwrite earlier counts or settle losses and disputes |

### 2.2 Enforcement and acceptance checks

- Derive the active assignment from authenticated grants and the stored resource. Check both the action and the relevant warehouse on every API call. A campaign match, supplied warehouse ID, slip code or QR alone grants no access.
- Filter lists, totals, lookups, reports, exports, attachments and notifications by the same scope. On a related transfer, expose the counterparty name and relevant shipment details only. Keep unrelated records private.
- Test with a Huế staff account and a Đà Nẵng staff account in the same campaign. Huế can publish a local drive and receive a slip addressed to Huế. Reject changing the drive warehouse, opening Đà Nẵng inventory by direct ID, confirming its release or approving an adjustment.
- Verify that missing or revoked assignments block access, including submission from a previously opened form. Confirm repeated receipt cannot credit stock twice. These are planned checks.

### 2.3 Transport eligibility

A transport provider is distinct from a COORDINATOR-reported rescue team. Those teams continue to manage their own supplies. Internal teams cannot be assigned overlapping SOS and transfer duties.

## 3. One slip across both handovers

- Keep the replenishment request, transfer slip and transport assignment distinct. The source creates the slip only after checking what it can provide.
- Share the same slip with the destination and coordinator at issue. Show expected quantities first, then actual dispatched quantities when the source releases the goods.
- Use one stable slip code and QR at both ends. Manual code entry opens the same record. No second pickup code or destination OTP is needed.
- The code identifies the record. Each action requires the appropriate account, warehouse or team assignment, current state and version. Scanning alone never changes stock.
- Preserve the source declaration, internal team count and destination count separately for each item and unit. For external carriers, display the handover document in place of an app confirmation. Never infer an independent count from the document.
- Before departure, resolve mismatches by recounting or revising the slip. Retain earlier versions, update the reservation by the difference, notify the destination and require fresh confirmation of the current version.
- Freeze the actual issue at dispatch. Record each actor, time, quantity and exception. The record shows where counts diverged. It cannot establish physical identity or assign blame by itself.

## 4. Stock and reconciliation

| Event | Source | In transit | Destination |
| --- | --- | --- | --- |
| Manager selects source | Unchanged | None | Unchanged |
| Source issues slip | Reserve declared quantity once | None | Expected only |
| Team accepts or scans slip | No additional hold | None | Expected only |
| Source releases goods | Reduce on-hand and clear corresponding hold | Record actual issue | Expected only |
| Destination completes count and receipt | No second debit | Move quantities to accepted, damaged or unresolved records | Credit usable quantity once |

**Simulated example** — Đà Nẵng starts with 2,000 cases and Huế with 100. Reserving 500 leaves 1,500 available at source. Dispatch leaves 1,500 on hand at source, 500 in transit and 100 at destination.

| Item | Source issued | Team received | Destination accepted | Damaged | Missing |
| --- | ---: | ---: | ---: | ---: | ---: |
| Water, cases | 500 | 500 | 490 | 5 | 5 |

Huế now has 590 usable cases. Of the 500 dispatched, 490 are usable, five are damaged and five remain unexplained. Keep the discrepancy open for review. Missing goods never count as physical stock. Record excess quantities separately pending review. A clean receipt of all 500 would instead leave Huế with 600.

## 5. Scope limits and open decisions

- No physical lot identification, package labels, seals or mandatory photo workflow. No payload calculations, fleet registry or required vehicle or flight identifier for transfers.
- A team may list multiple plates in its profile. That separate team detail does not govern transfer eligibility.
- Still open for design review — partial sourcing across warehouses, grouping several slips into one trip, exact warehouse grant model, coordinator selection across campaigns, external handover document format and dispute escalation. The diagram follows one source, one slip and one trip.

## 6. Proposed delivery plan and acceptance checks

| Phase | Work | Acceptance check |
| --- | --- | --- |
| 1. Warehouse access | Extend [permissions](backend/05-permissions.md) and warehouse-scoped operations | Huế staff can create a local drive but cannot read or change unrelated Đà Nẵng stock |
| 2. Requests and slips | Implement source selection, issue, reservation, revisions and advance notice in Logistics | Selection leaves stock unchanged. Repeated issue requests cannot double-reserve |
| 3. Dispatch | Connect coordinator assignment, team availability and mobile pickup | A busy team is unavailable. A declined assignment can be replaced. A mismatched count blocks release. A stale or unrelated slip cannot authorize pickup |
| 4. Receipt | Implement both carrier paths, destination count and discrepancy review | The same slip opens at both ends. Repeat scans and retries cannot duplicate movements. The example credits 490 and preserves the difference |
| 5. Regression and demo | Exercise both paths, Vietnamese user messages and audit history | A transfer creates no SOS fulfillment or beneficiary delivery. Only received usable stock can feed subsequent relief pickup |

Keep inventory and the append-only stock ledger in Logistics. Coordinate team availability through service contracts. Preserve existing rescue and relief separation. These checks are planned and have not been run.
