# Advisor diagram revision — 2026-12-09

Scope: report only. Application code and Git stashes were not changed. `main.tex` includes these editable TikZ sources and preserves the existing figure labels and numbering.

## Notation and presentation

- Use cases 3.6–3.7: guest separated from authenticated roles; hollow-triangle generalization toward User; common account/map functions; role-specific functions. Leader-only actions explicitly qualified. Guests have the three requested core use cases; the diagrams are not an exhaustive API permission matrix.
- Sequences 3.8–3.11: human actors, a shared browser abstraction (separate authenticated sessions), numbered messages, dashed open-arrow replies, execution specifications and optional/alternative fragments. API lifelines abstract the controller/service boundary. Diagram 3.9 ends at the mission offer; 3.11 shows the successful pickup/delivery scenario. Return handling is described in prose and its separate state machine.
- Domain classes 3.12–3.13: conceptual specialization, not invented TypeScript inheritance or extra tables. `mission.is_routed` distinguishes single/routed missions; `rescue_team.reporting_mode` distinguishes APP/COORDINATOR teams; `stock_movement.movement_type` distinguishes movement kinds. Receipt and issue are selected movement specializations, not an exhaustive partition.
- States 3.14–3.16: states rather than actions; request/mission principal paths, explicitly documented omitted exception transitions. CLOSED is reopenable, not a UML final state. Routed partial completion is a computed outcome described in the text. Supply requests and returns have separate state machines.
- Architecture 3.18: three internal APIs plus an explicit Internet-connected third-party service group; local MinIO/Ollama distinguished from remote providers.
- Figures 4.1–4.11: all show table names and relationships/cardinalities, without columns or data types. The owner requested the caption convention `Sơ đồ ERD mức vật lý`; this is the report's chosen terminology. The SOS view omits the self-reference and revision-validation FK. All legacy column/type PDF includes were replaced with editable TikZ, including 4.4 onward. Supply-request/return views replace retired distribution/pickup-ticket views; original figure labels are preserved for reference stability.

## Follow-up corrections (2026-12-09)

Latest owner correction: 3.6 no longer uses shared association buses beneath rows of ellipses. Every authenticated use case occupies one readable row with a direct line to its left-side actor; guests remain in a separate corner. In sequences 3.9–3.11, browser and API rectangles are grouped into three user-interaction rounds, replacing the earlier tiny single-message rectangles. 3.8 retains two browser intervals and three substantial API intervals. All bars retain closed black outlines.

Second targeted pass: see `design-review-20261209-b.md` for the equal swimlane header, same-side UC hierarchy with a separate guest corner, straight user connector, segmented browser/API execution intervals, and separated Response domain classes. This replaces the earlier left/right placement of authenticated actors in 3.6.

- UC 3.6–3.7 now place actors on both sides with short fan-out associations; shared role inheritance runs outside the system boundary. Team leader is an explicit specialization of volunteer. All common goals and operations shortage/AI/report functions are retained.
- Sequence message-label white fills were masking activation edges and parts of nearby frames. They are removed. Activation outlines are redrawn last in solid black; lifelines and reply messages use black dashes. A complete interaction rectangle encloses each of the four views. The receipt alternative operands have their own guard rows.
- Re-read live primary PostgreSQL FK metadata for Response and Logistics and checked the supply-request replacement and grouped-target migrations. No database mutation was performed.
- The static-design skill follow-up record is `design-review-20261209.md`; review renders are in `tmp/report-diagram-review-20261209`.

## Source checks

| Area | Authoritative source inspected |
|---|---|
| SOS creation/replay | `backend/apps/response/src/requests/request-intake.service.ts` |
| Public weather | `backend/apps/response/src/weather/weather.controller.ts`, `weather.service.ts` |
| Mission offer/status | `backend/apps/response/src/missions/missions-commands.service.ts`, `missions.helpers.ts` |
| Routed outcomes | `backend/apps/response/src/missions/mission-route-state.ts` |
| Reopen/duplicate handling | `backend/apps/response/src/resolution/request-resolution-state.service.ts`, `request-resolution-finalizer.service.ts` |
| Team specialization | `backend/apps/response/src/teams/teams.helpers.ts`, `teams-profile.service.ts` |
| Receipt endpoints | `backend/apps/logistics/src/receipts/donation-receipts.controller.ts` |
| Supply/return endpoints | `backend/apps/logistics/src/supply-requests/supply-requests.controller.ts`, `supply-returns.service.ts` |
| Permissions | `backend/packages/identity-contracts/src/permissions.ts` |
| FK/table inventory | `docs/backend/schema/{identity,response}.sql` plus service migrations |
| New Identity tables | `AddPasswordResetOtp1795651200000.ts` |
| New AI tables | `AddAiAdvisoryComparison1796951000001.ts`, `AddAiConsoleSettings1796951000000.ts` |

Read-only `pg_constraint` queries on the main local `c48_identity` and `c48_response` databases confirmed the core Identity and request foreign keys after Docker started. Local Response did not yet contain the latest AI comparison table; the new diagram follows checked-in migrations, not the older local image. No migration, reset, seed, or data write was performed for the report.

## Standards consulted

- OMG, [UML 2.5.1 specification](https://www.omg.org/spec/UML/2.5.1/) — generalization, interactions/execution specifications, state machines and use cases.
- IBM, [Physical dimensional data models](https://www.ibm.com/docs/en/ida/9.1.1?topic=design-physical-dimensional-data-models) — physical structures include tables and data types; naming a table-only view as a simplified relationship view avoids claiming an incorrect universal rule.

## Verification

- XeLaTeX builds, with a final repeat for references and generated lists.
- Rendered every changed diagram page using Poppler; checked text, arrows, margins and captions. Independent visual review led to wider UC connector lanes, expanded sequence fragments, larger class text and a less crowded SOS relationship view.
- `git diff --check`.
- Application UI tests, performance, keyboard, responsive layouts and the UI-source detector were not applicable to this static report task. No application behavior was changed.
- An existing 3.48 pt overfull text box in the Chapter 2 comparison table remains outside diagram scope; it is not a diagram overflow.

Backend side request: existing main-stack containers auto-started when Docker Desktop opened. Identity/Response/Logistics `/health/ready` on ports 3001/3002/3003 and ingress `/health/live` on 8080 returned HTTP 200 with `{"status":"ok"}`. This verifies the running local images, not a rebuild of the latest commit.

## Refresh to current code — 2026-12-22

Use cases add warehouse staff, transfers and single-person counting; receipt sequence shows one counter with an `alt` for full rejection; class diagrams add the request split self-association, team plate and stock transfer; new transfer state diagram and transfer ERD. Evidence: Logistics `transfers/transfer-rules.ts` (actions per state), database migrations of all three services (table names and foreign keys).
