# External-team coordination local handoff — 2026-11-28

Scope: owner requested BE/Web alignment for externally reporting teams, sub-coordinator progress recording, coordinator external-team management, Docker backend rebuild, FE 5174, stopping FE 5173, and no push. Context: [project scope](../c48-project-context.md), [technical plan](../c48-technology-and-delivery-plan.md), [API contract](03-response-api.md).

## Delivered

- SYSTEM COORDINATOR gains `TEAM_MANAGE_EXTERNAL`. Server restricts create/edit/archive/restore to COORDINATOR-mode teams; no APP-team administration or roster privilege is granted. ADMIN keeps full team management. Archiving is a versioned status update, never deletion, and is blocked by active missions.
- Mission detail returns the mission-scoped reporting mode, staff-only external contact, and `can_record_on_behalf`. Web no longer calls the global team detail endpoint to enable mission progress. Engaged sub-coordinators remain campaign-scoped. APP teams also have an optional recorded-progress form.
- Explicit coordinator position saves always persist the selected fix, source/actor and audit note, bypassing automatic GPS suppression. GPS/MANUAL_PIN behavior and candidate freshness rules are unchanged.
- Existing Teams page follows its table/dialog design with filters, shared pagination, explicit final action column, external-only creation, contact/name/availability editing, skills, position, archive and restore. Contact edits do not resend unchanged availability and therefore do not spuriously hit active-mission availability guards.
- Missing/stale position wording is explicit. Prior local map-hidden two-column layout and duplicate-AI-button fixes remain.
- API docs, permissions, plan decision, OpenAPI exporter/snapshot and generated Web types updated. No migration or dependency changes.

## Verification actually run

- Host Node 24.16.0; focused Jest: 15 suites / 101 tests passed (`teams-|missions-|record-on-behalf|admin-team-permissions|role-catalog|request-scope|sub-coordinator`). Includes cross-campaign denial, no external contact leakage to members, coordinator APP-team denial, archive busy guard and explicit-position audit.
- Web typecheck passed; Web tests: 86 passed. Web production build passed (existing map chunk-size warning). Backend lint: zero errors, 14 unrelated warnings. OpenAPI export/check passed (Identity 31, Response 104, Logistics 89 controller operations).
- Built all three backend API images through the sole main Compose file, using its Node 24.15.0 build image; recreated only identity-api, response-api, logistics-api with `up -d --no-deps`. All APIs and main stack healthy. Nginx reloaded after recreation. No reset, seed, database/schema creation, volume or object deletion.
- `node backend/scripts/dev/check-external-team-local.mjs` against main local ingress: authentication and Vietnamese validation/errors, coordinator external creation/replay, APP/roster denial, version conflict, two explicit nearby fixes inside suppression window, archive/restore, active-mission archive denial, mission-scoped sub-coordinator contact, ordered four-step recorded progress, timeline, and completion without automatic SOS resolution all passed. Probe creates durable synthetic records; two earlier interrupted attempts also left synthetic external-team rows. Do not delete audit history for cleanup.
- Panel browser session was already coord2. Verified the live 5174 mission shows external contact and the complete recorded-progress form without global team-directory access.
- Follow-up browser acceptance under coord1 passed on 5174: opened Teams through navigation; added the synthetic government team `KIỂM THỬ UI 2811 - Đội hỗ trợ địa phương` with radio skill; filtered external teams; edited its name and contact through the confirmation dialog; added first-aid skill and saved; archived through confirmation; confirmed disappearance from ACTIVE and presence in INACTIVE with updated name/contact and both skills retained. Detail shows Restore and no position-report action while inactive. Team remains archived; panel remains signed in as coord1 on the inactive external-team list. No new implementation fix was required for these cases.
- Subsequent browser acceptance under coord2 passed on 5174: opened the synthetic request from the engaged campaign queue, claimed it, and used the recorded-progress form for mission `e8be3b6b-d525-42b9-a6e3-e1895c13e830` through ACCEPTED, EN_ROUTE, ON_SCENE and COMPLETED. Each save advanced the displayed mission status. Completion exposed the required outcome field and kept submit disabled while it was empty. The mission history shows all four UI test notes, radio channel, synthetic reporting person and completion result. The active mission panel disappeared; the completed-mission prompt appeared. SOS returned to TRIAGED pending human resolution; no resolve command was sent. Panel now remains signed in as coord2 with this request's dispatch tab and mission history expanded. No new implementation fix was required.

## Local test state

- FE 5173 stopped; FE 5174 running with `C48_INGRESS_URL=http://127.0.0.1:8080` (Docker local, not AWS). API Docker runtime includes all functional BE changes. Existing 8080 static Web container was not rebuilt; use 5174 for the changed UI.
- Synthetic request: `29ca7efc-b436-40dc-831d-7c9eb7279b8d`, campaign `00000000-0000-4000-8000-0000000000c5`, external team `710fdf7f-9393-41dc-8a0e-50ab32fe0ca0`.
- Completed probe mission: `9ad82f65-0cf6-4836-8a4e-2301c1e4df78`. The second synthetic mission `e8be3b6b-d525-42b9-a6e3-e1895c13e830` was subsequently completed through the browser by coord2. Coord2 claimed the request; SOS remains TRIAGED awaiting a separate human resolution action.
- The owner authorized unit testing and pushing these changes to main on 2026-11-29. Keep unrelated pre-existing document/report changes and stash outside this commit. Production deployment is controlled by the repository's push-to-main workflow.

## Pre-push verification — 2026-11-29

- Full backend Jest run: 170 suites passed, one skipped; 1,130 tests passed, eight skipped. Web unit tests: 86 passed. Web typecheck and backend contracts:check passed. Main was fetched and matched the local base before committing.
- `npm test` also runs Node script/deployment tests after Jest. That ancillary phase failed on this Windows host: Linux-oriented file-URL paths became `D:\D:\...`, shell/deployment fixtures failed, and POSIX permission/symlink checks were unsupported or denied. Do not describe the complete backend npm script as green. Deployment/backup implementation was not changed as part of this feature; Linux CI remains the verification environment for those checks.
- The commit includes this feature, its unit tests/contracts/docs, prior SOS map-hidden columns and duplicate AI-button fixes. Existing local PDF changes and the older unrelated read-projection documentation hunk remain uncommitted.
