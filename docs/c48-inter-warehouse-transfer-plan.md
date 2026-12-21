# C48 inter-warehouse transfers

**Delivery plan — 2026-12-21.** This revision supersedes the three-click proposal. Keep a named carrier and independent handovers while automating data entry. FR-LOG-02, UR-05, UR-10 and TC-17 extend the [delivery plan](c48-technology-and-delivery-plan.md). The following describes target behavior, not test results.

## 1. Workflow

```mermaid
flowchart TD
    P["Manager approves an automatic replenishment proposal (§5)"] --> G
    A["Stock shortage warning"] --> D["Edit prefilled replenishment request"]
    E["Manual request without a warning"] --> D
    D --> F["Manager reviews nearest-first allocations and can edit each warehouse and quantity"]
    F --> Z["Split atomically into one slip per contributing warehouse"]
    Z --> G{"Each source checks its own prefilled quantities"}
    G -->|Decline with reason| F
    G -->|Issue slip| H["Hold stock once and notify destination and coordinator"]
    H --> I{"Coordinator assigns transport"}
    I -->|Internal| J{"Team accepts?"}
    J -->|No| I
    J -->|Yes| K["Source reveals private pickup QR or six digits. Team enters it and checks the count"]
    K -->|Mismatch| L["Stop release and recount"]
    L --> K
    K -->|Match| M["Source confirms release"]
    I -->|External| N["Record provider, representative and handover reference"]
    N --> M
    M --> O["Debit source once and track goods in transit"]
    O --> P["Team shows a new receipt code on arrival. External carrier presents the document"]
    P --> Q["Destination verifies prefilled counts and edits differences"]
    Q -->|Match| R["Credit usable goods and close"]
    Q -->|Difference| S["Credit usable goods once and record discrepancy"]
    S --> T["Operations manager reviews and closes with reason"]
```

## 2. Scope and decisions

- Warehouse staff see their assigned warehouse only. Permit local stock, movement history, alerts, donation drives, issues, returns, correction requests and local reports. Count incoming transfers within the transfer slip. Keep donation receipt counting in the reviewer workspace. Managing local drives grants no donation intake or review rights. Deny network maps, unrelated balances, staff or warehouse administration, approvals, dispute review, SOS details, campaign management and dispatch. Enforce permissions server-side on reads, writes, exports and notifications. A transfer exposes only relevant counterparty and carrier details.
- Automatic proposals (§5) replace the separate drive and transfer actions for the operations manager; quantities come from §5. Manual requests also work without a gap. Allow reserves beyond current need, up to 9,999 per line, positive quantities at item precision, 1–30 distinct items. Do not reduce donation goals because transfers exist. Prevent duplicate transactions.
- Include active warehouses with positive spare stock (available minus their own unmet demand and max-min minimum) of at least one requested item. Exclude the destination, unmapped sources, unreachable routes and active campaign areas. Decision 18/2021/QĐ-TTg provides planning context. Campaign areas are an operational proxy and do not establish live storm boundaries.
- Order eligible sources by increasing route length, breaking ties by warehouse ID. If private road data is unavailable, use approximate geographic distances consistently across the list. For each item independently, assign the lesser of remaining demand and spare stock, then proceed to the next source. Stop at zero remaining demand.
- Display positive suggestions immediately. Each row has a warehouse dropdown and an editable quantity. Changing warehouse keeps the entered quantity and revalidates it. Other selected warehouses are unavailable for that item. Allow adding a new row, removing a row or restoring suggestions. Require exact coverage per item and at most 30 contributing warehouses. Show shortages without silently reducing the request.
- A single manager command validates and locks the balances, then creates one independently actionable slip per contributing warehouse. The first keeps the original ID and code. The others refer to that code. Preserve the original quantities and allocation in audit history. A declined slip can be allocated again only for its own share. Cancelling an eligible slip takes a single click and affects only that slip.
- Coordinator assigns an available APP team or identifies a third-party carrier. Never use COORDINATOR-reported rescue teams for warehouse pickup. Internal teams remain unavailable for competing missions during transport. Both warehouses see status, assigned team, leader, contact and current vehicle plate where available. Reassignment revokes previous access. No fleet, payload, seal or physical lot tracking.
- A stable DC number identifies the transfer. Internal pickup and receipt use distinct six-digit credentials. Only the source sees the first at ACCEPTED. Only the assigned team leader sees the second after dispatch. The destination may enter it after arrival. QR codes encode the same private digits. External carriers use a handover document instead. Keep all counts independent and authorize each operation separately.
- Keep stock in Logistics and team availability in Response via service contracts. No SOS, relief commitment or supply request is created. No direct cross-service database reads.

## 3. Stock and audit

The existing red navigation badge counts distinct slips with unseen updates. An issued slip alerts the destination. Opening it marks only that version seen for that account. Arrival alerts the destination again. Count and receive directly on that slip. Local stock and shortages share one menu entry.

Require version checks and idempotent commands. Lock balances in stable order. Record actor, time, changed quantities and reasons. No movement on request, selection or scanning. Reserve once on issue, release on cancellation before dispatch, debit on dispatch and credit only usable stock at receipt. Preserve immutable ledger history. Never cancel dispatched goods or silently change the issue. Discrepancies require review, never automatic blame.

Simulated example: Đà Nẵng starts with 2,000 cases and Huế with 100. Issue 500, leaving 1,500 available at source. After dispatch 500 are in transit. Receiving 490 usable, five damaged and five missing leaves 590 usable at destination. A retry must leave balances unchanged.

**Multi-source example.** Huế requests 500 raincoats. Each eligible warehouse has 80 free. The first six supply 480 in total and the seventh supplies 20. Moving 10 from the first to the last changes their quantities to 70 and 30. All seven slips must still sum to 500. Selection does not reserve goods. Each source holds its share at issue.

## 4. Implementation and acceptance

1. Scope Identity grants to warehouses and enforce local operations in Logistics.
2. Implement replenishment, source suggestions, reservations, transport, discrepancies and ledger checks. Integrate Response team availability.
3. Add Vietnamese Web and Mobile actions with prefilled forms, paginated tables, progress and QR/manual lookup. Keep existing donation and SOS paths.
4. Exercise local APIs and Web on port 5174. Test wrong warehouse, stale/repeated requests, invalid quantities, competing duties, rejection, internal/external paths, mismatches and exact stock effects. Document any remaining gaps.

## 5. Replenishment proposals

The proposal flow replaces the warning actions in §1–2. Warehouse staff can read proposals for their own warehouse and can still open a manual request from Transfers. A SYSTEM operations manager approves one proposal to start the selected transfer, create a draft donation drive, or both.

```mermaid
flowchart LR
    A["Warehouse stock, incoming goods, demand and consumption"] --> B["Calculate inventory position and max-min proposal"]
    B --> C["Rank warehouse sources that can spare stock"]
    C --> D["Manager reviews and approves once"]
    D --> E["Selected transfer waits for source staff"]
    D --> F["Draft drive covers the remainder"]
    E --> G["Usable stock received"]
    F --> G
    G --> H["Top up the oldest eligible pickup requests"]
```

All quantities use integer units at the item's scale. Available stock `A = on_hand − reserved`. Incoming `I` adds remaining drive targets and open incoming transfers using issued quantity when recorded. `D` counts known unmet demand and pickup shortfalls, merging overlapping need and request amounts so the same need is counted once. Estimated demand remains a forecast. `AMC_total` is the nonnegative net ISSUE and RETURN consumption over 30 days. With flood season active or starting within 30 days at the nearest reference area, use `f = season_factor`. Otherwise use 1.

| Calculation | Rule |
| --- | --- |
| Min and Max | Round up `AMC_total × f × days / history_days` at item precision for both windows. Min is at least the reserve floor and Max is at least Min. |
| Stock position | `SP = A + I` |
| RED | `SP < D` |
| YELLOW | `SP − D < Min`, if the RED rule did not apply |
| Order quantity | `Q = max(0, D + Max − SP)` |
| Urgent and buffer | `urgent = max(0, D − SP)`, `buffer = Q − urgent` |
| Nearest eligible source | `spare = A_source − D_source − Min_source`. Exclude inactive, unmapped, affected and nonpositive-spare sources. Rank by distance then ID, and mark straight-line fallback as approximate. |
| Split | Transfer `min(Q, spare)` from one chosen source. The draft drive covers the remainder. |

Reserve floors apply even without usage history. Catalog type and unit defaults are NUOC_UONG/CHAI 100, QUAN_AO/CAI 30, LUONG_THUC/GOI 100, CHAN_MEN/CAI 20, Y_TE/CAI 10 and one whole unit otherwise. The issue transaction rechecks each balance after reservation and rolls back the entire slip if local demand or the reserve would be consumed. The operations editor requests a refresh after saving parameters.

The defaults of 7 days, 14 days and a 1.50 flood-season multiplier are policy parameters. The manager edits them with a version check and an audit trail. The history window is fixed at 30 days. The proposal retains its calculation, candidate outcomes and time. Approval recalculates the inputs under the warehouse advisory lock and returns a refreshed row if the quantity or selected spare changed. One transaction records the accepted proposal and both outputs. The source may still decline and the manager may reselect using the same spare policy.

Credits from transfer receipt and donation posting reserve up to the amount newly credited against READY, unexpired requests in creation order. For an already-reserved line, increase its single commitment's cumulative quantity and write a RESERVE movement against the same commitment. For an empty line, create its commitment and movement together. Issued, returned and delivered counters are unaffected by the top-up, and line reservations, ledger totals and the request version advance in one transaction. The request's existing read flow shows the updated quantities.

| Scientific basis | Application |
| --- | --- |
| [USAID \| DELIVER PROJECT, *The Logistics Handbook*](https://pdf.usaid.gov/pdf_docs/pnaeb974.pdf) | Max-min inventory control, time-based stock levels, and an emergency order point |
| [Paterson, Kiesmüller, Teunter and Glazebrook (2011), *Inventory models with lateral transshipments: A review*, EJOR 210(2), 125–136](https://doi.org/10.1016/j.ejor.2010.05.048) | Lateral stock transfer from warehouses that can protect their own service level |
| [Balcik and Beamon (2008), *Facility location in humanitarian relief*, IJLRA 11, 101–121](https://doi.org/10.1080/13675560701561789) | Distance and coverage as humanitarian supply-network considerations |
| [*Sphere Handbook*, 2018](https://disasterlaw.ifrc.org/sites/default/files/media/disaster_law/2021-01/Sphere-Handbook-2018-EN.pdf) | Accountable stock handling, usable goods, and supply-chain planning |
| [Decision 18/2021/QĐ-TTg, Article 5(27)](https://chinhphu.vn/default.aspx?docid=203152&pageid=27160) | Seasonal flood windows. Active campaign footprints independently determine source exclusion. |
