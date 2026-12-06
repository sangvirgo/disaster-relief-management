# Fix guide and self-retest procedure, web flow findings of 2026-12-06 (evening)

Source of every finding: [frontend-web-flow-retest-2026-12-06-evening.md](frontend-web-flow-retest-2026-12-06-evening.md) (sections A to C12; IDs `G1`..`G43`, `N4`, `N12`, `N21`). This file adds, per finding: the suggested fix, the **expected behaviour after the fix**, and how to retest it. It records suggestions, not decisions: items marked **Owner** need a product decision first. Nothing was changed in code when the findings were collected.

## 0. How to retest (for the agent that fixes the code)

**Environment.** Use the local main stack only (`AGENTS.md` invariant): `backend/infra/compose.yaml`, APIs on the loopback ports, nginx on `http://127.0.0.1:8080`. No new Compose file, database, schema or container. If demo logins fail, reset the demo with `bash backend/scripts/db/reset-demo --reset` (explicit flag, removes only `c48_pgdata`) and use the password that script seeds. Accounts and roles are in `TEST_ACCOUNTS.md`. Never write a password into the repository; pass it as `C48_TEST_PASSWORD`.

**Harness.** Findings were collected through the real HTTP API in a headless browser so cookies and CSRF behave like the web client. Minimal pattern (Node 20+, `playwright-core`, headless Chrome; no visible window):

```js
// retest/lib.mjs (keep outside the repo, e.g. the scratchpad)
import { chromium } from 'playwright-core';
export const BASE = process.env.C48_BASE ?? 'http://127.0.0.1:8080';
const PASS = process.env.C48_TEST_PASSWORD;
export async function start() {
  const browser = await chromium.launch({ headless: true });          // set executablePath if needed
  const pages = {};
  const page = async (user) => {
    if (pages[user ?? '_g']) return pages[user ?? '_g'];
    const ctx = await browser.newContext(); const p = await ctx.newPage(); await p.goto(BASE + '/');
    if (user) {
      const st = await p.evaluate(async ({ u, pw }) => {
        const c = await fetch('/api/v1/identity/auth/csrf', { credentials: 'include' });
        const r = await fetch('/api/v1/identity/auth/login', { method: 'POST', credentials: 'include',
          headers: { 'content-type': 'application/json', 'x-csrf-token': c.headers.get('x-csrf-token') },
          body: JSON.stringify({ username: u, password: pw, client_kind: 'WEB' }) });
        return r.status; }, { u: user, pw: PASS });
      if (st !== 200) throw new Error(`login ${user} ${st}`);       // 429 = wait a minute; reuse sessions
    }
    return (pages[user ?? '_g'] = p);
  };
  // svc: identity | response | logistics. Writes get CSRF and a fresh Idempotency-Key automatically.
  const api = async (user, method, svc, path, body, extra = {}) => (await page(user)).evaluate(
    async ({ method, svc, path, body, extra }) => {
      const h = { 'content-type': 'application/json', ...extra };
      if (method !== 'GET') { const c = await fetch('/api/v1/identity/auth/csrf', { credentials: 'include' });
        h['x-csrf-token'] = c.headers.get('x-csrf-token'); h['idempotency-key'] = crypto.randomUUID(); }
      const r = await fetch(`/api/v1/${svc}${path}`, { method, credentials: 'include', headers: h, body: body ? JSON.stringify(body) : undefined });
      return { s: r.status, j: await r.json().catch(() => null) }; },
    { method, svc, path, body, extra });
  return { api, close: () => browser.close() };
}
```

Rules learned the hard way: login is throttled (reuse one session per user); guest SOS needs a random 32-byte base64url `X-Tracking-Secret`; guest donation calls use `credentials: 'omit'` plus `X-Donation-Secret` and no CSRF; every write needs `Idempotency-Key`; commands carry `expected_version` (re-read the row right before each command); route-actions always send the current `stop_id`; `Idempotency-Key` must be new for each distinct command. Label test data `[QA-...]`. Compare **codes** (`code`, `reason`), never Vietnamese messages, for pass/fail, then read the message once for wording.

**Seed ids that scripts need.** Teams `…a1` (boat, leader `vol_leader1`), `…a2` (medical, `vol_leader2`), external `…a3`/`…a4`; warehouse `…a2010`; items `…a1001` (Gạo), `…a1002` (Mì gói), `…a1003` (nước). Read others from `GET /teams`, `/warehouses`, `/items`.

**Automated tests.** For each fix also add or extend a Jest test next to the service (the repo already has suites for closeout, routing, resolution rules, needs). The scenario tables below are the acceptance checks; run the touched suites, `npm run build`, `npm run contracts:export` and `npm run contracts:check` in `backend/`, and `npm run typecheck && npm test` in `frontend/web`.

## 1. Owner decisions needed before coding

| # | Question | Recommendation |
|---|---|---|
| D1 (G19, G36, G37) | When a quantity exceeds the SOS-based limit: refuse, or `PENDING_APPROVAL`? | Refuse with a message naming the limit; add approval later only if the demo needs urgent exceptions |
| D2 (G40) | Remove the SOS recovery-code flow like the donation one? | Yes (redundant with `/requests/claim`); accept that a lost tracking code has no self-service path |
| D3 (G7) | Goods-only SOS: suggest the external team or the app team that can carry warehouse goods? | Suggest an app team when stock exists at a campaign warehouse; keep external teams selectable |
| D4 (G15, G23, G25) | Docs or permissions wrong: `ops_mgr` campaign creation, `coord2` scope, `citizen3` also `REVIEWER`? | Change the docs/seed to match behaviour; keep permissions |
| D5 (G2) | Should SOS of a paused-campaign area be groupable? | No; show the reason in the UI |

## 2. Priority 1: goods, stock and who may be sent where

| ID | Fix | Expected after the fix | Retest |
|---|---|---|---|
| **G13, G22** single mission with issued goods | In the single-mission `COMPLETED` and coordinator `cancel` paths (`missions-commands.service.ts`), refuse while the mission has `HANDED_OVER`, undelivered goods (`ROUTE_DELIVERY_REQUIRED` for complete, `UNSETTLED_ISSUED_GOODS` for cancel/fail), as the routed path does. Let `POST /supply-requests/{id}/returns` and `deliver` accept missions already in a finished state, or keep the mission non-terminal until goods are settled | Complete or cancel is refused with the codes above; after `deliver` or `returns` the same actions succeed; no request is left `TRIAGED` with goods `HANDED_OVER` and a `404 SUPPLY_MISSION_NOT_FOUND` | 1) goods-only SOS (needs relief), triage, offer to `…a2` (`vol_leader2` accepts); 2) leader creates a supply request, `ops_mgr` hands over with the pickup code; 3) leader `transition COMPLETED` -> expect `409 ROUTE_DELIVERY_REQUIRED`; coordinator `cancel` -> expect `409 UNSETTLED_ISSUED_GOODS`; 4) `deliver` then `COMPLETED` -> `200`, `resolve SUPPLY_ONLY` -> `202` `RESOLVED`; 5) repeat but call `returns` instead of `deliver` -> stock back on hand, reserved 0 |
| **G9** coordinator cannot cancel a routed mission | In `mission-routing.service.ts` apply the `recorded_basis`/`reported_by` requirement only to progress actions, not to `CANCEL` (own `MISSION_ASSIGN` check). Web: `RoutedMissionPanel.tsx` must offer cancel without the on-behalf form for app teams | `route-actions CANCEL` by the coordinator returns `200` for an OFFERED or ACCEPTED routed mission of an app team; the team is free, the SOS back to `TRIAGED`; with issued goods it still returns `UNSETTLED_ISSUED_GOODS` | draft + offer a 2-SOS route to an app team, do not accept; as `coord1` send `{action:'CANCEL', expected_version, note, stop_id}` -> `200`; verify `GET /teams` shows the team not busy; repeat after the leader accepted and after the warehouse hand-over |
| **G20** single assignment ignores distance | Apply the eligibility used for drafts (fresh position < 30 min, 10 km for external, radius/skills for app) inside `POST /requests/{id}/missions`; `override_reason` may override the suggestion between eligible teams but never eligibility | Assigning an app or external team positioned hundreds of km away returns `409 TEAM_NOT_ELIGIBLE` (also with `override_reason`); a near team still works | place a team in Ho Chi Minh City (`PUT /teams/{id}/position`), SOS in Huế: `POST /requests/{id}/missions` with and without `override_reason` -> `409 TEAM_NOT_ELIGIBLE`; a team within the radius -> `201` |
| **G19, G36, G37** quantity limits | Implement the rule proposed in section C6 of the evening note: limit = `min(1000, max(floor, 3 x norm suggestion))` per item per SOS (norm table in `need_norm`; floors 10 units, 5 kg; default 4 people), on supply request creation (routed and single), on `needs/{id}/confirm` and `increase`; bound `PATCH /need-norms` fields (suggest `qty_*` and `fixed_quantity` <= 1000, `people_per_unit` 1..1000) | Over the limit: `400` with a stable code (for example `QUANTITY_OVER_LIMIT`, details `{ limit }`) and a Vietnamese message that names the limit; stock is not reserved; norm values above the bound return `400`; the flat 1000 cap stays as the absolute ceiling | SOS of 2 people: request 1000 kg rice -> `400`; request within 3 x suggestion -> `201`; coordinator `confirm` with 999,999 -> `400`; `PATCH /need-norms/{id}` `qty_adult: 999999999` -> `400` (afterwards re-read the norm: unchanged); no supply gap row appears from the refused values |
| **G17** adjustment larger than stock | Validate at request time that `on_hand + delta >= 0` (also considering reserved); use a specific code (for example `STOCK_INSUFFICIENT`) on approval too | `POST /stock/adjustments` with -500 against 100 returns `400/409 STOCK_INSUFFICIENT`; approval of a valid adjustment unchanged | `ops_mgr` request -500 on a warehouse holding 100 -> refused at once; -3 -> `PENDING`, `ops_seed` approves -> on hand 97 |
| **G34** evidence list returns 411 | Route order or guard: `GET /requests/{id}/evidence` must not run the upload guard (`Content-Length`) | `200` with the staff page of evidence; POST behaviour unchanged (`411` without length) | upload one PNG as a guest, then `GET /requests/{id}/evidence` as `coord1` -> `200`, `items` has the file |
| **G41** unknown unit returns 500 | Validate `unit_code` and `item_type_code` before insert | `POST /items` with `unit_code: "XXX"` returns `400 VALIDATION_FAILED` (or `404`) with a field error | call it; expect no `500` and no stack trace in logs |

## 3. Priority 2: workflow and consistency

| ID | Fix | Expected after the fix | Retest |
|---|---|---|---|
| **G21** teleporting position | In `PUT /teams/{id}/position` compare with the last position: reject or flag a speed above a ceiling (for example 150 km/h) | A jump of 640 km in 16 s is refused (`422/409 POSITION_IMPLAUSIBLE`) or stored with a `suspect` flag visible to coordinators | leader sets HCM then Huế 16 s later |
| **G1** citizen sees other stops' events | In the tracking timeline mapper show only events of the citizen's own stop plus the final mission outcome; mission-wide events become one neutral line | In a grouped route each reporter sees one "đã đến" for their own stop only, no duplicates, no "Có cập nhật mới" for other stops | route with 2 SOS and two guest codes; leader moves stops; `GET /requests/track` for each code |
| **G3** supply suggestion | Make extraction faster (trigger on SOS verification, not only on the 5-minute sweep) and match named items ("gạo", "mì gói", "nước") by alias to generic items; show "đang tổng hợp" in the leader form while pending; stop using city-named items as defaults | A SOS "gạo, nước uống, mì gói" yields rice, water and instant noodles lines within about 30 s; the form shows a pending state meanwhile | create the SOS, poll `GET /needs`/leader suggestion every 5 s up to 60 s; expect all three items and generic item names |
| **G38** city-named items | Rename or merge the four `... TP. Hồ Chí Minh` items (seed/migration) and keep aliases | No catalog item name contains a city; gaps show generic names | `GET /items` |
| **G39** drive suggestions vs gaps | Make `drive-suggestions` include `STOCK_SHORTFALL`/`STOCK_OUT` for warehouses that have OPEN RED gaps, and honour `warehouse_id` | For the Huế warehouse with RED gaps the suggestion list contains shortfall entries; the filter returns only that warehouse | refresh gaps, call `/reports/drive-suggestions` with and without `?warehouse_id=` |
| **G31** referral cannot be resolved | Allow `resolve NO_ACTION_REQUIRED` from `VERIFYING`/`VERIFIED` after an authority referral, or let the referral move the SOS to a resolvable state; keep the guards | `authority-referrals` followed by `resolve` then `close` works without a prior triage | SOS -> verify -> referral -> resolve -> `202`, `RESOLVED`, close `CLOSED` |
| **G40** SOS recovery code (**Owner D2**) | Remove `POST /requests/{id}/recovery`, `POST /requests/recover`, `RecoveryIssue.tsx`, the citizen recovery box in `main.tsx`, SOS use of `capability_recovery`, OpenAPI/docs/tests; keep `/requests/claim` and `contact-attempts` | Routes answer `404`; no recovery UI; `/requests/claim` still links a guest SOS to an account | `claim` with a real code `200`, again `409 ALREADY_CLAIMED`; `POST /requests/{id}/recovery` `404`; grep the web for "khôi phục" recovery strings |
| **N4** warehouse stop needs a note | `COMPLETE_STOP` on a `WAREHOUSE` stop after a correct hand-over must not require `note` | `200` without a note | complete the warehouse stop right after `HANDED_OVER` |
| **G2** unmatched SOS cannot be grouped | UI hint "Chiến dịch tạm dừng nên chưa thể gộp"; list remains empty | Nearby list shows the explanation instead of an empty box | SOS in a paused campaign area |
| **G30** `reason_kind OTHER` bypass | Apply the 3 attempts / 30 minutes rule to any reason that claims the reporter is unreachable, or require a distinct kind for it | Rejecting right after 3 quick calls is refused unless `CLEARLY_INVALID` | 3 `NO_ANSWER` then `reject` with `UNREACHABLE` and `OTHER` + unreachable text |
| **G29** proxy validation | Reject a `last_known_situation_at` in the future and unknown `relationship`/`information_source` values | `400` with field errors | proxy SOS with a future time and `relationship: "XYZ"` |
| **G33** AI review without claim | Require the active claim and a non-`SUBMITTED` state, as other review commands | `review` without claim returns `409 REQUEST_CLAIM_REQUIRED` (or the existing claim code) | queue AI, call review before claim |

## 4. Priority 3: wording, data, docs

| ID | Fix | Expected after the fix |
|---|---|---|
| G4 | Duplicate candidates: require the same need category and a similar description in addition to distance | A dense area no longer blocks fast-track for unrelated SOS |
| G5 | Server sets `location.source` to `COORDINATOR_REPORTED` for coordinator calls; make the field optional in the DTO | `PUT /teams/{id}/position` without `source` works for a coordinator |
| G6 | New code `EXTERNAL_TEAM_SELF_SUPPLIED` | external-team supply request returns that code |
| G7 | Owner D3 | per decision |
| G8, G28 | Review nginx/auth throttle and the CSRF cookie lifetime (`c48_csrf` 5 minutes, `c48_pre` 5 minutes) | no 403 on login with stale cookies; document the 429 threshold |
| G10 | Check the permission before the claim in `attach-campaign` | `coord3` gets `403 FORBIDDEN` |
| G11, G25 | Seed a third `REVIEWER` (or document that `citizen3` holds it) | a dispute can be resolved with the demo accounts, rules intact |
| G12 | Add "Đã đủ mục tiêu, không nhận thêm" beside a disabled quantity | text visible at 320 px |
| G14 | Return the chosen warehouse in the supply-request preview or allow leaders to read the warehouse name | leader sees the warehouse before submit |
| G15, G23 | Docs (`TEST_ACCOUNTS.md`): `ops_mgr` cannot create campaigns; `coord2` is campaign scope; (`ops_mgr` pause is intended?) | docs match behaviour |
| G16 | Unique warehouse name (case-insensitive) | second create returns `409` |
| G18 | Document or fix the deactivate body and stock-in-use rule with a specific error | clear `409 WAREHOUSE_HAS_STOCK` or success |
| G24 | Mark an SOS "cần rà soát lại ưu tiên" after an accepted supplement that changes people/needs; block triage while a supplement is pending | badge shown; triage refused with `PENDING_SUPPLEMENT_REVIEW` |
| G26 | Warn when the intake warehouse is outside the campaign area | warning in the drive form |
| G27 | Audit log: validate `entity_type` (list valid values in the error) and resolve actor/entity to names | wrong type returns `400` with allowed values; rows show display names |
| G32 | Unique team names; refuse a leader whose `must_change_password` is true | `409` / `400` |
| G35 | Update `docs/backend/04-logistics-api.md`: estimate/confirm/need-proposals belong to `COORDINATOR` | docs match `role-catalog` |
| G42 | Normalise item names (case/diacritics) for uniqueness; specific code for duplicate unit | `409 ITEM_NAME_TAKEN` for `[qa] vat pham` |
| G43 | Decide a per-phone/IP ceiling for guest SOS (documented `SOS_RATE_CEILING`) | the 9th or so SOS in a minute returns `429` with a Vietnamese message |
| N12, N21 | Cloudflare CSP/beacon setting; server-side repeat-SOS warning by phone and place | no CSP error in console; second SOS within 3 minutes returns a warning flag |

## 5. Regression checklist (must keep passing after the fixes)

Run once end to end after the changes above; these passed on 2026-12-06 and are the main flows of the project.

1. Guest SOS -> claim -> verify -> triage -> single assignment -> accept -> EN_ROUTE -> ON_SCENE -> COMPLETED -> resolve `RESCUE_COMPLETED` (`202`, `RESOLVED`) -> close; reopen returns `TRIAGED`.
2. Duplicate SOS marked `DUPLICATE`; duplicate of a SOS with an active mission refused.
3. Grouped route for an app team with warehouse stop: supply request, wrong pickup code `SUPPLY_CODE_MISMATCH`, right code `HANDED_OVER`, completing the SOS stop before delivery `ROUTE_DELIVERY_REQUIRED`, deliver, complete, closeout.
4. Grouped route for an external team: no warehouse stop, no `supply_plan`, no supply request, progress recorded on behalf with `recorded_basis` and `reported_by`; busy external teams not listed.
5. Failed mission: `FAILED_MISSION_REVIEW_REQUIRED`, then `review-failure` `NO_FURTHER_ACTION`, `REFERRED`, and `REPLACED` with a completed replacement.
6. Campaign: create (system coordinator), activate re-matches `UNMATCHED` SOS, pause/resume, close refused with open SOS.
7. Sub-coordinator `coord3`: empty before `engage`, sees campaign SOS after, system-only actions refused.
8. Donation: declare (guest and signed-in), receipt, count, independent confirmation (mismatch -> recount, match -> `POSTED`), dispute (max 2), `release-held`, assisted declaration, drive pause/close.
9. Stock: warehouse create, opening stock, adjustment with a different approver; supply gaps refresh/accept/dismiss.
10. Admin: create user, forced password change, grants, disable.
11. AI advisory is advice only: no priority or dispatch without a human command; Vietnamese summary.
12. Every user-facing and API message in Vietnamese; lists use the shared pager.

## 6. What to report back

For each finding ID: the commit, the test that proves it (Jest name or the scripted call and its observed status/code), and the observed result against the **Expected** column. A finding is closed only when the retest result matches the expected code and the regression checklist still passes. Record the date, the stack (local, `reset-demo` seed), the commands run and any step skipped.
