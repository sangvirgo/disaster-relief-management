# Agent guidance for C48

This workspace contains the **Emergency Response and Disaster Relief Management System** capstone project.

## Required reading

Before analysis, design, implementation, or further research, read:

1. [Project context](docs/c48-project-context.md): the assigned scope and deliverables consolidated from the project brief and DOCX outline.
2. [Technology and delivery plan](docs/c48-technology-and-delivery-plan.md): the primary English technical baseline, including framework/database comparisons, requirements, architecture, and delivery plan.
3. Appendix A of the plan: implementation invariants, unresolved design issues, research protocol, and session handoff instructions.
4. For backend implementation, read `docs/backend/README.md` and follow its task order; its schema and API contracts take precedence over the plan's Mermaid column lists.
5. For file storage or AI work, read Sections 6.3 and 12 of the plan, including the MinIO Community decision (local stack) and the 2026-11-23 note that the AWS deployment uses S3.
6. For deployment, operations, backup, monitoring or load testing, read `docs/c48-deployment-architecture.md` (section 15 lists where the build differs), `docs/c48-deployment-runbook.md` and `docs/c48-deployment-handoff.md`.

## Main scope

- Web/mobile workflows connecting citizens, volunteers/rescue teams, coordinators, operations managers, and administrators.
- GPS-based SOS/assistance requests; verification, prioritization, assignment, and progress updates.
- Campaigns, warehouses, vehicles, relief points, resource distribution, dashboards, and reports.
- SRS, SDD, test cases, installation instructions, user guide, and demonstration evidence.

## External rescue teams (user rule, 2026-12-05)

Applies to every `COORDINATOR`-reported team (government, military and other outside teams):

- They bring and manage their own supplies. Routes have no warehouse stop or `supply_plan`, no supply request is created for their missions, and no coordinator collects goods for them. Keep every Web, Mobile and API flow consistent with this.
- Both primary and sub-coordinators see them in SOS dispatch, may report their position (routing needs a position newer than 30 minutes within 10 km) and record their progress.
- Teams busy on another mission are not listed for assignment. Keep their flows short: no step or field that only an app team needs.

## Rescue and relief are separate flows (user rule, 2026-12-15)

- Rescue (cứu hộ) sends a team to the people; relief (cứu trợ) delivers goods. A citizen may tick both, but a verified SOS serves exactly one need.
- Verifying (or fast-tracking) a report with both needs keeps the rescue part on that SOS and moves the goods to a new verified child relief SOS (`split_from_request_id`) with its own tracking code. A supplement that adds the other need after verification opens a child for it.
- A coordinator may correct the needs while verifying (`need` on verify). Declared danger stays a separate reporter flag (user correction, 2026-12-15): a rescue SOS does not need it, and choosing rescue never sets it. A relief child never carries it; a rescue child keeps the parent's flag.
- A route never mixes rescue and relief SOS: rescue routes have no warehouse stop; relief routes keep the warehouse pickup. New missions are `RESCUE` or `DELIVERY`, never `COMBINED`.

## Demo behaviour (user decision, 2026-12-09)

- `C48_DEMO_KEEP_TEAM_POSITIONS` (default `on` in Compose) keeps every saved team position inside the 30-minute window; set it to `off` outside demonstrations.
- User decision (2026-12-21): the same flag keeps the two workload fixtures live. Team candidates project their offer and event times at read time because mission events are append-only. Normal demo releases apply the two additive workload and evaluation seeds after migration. Set `C48_DEMO_KEEP_TEAM_POSITIONS=off` outside demonstrations.
- Routine actions run without a confirmation dialog; keep one only for destructive or hard-to-undo actions.
- Proxy ("báo hộ") SOS follow the same verification and fast-track flow as self reports (2026-12-10): no second coordinator or independent source is required; quota lanes and activity flags stay as information.
- Any active team's leader account may accept and report the team's mission, including a `COORDINATOR`-reported team that has one.
- A reporter's "Đã an toàn" closes the SOS at once (user decision, 2026-12-11): it runs the normal cancellation (missions cancelled, held goods released) under a coordinator, after one confirmation. "Tôi đã gửi nhầm" still waits for a coordinator.
- A dispute recount is final: posted stock is adjusted to it. Since 2026-12-16, the independent reviewer who allowed a recount may also perform it (while the original counter/poster remains barred by `involvedInDeliverySql`).
- Single-person donation inspection (user decision, 2026-12-16): one authorized staff member (`DONATION_INTAKE` or `DONATION_REVIEW`) counts received goods and posts accepted quantities to stock immediately (`POST /donation-receipts/{id}/counts`, delivery → `POSTED`, or `REJECTED` when 100% rejected; held-release revisions on a `POSTED` receipt also post the positive delta immediately). Dispute resolution and independent recounts bar anyone involved in the original delivery (`involvedInDeliverySql`), while allowing the independent reviewer who approved the recount to perform it.

## Working conventions

- Prioritize the SOS → human verification/priority → team assignment/progress → resolution workflow. AI is optional support for coordinators. Following the user's 2026-10-27 scope direction, donations and Logistics are supporting capabilities: keep their demo short and optional; do not expand warehouse/donation depth or require every API operation in Postman. Necessary repeated login, version reads, and state transitions are allowed. Preserve existing stock accounting, independent review, ownership boundaries, and resolution guards when those capabilities are used.
- Every user-facing list of records (tables, cards, queues, histories) must use pagination with the shared pager (`useCursorNav` + `Pager`/`ListNav`, `LIST_PAGE_SIZE`) and must not offer a page-size/"rows per load" selector. `fetchAll` is only for bounded lookup catalogs that feed select options or maps, never for a displayed list.
- Display record lists on Web as a data table, not as stacked cards: one row per record, short column headers (e.g. `#`/name, counts, status, owner), numbers in their own columns with alert colours only when non-zero, a final "Thao tác" column holding the row action, and the shared `Pager` underneath. Put any map above the table at full width. Reference: the campaign list in the coordinator's "Bản đồ điểm nóng" (`CampaignHotspots.tsx`). Do not build lists from per-record cards with badge rows and button rows (the pre-2026-11-28 hotspot list); cards are only for single-record summaries and dashboards' metric tiles.
- Maintain project documentation, code identifiers, and technical contracts in English. Apply the mandatory Vietnamese language policy below to communication and all user-facing product content.
- Use the technical comparison in the plan to explain technology choices. NestJS/TypeScript was selected after comparison with Spring Boot, Django/DRF, FastAPI, and Flask. The implementation baseline is NestJS with TypeORM and PostgreSQL/PostGIS; do not introduce a Python service or runtime. MinIO Community (AGPLv3), built from the upstream source tag by `backend/infra/minio/Dockerfile`, is the object store for the local and demo stack (profile `storage`); no license file is needed. Upstream is archived, so treat it as a frozen lab dependency. **On the AWS deployment (2026-11-23) evidence is stored in private S3 buckets through the EC2 instance role** (no access keys on the host, signed links of 60 seconds, images above 2048 px reduced by `sharp`); MinIO is not deployed there. Backups go to a private S3 bucket (`backend/scripts/deploy/backup-s3`, restore with `restore-s3`).
- Distinguish source requirements, design decisions, proposals, and unresolved policies. Detailed API contracts, providers, performance thresholds, retention, and some business rules remain open.
- Preserve UR/FR/NFR/UC/TC identifiers and maintain traceability as implementation progresses.
- Keep Web, Mobile, APIs, events, state transitions, authorization, and data ownership consistent.
- AI supports research and human-reviewed suggestions; it must not automatically prioritize or dispatch rescue operations.
- Verify time-sensitive dependency/provider facts against primary sources before implementation. Existing research dates do not establish current support or compatibility.
- Before context exhaustion, leave a handoff describing completed work, remaining work, decisions, checks actually run, and the next concrete task. Never include secrets.

## Backend Compose and database test invariant

- `backend/infra/compose.yaml` is the only Compose file. Do not add a separate test database, Compose project, test/helper/runner container, API variant, or test-only Docker resource.
- MinIO Community is built from `backend/infra/minio/Dockerfile` in the main stack. Do not add a second MinIO file or container, and do not enable MinIO outside the `storage` profile.
- Run backend integration and smoke checks from the host against the main C48 APIs and the same primary PostgreSQL service/databases: `c48_identity`, `c48_response`, and `c48_logistics`. Use the loopback-published ports and `C48_*_DATABASE_URL` variables; do not create transient databases or schemas for checks.
- Migration and seed jobs remain the declared main-stack services. SQL checks may use `docker compose exec postgres` against the primary databases.
- Reset PostgreSQL only through an explicit `--reset` command (`bash backend/scripts/db/test-db --reset` or `bash backend/scripts/db/reset-demo --reset` locally; on the AWS host `bash backend/scripts/deploy/reset-demo-data --reset` or `bash backend/scripts/deploy/restore-s3 --reset`). The reset path may remove only the `c48_pgdata` volume; preserve `c48_minio-data`, all MinIO objects and all S3 objects. Normal startup must never remove volumes.
- Monitoring (profile `observability`: Prometheus, Alertmanager, Grafana, node and Postgres exporters) lives in the same `backend/infra/compose.yaml`, binds only to loopback and sets `mem_limit` per container. `/metrics` on the APIs is internal only (nginx answers 404). Never put a secret, key or personal identifier in a metric label; Gemini key usage is labelled by key position only.
- The local AI fallback (profile `ai-fallback`: one Ollama container, `qwen3.5:0.8b-q8_0` since 2026-11-25) lives in the same `backend/infra/compose.yaml`, publishes no port, sets `mem_limit` and `cpus`, and is started by `release` only when `C48_AI_FALLBACK=on`. Gemini stays primary; the fallback answers only when Gemini fails or is slow, its output passes the same validation, and it is stored and labelled as a fallback result for human review.
- Append-only audit tables (for example `request_event`) must not be bypassed to delete data, including test data. Clean test data through the reset commands above.

## Mandatory Vietnamese language policy

- Match the language of the user's current message for progress updates, clarification questions, explanations, and final responses: Vietnamese for Vietnamese messages, English for English messages. An explicit request for another response language takes precedence. This conversational rule does not change the product-language rules below.
- All Web and Mobile user-facing content must be in Vietnamese: navigation, labels, buttons, forms, placeholders, validation, status descriptions, empty/loading/error states, dialogs, accessibility labels, notifications, and user-facing report/export headings.
- All backend human-readable responses must be in Vietnamese: success/error messages, validation and field errors, authentication/authorization messages, business-rule conflicts, upload errors, and notification/email/push content. Cover framework defaults and translate/sanitize third-party errors at the application boundary.
- Keep machine-readable contracts stable: API paths, JSON field names, error codes, enum values, event types, identifiers, and code symbols may remain English. Clients must branch on codes, never on Vietnamese message strings. Render enum/status labels in Vietnamese in the UI.
- AI explanations and summaries displayed to users must be Vietnamese. Keep internal rule/reason codes stable and map them to Vietnamese copy. Preserve user-entered content, names, and identifiers as submitted; do not silently translate them.
- Use proper Vietnamese Unicode and consistent terminology across Web, Mobile, and Backend. Technical documentation and source-code identifiers remain English; technical logs may use stable English codes but must not leak secrets or PII.
- Include Vietnamese-language checks for representative success, validation, authentication, permission, conflict, notification, and AI-output paths when verifying an implementation. Do not add English fallbacks to user-facing flows without an explicit change to this policy.
