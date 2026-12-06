# Evening flow fixes and verification — 2026-12-06

Scope: all findings G1–G43, N4, N12 and N21 in [the evening report](frontend-web-flow-retest-2026-12-06-evening.md) and [the fix/retest guide](frontend-web-flow-fix-and-retest-guide-2026-12-06.md). The original reports remain unchanged. This document records the final local implementation and observed checks, not a claim that every historical failure was reproduced before editing.

## Approved decisions and environment

The owner approved D1–D5 in chat: refuse quantities over SOS-based caps; remove SOS recovery while keeping tracking-code claim; prefer eligible APP teams for goods-only SOS when campaign warehouse stock exists; preserve permissions and correct account documentation/seed; do not group unmatched SOS in paused campaign areas.

Baseline main: `6fad2e7`. Stashed local work was restored; merge conflicts were resolved and all stashes retained. Existing `report/main.pdf` and untracked user files were preserved. Changes remain in the working tree; no commit, push or remote deployment was performed.

- FE http://localhost:5174 proxies the primary local API at http://127.0.0.1:8080. Use 5174 to test these backend fixes.
- FE http://localhost:5173 still proxies https://reliva.tansang.dpdns.org; its source receives local HMR changes, but that deployed backend does not contain these fixes.
- Identity, Response and Logistics local Docker images were rebuilt. All three APIs, nginx, PostgreSQL and MinIO were healthy at the final check; nginx reloaded after the last Logistics recreation.
- Applied migrations: `AllowReferralResolution1796947200000` and `GenericCatalogNorms1796947200000`. Catalog IDs, aliases and stock history are preserved.
- Only the main `backend/infra/compose.yaml` stack and primary databases were used. Existing MinIO runs under the storage profile. No reset, volume removal or audit deletion occurred.
- Synthetic records are labelled `[QA-EVENING]`. The temporary UI preview mission was cancelled without issuing goods. Other evidence records remain for audit. No credentials are included in this report.

## Finding-by-finding results

Evidence names below refer to `test-artifacts/evening-flow-<suite>.json`, produced by the host runner `backend/scripts/dev/retest-evening-flows.mjs`. PASS means the stated local assertion was observed; UI-only and contract clarifications are identified separately.

| Finding | Result and evidence |
|---|---|
| G1 | PASS, routes: each reporter sees exactly one arrival for their own stop. Other-stop movement is excluded; final route outcome uses a neutral label on Web/Mobile. |
| G2 | PASS, guests: unmatched SOS in a paused campaign area returns `CAMPAIGN_PAUSED`; MissionPlanner renders the Vietnamese explanation and keeps grouping unavailable. |
| G3 | PASS, workflow: explicitly named rice, water and noodles were suggested in 5,271 ms. Exact catalog aliases precede AI; sweep interval is 10 seconds. |
| G4 | PASS, regression: unrelated nearby description excluded, matching candidate included; duplicate marking retained. |
| G5 | PASS, basics: coordinator position without source returns 204 and infers `COORDINATOR_REPORTED`. |
| G6 | PASS, routes: external-team supply request returns `EXTERNAL_TEAM_SELF_SUPPLIED`; external routes contain no warehouse or supply plan. |
| G7 | PASS, workflow: goods-only SOS with campaign stock prefers an eligible APP team. External teams remain selectable; no automatic dispatch. |
| G8 | Reviewed expected throttling, not removed. Login limits remain 5/user/IP/minute and 30/IP/minute, with nginx burst 29. Historical 502 was not reproduced. See G28 for stale-cookie regression. |
| G9 | PASS, routes: coordinator cancels OFFERED and ACCEPTED APP routes without on-behalf fields. Issued goods still block cancellation with 409. |
| G10 | PASS, basics: campaign-scoped coordinator attach returns 403 before handler/claim checks. |
| G11 | PASS, donation: prior participants cannot adjudicate the same dispute; a distinct third reviewer resolves it and permits recount. |
| G12 | PASS, browser at 320 px: fulfilled rice quantity disabled with “Đã đủ mục tiêu, không nhận thêm”; water remains editable; no page overflow. `evening-donation-320.png`. |
| G13 | PASS, single: completion with undelivered goods returns `ROUTE_DELIVERY_REQUIRED`; delivery then completion succeeds, followed by SUPPLY_ONLY resolution. New single supplies use explicit delivery accounting. |
| G14 | PASS, workflow and browser: preview names the proposed warehouse before submission. `evening-warehouse-preview-ui.txt`; form cancelled without creating a supply request. |
| G15 | PASS, workflow: operations manager campaign creation remains 403. Corrected account documentation and Postman login. |
| G16 | PASS, basics: normalized duplicate warehouse name returns 409. Transaction advisory locking protects concurrent creates/renames. |
| G17 | PASS, basics and tail: excessive negative adjustment rejected; valid -3 requires a different approver and reduces stock exactly by 3. Ledger-trigger constraint failures map to `STOCK_INSUFFICIENT`. |
| G18 | PASS, basics: warehouse with stock returns `WAREHOUSE_HAS_STOCK`; expected_version contract documented. |
| G19 | PASS, single and cumulative: excessive supply quantities rejected before reservation; cumulative delivered/reserved/unsettled amounts count against the SOS cap. |
| G20 | PASS, basics: far APP team rejected even with override_reason; near team assignments succeed in mission suites. |
| G21 | PASS, basics: implausible position jump rejected with `POSITION_IMPLAUSIBLE`; speed threshold 150 km/h with accuracy allowance. |
| G22 | PASS, single/returns: cancellation blocked while goods remain outstanding; independent warehouse return confirmation restores stock and permits cancellation. |
| G23 | PASS, regression/tail: campaign coordinator can read engaged campaign SOS and loses access after disengagement. Scope documentation corrected; permissions preserved. |
| G24 | PASS, workflow: pending supplement blocks triage; accepted count/need change flags priority review; explicit human review, even keeping the same priority, clears the flag. Browser confirms warning in the SOS profile: `evening-priority-review-ui.txt`. |
| G25 | PASS, donation: citizen3 is the independent third reviewer in the additive seed and documented account table; local grant made through audited administration. |
| G26 | PASS, browser: intake warehouse outside the selected campaign area shows a warning. `evening-drive-area-ui.txt`. Existing draft edits were discarded. |
| G27 | PASS, basics and browser: invalid audit entity type returns 400; table and details resolve actor/subject names. `evening-admin-audit.png`. |
| G28 | PASS, auth: stale pre-login/CSRF cookies replaced and WEB login succeeds. Web coalesces concurrent CSRF requests to avoid cookie-pair races. |
| G29 | PASS for future timestamp: 400 validation. Contract clarification: relationship and information_source are intentionally free text in existing Web/Mobile/API contracts, not enums. Arbitrary text such as XYZ is not rejected as an unknown enum; no unapproved enum restriction was introduced. |
| G30 | PASS, workflow: OTHER with unreachable wording cannot bypass the three-attempt/30-minute rule. |
| G31 | PASS, referral: verified authority referral resolves without prior triage, closes and reopens to VERIFIED for human priority review. Evidence must belong to the current work cycle. |
| G32 | PASS, basics: normalized duplicate team rejected; leader with must_change_password is ineligible. |
| G33 | PASS, workflow: AI review without an active handler returns `REQUEST_CLAIM_REQUIRED`; non-SUBMITTED processing state required. |
| G34 | Baseline GET 411 reproduced; PASS after fix, evidence: PNG upload 201, staff evidence list 200, signed download 200/60-second TTL, missing-length POST still 411 and fake PNG 415 with Vietnamese message. |
| G35 | PASS, workflow: operations manager cannot estimate individual SOS needs. Logistics API documentation now assigns estimate/confirm/proposal flows to coordinators. |
| G36 | PASS, workflow/cumulative: excessive confirm and increase rejected with `QUANTITY_OVER_LIMIT`. |
| G37 | PASS, basics and focused unit tests: norm quantity/fixed fields bounded to 1000 and people_per_unit to 1..1000; rejected patch leaves version unchanged. |
| G38 | PASS, workflow: generic catalog names and distinct noodle/water defaults; migration keeps existing IDs and aliases. No blanket rename of user-entered item names. |
| G39 | PASS, workflow: warehouse filter respected and OPEN supply gaps appear in drive suggestions, including zero-balance demand. |
| G40 | PASS, basics/guests: recovery routes return 404; tracking-code claim succeeds then returns ALREADY_CLAIMED. Recovery UI removed from Web/Mobile; contact-attempt verification retained. Contracts, docs and Postman updated; historical recovery rows untouched. |
| G41 | Baseline unknown-unit 500 reproduced; PASS, basics: unknown unit/type validated before insert and returns 400. |
| G42 | PASS, basics: case/diacritic-normalized duplicate item returns `ITEM_NAME_TAKEN`; duplicate unit has `UNIT_CODE_TAKEN`. |
| G43 | PASS, guests: ninth same-phone guest SOS within one minute returns 429 `SOS_RATE_CEILING`; existing soft lane retained. |
| G43-a | PASS, cumulative: unread_count is independent of the requested notice page; Web uses it with compatibility fallback. |
| N4 | PASS, routes: warehouse COMPLETE_STOP after handover succeeds without note. |
| N12 | Local CSP updated and nginx validated/reloaded; local browser checks showed no CSP error. Production Cloudflare beacon has NOT been redeployed/retested. Only required analytics origins added; see source below. |
| N21 | PASS, guests: repeated phone/location within 3 minutes returns a warning without disclosing another tracking code; Web displays the warning. |

## Regression and automated checks

- Backend Jest: **183 suites passed, 1 skipped; 1,197 tests passed, 8 skipped** (`test-artifacts/evening-unit-final.json`). Subsequent focused run after final guard changes: **11 suites / 61 tests passed** (`tmp/evening-final-focused.log`); counts overlap and must not be added.
- Backend lint: 0 errors, 14 existing warnings. Local API builds completed and images are healthy.
- Web: **113 tests passed**, production build passed; final typecheck passed after the priority-warning move and regenerated contracts. Build retains a bundle-size warning.
- Mobile: TypeScript passed; lint 0 errors, 4 existing warnings. No physical-device run was performed.
- OpenAPI validation: Identity 31, Response 112, Logistics 97 operations; generated Web types refreshed. Contract script tests: **39 passed**. Postman script tests: **20 passed**.
- POSIX-dependent script unit tests: Windows execution exposed shell/path incompatibilities. Re-executed with command doubles inside the existing Response container: **158 passed, 1 skipped**, no new container/database. Temporary source files used LF; a Node SHA256 adapter supplied the unavailable openssl digest command. This is unit verification, not a real backup/restore/deployment test. Evidence: `tmp/evening-scripts-linux.log`.
- API regression includes guest claim, verification, human priority, single and grouped mission completion, resolution/close/reopen, duplicate matching, failure-review guard, scoped access removal, campaign close guard, donation count mismatch/recount/posting/dispute independence, stock adjustment, real local MinIO evidence and signed download.
- Representative authentication, validation, permission, conflict and upload responses checked in Vietnamese. Machine error codes remain stable. AI advice shown in the observed SOS UI was Vietnamese; human review remains required.
- `git diff --check` passed. Docker final health and FE endpoints were checked locally.

## Verification limits and evidence interpretation

No claim is made that every original failure was reproduced before the fix. G34 and G41 were directly reproduced on the local baseline; other findings were investigated in code and verified through focused post-fix assertions. Testing also exposed and fixed duplicate own-stop timeline entries and an adjustment query that required unavailable UPDATE privileges on stock_balance.

Some early harness invocations stopped on harness-only expectations (return URL, login Origin, engage HTTP 201 versus 200). Their completed assertions remain recorded; the corrected continuation suites are `returns`, `auth` and `tail`. Do not interpret every historical command invocation as a passing suite.

Live-provider quality tests remain skipped; no assertion is made about general Gemini accuracy or forced fallback quality. Google OAuth, email delivery, physical GPS and mobile-device interactions were not newly verified. N12's deployed beacon and the historical login 502 need observation on the deployed environment after an authorized release. These limitations do not represent a successful production rollout.

CSP source: [Cloudflare content security policies](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/content-security-policies/) (checked 2026-12-06): analytics requires script-src static.cloudflareinsights.com and connect-src cloudflareinsights.com.

## Screenshot follow-up — dispatch layout (2026-12-06)

The owner's screenshot follow-up removes nested route/progress borders (one outer mission surface), aligns the failure-review action without the default action divider, puts external-team notes on separate spaced lines, and separates mission outcome/assignment reasons into paragraphs. History action width keeps the review label on one line.

The Dispatch tab now warns about current-cycle unreviewed failures before team selection, with a keyboard-focusable jump to mission history. Reassignment stays available; failure review is still required before closing the SOS. The overview reminder points to the actual Dispatch tab label and is not duplicated in Dispatch.

Verified on local FE 5174: computed inner route/progress borders are 0; contact/reason lines have distinct positions and spacing; the warning appears for a synthetic failed mission; its jump focuses the history summary; the review button has no wrapper border/padding and opens the existing review dialog. Final Web typecheck and git diff --check passed. Fixture IDs are in test-artifacts/dispatch-ui-review-fixture.json; no goods were issued and no active mission remains for that fixture. Changes are frontend-only; no additional backend rebuild or remote deployment.

## Final pre-push verification — 2026-12-06

The owner requested final diff review, unit tests, commit and push. The final run passed 184 backend Jest suites / 1,205 tests (1 suite / 8 tests skipped), 113 Web tests, and 158 POSIX script unit tests (1 skipped). Backend build/lint, Web production build, Mobile TypeScript, OpenAPI validation and staged diff whitespace checks passed. Existing warning and live-provider limitations above remain applicable. Logs are local in tmp/evening-*-pre-push.*; Jest JSON is test-artifacts/evening-unit-pre-push.json.

The latest remote commit fd733bc changes the password-visibility icon, its styling, deployment notes and existing browser artifacts. It is incorporated before pushing. Prior applied stash code remains preserved; stashes are retained. The local report/main.pdf and unrelated untracked research/test artifacts remain outside this code commit, without modification or deletion.
