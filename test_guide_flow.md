# Reliva full Web regression guide

**Read [@TEST_ACCOUNTS.md](./TEST_ACCOUNTS.md) first for usernames, roles, scopes, demo records, backup teams and the presentation script.** Read [AGENTS.md](./AGENTS.md) and the [current routing rules](./docs/rule-routing.md) before planning the run. Use V2.1 for routing. Each route may have at most one effective P1 SOS. Use current two-step Web controls where older demo labels differ.

Trigger phrase: **“Đọc @test_guide_flow.md và @TEST_ACCOUNTS.md, chạy full Web trên 5174, báo cáo chi tiết, chưa sửa.”**

This is a reusable runbook. No scenario below is a recorded pass. Start a new evidence set on every run. Report in Vietnamese.

## 1. Run contract

1. Record branch, commit, staged and unstaged changes, browser version, local time and environment. Verify the Web origin and the actual API proxy target before creating anything. Default to Playwright headless on http://localhost:5174 with local ingress on port 8080. Stop writes if the target is uncertain or points to production. Use only the project's main Compose stack.
2. Use the credentials provided for this run or the local seed configuration. Never put passwords, tokens, cookie jars, pickup codes or secret donation links in the guide, repository or report. Verify account roles and actual memberships. Old local seeds may have different usernames. Map these by role and scope, record differences and avoid resetting data. Never assume that a named team is still free.
3. Use fictional, natural Vietnamese names, descriptions, reasons, campaign titles and notes. **No QA, QC, Test, testing, kiểm thử, giả lập, dummy, random suffixes or timestamps in user-entered business data.** Track generated IDs in a separate local run manifest. Existing seed labels may appear in screenshots. Negative validation strings belong only in the field being challenged. Do not persist junk.
4. Use separate browser contexts for guest, two citizens, two primary coordinators, a sub-coordinator, two leaders, a member, an unaffiliated volunteer, system and campaign operations managers, independent reviewers and an admin. Use a second tab in the same context for shared-session tests. Keep observer pages open before actions.
5. Exercise the actual interface. Use APIs only for authorized setup, observation or reproducing a boundary that the UI cannot reach. Record each shortcut and repeat the UI path separately. An API success cannot count as a button click. Use read-only SQL where useful. No data reset, audit deletion, application changes, commits or pushes during a review unless explicitly requested.
6. Use local demo records for mutations. Do not call emergency numbers, send real messages, use personal data or submit real donations. Check call links by their destination and cancel navigation. Use an authorized mail sink for OTP. Preserve access to the administrator account. Restore reversible settings changed during the run and record any residual effects.
7. Before testing, record starting stock, reservations, open SOS, active missions, owner assignments, dashboards and unread counts for the affected scopes. Save the initial state of each record before changing it.

## 2. Build the coverage inventory from this checkout

Start at `frontend/web/src/main.tsx`. Follow navigation, URL parameters, feature flags, grants, state predicates and nested components in `frontend/web/src/features`. Check controllers, DTOs, permissions, transitions and emitted events in `backend/apps`. Compare the UI against the deployed local build. Suggested discovery commands:

```powershell
git status -sb
git log -1 --oneline
rg -n 'workspace|allowedViews|page ===|nav-item' frontend/web/src/main.tsx
rg -n '<button|<Button|<a |<summary|onClick=|onSubmit=|role="(tab|menuitem|button)"|<Dropdown|<Pager|<ListNav|<CommandForm' frontend/web/src
rg -n '@(Get|Post|Put|Patch|Delete)\(|STATE_TRANSITION_INVALID|VERSION_CONFLICT' backend/apps
```

For every role, record the page, tab, drawer, modal, three-dot menu, row action, map layer, hidden panel, upload, keyboard action and conditional CTA. Inspect the rendered accessibility tree too. Include shared controls in each distinct business context, each alternative decision and each enabled/disabled state. Add newly discovered actions even when absent from this guide.

For each entity draw a state table before execution: starting status → actor → visible action → API → next status → effects on other roles → cancellation/recovery. Include terminal states, loops, reopened cycles, failed and partially completed branches. Flag dead ends and impossible transitions. Source behavior and intended behavior may differ. Record both.

Create one ledger row per **role × screen × state × action × variant**. Keep an inventory of discovered controls separate from executed actions.

| ID | Role / account | Screen / state | Prerequisite and record | Button / input | Variant | Expected | Observed / HTTP | Other roles / persisted state | Evidence | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| ROUTE-07b | Coordinator + leader + citizen | Dispatch / active route | 3 stops, team at first | Complete first stop + report safe at second | Concurrent | Preserve first outcome, cancel second, third reachable | — | — | — | NOT TESTED |

**Execution rule:** navigate, open, click, verify the immediate result, verify the downstream effect, reload and verify persistence. For disabled controls attempt safe activation, confirm no request, record the reason, then build the state that enables them and perform the action. For dialogs try Back, Escape, close, cancel and confirm on separate attempts. For destructive branches use dedicated records. A visible control, screenshot, locator count or successful page load alone never earns PASS.

## 3. Apply disturbances to every applicable flow

Expand these IDs into separate ledger rows. Repeat the valid path after a rejected operation. If a variant is irrelevant, explain why. Never treat a variant tested on one page as proof for another page.

| ID | Exercise | Check |
|---|---|---|
| X01 | Empty, spaces, leading/trailing whitespace, Vietnamese accents, multiline, pasted text, exact limit and limit ±1 | Correct normalization, visible inline errors, no unexpected truncation or data loss |
| X02 | Negative, zero, decimal comma/point, exponent, huge number, impossible dates, end before start, conflicting counts | Server and UI agree, invalid submissions do not mutate records |
| X03 | Double-click, Enter plus click, rapid repeat, slow response, repeated confirmation | One business action, one inventory movement, no duplicate notification or orphan draft |
| X04 | F5, Back/Forward, close and reopen, switch modules or role before and after submit | Correct URL, filters, draft, focus, prompt for unsaved work, no replay |
| X05 | Offline before submitting, reconnect, delayed response, disconnect after a local write is accepted | Preserve work, show retry, check committed state before retry, no duplicate |
| X06 | Two tabs, two people, simultaneous actions on one version, stale form after another actor updates | Correct winner or safe serialization, understandable conflict, refreshed state, no double effects |
| X07 | Sign out elsewhere, expired session, change scope on a disposable account, session renewal | No stale privileged data, safe return after login, explain lost access |
| X08 | Out-of-order action, wrong role, wrong campaign, old cycle, item already closed, busy team | Guard visible and enforced, no state change, clear recovery |
| X09 | Cancel before confirmation, during processing, after reservation, after issue, after partial completion | Reconcile only affected records, preserve history, release or return goods correctly |
| X10 | Empty list, one item, last page, filter while paged, Unicode search, clear, sort, refresh, rapid switches, old deep link | No stale results, missing/duplicate rows or misleading empty states. Check shared pager and no page-size selector |
| X11 | Valid and invalid file types, file size boundaries, multiple files, cancel, retry, replace and preview | Correct limits and ownership, no phantom attachment, no unauthorized real files |
| X12 | Observe a second user without F5, hide/show tab, interrupt/reconnect the live connection, then reload | Timestamp each event, compare badge, timeline and detail. Separate push, periodic refresh and manual refresh |
| X13 | Phone 375/390, tablet 768, desktop 1280/1366/1920, 200% zoom, large text, dark preference, keyboard only | Reachability, wrapping, sticky controls, modal scroll, focus, tap size, readable errors, nested table overflow |
| X14 | Location denied, stale GPS, no result, wrong pin, slow map tiles, weather unavailable, routing unavailable | Distinguish network restrictions from product defects, retain valid position and offer a safe next step |

## 4. Business paths to execute

Use the account guide's A–K presentation scenarios as starting points. Continue beyond the demo shortcuts. Every semantically different action below needs its own ledger entry, including alternate outcomes. Use fresh records when a terminal action prevents reuse.

### Identity, navigation and reporter

- **AUTH-01** Guest entry, invalid and valid sign-in, show/hide password, keyboard submit, account menu, change workspace, direct URL, reload, logout and shared-session logout. Verify a multi-role user sees the correct active role.
- **AUTH-02** Register, validate email/username/password, duplicate account, consent if present, resend, invalid/expired OTP, successful verification, first login, forced password change, change password, forgot password and expired reset. Test Google only in an authorized environment. Record external dependencies separately.
- **SOS-01** Guest and signed-in self-report. Use address suggestion, GPS and manual pin separately. Test changing the typed address after GPS. Toggle danger, all three need combinations and neither. Selecting rescue leaves declared danger independent. Selecting both keeps both choices visible without explaining internal dispatch steps. Enter children/elderly exceeding total, unknown headcount, correct numbers, phone and attachments. Check disabled submit while incomplete, confirmation, copy code, track now and send another request.
- **SOS-02** Proxy report for a relative. Switch back and forth between self and proxy. Check relationship, source, time, contactability, beneficiary and alternate phone. Verify the beneficiary pin survives edits. Use the same verification rules as self-reports. Verify proxy flags are informative.
- **SOS-03** Lookup by code, case and whitespace, invalid code, claim an unowned SOS, already claimed case, own list, filters, history, media, copy, phone link, reopen tab. Submit a change to narrative, counts, danger and position separately. Confirm review of pending changes and the previous approved snapshot.
- **SOS-04** Try “Đã an toàn”, cancel the confirmation, then confirm on a fresh attempt. Check immediate cancellation, active work and held goods. “Tôi đã gửi nhầm” waits for a coordinator. Verify no duplicate outcome. Check closed, cancelled, rejected, duplicate and reopened views on both sides.

### Coordinator and AI

- **COORD-01** Map, queue, detail, history and dashboard. Test all status, urgency, need, overdue and campaign filters, combined filters, search, row navigation, claim, release, change ownership and two primary coordinators starting verification together. Verify “Cứu trợ” includes pending delivery where applicable. The coordinator focuses on SOS, detailed warehouse and goods content is intentionally outside this profile.
- **COORD-02** Start verification, contact history, evidence, verify only, fast confirmation, change priority, override reason, reject, refer to authority, attach/detach campaign, cancel, resolve, close and reopen. Verify a both-needs SOS (for example `TACHDN0001`): verification keeps the rescue on it and opens a verified child relief SOS with its own code, linked both ways ("Tách từ" / "Đã tách ra") and shown to the reporter under "SOS liên quan". Correct the need while verifying (RESCUE, RELIEF, BOTH). Accept a supplement that adds the other need after verification and check a child opens. Repeat on pending supplements. Verify a new work cycle does not reuse previous completion or pending delivery. No live danger banner on terminal SOS.
- **COORD-03** Compare a genuine repeated report and two different households nearby. Inspect suggested originals, show/hide comparison, cancel and confirm duplicate, open canonical request. Try different need flags and conflicting contact data. Keep the original actionable.
- **COORD-04** Sub-coordinator with zero engagements, choose campaign, engage, change, limit, idle expiry, disengage, own history. Compare with another coordinator. Validate external team visibility and progress recording for both roles.
- **AI-01** Save exact narrative, structured counts, danger, needs, dedicated supplies text and timestamps. Try a family trapped on a roof, elderly evacuation, safe household without supplies, missing description, ambiguous language, mixed needs and same story with one field changed. Deliberately put the story in the goods field once, then repeat correctly. Record provider, latency, score, suggested priority, summary, reasons, weather, confidence if exposed and differences from approved facts. Check for invented people, injuries, quantities or addresses.
- **AI-02** Compare rule suggestion with AI, accept/reject where available, manually override, refresh, add facts while analysis runs, stale result, timeout, retry and fallback. Verify no automatic triage or dispatch. In operations, compare AI supply advice against actual demand, free stock, existing drives and backup warehouse. Opening advice alone must not change stock.

### Teams, dispatch and execution

- **TEAM-01** Create an app team, try a new volunteer awaiting password change, a leader already assigned and an eligible leader. Check cause-specific errors. Create an external team with contact, skills and phone. Search, filter, inspect, edit, deactivate/reactivate where offered. Check leader contact visibility.
- **TEAM-02** Unassigned volunteer, invitation, accept/decline, membership, transfer leadership, leave/remove, rejected actions during an active mission. Edit and undo skills, pause/resume availability, save manual position, enable/stop automatic sharing, deny GPS. Verify member view and leader-only actions separately.
- **MISSION-01** Select SOS → individual or grouped dispatch → continue → select team. Check suggested, alternate with mandatory reason, app, external, distant, missing position, busy, search, filters, pagination and refresh. Try direct assignment only where offered. Check the correct team and scope before submitting.
- **MISSION-02** Leader receives offer, declines with blank then valid reason, coordinator reassigns. Check replacement suggestion and auto-reassignment if available. Accept → travel → arrive → evidence → complete. Try obstruction, fail stop, cancel mission, return to queue and retry. Inspect all mission tabs, call/directions links, disabled actions and history.
- **MISSION-03** Execute a route as coordinator on behalf of an external team. Verify contact method and reporter, no system pickup, no supply request. Check each stop and its related citizen screen, including closure before the last stop.

### Routing V2

Read [@docs/rule-routing.md](./docs/rule-routing.md). Review T01–T45 against the current policy. Record obsolete or out-of-scope cases explicitly. Preserve the selected SOS IDs, approved needs, priorities, people counts, origin, candidate warehouses, stock snapshot, directed road matrix, chosen sequence, actual pickup lines and outcome per stop.

| ID | Scenario and required comparison |
|---|---|
| ROUTE-01 | Rescue only, goods only and external team. Rescue routes have no warehouse; relief routes have one warehouse with pickup before delivery; no repeated SOS. Mixing a rescue SOS with a relief SOS returns 409 ROUTE_NEEDS_MIXED and the nearby list only offers SOS with the same need |
| ROUTE-02 | Obsolete since 2026-12-15 for new routes (a rescue route never visits a warehouse). Only a legacy `COMBINED` mission still shows direct vs via-store arrival and deferred goods |
| ROUTE-03 | Obsolete as a mixed case since 2026-12-15. Run the cumulative-time comparison within one rescue group and within one relief group instead |
| ROUTE-04 | Reject two effective P1 stops. Separately try P1 plus a danger-flagged P2, a large lower-priority group, unknown count and a one-way road. Check urgent arrivals, individual worst delay and weighted wait |
| ROUTE-04a | Select one P1. Check the next P1 is disabled with a reason, quick fill skips it and unchecking the first restores it. Verify a nearby report as P1 when one P1 is selected. Verification succeeds but the stop stays outside the group |
| ROUTE-04b | Pending delivery P1 → P3 + rescue P1 succeeds. P3 → P1 + rescue P1 fails. No override uses original priority. Verify the anchor badge, ranking reference, draft priorities, stored stops and unchanged SOS history |
| ROUTE-04c | Try app and external teams, two P1 through team candidates and draft creation, stale drafts, retry, concurrent reprioritization and auto-offer. Expect 409 ROUTE_GROUP_P1_LIMIT for the second P1, no assignment or reservation. Verify legacy assigned missions can finish |
| ROUTE-04d | Compare a valid group before and after the guard using the same road matrix. Confirm unchanged subset enumeration, directed stop permutations, scoring and warehouse precedence |
| ROUTE-05 | Five SOS of one need, attempted sixth, far-apart SOS (no distance limit since 2026-12-15), different categories/campaigns, invalid access point, changed origin and expired draft |
| ROUTE-06 | Near partial vs farther complete store, no common stock, shortage, rounding and tied remainders. Verify 60 units against 50/30/20 yields 30/18/12. Compare two simultaneous reservations |
| ROUTE-07 | Report safe or cancel an intermediate point as another completes. Fail pickup or one SOS, retry routing and reload. Keep completed work, active leg, actual goods and route history |
| ROUTE-08 | Rescue first → pending delivery → review destination and priority → second team or group → partial/full delivery. Verify old route label, current cycle, no repeat issue, no premature auto/bulk close. Include no team available, no remaining demand and an external follow-up |
| ROUTE-09 | Re-run after stock, priority or pin changes. Compare preview versus offer, stale revision guards, map geometry, order, total vs leg time, team cards and citizen history |

Use directed OSRM times. Record equivalent alternatives and why one wins. The 900-second penalty is a planning assumption. Warehouse loading is assumed instantaneous and rescue duration is unknown. Do not infer flood accessibility, item urgency or a promised ETA.

### Campaigns, inventory and donations

- **CAMP-01** Create a draft, reject inverted dates and incomplete coverage, edit name, objective and radius. Verify boundaries, overlaps, campaign assignment, capacity to receive new SOS and permissions. Activate, pause, resume and close. Try stale changes in another session and refresh history.
- **CAMP-02** Confirm a coordinator sees the appropriate operational summary and an authorized operations manager can choose the primary warehouse. Check distance, inactive stores, shortages and backup suggestions. Compare system scope with campaign-only scope and another campaign.
- **WH-01** Exercise warehouse list, map, selection, creation, edits and status changes. Verify location, opening stock, units, integer and decimal quantities, item catalog, norms, alert thresholds and reconciliation. Compare dashboard totals with the ledger using the same scope and period.
- **WH-02** Request goods only at the correct stage. Try zero, per-item maximum and excess, wrong store, omitted recipient, repeated submit, partial reservation, expiry, cancellation and reissue. Check invalid then valid pickup code and duplicate handover. Confirm that issue clears held amounts and delivery does not debit stock again. Test returns, failed stops, cancelled recipients and no double release.
- **DRIVE-01** Create, edit, publish, pause, resume and end a drive. Check dates, warehouse, target items, geographic search, fulfilled targets and visibility to guest and citizen. Verify new pledges never increase stock on their own.
- **DON-01** Declare goods, attach evidence, copy and distinguish both codes. Test owner tracking and guest tracking. Enter a wrong short code, navigate away, return and verify ownership. Check declaration versus receipt, stock, drive progress and notifications.
- **DON-02** Use independent reviewers. Submit simultaneous first counts, blind second count, mismatch, recount by original counter, match, rejection and posting. Exercise extra items, refused and held quantities. Only show held release when approved quantities actually moved from held to accepted and remain unposted. Verify once-only posting.
- **DON-03** Donor disputes a posted receipt. Exercise resolution without recount separately. A previously uninvolved reviewer allows a recount. Verify the author cannot recount. Another independent reviewer counts once. Compare the original 12, final 11 and the −1 movement on donor, reviewer and operations screens. Also test an unchanged outcome, a positive adjustment and manual reconciliation when stock is unavailable.

### Administration, reporting and usability

- **ADMIN-01** Create a user without a role, then with each allowed initial role. Verify separate user/grant results, conflicting username, temporary password policy, activation and first-login change. A volunteer waiting for that change cannot lead a team. Check grant, revoke, scope, deactivation, reassignment, session refresh, user search and audit history using disposable accounts.
- **LIVE-01** Open unread, read and all notices, filters and next/previous. Open a deep link, mark one and mark all with more than one page. Compare the unread API total, badge, list, second tab and F5. Check duplicates, new events during marking and a destination that has closed or moved.
- **REPORT-01** Walk every dashboard tile and chart, detail link, campaign and date filter, map cluster, legend and export offered. Compare matching definitions, timezone, scope and status. Record timestamps and lag before reporting mismatches. Distinguish open P1 from unassigned P1 and reservations from physical stock.
- **UX-01** For each primary action record clicks, fields, scrolls, modals, elapsed time and any forced F5. Repeat as a first-time user and someone operating with one thumb. Check Vietnamese labels, button hierarchy, visible reasons for disabled controls, duplicate warnings, misleading historical statuses and the next recovery step. Use unslop-anything in review mode for UI assessment. Do not modify the application during review.

## 5. Close the run

1. Revisit the control inventory after every new state. For each role, page and flow report discovered, exercised and verified actions separately. Count an action as exercised only if it was attempted and its outcome observed. State the number of distinct actions as well as scenario variants. Never substitute screenshots, menu visits or unit test totals for action coverage.
2. Use **PASS** for verified expected behavior, **FAIL** for a reproducible mismatch, **BLOCKED** for an unmet dependency with the reason and attempted workaround, **NOT TESTED** for anything not executed and **N/A** only for a documented non-applicable case. Coverage = (PASS + FAIL) / (PASS + FAIL + BLOCKED + NOT TESTED). Keep blocked work in the denominator. No full-coverage claim while controls remain uninventoried.
3. Deliver a Vietnamese report with a summary, per-role ledger, workflow diagrams, screenshots, AI inputs and responses, route comparison, data reconciliation and a separate list of incomplete coverage. For each bug include severity, role, record, prerequisites, exact actions, observed and expected result, repeatability, evidence, relevant source file and line, and proposed fix. Distinguish confirmed cause from hypothesis. Separate bugs, UX suggestions and unresolved questions.
4. Document new records, changed roles, team memberships, campaign engagements, notifications read, stock deltas, open cases and remaining side effects. Preserve local evidence privately, omit secrets and redact personal information before sharing. Do not silently reset the seed or rewrite history. Note any new actions that must be added for the next run.
