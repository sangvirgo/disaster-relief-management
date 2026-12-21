# C48 inter-warehouse transfers

**Delivery plan — 2026-12-21.** This revision supersedes the three-click proposal. Keep a named carrier and independent handovers while automating data entry. FR-LOG-02, UR-05, UR-10 and TC-17 extend the [delivery plan](c48-technology-and-delivery-plan.md). The following describes target behavior, not test results.

## 1. Workflow

```mermaid
flowchart TD
    A["Stock shortage warning"] --> B{"Local warehouse staff choose"}
    B --> C["Open a local donation drive"]
    B --> D["Edit prefilled replenishment request"]
    E["Manual request without a warning"] --> D
    D --> F["Manager reviews nearest-first allocations and can edit each warehouse and quantity"]
    F --> Z["Split atomically into one slip per contributing warehouse"]
    Z --> G{"Each source checks its own prefilled quantities"}
    G -->|Decline with reason| F
    G -->|Issue slip| H["Hold stock once, generate QR, notify destination and coordinator"]
    H --> I{"Coordinator assigns transport"}
    I -->|Internal| J{"Team accepts?"}
    J -->|No| I
    J -->|Yes| K["Team scans slip or enters code and checks prefilled count"]
    K -->|Mismatch| L["Stop release and recount"]
    L --> K
    K -->|Match| M["Source confirms release"]
    I -->|External| N["Record provider, representative and handover reference"]
    N --> M
    M --> O["Debit source once and track goods in transit"]
    O --> P["Carrier presents the same slip at destination"]
    P --> Q["Destination verifies prefilled counts and edits differences"]
    Q -->|Match| R["Credit usable goods and close"]
    Q -->|Difference| S["Credit usable goods once and record discrepancy"]
    S --> T["Operations manager reviews and closes with reason"]
```

## 2. Scope and decisions

- Warehouse staff see their assigned warehouse only. Permit local stock, movement history, alerts, donation drives, issues, returns, correction requests and local reports. Count incoming transfers within the transfer slip. Keep donation receipt counting in the reviewer workspace. Managing local drives grants no donation intake or review rights. Deny network maps, unrelated balances, staff or warehouse administration, approvals, dispute review, SOS details, campaign management and dispatch. Enforce permissions server-side on reads, writes, exports and notifications. A transfer exposes only relevant counterparty and carrier details.
- Keep the two warning actions independent. Manual requests also work without a gap. Allow reserves beyond current need, up to 9,999 per line, positive quantities at item precision, 1–30 distinct items. Do not reduce donation goals because transfers exist. Prevent duplicate transactions.
- Include active warehouses with positive available stock of at least one requested item. Exclude the destination, unmapped sources, unreachable routes and active campaign areas. Decision 18/2021/QĐ-TTg provides planning context. Campaign areas are an operational proxy and do not establish live storm boundaries.
- Order eligible sources by increasing route length, breaking ties by warehouse ID. If private road data is unavailable, use approximate geographic distances consistently across the list. For each item independently, assign the lesser of remaining demand and available stock, then proceed to the next source. Stop at zero remaining demand.
- Display positive suggestions immediately. Each row has a warehouse dropdown and an editable quantity. Changing warehouse keeps the entered quantity and revalidates it. Other selected warehouses are unavailable for that item. Allow adding a new row, removing a row or restoring suggestions. Require exact coverage per item and at most 30 contributing warehouses. Show shortages without silently reducing the request.
- A single manager command validates and locks the balances, then creates one independently actionable slip per contributing warehouse. The first keeps the original ID and code. The others refer to that code. Preserve the original quantities and allocation in audit history. A declined slip can be allocated again only for its own share. Cancelling an eligible slip takes a single click and affects only that slip.
- Coordinator assigns an available APP team or identifies a third-party carrier. Never use COORDINATOR-reported rescue teams for warehouse pickup. Internal teams remain unavailable for competing missions during transport. Both warehouses see status, assigned team, leader, contact and current vehicle plate where available. Reassignment revokes previous access. No fleet, payload, seal or physical lot tracking.
- A stable slip QR/code identifies one transfer. Authenticate and authorize every action separately. Keep the source declaration, team count and destination count independent. Pre-fill expected quantities, allow edits and preserve differences. No second OTP. External handover evidence replaces team account confirmation.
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
