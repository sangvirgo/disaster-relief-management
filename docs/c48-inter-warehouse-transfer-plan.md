# C48 inter-warehouse transfers

**Delivery plan — 2026-12-21.** This revision supersedes the three-click proposal. Keep a named carrier and independent handovers while automating data entry. FR-LOG-02, UR-05, UR-10 and TC-17 extend the [delivery plan](c48-technology-and-delivery-plan.md). The following describes target behavior, not test results.

## 1. Workflow

```mermaid
flowchart TD
    A["Stock shortage warning"] --> B{"Local warehouse staff choose"}
    B --> C["Open a local donation drive"]
    B --> D["Edit prefilled replenishment request"]
    E["Manual request without a warning"] --> D
    D --> F["Operations manager reviews suggested source and selects warehouse"]
    F --> G{"Source staff check prefilled quantities"}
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
- Suggest active sources covering every line from available stock outside the affected area. Rank by shortest travel distance. Label approximate distances and unknown coverage. Allow the manager to select another eligible source. Use Decision 18/2021/QĐ-TTg as planning context. The project hazard list is not a live storm boundary. Use current incident areas where known and disclose missing data. Check availability again under lock.
- Coordinator assigns an available APP team or identifies a third-party carrier. Never use COORDINATOR-reported rescue teams for warehouse pickup. Internal teams remain unavailable for competing missions during transport. Both warehouses see status, assigned team, leader, contact and current vehicle plate where available. Reassignment revokes previous access. No fleet, payload, seal or physical lot tracking.
- A stable slip QR/code identifies one transfer. Authenticate and authorize every action separately. Keep the source declaration, team count and destination count independent. Pre-fill expected quantities, allow edits and preserve differences. No second OTP. External handover evidence replaces team account confirmation.
- Keep stock in Logistics and team availability in Response via service contracts. No SOS, relief commitment or supply request is created. No direct cross-service database reads.

## 3. Stock and audit

The existing red navigation badge counts distinct slips with unseen updates. An issued slip alerts the destination. Opening it marks only that version seen for that account. Arrival alerts the destination again. Count and receive directly on that slip. Local stock and shortages share one menu entry.

Require version checks and idempotent commands. Lock balances in stable order. Record actor, time, changed quantities and reasons. No movement on request, selection or scanning. Reserve once on issue, release on cancellation before dispatch, debit on dispatch and credit only usable stock at receipt. Preserve immutable ledger history. Never cancel dispatched goods or silently change the issue. Discrepancies require review, never automatic blame.

Simulated example: Đà Nẵng starts with 2,000 cases and Huế with 100. Issue 500, leaving 1,500 available at source. After dispatch 500 are in transit. Receiving 490 usable, five damaged and five missing leaves 590 usable at destination. A retry must leave balances unchanged.

## 4. Implementation and acceptance

1. Scope Identity grants to warehouses and enforce local operations in Logistics.
2. Implement replenishment, source suggestions, reservations, transport, discrepancies and ledger checks. Integrate Response team availability.
3. Add Vietnamese Web and Mobile actions with prefilled forms, paginated tables, progress and QR/manual lookup. Keep existing donation and SOS paths.
4. Exercise local APIs and Web on port 5174. Test wrong warehouse, stale/repeated requests, invalid quantities, competing duties, rejection, internal/external paths, mismatches and exact stock effects. Document any remaining gaps.
