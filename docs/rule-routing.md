# Reliva SOS routing rules

**Version 2.1 · 2026-12-13 · Local implementation · Baseline 13cd9f62**

> **Update 2026-12-15 — rescue and relief are separate flows (user rule).** A verified SOS serves exactly one need: verifying a report that asks for rescue and goods keeps the rescue on that SOS and moves the goods to a verified child relief SOS (`split_from_request_id`). A route never mixes the two (`409 ROUTE_NEEDS_MIXED`, `assertSingleNeedGroup`), and the nearby-SOS list only offers SOS with the same need. A rescue route therefore has no warehouse stop; a relief route keeps exactly one pickup. New missions are `RESCUE` or `DELIVERY`, never `COMBINED`. Everything below about **mixed** stops (rescue with deferred goods, the `4t + 900g` weight, "warehouse serving an urgent rescue", T34, T41 deferred closeout, Q7) applies only to legacy `COMBINED` missions created before this date. Declared danger stays a separate reporter flag, so a rescue route still mixes urgent (P1 or declared danger) and ordinary stops and the urgent-arrival criterion applies as before.

## Local rescue windows experiment · 2026-12-18

This section supersedes the urgent set and weighted wait rules below for pure rescue. Delivery and legacy mixed planning retain the previous evaluation. P1 must be first. Next come declared danger and P2 together, then ordinary P3 and P4. Enumerate all orders inside these bands (at most 120). An ordinary P2 may precede a declared-danger rescue, and P4 may precede P3, only when the entire early run to the next protected stop costs at most 0.1 s more driving than going directly. No fixed stop count applies within the five-SOS limit.

| Demo setting | Default seconds |
| --- | ---: |
| C48_RESCUE_DANGER_S (P2) | 180 |
| C48_RESCUE_DANGER_P34_S (P3 or P4) | 300 |
| C48_RESCUE_P2_S | 300 |
| C48_RESCUE_P3_S | 600 |
| C48_RESCUE_P4_S | 900 |
| C48_RESCUE_STOP_S | 120 |

These configurable assumptions are not measured service times or safety targets. A draft projects direct arrival from the planning instant and the directed OSRM matrix. If a direct cell is absent the reachable cumulative drive is used. A stop's soft due time is direct arrival plus its allowance. P1 gets no allowance. Persist Unix milliseconds in route stops as rescue_window.direct_ms and rescue_window.due_ms. received_ms anchors total wait, arrival_ms is a forecast for that route calculation. Old rows need not contain these fields. A new assignment in the same work cycle reads the earliest committed window from mission plans or initial revisions. Drafts and unaccepted offers carry preview_travel_ms. Only ACCEPT fixes accepted_ms and computes direct_ms = accepted_ms + preview_travel_ms, then due_ms = direct_ms + allowance in milliseconds. The preview marker is removed in the same transaction. Declined previews are ignored. Previously committed or unmarked legacy windows stay fixed.

For each band in order minimize maximum declared-danger lateness, maximum lateness, sum of lateness, maximum wait since receipt, sum of waits and sum of protected arrivals. Break ties by driving time, metres and IDs. For a proposed departure from strict order, compare the two full OSRM routes and fall back to strict if protected driving arrivals slip by over 0.1 s or the proposal no longer improves the score. The matrix search is exhaustive within bands, full route validation is limited to the two finalists. A missed target is shown in the Web forecast, not grounds for abandoning service.

Acceptance and completed, failed or cancelled stops can trigger a new forecast for remaining multi-stop timed routes. A leg in progress stays pinned. Replanning uses current time plus only future service intervals. A changed origin never extends the stored window. The timing model uses the priority and danger snapshot of the mission, not live retriage. See rescue-order.spec.ts and mission-route-recovery.spec.ts.

## V2 governing rules

This section supersedes conflicting assumptions in the archived proposal below. Coordinator choices determine team, group and priority. The solver only sequences and allocates work within that choice. These demo heuristics have no clinical validation.

### V2.1 Inputs, limits and service

- One to five unique SOS in one active campaign and incident class. Since 2026-12-15 there is no distance limit between SOS: the 8 km geodesic group diameter (C48_ROUTING_GROUP_DIAMETER_M) was removed, and road distances have no pairwise or total cutoff. The group also shares one need (rescue or relief). Every leg used must be reachable. Each new route allows zero or one effective P1 SOS. The warehouse never consumes a priority slot. This applies equally to app and external teams.
- Use the directed OSRM road time and distance matrix from the team position. Ask OSRM for geometry in the selected order. Travel estimates exclude rescue duration, warehouse waiting and loading. Assume sufficient capacity. Flood closures, item urgency, service times, onboard inventory across missions and team availability forecasting are outside the model.
- One visit per SOS and at most one pickup. A pickup contributes travel time but has no waiting score of its own. External teams manage their own supplies. They never receive a pickup, a supply plan or a system stock request.
- A goods-only visit requires an eligible pickup before that visit. A rescue-only visit needs none. (Legacy before 2026-12-15: a mixed report may be served in full or have rescue first with residual delivery tracked in the same cycle. New routes never hold a mixed report.) An inbound report of danger or P1 protects a rescue. A P1 goods-only stop has a high weight without rescue precedence.

### V2.1a Single-P1 admission rule

Apply this rule before scoring. Keep the original SOS priority in its history. Only the anchor with outstanding delivery in the current work cycle uses the coordinator's optional delivery_priority. If that value is absent use the original priority. Other stops keep their original priority. No override can lower an ordinary rescue. Count P1 for all service types, including goods-only visits. A P2 rescue with reported danger still has urgent protection without consuming the P1 slot.

| Anchor | Other stop | Decision |
|---|---|---|
| Rescue P1 | Another P1 of any type | Reject, even if both locations coincide |
| Rescue P1 | P2, P3 or P4 | Allow subject to existing guards |
| Original P1, pending delivery chosen as P3 | Rescue P1 | Allow, rank teams relative to the rescue P1 |
| Original P3, pending delivery chosen as P1 | Rescue P1 | Reject |
| Original P1, pending delivery without override | Rescue P1 | Reject |
| No P1 | Up to five ordinary SOS in total | Allow subject to existing guards |

Manual selection, quick fill and post-verification selection must skip the second P1. Removing the first P1 frees its slot. Never silently downgrade a report. Check team suggestions, draft creation, retries, queued computation and the locked pre-offer snapshot. Reject conflicting groups with HTTP 409 and ROUTE_GROUP_P1_LIMIT. Show old invalid ready drafts for inspection only. Preserve assigned missions, route recovery and history.

### V2.2 Decision order

1. Consider no pickup when possible and one candidate at a time from the Logistics preview within 30 km of the first supply request in the snapshot. Reject a warehouse if any mandatory recipient has no matching item there. Never drop that recipient. For each candidate enumerate subsets of mixed recipients. Aggregate the selected quantities by item before estimating coverage. At most 32 subsets times 720 orders per store, with infeasible branches pruned. Reuse one matrix when road access permits.
2. While urgent rescues remain, visit only those rescues or a warehouse serving one of them. Minimize the sum of urgent arrivals in seconds at OSRM tenth-second precision. No assumed zero-duration relief stop may jump ahead of a life-threatening rescue. A pickup on the way to a mixed urgent stop can win at equal arrival time.
3. At equal urgent arrival cost, compare all eligible warehouses by the existing score, including partially stocked ones. Minimize the weighted sum across recipients. The demo uses priority factors 8, 4, 2, 1 for P1 through P4, multiplied by sqrt(max(1, people affected)). Unknown count uses 1. Charge each rescue three times its driving arrival and each goods need once its arrival. Add 900 seconds times the uncovered fraction to the goods term before applying the weight. Coverage averages per-item shares of selected demand. Deferred goods have zero coverage. The 900 seconds model the accepted extra trip as a tunable penalty, never an SLA or an actual ETA.
4. Break ties by lower aggregate missing fraction, driving time, distance and stable stop IDs. Revalidate selected warehouse and recipient lines before offering. Stock remains subject to the transaction at reservation.

### V2.3 Execution and residual demand

- A route proposal is an estimate. For each submitted line the leader confirms the remaining need. Add prior deliveries, outstanding issues and active holds exactly once. An estimate of six reduced to two leaves one missing when only one is reserved. Keep the estimate for audit. Omitted lines are unchanged.
- Allocate each item independently at reservation using proportional shares in integer stock units. Assign remainders by largest fractional part and stable target order. Preserve requested quantities, shortfalls, warehouse locks, issue records and delivery reconciliation. Example: 60 units against 50/30/20 yields 30/18/12.
- Keep the active leg and the existing order after normal completion. Refresh remaining road geometry from the latest usable position. Failure and cancellation use the recovery worker. Retain original route history. A failed pickup cannot count as a completed goods-only delivery.
- Persist deferred goods or a reported stock shortfall on the completed stop event. The latest completed event for the same work cycle guards automatic resolution. Bulk route closeout skips deferred work. The coordinator can review the outcome or select a delivery priority and another team from the existing SOS. No automatic second dispatch. Confirm the recipient location before dispatch. A location change follows the existing supplement and review flow.
- The follow-up route uses only outstanding quantities. The selected priority applies to its anchor stop. The original SOS priority, history and work cycle are preserved. Other grouped recipients keep their own priority. A successful delivery clears the pending marker. The normal settlement and resolution guards still apply. With no available team the request stays in the queue.
- Team ranking uses effective priority for new routed groups. Direct assignments bypassing route planning keep their existing behavior. The planner does not allocate other teams globally or infer whether another rescue is pending outside the selected group.

### V2.4 Local verification

| Case | Observed through localhost:5174 with local APIs |
|---|---|
| T34 · Mixed P1, rescue P3, goods P2 | P1 rescue → P3 rescue → warehouse → P2 delivery. Only P2 appears on the pickup. |
| T35 · Remove P2 | P1 then P3 without a warehouse. P1 alone also takes no detour. |
| T36 · Remove P1 | P3 before pickup and P2. A lone P2 takes the warehouse first. |
| T37 · Deferred P1 | Completing rescue left the request TRIAGED. Selecting P3 in the follow-up panel offered a DELIVERY mission to a different team. |
| T38 · Historical run before removal of the full-stock preference | First pass delivered only a blanket to one recipient and rice to the other. Both remained pending. Revised selection chose the fully stocked central warehouse in individual and combined drafts. |
| T39 · Residual grouped delivery | Three remaining item types per recipient. No repeat rice or blanket for the respective recipient. Both requests closed after successful delivery. |
| T40 · Historical V2 only, two P1 reports | Before V2.1 this was permitted. New dispatches must reject this case. The app team served two P1 rescues, then P3 and P4 rescues, then picked up goods for P2. The external preview had five SOS and zero warehouse visits. |
| T41 · Bulk closeout and reporter status | Three SOS closed. Two deferred requests were blocked from bulk closeout and remained TRIAGED. The citizen view showed pending delivery. |
| T42 · New group with two P1 | Both team selection and draft creation reject the group. The same applies to an attempted override on an ordinary rescue. |
| T43 · Follow-up delivery P1 → P3 | App team preview visited P1 rescue, P2 rescue, warehouse and P3 delivery. A separate external preview omitted the warehouse. |
| T44 · Follow-up delivery P3 → P1 | The picker disables another P1. API rejects the combination. |
| T45 · Quick fill | One P1 plus four lower-priority stops fit. Unchecking the P1 allows a different P1. |

Deterministic tests are in `backend/apps/response/test/route-supply-plan.spec.ts`, `route-optimizer.spec.ts` and `backend/apps/logistics/test/route-allocation.spec.ts`. The evidence above concerns local demo data only.

---

### V2.5 Reproducing a decision

For each SOS, let t be cumulative driving seconds from the team origin, including every preceding warehouse leg. Let g be the uncovered fraction from zero to one. For each selected item, divide available stock by total selected demand for that item, cap at one and average those shares over this recipient's item lines. Subtract that average from one to get g. A fully deferred delivery has g = 1. A rescue without goods has g = 0.

| App team visit | Cost before priority and population weighting |
|---|---:|
| Rescue only | 3t |
| Goods only | t + 900g |
| Mixed, including rescue with deferred goods (legacy `COMBINED` only since 2026-12-15) | 4t + 900g |
| Warehouse | 0 |

Multiply the entire row, including the shortage penalty, by the priority and population factors. Only compare this sum after urgent arrivals and the mandatory basket check. For external teams the planner does not score inventory gaps. A single stop without alternatives can bypass the matrix and go straight to road geometry.

- Straight road, same direction and speed, warehouse at 0.8 km, ordinary P2 rescue at 1 km, urgent mixed P1 at 3 km. With sufficient stock and equal direct and via-warehouse times, visit warehouse → P1 → P2. Passing the P2 location requires no service stop. Its unknown rescue duration could delay P1.
- One urgent mixed P1 reached in 180 seconds directly or 300 seconds via the warehouse. The direct rescue wins on the first criterion even though its unweighted score is 1,620 versus 1,200. The 900 seconds are a scoring assumption. They neither reserve another team nor guarantee a delivery time.
- With two urgent rescues (for example P1 and a danger-flagged P2), the first criterion is their summed arrival time. A lower sum can still delay one person. There is no per-person maximum delay guard. The complete-basket preference can also make a nonurgent rescue wait longer. Both trade-offs need coordinator review.

### V2.6 State and interface contract

| Action | Expected effect |
|---|---|
| Offer and accept | The coordinator selects the team. The route records the chosen stops and pickup recipients. |
| Complete a rescue with deferred goods or a short delivery | A MISSION_COMPLETED event carries deferred_supply and work_cycle. With no other active mission the SOS returns to TRIAGED. The reporter sees MISSION_SUPPLY_PENDING. |
| Review residual demand | The queue shows the remaining goods task. The coordinator can check the map, choose delivery priority and offer another route, or open the existing closeout review if demand ended. The location check is advisory. |
| Offer follow-up | Keep the same SOS and cycle. The draft's optional delivery_priority changes the anchor stop only. The web panel requires a selection. A delivery-only group yields DELIVERY. |
| Complete follow-up | New shortfall keeps the request pending. Otherwise the latest completion clears the marker, and normal settlement checks determine closure. Failed or cancelled work does not itself satisfy demand. |

Implementation references: [visit selection](../backend/apps/response/src/missions/route-supply-plan.ts), [travel cost](../backend/apps/response/src/missions/route-optimizer.ts), [dispatch and progress](../backend/apps/response/src/missions/mission-routing.service.ts), [stock shares](../backend/apps/logistics/src/supply-requests/route-allocation.ts), [automatic closure](../backend/apps/response/src/resolution/request-resolution.candidates.ts), [bulk closure](../backend/apps/response/src/missions/mission-closeout.service.ts), [dispatch panel](../frontend/web/src/features/coordinator/Coordinator.tsx), [team actions](../frontend/web/src/features/coordinator/RoutedMissionPanel.tsx), [citizen tracking](../frontend/web/src/features/citizen/TrackingProgress.tsx).

### V2.7 Evidence boundaries and review backlog

- Local run on 2026-12-13: 1,358 backend Jest tests passed, 8 skipped. All 204 web tests passed. Local Response and Logistics images and the web build succeeded. Playwright used port 5174 with local APIs. Some actions used authenticated API calls through the proxy. The external team case covered preview only.
- Eight local demo requests were created. The first three closed after reconciliation. The five-stop group closed three and left WX20YRJXHN and R96QQMASTQ pending at the end of the run. Stock was reserved, issued and delivered. No production reset or deployment.
- The zero-detour, two-minute gain and 50/30/20 allocation examples have deterministic test coverage. They are not live timing or scarcity measurements. Expo, simultaneous warehouse reservations, an OSRM outage and flooded-road behavior were not exercised end to end.
- Review before widening scope: the route does not automatically reserve a second team, and no global queue optimization is performed. Ties in proportional rounding use target order. Per-recipient integer rounding can differ from matrix coverage estimates. The 900-second penalty, weights, and full-basket preference remain demo settings.

## Archive · Version 0.1 · 2026-12-12 · Original proposal and counterexamples

The remaining sections preserve the original evidence and research IDs for comparison. V2 governs implementation.

**Decision under review:** For a team and a set of SOS reports chosen by a coordinator, which work should be done at each visit, where should goods come from, and in which order should those visits happen?

**Recommendation:** Protect the time at which assistance can actually start. Keep every outstanding goods obligation visible. Compare total driving time only after comparing service outcomes. A shorter route can leave a person waiting much longer.

This is the living review file. Sections 1 and 2 describe evidence and current constraints. Sections 3–7 propose a policy. Section 8 contains challenges, including cases the current API cannot represent. No proposal changes the running application. P1–P4 are human decisions. The rules are for this capstone, with no claim of clinical validation or official emergency-response policy.

## 1. Start with two counterexamples

### A. Da Nang, observed demo mission

The Team 1 route in Da Nang started with DANANG0002 (P1, rescue and goods), then Kho B, DANANG0003 (P2, rescue only), DANANG0005 (P2, goods only). The pickup served only the last SOS. Compare the remaining work immediately after the first rescue. Call these physical locations **W**, **R3**, **G4**. Numbers refer to the original positions in the screenshot, not priorities or permanent stop IDs.

| From the completed first point | Road distance | Driving time | Arrival at R3 | Arrival at G4 |
|---|---:|---:|---:|---:|
| W → R3 → G4, observed | 9,088.4 m | 705.7 s | 667.2 s | 705.7 s |
| R3 → W → G4, proposed | 9,553.1 m | 750.3 s | 66.5 s | 750.3 s |

The rescue starts **600.7 seconds earlier** for **44.6 seconds** more driving and 464.7 m extra. With identical service times in both orders, a five-minute warehouse stop increases the rescue advantage to **900.7 seconds**. G4 is still reached 44.6 seconds later because both plans finish the same preceding tasks. If warehouse readiness depends on arrival time, compute the wait separately for each order.

Evidence from the previous read-only demo review: the first row matches the saved initial route legs. The second is a road-provider replay, not a second mission. Re-running the repository optimizer on the directed table below selected W → R3 → G4. The table and full-route estimates differ, so keep the two measurements separate.

| OSRM Table seconds, from ↓ to → | First point | W | R3 | G4 |
|---|---:|---:|---:|---:|
| First point | 0 | 345.2 | 66.5 | 89.9 |
| W | 333.8 | 0 | 276 | 314.5 |
| R3 | 94.3 | 323.3 | 0 | 38.5 |
| G4 | 80.1 | 309.1 | 37.9 | 0 |

The matrix totals are 659.7 s, 704.3 s and 697.6 s for W → R3 → G4, R3 → W → G4 and W → G4 → R3 respectively. These are the only three orders satisfying W before G4. The full-route replay gives 391.2 + 276 + 38.5 and 66.5 + 369.3 + 314.5. Compare directions and waypoint constraints before showing an ETA. The original matrix used at dispatch was not archived in the evidence.

### B. Straight line supplied by the user

Team at 0 km, warehouse W at 0.8 km, rescue-only R2 at 1 km, mixed B1 at 3 km. B1 is P1, R2 is P2. Assume a two-way line, speed 30 km/h, full stock, enough capacity, no return to base. The SOS diameter is exactly 2 km. All times below are synthetic minutes. Let w be total time stopped at W, r be time serving R2 and b be time serving B1 before leaving it. Passing a point does not complete work there.

| Order | P1 rescue starts | P2 rescue starts | Driving | P1 goods |
|---|---:|---:|---:|---|
| W → R2 → B1 | 6 + w + r | 2 + w | 3 km | On the vehicle at B1 |
| W → B1 → R2 | 6 + w | 10 + w + b | 5 km | On the vehicle at B1 |
| R2 → W → B1 | 6.8 + r + w | 2 | 3.4 km | On the vehicle at B1 |
| B1 → R2 | 6 | 10 + b | 5 km | Requires a separate goods plan unless already carried |
| B1 → R2 → W → B1 | 6 | 10 + b | 7.4 km | Second visit, outside the current one-visit model |

**Proposed answers, assuming the goods can be deferred without preventing rescue:**

- w = r = 0 exactly, goods required on this tour: W → R2 → B1. All P1 timing ties are resolved by the earlier P2 rescue. The current P1-first constraint excludes this order. Allowing it requires explicit approval of R04.
- w = 0, r = 15: W → B1 → R2. The P1 arrival is still six minutes and the team carries its goods.
- w = 5, r = 15: the first two options take 26 and 11 minutes to reach P1. Recommend immediate travel to B1 with a separately accountable goods task. If nobody can cover that task, show the conflict and the 11-minute combined alternative to the coordinator. Never present the 5 km rescue-only tour as complete delivery.
- If the item is essential to performing the rescue, the six-minute arrival alone cannot deliver the required service. An equipped team or W → B1 → R2 is a candidate. Confirm the dependency with a human. If B1 goods are already available to this team for this SOS, remove W and apply the same timing comparison.
- If P2 needs goods instead of rescue, W must precede its delivery unless already loaded. If the 1 km point lies on another branch, replace the line with directed road costs and recalculate. Radii alone cannot establish order.

**Correction to the earlier discussion:** a zero-time stop is a useful boundary test. It is unsafe as the default for an unknown stop. The previously suggested two-minute allowance and sample service durations are not accepted thresholds.

## 2. What the current implementation guarantees

| ID | Observed behavior and source | Consequence for review |
|---|---|---|
| C01 | [Group validation](../backend/apps/response/src/missions/mission-routing.service.ts#L210) checks approved coordinates, TRIAGED, priority, review and assignment, one campaign and incident category, at most one P1. [Route contract](backend/03-response-api.md#L263) limits a group to 1–5 SOS. | Validate membership before optimizing. A P1 and another P1 are separate planning decisions. |
| C02 | [Optimizer](../backend/apps/response/src/missions/route-optimizer.ts#L30) searches directed permutations. Current limits are at most one warehouse (the 8 km geodesic SOS diameter was removed on 2026-12-15). Only used directed legs must be reachable. [Group check](../backend/apps/response/src/missions/mission-routing.service.ts#L233) · [Contract](backend/03-response-api.md#L275) | The depot and origin are not SOS pairs. The 10 km team eligibility check and the 30 km stock search are distinct. |
| C03 | [Ordering](../backend/apps/response/src/missions/route-optimizer.ts#L47) enforces P1 before other SOS and pickup before dependent SOS. It compares summed P1 arrival, total driving duration, then the ID sequence. | P2, P3 and P4 carry no distinct timing preference once P1 is handled. There is no explicit rescue-vs-goods objective or dwell cost. |
| C04 | [Target selection](../backend/apps/response/src/missions/mission-routing.service.ts#L85) excludes P1 rescue from warehouse pickup even when it needs goods. [Draft creation](../backend/apps/response/src/missions/mission-routing.service.ts#L430) omits warehouse planning for every COORDINATOR team. | An omitted pickup is not proof that goods were supplied. External teams remain self-supplied even if their leader logs in. |
| C05 | [Preview origin](../backend/apps/response/src/missions/mission-routing.service.ts#L535) uses the first supply request coordinates. [Logistics preview](../backend/apps/logistics/src/supply-requests/mission-supply-routing.controller.ts#L58) aggregates quantities and returns one warehouse. [Ranking](../backend/apps/logistics/src/supply-requests/supply-requests.helpers.ts#L180) uses service range, coverage, distance and tie-breakers. | The selected warehouse is fixed before route enumeration. A high average coverage can hide a missing critical line. A different reference SOS can change the candidate set. |
| C06 | [Reservation](../backend/apps/logistics/src/supply-requests/supply-requests.service.ts#L189) allocates scarce units in supply-target order. [Mission projection](../backend/apps/response/src/missions/missions-queries.service.ts#L161) uses the plan's target list. | Target order and road order are separate. Neither alone establishes a fair allocation. Check both. |
| C07 | [Replanner](../backend/apps/response/src/missions/mission-route-replanner.ts#L53) uses the newer of team position and latest completed SOS, drops finished stops, retains active supply targets and pins a started leg. [Execution](../backend/apps/response/src/missions/mission-routing.service.ts#L862) enforces stop order and pickup/delivery checks. | Stop numbers can change. Decisions must use IDs and work cycles. |
| C08 | [Logistics contract](backend/04-logistics-api.md#L325) separates reservation, issuance, delivery, shortfall and confirmed return. A grouped slip may be created only when the warehouse is the next pending stop on a READY route. | A preview cannot guarantee pickup time or stock. The current UI cannot promise advance preparation of a later warehouse stop. |

These are baseline constraints, subject to the newer project decisions in [AGENTS.md](../AGENTS.md) and [Appendix A.12](c48-technology-and-delivery-plan.md#L2689). The rules below describe changes for review, not current backend guarantees.

## 3. How large is the problem?

**720 counts orders for one fixed team, one fixed warehouse and five fixed visits, each visited once.** It does not count choices about what to load, reservations, service dependencies, revisits, other teams or changes over time.

For n distinct SOS, one warehouse and k stops dependent on this pickup, the warehouse must come first among those k + 1 locations. Before any other rule, exactly (n + 1)! / (k + 1) orders satisfy this constraint. For k = 0 remove the unnecessary warehouse and use n!. A required earlier rescue can reduce the count further.

| k for five SOS | 0 | 1 | 2 | 3 | 4 | 5 |
|---|---:|---:|---:|---:|---:|---:|
| Orders for this specific dependency assignment | 120 | 360 | 240 | 180 | 144 | 120 |
| Number of assignments in the six-state experiment | 1,024 | 2,560 | 2,560 | 1,280 | 320 | 32 |

**Experiment run on 2026-12-12.** Each labelled point has six simplified states: rescue only, goods on board, goods needing pickup, mixed with goods on board, mixed needing pickup, mixed with goods deferred. Exactly two states require W. A Node enumeration of all 6⁵ = 7,776 assignments examined 4,984,320 order/assignment pairs. **1,939,200** passed pickup precedence alone. The counts above agreed for every assignment. These totals describe a test space across many inputs, not CPU work required for one dispatch.

Reproduction: enumerate five base-six digits 0–5. Mark digits 2 and 4 as pickup-dependent. Generate permutations of the five distinct indices plus W only when k > 0. Retain an order if W precedes every marked index. The assignment count in column k is C(5,k) × 2ᵏ × 4⁽⁵⁻ᵏ⁾.

Cross-check for smaller missions, using the same six states with one fixed warehouse when needed:

| SOS count | All order/assignment pairs | After pickup precedence | After adding priority labels and strict P1 order |
|---:|---:|---:|---:|
| 1 | 8 | 6 | 24 |
| 2 | 152 | 88 | 1,008 |
| 3 | 4,032 | 1,968 | 66,528 |
| 4 | 130,944 | 56,448 | 5,702,400 |
| 5 | 4,984,320 | 1,939,200 | 587,865,600 |

The last column changes the counting unit to **order × supply state × priority assignment**. For each precedence-valid order, count 3ⁿ labels with no P1. Add 3ⁿ⁻¹ when the first SOS can be P1: either it depends on the leading W or it comes before W and needs no pickup. This is a weighted enumeration of the optimizer's strict precedence rule in isolation. It includes synthetic mixed P1 pickup inputs that C04 would currently exclude upstream. It does not model stock, traffic, eligibility, or execution.

Additional dimensions:

- At most one P1 gives 3⁵ + 5 × 3⁴ = 648 labelled priority assignments. With three need types that gives 157,464 input combinations. With the six-state simplification it gives 5,038,848. These are combinatorial counts before business filters, not executed end-to-end tests.
- Two SOS each need five bottles. A warehouse has five. Six integer allocations use all five, from (0,5) through (5,0). For two independent items with the same limits there are 36 allocations before capacity, substitution or minimum-package constraints. A yes/no pickup flag cannot express this.
- Five mixed cases split into five rescue visits and five separate deliveries plus one pickup give 11! raw orders. If only W-before-all-deliveries is enforced, 11!/6 = 6,652,800 remain. Current [mission_stop schema](../backend/apps/response/src/database/migrations/AddMissionRouting1796080000000.ts#L19) allows one visit per request/work cycle in a mission. This example is a future model, not a legal v0.1 route.
- For a fixed set of promised quantities and H eligible single-depot alternatives, the maximum ordering work is H × 720 per selected team. Compute one directed matrix for the union of relevant points where supported. Never call the road provider once per permutation. A bounded shortlist restricts any optimality claim to that shortlist.

## 4. Proposed decision rules

### R01 · Freeze an auditable snapshot

Record planning time, team and position source, actual observation time, campaign, stable request IDs, work cycles, verification revisions, human priority, received times, rescue flags, per-item needs and units, delivery evidence, reservations, issued goods, warehouse availability, directed travel times and their age. Missing values stay unknown. Keep the historical priority and waiting clock through a replan within one work cycle. Keep previous-cycle outcomes separate.

Preserve C01–C02, permissions, team skills, availability, current position (30 minutes, 10 km per current contract) and version guards. A timestamp refreshed by the demo keeper is not evidence of physical movement. The coordinator owns the team choice. Only an explicitly approved offer can be dispatched.

### R02 · Define the service before choosing the route

| Need | First meaningful milestone | What remains tracked |
|---|---|---|
| R, rescue only | Start of feasible on-site assistance | Outcome, evidence and subsequent review |
| G, goods only | Confirmed handoff of the promised usable package at that SOS | Any outstanding line, shortage, unconfirmed return |
| B, both | Start of feasible rescue | Separate goods handoff, even if at the same visit |

Ask whether a particular item is **required to start assistance** or can safely follow. An authorized person makes this distinction. A report asking for both water and rescue alone does not establish a dependency. If uncertain and material to the route, return a decision for review. An incapable team reaching the road near a victim does not satisfy R. An empty stop does not satisfy G.

For B, compare a same-visit plan with a rescue-first plan only if a concrete disposition for residual goods is recorded. Show the remaining item, quantity, owner and planned next action. An unassigned follow-up is visibly unresolved. If no accountable follow-up is possible, show the conflict and require a human decision. Avoid blocking an independently feasible rescue behind an unresolved goods estimate.

### R03 · Account for goods by recipient, item and unit

Use quantities at the catalog's decimal scale and keep the original SOS/work cycle association. For each approved line define Q = required, D = delivered, H = issued and still held for this target, R = reserved but unissued. Proposed additional reservation = max(0, Q − D − H − R). Outstanding demand = max(0, Q − D). A return awaiting confirmation is held but unavailable for delivery. It must not enable another reservation automatically. Confirmed returns remove held units and reopen the corresponding need. Surface any inconsistency rather than hiding it with clamping.

- Free warehouse stock is on-hand minus all reservations. Never subtract R twice or count R as vehicle cargo. Use confirmed available cargo only. A warehouse code, forecast or proposal is not cargo.
- For each item, the sum of new allocations cannot exceed free stock. Never sum bottles, kilograms and packages as interchangeable quantities. Apply existing norm ceilings, item compatibility, confirmed load constraints and indivisible packages. Check capacity on every leg, including goods awaiting return. Missing capacity data is an unverified assumption, not an infinite load certificate.
- Goods assigned to another SOS, cycle or team require an authorized audited reassignment outside this proposal. No silent reuse. No silent item substitutions.
- External teams have zero internal pickups, supply requests and warehouse actions. Confirm capability through the coordinator. If they lack a required item, suggest a different team or a separate follow-up.

### R04 · Protect urgent service and decide what “on the way” means

1. For a P1 rescue, compute the fastest **feasible** response from the current origin with any essential equipment. For a P1 goods-only case, use earliest feasible delivery of its required package. Include necessary loading and access time.
2. Default protected delay budget = **0 additional seconds** for testing. This is a proposed conservative comparison rule. Use the same origin, direction, start time and assumptions for the baseline and candidate. A candidate must meet the budget in each evaluated scenario. Do not round to minutes before comparing.
3. A lower-priority stop may come first only when it does not delay protected service, requires no unverified waiting assumption, and all non-negotiable constraints hold. This relaxes C03 and C04 for the exact tie in case B. Until approved, the current P1 ordering still governs implementation.
4. A physically necessary pickup is part of the feasible baseline. An optional stop that adds time is excluded from the automatic recommendation. If the baseline cannot be met by a complete grouped plan, propose a smaller group or a separately covered task, and show the time trade-off. Do not automatically dispatch or silently drop the lower-priority case.
5. P1 goods and P2 rescue are a genuine conflict if the P2 visit delays P1. Show both times and a second-team alternative. A newly reported danger flag requires human reassessment and does not silently rewrite priority.

### R05 · Select the supply plan and warehouse

Keep one selected team, one warehouse at most and one active grouped pickup. Enumerate only authorized, active warehouses passing current scope, distance and stock rules. Compare full road detours via the warehouse, not just straight-line distance to a reference point. Evaluate a no-warehouse option whenever there are no outstanding pickup dependencies.

For scarce stock, first check human-approved essential minimums. Then compare like-for-like packages by priority and waiting age. A higher-priority minimum package must not lose its only units because a lower-priority request happened to appear first in a database result. For tied requests with incompatible minimums, show the competing allocations for human review. Keep a shortfall per target. A proposed partial allocation requires explicit approval and a follow-up. Unknown demand, zero demand, reserved demand and unavailable stock are four different states.

**Worked allocation challenge.** A needs one essential kit and four bottles, B needs six bottles. W1 has ten bottles and no kit. W2 has one kit and four bottles. Treat each item line equally as in the current coverage function: W1 scores (0 + 1)/2 = 50%, W2 scores (1 + 0.4)/2 = 70%. If W2 has only one kit and zero bottles, both warehouses score 50%. Distance can then break the tie in favor of W1, even though only W2 can supply the essential kit. If A requires the entire five-unit package to start service, neither tied plan works. If only the kit is essential, W2 can cover that minimum, with ten bottles still outstanding. This is why the minimum must be defined per recipient and item before scoring a warehouse.

Compare routes automatically only within the same promised coverage and dependency decisions. Across different coverage plans, discard a plan only if another delivers at least as much usable service to every target with no worse protected times or resource cost and is strictly better somewhere. Show remaining trade-offs. This prevents a fast but empty van from winning. If a document promises coverage the selected warehouse cannot provide, recalculate before issuing anything.

### R06 · Simulate every leg, including stationary time

For an ordered visit j, using seconds from a common planning clock:

    arrival[j] = departure[previous] + directedTravel[previous,j]
    start[j] = max(arrival[j], earliestReady[j]) + accessDelay[j]
    departure[j] = start[j] + serviceDuration[j]

At W, readiness includes queue and preparation that can actually occur before arrival. Handling, checks and loading belong to service duration. Do not charge the same preparation twice. At an SOS, include access from the road, time spent assisting, and any delivery time. For B, model the two milestones explicitly and avoid counting overlapping work twice. Freeze a common time origin when comparing candidates.

For uncertain inputs use a nominal and a conservative scenario with documented bounds. Compare each candidate against the corresponding baseline, not a best-case detour against a worst-case direct trip. If the decision reverses or critical values have no credible upper bound, show alternatives for review. For a failed road lookup, surface the failure or manual workflow. Never treat an unreachable leg as zero travel.

### R07 · Rank feasible candidates deterministically

For a fixed service plan, rank by the following tuple, lower is better. Compare conservative scenarios first, then nominal scenarios. The order is a proposal for debate, especially the R-before-G tie-break.

1. Enforce R04 and all approved hard deadlines. Reject invalid plans before scoring.
2. In sequence P1, P2, P3, P4, compare rescue starts for R and B, then usable goods completion for G and B at that priority. Within each group compare maximum total wait, then sum of total waits. Total wait is elapsed waiting since the current cycle's intake plus time to the milestone. Omit empty groups. A separately deferred item must appear in the coverage comparison under R05, never as an artificial zero ETA.
3. Compare route finish time including service, then driving distance, then stable warehouse ID and ordered stop IDs. No arbitrary weighted kilometer-to-life conversion. The order of input records must not decide a tie.
4. Allow an earlier lower-tier visit if higher-tier outcomes are unchanged. A higher-priority goods deadline can outrank a lower-priority rescue under this proposal. Flag material conflicts, excessive lower-tier waits and impossible deadlines for human review. No automatic promotion.

For a fixed group the sum of already elapsed waits is constant. Adding it to a sum alone cannot prevent starvation. The maximum term changes the decision within a group. Across groups, preserve queue age, flag repeated bypasses, and have a coordinator reassess deadline breaches. The route optimizer alone cannot guarantee queue fairness.

### R08 · Replan and settle safely

| Event | Required response |
|---|---|
| Offer, accept, start | Recheck authority, cycle, latest approved facts, team availability, stock plan and route version. Require READY to start. A stale draft is not an assignment. |
| Completed or failed SOS | Pin completed events and issued goods. Recompute only unfinished visits from the latest trustworthy position. Failed attempt does not imply the team reached the target. |
| Active leg or team on scene | Keep the leg stable. If invalidated by cancellation, loss of access or danger, stop and request a human decision. Do not redirect silently. |
| New P1, corrected priority or location | Revalidate the group, eligibility, one-P1 limit and affected deadlines. Show a separate team or revised plan. Never insert a new case into an active mission without authorization. |
| Warehouse unavailable, slow or out of stock | Re-evaluate waiting and coverage before pickup. Preserve other feasible rescues. Do not invent a handover. A failure at W does not fulfill G. |
| Pickup READY, expired, or cancelled | A live reservation still requires a warehouse visit. Reconcile any open slip before changing the warehouse. Expiry releases reservations. Re-read before retrying. |
| Pickup handed over | Do not revisit W for the same issued goods. Confirm delivery per SOS or obtain independent confirmation of return. Keep unresolved discrepancies visible. |
| Reporter safe vs sent by mistake | After confirmed SAFE run the existing cancellation path. SENT_BY_MISTAKE waits for a coordinator. A shared READY slip voided by cancellation releases all its reservations; rebuild for remaining eligible targets. Reconcile goods already issued. |
| Another SOS remains on a grouped mission | Preserve its work. Remove an unnecessary pending W when its last dependency disappears and reservations are settled. Do not silently cancel unrelated stops. |
| Team decline, repeated button, offline retry, concurrent update | Reuse idempotency keys for retries, check expected versions and preserve one live pickup. A decline returns work to coordination. No duplicate stock issue or fabricated completion. |
| Finish or reopen | Count rescue, delivery, return, mission completion and SOS closure separately. Apply existing resolution, evidence and shortage guards. A new work cycle cannot inherit old allocations as current cargo. |

If a confirmed safety report affects an active group, test full cancellation and stock settlement together. Independent removal of one point is a proposed outcome subject to current lifecycle constraints. Never bypass existing guards to produce that result.

## 5. Planning procedure and explainability

1. Freeze R01 and determine R02 dependencies. Record assumptions, unresolved inputs and the intake clock.
2. Build R03 allocations, including explicit residual work. Prune by staff authority, skill, stock, load, deadlines and the current route model.
3. For each feasible coverage plan and eligible warehouse, enumerate visit orders. Skip a delivery until its goods are on board. Do not skip its rescue if a separate authorized plan permits it.
4. Simulate R06, enforce R04 and compare R07. Confirm the shortlisted route geometry and timings. If full-leg costs change the protected outcome, recompute or escalate. A matrix-optimal plan is not proven optimal under different full-route costs.
5. Return the proposed order, coverage by line, maximum wait, per-stop ETA ranges, new delay to protected cases, alternative and reason. On infeasibility, identify the blocking task and smallest independently feasible group. Offer remains human-controlled.
6. On R08 events, repeat with the frozen prefix. Keep the reason, input version and alternative for review.

Suggested Vietnamese explanation for case A:

> Đề xuất đến DANANG0003 trước khi lấy hàng cho DANANG0005. Đội có thể tiếp cận người cần cứu sớm hơn khoảng 10 phút. Tổng thời gian lái xe tăng khoảng 45 giây. Chưa tính thời gian chờ tại kho.

## 6. What can fit the current model?

| Scope | Decision |
|---|---|
| First implementation if approved | One team, 1–5 SOS, 0–1 warehouse, one visit per SOS, existing APP/external boundaries. Compare rescue arrival, goods handoff and total service time. Use the same evaluator for draft and replan. |
| Requires additional verified inputs or contracts | Item essentiality, guaranteed preparation time, package minimums, mixed cargo capacity, multiple warehouse previews, partial coverage decisions and assigned follow-up work. An unknown input must be disclosed. |
| Separate design | Repeat visits to the same SOS, a second warehouse, logistics transfers, carrying evacuees to another destination, dynamic reassignment across teams, or changing active work automatically. Do not simulate these by duplicating a mission stop. |

## 7. Questions still open for the owner

| ID | Proposed default | Useful challenge |
|---|---|---|
| Q1 | Zero added P1 delay, time ties may permit lower stops | Should P1 remain physically first even on an exact time tie? |
| Q2 | Same-priority rescue milestone before goods milestone | Can a confirmed time-critical supply override this ordering without a priority change? |
| Q3 | Compare equal coverage automatically; escalate coverage trade-offs | When may a partial package count as usable, and who approves the remainder? |
| Q4 | No automatic time allowance for unknown handling | Which observations establish loading, rescue and last-mile times? What bounds are credible? |
| Q5 | Repeated bypass triggers review | What waiting times or bypass counts trigger review for each tier? |
| Q6 | Keep one warehouse per mission | Should several candidate depots be compared by routed cost before one is selected? How should the 30 km reference be defined for multiple targets? |
| Q7 | Explicit residual owner for split rescue and goods (resolved 2026-12-15: the goods become a separate verified relief SOS at verification) | Which role owns follow-up, and what event permits closure if the remaining goods are intentionally declined? |

## 8. Counterexample register

**Observed** means previously read from the demo. **Replay** means executed against the current optimizer or a mathematical enumeration. **Design** means expected behavior for discussion, with no claim of an application test. Add cases rather than replacing earlier ones.

| ID | Input or change | Expected result or question | Evidence |
|---|---|---|---|
| T01 | Da Nang W, R3, G4 from §1 | Current W → R3 → G4. Proposed R3 → W → G4. | Observed + replay |
| T02 | Straight line w = r = 0, B1 supplied on same visit | W → R2 → B1 if Q1 approved. Current optimizer with explicit B1 pickup chooses W → B1 → R2. Actual current target filter excludes pickup for B1. | Replay + design |
| T03 | Same line, w = 5, r = 15 | Show P1 start at 6, 11 and 26 minutes with different coverage. Never hide missing P1 goods. | Arithmetic |
| T04 | Same line, P1 goods are essential to start rescue | Exclude an unequipped direct response as a complete solution. | Design |
| T05 | P2 rescue 120 s away, P4 rescue on the way at 30 s, 90 s between them | Current R4 → R2. With zero service, P2 time ties. With 10 min serving P4, proposed R2 first. | Replay + design |
| T06 | R2, G4 and W. From origin times 60,15,10 s. W → G4 = 5, G4 → R2 = 50, W → R2 = 55, R2 → W = 55 s | Current W → G4 → R2 in 65 s, rescue at 65 s. Proposed R2 → W → G4 in 120 s, rescue at 60 s. Challenge whether 5 s merit 55 extra seconds. | Replay + design |
| T07 | P1 goods only, P2 rescue 200 m away, W 8 km away | Show P1 delivery delay and P2 rescue delay separately. Seek another available team if needed. | Design |
| T08 | Two P1 in the group | Reject grouping even with identical coordinates. | C01 |
| T09 | A–B and B–C each 4.5 km, A–C 9 km | Reject chained grouping. | C02 |
| T10 | Same street, 400 m apart, reverse road path over 6 km | Allow reachable orders. Do not symmetrize costs. | C02 |
| T11 | Equal driving time but pickup needs 12 min, or readiness changes mid-route | Recompute ETA with departure-dependent waiting. | Design |
| T12 | Near depot covers 90% but lacks the only essential item, farther covers 100% | Exclude the incomplete essential package unless another approved source covers it. | Design |
| T13 | Two approved demands of 5, stock 5, P3 appears first in input, P2 needs a minimum 5 | Test target order reversal. Proposed P2 gets 5, P3 has an explicit outstanding 5. | Design |
| T14 | Same total stock, incompatible units or payload exceeds capacity after W | Reject invalid conversion or overloaded leg. Suggest a separate assignment. | Design |
| T15 | Goods for A already issued, B requests the same item, A cancels | Do not count A's goods as B's. Reconcile through authorized return or separate future reassignment. | Design |
| T16 | External team with a leader account and three mixed SOS | No W, no supply plan or pickup slip. Leader or authorized coordinator can record progress. | C04 |
| T17 | W is the sole remaining dependency of a cancelled SOS | Drop unneeded W after resolving any live slip. If another target needs W, keep it. | C07 + design |
| T18 | Grouped reservation A+B, A confirms safe before handover | Release the shared reservation and re-reserve for B only if eligible. Prevent stale-code issue. | C08 + design |
| T19 | W visited, A delivered, B fails, C remains | Preserve A, settle B's cargo independently, continue C without a duplicate pickup. | Design |
| T20 | G-only target has zero allocated units after shortage | Do not claim completed delivery by visiting. Surface a shortage and alternative. | Design |
| T21 | New urgent report while team is ON_SCENE | Preserve current work, show options to the coordinator. | Design |
| T22 | New GPS timestamp comes from demo refresh only | Test against the completed stop location. Simulated freshness must not imply actual travel. | Design |
| T23 | Old P3 waits 90 min, new P3 waits 1 min. Same service. Travel A-first gives arrivals 9,15 min; B-first gives 2,10 min | A-first gives waits 99 and 16, B-first 3 and 100. Minimax selects A-first despite a larger sum. | Arithmetic |
| T24 | Road provider returns null, stale geometry or an unreachable snapped point | Reject that plan, show the reason. No fabricated straight-line route. | C02 + design |
| T25 | Failed warehouse, subsequent mixed stop rescue succeeds | Record rescue separately. No fictitious goods receipt or silent shortage closure. | Design |
| T26 | Only P4 goods remains and a higher-priority rescue is pending on another team | Check mission and work-cycle boundaries. No silent team reassignment or stock reuse. | Design |
| T27 | Same inputs permuted, including two warehouses near different recipients | Stable choice or same review set. Detect bias from the first request ID. | Design |
| T28 | Two teams simultaneously see the last five units | Preview is tentative. Only committed reservations count; loser must replan or report shortage. | Design |
| T29 | Group is infeasible, one independent rescue remains feasible | Explain the blocker and offer that smaller group for review. Do not lose the omitted case. | Design |
| T30 | Handover retried after a network interruption, then a stale replan arrives | One ledger issue. Reject stale route writes. Preserve actual cargo. | Design |
| T31 | W1 and W2 both score 50% in the R05 example | Kit essential by itself → W2 with explicit water shortage. Kit and water jointly essential → neither warehouse alone works. | Arithmetic + design |
| T32 | Q = 10, D = 3, H = 4, R = 2. Two held units are awaiting return | Only 1 additional unit is reservable against demand, only 2 held units are usable. After both returns are confirmed H = 2 and 3 additional units are reservable. Stock and authorization must still pass. | Arithmetic |
| T33 | A warehouse opens at minute 12. Direct arrival there at minute 3. A rescue detour reaches it at minute 10. Loading takes 2 min in either case | Both depart W at minute 14. If the later P1 depends on W, the detour can serve a lower case without delaying P1. With opening advanced to minute 4 the same detour costs 6 min. Check both scenarios under R04. | Arithmetic + design |

## 9. Research and limits

Research date: 2026-12-12. Question: which objectives and feasibility checks prevent a short route from producing an unacceptable response or an impossible delivery?

- Campbell, Vandenbussche and Hermann compare maximum and average arrival objectives with travel cost. This motivates measuring recipient wait separately from fleet cost. Their results do not prescribe C48 priority classes or delay budgets. [Routing for Relief Efforts](https://myweb.uiowa.edu/acampbll/papers/equity.pdf)
- Pickup–delivery pairing and precedence support recipient-specific dependencies. Capacity constraints can be maintained separately by resource dimension. This informs R03 and does not require introducing a solver dependency. [OR-Tools pickup and delivery](https://developers.google.com/optimization/routing/pickup_delivery) · [Capacity constraints](https://developers.google.com/optimization/routing/cvrp)
- Time windows and waiting explain why a stop at the same coordinates may still change arrival times. Hard windows may make a group infeasible. [OR-Tools dimensions](https://developers.google.com/optimization/routing/dimensions) · [Time windows](https://developers.google.com/maps/documentation/route-optimization/concepts/time-windows)
- OSRM Table supplies pairwise travel costs. Route computes a path in supplied order. Treat them as road estimates, never evidence of flood access, stock readiness or rescue time. [OSRM HTTP API](https://project-osrm.org/docs/v5.24.0/api/)

## 10. Revision protocol

For every new challenge, edit this file in place. Preserve IDs. Add the smallest reproducible case, state which earlier rule it breaks, and record the result before and after. Recheck affected earlier cases. Mark a rejected proposal as superseded and keep its rationale. Only an explicit owner decision changes a rule from proposed to approved. Report the complete delta, affected cases, remaining unknowns and checks actually executed in Vietnamese in the conversation.

**Challenge template:** team mode and position • ordered coordinates or directed travel times • priority and need per SOS • required goods and whether essential • on-board allocations and stock by warehouse • ready, loading and service times • current leg and completed work • expected outcome and reason.

| Version | Changes | Evidence and unresolved decisions |
|---|---|---|
| 0.1 · 2026-12-12 | First baseline. C01–C08, R01–R08, Q1–Q7, T01–T33. Replaced absolute visit-order advice with a proposed protected-time test. Separated rescue, delivery and residual work. Added load, scarcity, waiting, replay, concurrency and replan rules. | Replayed T01, T02, T05 and T06 against the current optimizer. Enumerated structural pickup precedence for 1–5 labelled SOS. Q1–Q7 remain open. No production mutation or proposed solver implementation. |
| 2 · 2026-12-13 | Implemented bounded mixed-service selection, urgency and weighted arrivals, proportional allocation, same-cycle follow-up and UI. | Local T34–T41. Replaced the partial-basket preference after observing actual handovers. |
| 2.1 · 2026-12-13 | One effective P1 per new route. Preserve the V2 exhaustive search, warehouse rules, past missions and recovery. | T40 is historical. New admission cases T42–T45. |
