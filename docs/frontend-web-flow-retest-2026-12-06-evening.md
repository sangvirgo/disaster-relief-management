# Web flow retest, 2026-12-06 evening (deployed site, headless Chrome)

> Fix approach, expected results after the fix and a self-retest procedure for every finding below: [frontend-web-flow-fix-and-retest-guide-2026-12-06.md](frontend-web-flow-fix-and-retest-guide-2026-12-06.md).

Target: https://reliva.tansang.dpdns.org. Method: headless `chrome-headless-shell` driven by `playwright-core` scripts (no visible window). Roles used: `coord1`, `vol_leader2`, `ops_mgr`, `admin`, `vol_free1`, guest. SOS were sent through the real `POST /requests` path; UI checks used a 320 px phone viewport and the tracking page. Nothing was fixed; this file only records results. Test data is labelled `[QA-1206b/c/d]` and may be left on the demo database.

**Accounts:** on the deployed site every demo account in `TEST_ACCOUNTS.md` accepted the shared demo password (login confirmed for admin, coord1, coord3, ops_mgr, reviewer1, citizen1, vol_leader2, vol_free1); the password is not written here. The local Docker stack on `127.0.0.1:8080` was seeded with a different `SEED_PASSWORD` (login returns `401 INVALID_CREDENTIALS` for every account); it needs `reset-demo --reset` with that password before it can be used the same way. Usernames are in `TEST_ACCOUNTS.md`.

## A. Earlier notes: status now

| # | Status | Evidence |
|---|---|---|
| N1 life-threat checkbox covered at 320 px | FIXED | `elementFromPoint` at the checkbox returns the checkbox; no horizontal overflow |
| N3 disabled submit without reason (SOS) | FIXED | reason text present while no pin is placed |
| N6 closed SOS step 5 not ticked | FIXED | all five steps ticked for `40XZ83HPPE` |
| N7 two "Cập nhật tình hình" buttons | FIXED | none on a closed SOS; open SOS not rechecked |
| N15 admin search | FIXED | `query` = "điều phối", "dieu phoi", "oord" find the coordinators; "%" and "[TEST]" match literally (parameter is `query`, not `q`) |
| N17 2,001st character | FIXED | 2,100 typed, 2,000 kept |
| N18 `vol_free1` 403 on `/missions/mine` | FIXED | no 4xx responses on the volunteer page; text says the user is not in a team |
| N20 junk public drives | OK on current data | public list shows only "Điểm quyên góp ..." entries (first 20 inspected) |
| N12 Cloudflare beacon CSP / Google origin | NOT FIXED | the CSP error still appears on every page; the guest SOS page also logs two `401` console errors (anonymous `/me`) |
| N4 warehouse stop needs a free-text result | NOT FIXED at API | `COMPLETE_STOP` on the warehouse stop right after a correct hand-over returns `400 ROUTE_NOTE_REQUIRED` |
| N21 repeat SOS from the same phone and place | NOT FIXED server-side | second SOS 1 s later returned `201`, no warning (the web warns only in the same tab) |
| N8 notices | PARTLY | new notice payloads carry `text_code`/code; list title and body were not inspected in the UI |
| F2 anchor completed before warehouse | covered by the local note of 2026-12-06; not rebuilt here |
| F5, F10, F24, N5 UI path | NOT TESTED in this round |

## B. Case results (all through the live API; progress steps by the leader or on behalf)

| Case | Result |
|---|---|
| Duplicate SOS (same person and place, 1 s apart) | PASS: second one marked `DUPLICATE` of the first (`200`), citizen tracking shows `REQUEST_DUPLICATED`, canonical lists the duplicate |
| Duplicate guards | PASS: a duplicate of an SOS that has an active mission is refused (`STATE_TRANSITION_INVALID`); duplicate of a duplicate or of itself is refused (`CANONICAL_INVALID`) |
| Rescue only, goods only, rescue + goods SOS | PASS: all three created with the right needs; campaign auto-attached by position (HCM) |
| External team, grouped (rescue P2, goods-only P4, rescue + goods P2) | PASS: route has **no warehouse stop and no `supply_plan`**; recorded on behalf by phone (reporter and basis required); two stops completed, third failed, mission `PARTIALLY_COMPLETED`; failure review `NO_FURTHER_ACTION`; closeout closed 2 SOS, the failed one stayed `TRIAGED` (owner policy) |
| External team supply request | PASS: refused with the message "Đội ngoài hệ thống tự lo vật tư…" (code `SUPPLY_TARGET_REQUIRED`, see G6) |
| External team busy on another mission | PASS: `Đại đội cơ động` (busy) is not offered; only available teams listed |
| App team, grouped (rescue P3 + rescue/goods P2) | PASS: route SOS → warehouse → SOS; leader accepts and moves stop by stop; supply request from the warehouse stop (`201`, pickup code); wrong code `SUPPLY_CODE_MISMATCH`, right code `HANDED_OVER`; completing the SOS stop before confirming delivery is refused (`ROUTE_DELIVERY_REQUIRED`); after delivery the stop completes; closeout closed both SOS |
| Goods-only SOS to an app team | PARTLY: mission kind `DELIVERY`, accepted; supply suggestion has no lines (G3) |
| Cancel SOS that has an accepted mission | PASS: `202`, SOS and mission both `CANCELLED` |
| Reopen a closed SOS | PASS: back to `TRIAGED` |
| Position rule | PASS: no team has a candidate until a position newer than 30 minutes exists; candidates then appear with distance |

## C. New findings

| # | Severity | Area | Finding |
|---|---|---|---|
| G1 | Medium | Citizen tracking, grouped mission | The reporter of the first SOS sees the movement events of the other stops: `MISSION_ACCEPTED`, `EN_ROUTE`, `ON_SCENE` appear two to three times in one history ("Đội cứu trợ đã đến hiện trường" while the team was at another address), and mission-wide events show as "Có cập nhật mới". Each reporter should see only events of their own stop (and the stop's own arrival/outcome) |
| G2 | Medium | Grouping | An SOS in an area whose campaign is `PAUSED` (Huế) is `UNMATCHED`; "SOS lân cận" is empty for it and for the other unmatched SOS, with no explanation. Grouping works only inside one campaign |
| G3 | Medium | Supply suggestion | Named items are not suggested: a rescue + goods SOS with "gạo, nước uống, thuốc" produced only "Bộ sơ cứu"; a goods-only SOS with "gạo, nước uống" produced no lines even after 20 s, although "Gạo" and "Nước đóng chai" exist in the catalog. Could be extraction latency; the leader sees an empty form with no hint |
| G4 | Low | Verification | Duplicate candidates are noisy: 13 unrelated SOS (other people, other needs) within 1 km; every SOS in that area is refused fast-track with `POSSIBLE_DUPLICATE`, so each one needs the long verification path |
| G5 | Low | API contract | `PUT /teams/{id}/position` requires `location.source` (value `COORDINATOR_REPORTED`) for a coordinator, while the contract says the server sets it |
| G6 | Low | Error code | External-team supply refusal uses `SUPPLY_TARGET_REQUIRED`; a dedicated code (for example `EXTERNAL_TEAM_SELF_SUPPLIED`) would let clients branch cleanly |
| G7 | Low | Dispatch | For a goods-only SOS the suggested team is an external team (self-supplied); the app team that could carry warehouse goods is listed but not suggested. Confirm which should be preferred |
| G8 | Low | Login | Eleven logins in a row hit `429`; one login returned `502` once (transient) |

## C2. Dispatch edge cases (API, coordinator `coord1`, sub-coordinator `coord3`, leader `vol_leader2`)

| Case | Result |
|---|---|
| Second SOS assigned to a team that already has an offered mission | PASS: `409 TEAM_BUSY` |
| Leader declines | PASS: reason required (`400` without), SOS returns to `TRIAGED`, team free again, same SOS can be offered again |
| Coordinator cancels an offered single mission | PASS: reason required, SOS back to `TRIAGED` |
| Overdue offers list | PASS: returns the stale offered missions |
| Sub-coordinator `coord3` | PASS: list empty and SOS detail `403` before engaging a campaign; after `engage` sees the campaign's SOS (23); `attach-campaign` is system-only (see G10); `disengage` works |
| **Coordinator cancels a routed (grouped) mission offered to an app team** | **FAIL (G9)**: `route-actions CANCEL` returns `403 FORBIDDEN` although the route read says `can_cancel: true`; `POST /missions/{id}/cancel` returns `409 ROUTE_STOP_ACTION_REQUIRED` and points to route actions. It succeeds only when `recorded_basis` and `reported_by` are sent, and the web sends those only for external teams (`RoutedMissionPanel.tsx`, `view.on_behalf`). The coordinator therefore cannot cancel an unaccepted grouped mission from the web; its SOS stay `DISPATCHED` and the team stays busy |

New findings from this part:

| # | Severity | Area | Finding |
|---|---|---|---|
| G9 | High | Dispatch | Cancel of a routed mission for an app team is blocked for the coordinator (above). Fix: the permission check at `mission-routing.service.ts` (`!leader && (!MISSION_RECORD_ON_BEHALF || !recorded_basis || !reported_by)`) must not apply to `CANCEL` (which has its own `MISSION_ASSIGN` check) |
| G10 | Low | Permissions | `coord3` calling system-only `attach-campaign` gets `409 REQUEST_ALREADY_CLAIMED` ("đang do Điều phối viên 1 xử lý") instead of `403`; the message hides the real reason |

## C3. Donation (API + UI, drive `[QA-1206] Quyên góp gạo và nước`, target 15 kg gạo, 30 chai nước, warehouse HCM)

| Case | Result |
|---|---|
| Create and open a drive (`ops_mgr`) | PASS: DRAFT then OPEN; visible in the public list and in the donor's list |
| Declaration validation | PASS: 0, negative, no lines, duplicate item, bad phone → `400`; 10,001 → Vietnamese cap message; item not on the drive → `ITEM_NOT_ON_DRIVE`; signed-in and guest (`credentials: omit` plus `X-Donation-Secret`) declarations → `201` |
| Declaration of 2.5 kg of rice | accepted (`201`), fractional quantity with no unit rule; check the unit scale for "kg" |
| Receipt and first count | PASS: `COUNT_SPLIT_MISMATCH` when counted ≠ sum; held or rejected without a note → `400`; valid count → `PENDING_REVIEW` |
| Independence | PASS: the counter cannot confirm (`403`); reviewer confirms with a different figure → status `COUNTING` (recount); counter recounts, other reviewer confirms with a match → `POSTED` |
| Stock accounting | PASS: rice 90 → 109 (+19 counted and accepted), bottled water 1500 → 1509 (+9 accepted, 1 rejected); donor view shows declared 20/10 and counted 19/10 (accepted 19/9) |
| Dispute | PASS: two disputes accepted, the third → `409 DISPUTE_LIMIT_REACHED` |
| Dispute resolution | PARTLY (G11): `reviewer1` and `reviewer2` both get `DISPUTE_CONFLICT_OF_INTEREST` (both took part), the counter gets `403`, admin and `ops_seed` get `403` on the dispute list. **No demo account can resolve the dispute**, so it stays open |
| Full-target item in the UI | PASS: rice shows "Đã đủ", its quantity field is disabled, bottled water shows "Còn cần 21 chai"; 10,001 shows "Mỗi vật phẩm … tối đa 10.000 đơn vị" |
| Phone prefill (F24) | still empty (name only), consistent with the open decision |

| # | Severity | Area | Finding |
|---|---|---|---|
| G11 | Medium | Demo data | The independence rules leave a donation dispute with nobody who can resolve it when only two reviewer accounts exist. A third `REVIEWER` account (for example `reviewer3`) is needed for the demo, or the seed should grant `DONATION_REVIEW` to one more user |
| G12 | Low | Donation form | The disabled quantity field for a full item has no per-field reason besides the "Đã đủ" badge; a short "Đã đủ mục tiêu, không nhận thêm" line would be clearer. An over-need declaration (40 against 21) was not shown a specific warning in the text I read |

## C4. Dispatch round 2: new campaign, grouping, single SOS, goods, warehouse, external and app teams (Huế)

Setup: coordinator `coord1` created campaign `[QA-1206] Ứng phó lũ Huế` (centre 16.4637, 107.5909, 15 km) and activated it. Warehouse `Kho demo Huế`. External team `Đội xuồng cứu hộ Huế`; app team `Đội y tế lưu động` (leader `vol_leader2`).

| Case | Result |
|---|---|
| Campaign creation validation | PASS: end before start, radius 100 m, centre without radius, latitude 95 and empty name all give `400` |
| Who creates campaigns | `ops_mgr` gets `403` on create and on activate; `coord1` (system coordinator) can. `TEST_ACCOUNTS.md` still says `ops_mgr` creates and activates campaigns (G15) |
| Activation re-matches old SOS | PASS: the three Huế SOS that were `UNMATCHED` (campaign paused) became `AUTO_ATTACHED` within seconds; new SOS auto-attach |
| Stale team position | PASS: assignment refused (`TEAM_NOT_ELIGIBLE`, also with an override reason); after a coordinator-reported position the team is the suggested candidate at 308 m |
| Group of 3 for the external team (rescue, goods-only, rescue + goods) | PASS: no warehouse stop, no `supply_plan`; recorded on behalf; all three stops completed; closeout closed all three SOS |
| Group of 2 for the app team (rescue P3 + rescue/goods P2) | PASS: route warehouse (`Kho demo Huế`) → P2 SOS → P3 SOS; leader accepts; supply request from the warehouse stop; non-member `403`; 1,001 units `400` (cap message in Vietnamese); wrong code `SUPPLY_CODE_MISMATCH`; coordinator cannot hand over (`403`); `ops_mgr` hands over; delivery at the SOS stop; both SOS closed |
| Single rescue-only SOS, app team | PASS up to `COMPLETED`; the SOS stays `TRIAGED` until closed (resolve basis values are `RESCUE_COMPLETED`, `SUPPLY_ONLY`, `NO_ACTION_REQUIRED`; the web uses them) |
| Single goods-only SOS, app team | **FAIL (G13)** |

| # | Severity | Area | Finding |
|---|---|---|---|
| G13 | High | Single (non-routed) mission with goods | The leader can move a `DELIVERY` mission to `COMPLETED` after the warehouse handed the goods over but before confirming delivery (routed missions refuse this with `ROUTE_DELIVERY_REQUIRED`). Afterwards the goods stay `HANDED_OVER`, undelivered: `deliver` and `returns` both answer `404 SUPPLY_MISSION_NOT_FOUND` (mission no longer active), resolve answers `409 RESOLUTION_BASIS_INVALID`, and the SOS stays `TRIAGED` with the team holding the stock. Fix: refuse the `COMPLETED` transition (and `FAILED` should offer the return path) while the mission has handed-over, undelivered goods; allow `returns` for finished missions |
| G3 (revised) | Medium | Supply suggestion | The suggestion is **not** empty forever: it appeared after about one to three minutes (async extraction), so a leader who opens the form immediately sees no lines. The result is also incomplete or odd: "nước uống, thuốc hạ sốt, gạo" gave first-aid kit and water but no rice; "gạo, nước uống, mì gói" gave rice (5 kg; `5.000` is the Vietnamese-style decimal, not 5,000) and water but no instant noodles; the water item is `Nước uống đóng chai TP. Hồ Chí Minh` (an HCM-specific catalog entry) for a Huế SOS, so the Huế warehouse showed shortfall 7 |
| G14 | Low | Warehouse choice | An individual supply request without `warehouse_id` is accepted and the server chooses the nearest warehouse (`Kho demo Huế`); the leader cannot list warehouses (`403`), so the web cannot show the chosen warehouse beforehand |
| G15 | Low | Docs | `TEST_ACCOUNTS.md`: `ops_mgr` is described as creating and activating campaigns; in practice only a system coordinator can |

## C5. Sub-coordinator, warehouse creation and stock, remaining donation flows

**Sub-coordinator `coord3` (campaign scope), Huế campaign: PASS end to end.** Before `engage` the SOS list is empty and details return `403`. After `engage` it sees new SOS (auto-attached), claims, verifies, sets priority, sees team candidates (medical app team 63 m, boat team 564 m) and nearby SOS, drafts and offers a grouped route (SOS → warehouse → SOS), and closes the mission out after the leader and `ops_mgr` finish delivery. Refused as expected: `detach-campaign`, creating a team, creating or pausing a campaign, reading an SOS of another campaign, handing goods over. `FAST_TRACK_NOT_ELIGIBLE` for a possible duplicate applies here too (G4). The engaged campaign was my first probe campaign, still named `[QA-1206] probe coord1` (rename or close it before the demo).

**Warehouse and stock (`ops_mgr`, system scope): PASS with two findings.**
- Validation: location without radius, radius 0, empty name and swapped coordinates give `400`; `coord1` and `ops_camp1` (campaign scope) get `403` on create.
- Create warehouse `[QA-1206] Kho kiểm thử Huế` (`201`); opening stock needs a note, rejects zero, negative and duplicate items, and is refused for `reviewer1`; opening 100 kg rice and 200 bottles of water shows on hand 100/200, reserved 0.
- Stock adjustment: a request needs a different approver (`ops_mgr` cannot approve its own, `ops_seed` can); −3 approved moved rice 100 → 97.

| # | Severity | Area | Finding |
|---|---|---|---|
| G16 | Low | Warehouse | A second warehouse with the identical name is accepted (`201`); two `[QA-1206] Kho kiểm thử Huế` now exist, which will look like a duplicate in dispatch and supply pickers |
| G17 | Medium | Stock adjustment | A request for −500 against 100 on hand is accepted as `PENDING`; approving it fails with the generic `STATE_TRANSITION_INVALID` ("Trạng thái hiện tại không cho phép thao tác này"), so the approver is not told the stock is insufficient. Validate at request time and use a specific message |
| G18 | Low | Warehouse | Deactivating a warehouse that holds stock returned a generic `400` in my call (body was empty); the supported body and the stock-in-use rule were not confirmed |

**Donation drive life cycle (`ops_mgr`): PASS.** Pause needs a reason and a version; a paused drive disappears from the public list (`404` on the detail) and refuses declarations (`DRIVE_NOT_OPEN`); resume reopens it; close needs a reason, refuses new declarations and hides the drive, while its existing deliveries (declared or posted) stay in the work queue for counting.

**Held goods:** a count with 3 bottles held, 1 rejected and 8 accepted posted only the accepted 8 after independent confirmation (status `POSTED`). `release-held` from the reviewer returned `409 RECEIPT_NOT_APPROVED` after I added a new count revision; the exact sequence (intake conserved revision → independent review → release) was **not** completed, so this stays untested. **Assisted declaration** for a walk-in returned `400` with my body; the contract line needs reading before a retest.

## C6. Supply quantity cap and team distance (follow-up of the owner's questions)

**Quantity requested by a leader (F4/F5 of the previous night).** Server side is fixed for the flat cap: more than 1,000 per item is refused on both the routed batch path and the single-mission path (`400`, Vietnamese message), and `1e6` and over-scale decimals are refused too. A cancelled request returns the reserved stock (rice 495 kg, water 487 bottles, reserved 0 again) and after `POST /supply-gaps/refresh` the gap list holds only two small rows (2 and 7); the old 998,506-bottle row is gone with the demo reset. **Still open (G19, Medium):** the cap does not depend on the SOS. A 2-person SOS could request 1,000 kg of rice and 1,000 bottles of water (`201`); the request reserved the whole stock of `Kho demo Huế` (495 kg, 487 bottles) and recorded a shortfall of 505 and 513 until it was cancelled, so other teams could not take that stock meanwhile.

**Proposed rule (decision pending, nothing implemented).** Per item and per SOS, the allowed quantity is `min(1000, max(floor, 3 x suggested quantity))`, where the suggestion comes from the existing norm table (`need_norm`):

| Item kind | Norm in the seed | Floor |
|---|---|---|
| Drinking water | 3 l per adult, 1 per child, 2 per elderly | 10 units |
| Food | 2 kg per adult, 1 per child, 1 per elderly | 5 kg |
| Blankets | 1 per 2 people | 10 units |
| Medicine / first aid | 1 per SOS | 10 units |

Example: an SOS of 4 people (2 adults, 1 child, 1 elderly) suggests 9 l of water and 6 kg of rice, so the limits are 27 l and 18 kg. An SOS with no people count uses a default of 4 people. Above the limit the request should not reserve stock; either refuse with a message that names the limit, or move to `PENDING_APPROVAL` for a coordinator or operations manager (leader gives a reason). The factor 3, the floors and the default of 4 people are my proposals, not source requirements; the owner still has to choose between refusing and approval.

**Team far from the SOS (HCM team, SOS in Huế).** Checked with a free app team positioned in Ho Chi Minh City (fresh GPS) and a Huế SOS:
- Team candidates: the HCM team is not listed within 30 km or 300 km; it appears only with `radius_m=1000000` (637 km, not suggested). PASS.
- Mission draft (grouped route) with that team: `409 TEAM_NOT_ELIGIBLE`. PASS.
- External (coordinator-reported) team positioned about 640 km away: refused with `TEAM_NOT_ELIGIBLE` on both the draft and the single assignment (10 km rule). PASS.
- **Single assignment `POST /requests/{id}/missions` of the same HCM app team to the Huế SOS returns `201 OFFERED` with only an override reason (G20, High).** The distance limit is applied to candidates and drafts but not to this path, so a coordinator (or a direct API call) can still send a team 637 km away. Fix: apply the same distance and position-age rule to single assignment for app teams, and make the override unable to bypass eligibility.
- G21 (Low): a leader can move the team position from Ho Chi Minh City to Huế 16 s apart (about 640 km) and the server accepts it; add a plausibility check (maximum speed) or at least flag the jump for the coordinator.

## C7. Last round: claims, supplements, partial stock, goods on cancel, donation extras, admin, UI sweep

| Case | Result |
|---|---|
| Two coordinators on one SOS | PASS: a second **system** coordinator (`coord_seed`) can take over a held SOS (`CLAIM_TAKEN_OVER`, `200`); the first holder then gets `STATE_TRANSITION_INVALID`/`REQUEST_ALREADY_CLAIMED` on later commands. `coord2` is a **campaign-scope** coordinator on the deployed site (empty list until `engage`), although `TEST_ACCOUNTS.md` says system scope (G23) |
| Idempotency | PASS: same key replays with `Idempotent-Replay: true`; same key with another body gives `IDEMPOTENCY_KEY_REUSED` |
| Reporter supplement after verification | PASS: stored as pending (`REPORTER_SUPPLEMENT`), approved facts unchanged until review; review needs `expected_version` and a reason for REJECT; ACCEPT applied 9 people and "needs goods". Low (G24): the SOS keeps priority P2 after a threefold increase of people and a new goods need, with no prompt to re-triage; the SOS could be triaged while the supplement was still pending |
| Partial stock | PASS with caveat: a request of 600 kg with 495 kg in the warehouse reserved 495 and recorded a shortfall of 105; hand-over issued 495 and the warehouse went to 0; the follow-up request for the remainder auto-picked another warehouse (97 kg reserved, shortfall 8). The rice gap appears in the gap list only after a refresh, and the red gap could be accepted into a draft drive (`ACCEPTED`) |
| **Cancel an individual mission while the team holds issued goods** | **FAIL (G22, High)**: the coordinator's cancel returned `200 CANCELLED` while 495 kg of rice was `HANDED_OVER` and undelivered. Afterwards `returns` answers `404 SUPPLY_MISSION_NOT_FOUND`, so the stock cannot be returned. The routed path refuses the same cancel (`UNSETTLED_ISSUED_GOODS`). Same root cause as G13 |
| Donation: `release-held` | PASS: after the held-to-accepted count revision, independent `APPROVE` by `reviewer2`, `release-held` by `reviewer1` added 3 bottles to the warehouse (1517 → 1520) |
| Donation: assisted declaration | PASS: `ops_mgr` (intake) creates it (`201`), `reviewer1` gets `403`; refused with "đã đạt mục tiêu" for a full item; accepted on a closed drive |
| Donation dispute | revises G11: `citizen3` also holds `REVIEWER` on the deployed site, resolved the dispute (`ALLOW_RECOUNT`), and the same person recounted (`RESOLVED`). `reviewer1` was refused (`STATE_TRANSITION_INVALID`), `ops_mgr` (`403`). `citizen3` is documented as a plain citizen (G11, G25: doc mismatch; and one account is donor-capable and reviewer) |
| Drive creation validation | PASS: past end date, end before start, target 0, no items, duplicate items, over 100,000 per item, no right (`403`); random, PAUSED and CLOSED campaign refused (`CAMPAIGN_NOT_ACTIVE`). Low (G26): a drive can be tied to an active campaign hundreds of km from its intake warehouse |
| Reports | PASS: stock summary, drive suggestions, fulfillment (window over 366 days refused) |
| Admin: users | PASS: weak temporary password `400`, duplicate username `USERNAME_TAKEN`, forced change returns `PASSWORD_CHANGE_REQUIRED` (`403`) from Response and Logistics (N14 fixed), weak new password `PASSWORD_WEAK`, disabled and unknown users get the same login message |
| Admin: grants | PASS: duplicate `GRANT_EXISTS`, admin with campaign scope `SCOPE_INVALID`, self-grant `403`, revoke works, disable works. Notes: a campaign-scope `COORDINATOR` grant without a campaign is accepted (it is the sub-coordinator design); changing a password to a common value such as the shared demo password is refused, so that demo password can only come from the seed |
| Admin: audit | Low (G27): `GET /audit-logs` needs `entity_type=app_user` or `role_grant` (a wrong value returns an empty list, not an error, except uppercase which gives `400`); rows carry raw UUIDs for actor and entity (F31) |
| Web sweep, 8 roles (`coord1`, `coord3`, `ops_mgr`, `reviewer1`, `vol_leader2`, `vol_free1`, `citizen1`, `admin`), top navigation pages | PASS: no 4xx/5xx, no console error, no `undefined`/`NaN`/English words, no horizontal overflow; lists show a pager. Only the top-level pages were opened; dialogs and the dispatch planner were not clicked |
| Login after expired session | Not reproduced: two logins out of about twenty returned `403` while stale cookies were present; a repeat with the same state succeeded (G28, Low, intermittent; check CSRF cookie age) |

## C8. Fix list for the developer (all findings from today, nothing was fixed)

Order: correctness of goods and stock first, then who may be assigned where, then wording and data.

| Prio | # | What | Where to look |
|---|---|---|---|
| 1 | G13, G22 | Single (non-routed) mission can be completed or cancelled while the team holds issued, undelivered goods; goods then cannot be delivered or returned (`404 SUPPLY_MISSION_NOT_FOUND`), SOS stays open | `missions-commands.service.ts` (`COMPLETED` and cancel transitions); copy the routed guards `ROUTE_DELIVERY_REQUIRED` and `UNSETTLED_ISSUED_GOODS`; let `POST /supply-requests/{id}/returns` accept finished missions; Logistics supply mission lookup |
| 1 | G9 | Coordinator cannot cancel a routed mission of an app team (`403`) | `mission-routing.service.ts` around the check `!leader && (!MISSION_RECORD_ON_BEHALF || !recorded_basis || !reported_by)`; `CANCEL` must use its own `MISSION_ASSIGN` check; also `POST /missions/{id}/cancel` answers `ROUTE_STOP_ACTION_REQUIRED` for routed missions, so the web has no working route |
| 1 | G20 | Single assignment of an app team 637 km away is accepted with an override reason | `POST /requests/{id}/missions` (`MISSION_ASSIGN`): apply the same eligibility as drafts (`TEAM_NOT_ELIGIBLE`: distance, fresh position, skills) and do not let `override_reason` bypass it |
| 1 | G19 | Supply quantity cap is flat 1,000; a 2-person SOS can reserve a whole warehouse stock | supply request creation (`assertQuantityCap`), see the proposal in C6 (limit = min(1000, max(floor, 3 x norm suggestion)), refuse or approve above it) |
| 2 | G21 | Team position can jump 640 km in 16 s | `PUT /teams/{id}/position`: plausibility check or a flag for the coordinator |
| 2 | G17 | Stock adjustment request larger than on-hand is accepted; approval fails with a generic message | adjustment request validation and error code |
| 2 | G1 | Citizen of one stop sees movement events of other stops of the same route (duplicates "đã đến hiện trường") and "Có cập nhật mới" | tracking timeline mapper in Response (public mission milestones per stop) |
| 2 | G3 | Supply suggestion arrives 1–3 minutes late and misses named items ("gạo", "mì gói"); water suggested as an HCM-specific catalog item for a Huế SOS | need extraction sweep and alias matching in Logistics (`need-extraction`); show "đang tổng hợp" instead of an empty form |
| 2 | G2 | SOS in an area with no active campaign cannot be grouped; no explanation | nearby-suggestions and the planner UI hint |
| 2 | N4 | Warehouse stop needs a free-text note after a correct hand-over (`ROUTE_NOTE_REQUIRED`) | route-actions `COMPLETE_STOP` for `WAREHOUSE` stops |
| 3 | G4 | Fast track blocked by `POSSIBLE_DUPLICATE` for every SOS in a dense area; duplicate candidates are noisy (13 unrelated SOS) | duplicate candidate rules (same need and similar text) |
| 3 | G5, G6, G10, G14 | `PUT /teams/{id}/position` still requires `location.source` for a coordinator; external supply refusal code `SUPPLY_TARGET_REQUIRED`; `coord3` gets `REQUEST_ALREADY_CLAIMED` for a system-only action; leader cannot list warehouses | contract, error catalog, permission order |
| 3 | G7, G12, G24, G26 | goods-only SOS suggests the external team; full-item field has no reason text; priority not revisited after a big supplement; drive far from its warehouse | UI wording and workflow decisions |
| 3 | G8, G28, N12, N21 | login `429` after many logins and one transient `502`/`403`; Cloudflare beacon CSP; no server-side repeat-SOS warning | nginx CSP, auth CSRF cookie age, duplicate check |
| 3 | G15, G16, G18, G23, G25, G27 | Docs and data: `TEST_ACCOUNTS.md` says `ops_mgr` creates campaigns (only a system coordinator can), `coord2` is campaign scope, `citizen3` is also `REVIEWER`; duplicate warehouse names accepted; warehouse deactivate contract; audit entity names and raw UUIDs | docs, seed, validation |
| 1 | G36, G37 | No upper limit on confirmed need quantity or on need norms (999,999 kg and 999,999,999 accepted) | `needs` confirm/increase and `need-norms` PATCH validation; reuse the G19 cap rule |
| 2 | G34 | `GET /requests/{id}/evidence` returns `411` | evidence controller route order / `Content-Length` guard |
| 2 | G31 | Authority referral cannot be resolved before triage | allow `resolve NO_ACTION_REQUIRED` from `VERIFIED` or let the referral triage first |
| 2 | G38, G39 | City-named catalog items; drive suggestions disagree with supply gaps | seed/catalog data; `drive-suggestions` shortfall logic and warehouse filter |
| 2 | G40 | Remove SOS recovery-code flow (redundant with `/requests/claim`), as done for donations | see C11 |
| 2 | G41 | `POST /items` with an unknown unit returns `500` | items service: validate `unit_code`/`item_type_code` before insert |
| 3 | G42, G43 | case/diacritic duplicate item names; no per-phone SOS ceiling observed | catalog name normalisation, intake limits |
| 3 | G29, G30, G32, G33, G35 | proxy field validation; `reason_kind OTHER` bypass; duplicate team names; AI review without claim; docs still give estimate routes to `OPERATIONS_MANAGER` | DTOs, reject rules, docs |

Test leftovers on the deployed database (reset before a demo): Huế campaign `[QA-1206] probe coord1`, warehouse `[QA-1206] Kho kiểm thử Huế` (two copies, 97 kg rice, 200 bottles), drive `[QA-1206] Quyên góp gạo và nước` (closed) and one draft drive from a gap, users `qa_tmp_*` (disabled), many SOS labelled `[QA-1206x]`, and several missions with stuck goods (G13/G22).

## C9. Round 3: proxy SOS, reject, referral, failed missions, teams, campaign, AI, uploads, goods suggestions for `ops_mgr`

| Case | Result |
|---|---|
| Proxy SOS (`POST /requests/proxy`) | Mostly PASS: lane `PROXY_QUOTA_REVIEW`, guest `401`, missing `relationship` `400`. Fast-track refused (`FAST_TRACK_NOT_ELIGIBLE`: PROXY_REPORT, REVIEW_LANE, ...). Verify needs a second coordinator: `SECOND_COORDINATOR_REQUIRED` for the same account, `concur` by `coord_seed` then `verify TWO_COORDINATOR_JUDGMENT` with `concurrence_event_id` gives `VERIFIED`. **G29 (Low):** `last_known_situation_at` in the future and `relationship: "XYZ"` are accepted (`201`) |
| Contact attempts and reject | PASS: attempts only while `VERIFYING` (`STATE_TRANSITION_INVALID` while `SUBMITTED`); bad target/outcome `400`; 3 `NO_ANSWER` within minutes still `REJECT_THRESHOLD_NOT_MET`; `CLEARLY_INVALID` rejects from `SUBMITTED`; citizen tracking shows the reason; a rejected SOS cannot be reopened (`409`). **G30 (Low):** `reason_kind: "OTHER"` rejects an unreachable SOS right after the same 3 calls, so the 3-calls-in-30-minutes rule is bypassed by choosing another kind |
| Authority referral | PASS with an ordering trap (**G31, Medium for UX**): `authority-referrals` works from `VERIFYING`/`VERIFIED`, but `resolve` only accepts `TRIAGED`/`DISPATCHED`/`IN_PROGRESS` (`resolvableStatuses`, `request-resolution.service.ts:42`). Referral right after verification therefore cannot be resolved or closed (`STATE_TRANSITION_INVALID`) until the SOS is triaged. After triage: referral `201`, `resolve NO_ACTION_REQUIRED` `202`, `RESOLVED`, `close` `CLOSED` |
| Failed single mission and `review-failure` | PASS: resolve blocked by `FAILED_MISSION_REVIEW_REQUIRED`; `REPLACED` needs `replacement_mission_id`, and the replacement must be `COMPLETED` (by design; before that `STATE_TRANSITION_INVALID`); `REFERRED` needs a reason; after `REPLACED` + completed replacement: `resolve RESCUE_COMPLETED`, `close`, `reopen` all work; a second review of the same failure gives `VERSION_CONFLICT`. Note: the failed team is freed at once, and a replacement can be offered before the review |
| Team management | Mostly PASS: only `admin` creates teams (`coord1` `403`); leader must be an eligible volunteer (`LEADER_REQUIRED`); `USER_IN_OTHER_TEAM`; leader and admin add members, a member gets `403`; the leader cannot be removed; leader change works and the old leader stays a member. **G32 (Low):** duplicate team names accepted; a new leader who still has `must_change_password` is accepted; availability values are not documented in the error (`PATCH availability` `400` for `OFFLINE`/`UNAVAILABLE`) |
| Campaign pause, resume, close | PASS: close with open SOS `CAMPAIGN_HAS_OPEN_REQUESTS`; pause needs a reason; stale `VERSION_CONFLICT`; sub-coordinator `403`; SOS sent while paused has no campaign, and resume re-attaches it. Note: `ops_mgr` pauses a campaign (`200`) although it cannot create one (G15), so confirm that is intended |
| AI advisory | PASS: queued on submit, completed in under a minute with a Vietnamese summary, suggested P1 for chest pain/breathing, reason codes `URGENT_MEDICAL_REVIEW_REQUIRED`; the SOS stays unprioritized until a human acts; `ops_mgr` cannot queue (`403`); re-queue refused (`409`); fast-track on medical wording asks for a reason. **G33 (Low):** `POST /ai-advisories/{id}/review` with `ACCEPTED` returned `200` without a claim and while the SOS was still `SUBMITTED`; a second review is refused. Not tested: Gemini failure and the Ollama fallback (no way to force it) |
| Evidence upload (guest) | PASS: PNG `201`; EXE named `.png` and `.txt` `415`; 12 MB image `413`; 5 files accepted. One valid upload returned `502` once (transient, not reproduced). **G34 (Medium):** `GET /requests/{id}/evidence` (documented staff list) answers `411 LENGTH_REQUIRED`, as if the upload route handled it; the detail page still lists the files |
| Goods suggestions for `ops_mgr` (below) | see C10 |

## C10. Goods suggestions for the operations manager

**Where they live now.** Estimating and confirming SOS goods (`POST /needs/estimate`, `/needs/{id}/confirm`, `GET /need-proposals`) belong to `COORDINATOR`; `ops_mgr`, `ops_seed`, `ops_camp1` and `admin` get `403` on all of them (`role-catalog.spec.ts` asserts `OPERATIONS_MANAGER` does not hold `NEED_ESTIMATE_CONFIRM`; owner decision 2026-11-26). **G35 (docs):** `docs/backend/04-logistics-api.md` still says `OPERATIONS_MANAGER` for those routes. The earlier `403` on `needs/estimate` is therefore expected, not a bug. What `ops_mgr` sees is: supply gaps, drive suggestions, stock summary, norms.

| Check | Result |
|---|---|
| Estimate rule (coordinator, 5 people: 2 children, 1 elderly) | PASS: water 10 l (2x3 + 2x1 + 1x2), as the norm table says; `REQUEST_NOT_VERIFIED` before verification, `NEED_EXISTS` on repeat, `ops_mgr` `403` |
| Confirm / reject | PASS: quantity change without reason `400`, 0 `400`, swap and reject work. **G36 (High, same family as G19):** `confirm` accepted **999,999 kg of rice** for one SOS; it immediately became a RED supply gap (demand 1,000,104) in the ops manager's list. No upper limit on confirm, on norms, or on the gap. I cancelled the line afterwards |
| **Norm management (`PATCH /need-norms/{id}`)** | **G37 (High):** water adult quantity `999999999` was accepted (`200`); every later estimate would then propose that amount. Restored to 3 / 1 / 2. Bounds are needed on `qty_*`, `fixed_quantity`, `people_per_unit`. Other checks PASS: no change `400`, wrong shape `NEED_NORM_SHAPE_INVALID`, negative `400`, wrong item type `NEED_DEFAULT_ITEM_INVALID`, stale `VERSION_CONFLICT`, coordinator `403` |
| Catalog and defaults | **G38 (Medium):** four items carry the city in their name (`... TP. Hồ Chí Minh`: blanket, first-aid kit, bottled water, rice bag) and appear in a Huế warehouse gap ("Nước uống đóng chai TP. Hồ Chí Minh"); generic duplicates exist (`Nước đóng chai`, `Chăn`, `Bộ sơ cứu`). Rename or merge them; the norm defaults (`Gạo`, `Chăn`, `Bộ sơ cứu`, `Nước sạch đóng can`) are generic and fine |
| Supply gaps | PASS arithmetic: `gap = demand - supply` matches stock summary for all rows (supply 0 = stock available 0). Refresh works; accepted gap becomes a DRAFT drive; the web table (Mức, Nhu cầu, Nguồn hàng, Đã có đợt quyên góp, Còn thiếu) shows only OPEN rows by default. A gap whose need was cancelled turns `EXPIRED` after refresh |
| **Drive suggestions vs gaps** | **G39 (Medium):** three RED gaps at the Huế warehouse (rice 105, first-aid 2, water 7, no open drive there) but `/reports/drive-suggestions` returns one `STOCK_LOW` line (medical gauze) and no `STOCK_SHORTFALL`/`STOCK_OUT` for them; `?warehouse_id=` gives the same list as no filter. The ops manager gets two different answers to "what should we collect?"; align the two sources or explain the difference in the UI |
| Gap rows have no direct "tạo đợt quyên góp" button | The row offers only "Chi tiết"; accepting happens inside the detail (not clicked in this sweep) |

## C11. SOS account linking: claim by tracking code vs staff recovery code (proposal: remove recovery)

What "khôi phục theo mã" does: a coordinator (`REQUEST_VERIFY`) records a `REACHED` contact with the reporter, then a **different** coordinator issues a one-time `recovery_code` (30 minutes, `POST /requests/{id}/recovery`); the citizen signs in and sends it with `POST /requests/recover` to link the guest SOS to the account. UI: `RecoveryIssue.tsx` (staff) and the recovery box in `main.tsx` (citizen). It is the same pattern as the guest donation recovery removed in commit `bc2565f`.

| Check | Result |
|---|---|
| `POST /requests/claim` with the tracking code (signed in) | PASS: guest `401`, wrong code `404`, right code `200` and the SOS appears in `/requests/mine`; a second claim `ALREADY_CLAIMED` `409` |
| Staff recovery: issue + recover | PASS functionally: issuer must be another coordinator than the one who recorded the contact (`NO_CONTACT_ATTEMPT`); wrong code `404`; right code `200` links the SOS; the same code again `404` |
| **G40 (Medium, design): recovery is redundant** | `POST /requests/recover` still requires the `tracking_code` in the body. A citizen who has the tracking code can already link the SOS with `/requests/claim`; a citizen who lost it cannot use the recovery code either. The flow costs two coordinators and a reporter call, and adds `capability_recovery` storage, `recovery` routes, one panel in the coordinator detail and one box in the citizen page, and the contact-attempt feature that exists mostly to feed it (`contact-attempts` is "kept only for tracking-code recovery"). |

**Proposal for the developer (owner to confirm, as for donations):** drop `POST /requests/{id}/recovery` and `POST /requests/recover`, `RecoveryIssue.tsx`, the citizen recovery box, the `capability_recovery` use for SOS, the matching OpenAPI/docs lines and tests; keep `/requests/claim`. Keep `contact-attempts` only if the reject rule (3 calls in 30 minutes) still needs them, which it does. A lost tracking code then has no self-service recovery; decide whether that is acceptable (the removed public phone lookup of 2026-11-26 was dropped for privacy).

## C12. Guest donation, catalog, supply gap dismissal, notices, throttles

| Case | Result |
|---|---|
| Guest donation on an OPEN drive | PASS: declare `201`, lookup, view, revision with the right secret, wrong secret `DONATION_SECRET_INVALID`, negative `400`, item outside the drive `ITEM_NOT_ON_DRIVE`; guest evidence with right secret `201`, wrong secret `400`; claim without session `401`, claim by a citizen `200`, then the guest lookup no longer finds it; another citizen gets `DONATION_SECRET_INVALID` (`400`, a `403` would fit better; Low). Note: after the claim the owner's revision with the previous version gave `VERSION_CONFLICT` (expected, version moved) |
| Catalog (`POST /items`, `PATCH`, `DELETE`) | PASS: missing name, over 20 aliases, no right (`403`), duplicate name `ITEM_NAME_TAKEN`, stale version, used item `ITEM_IN_USE`, unused item deleted. **G41 (Medium):** unknown `unit_code` returns `500 INTERNAL_ERROR`; it should be `400`/`404`. **G42 (Low):** `[qa] vat pham thu` is accepted next to `[QA] Vật phẩm thử` (case/diacritic duplicates); duplicate unit code returns the generic `STATE_TRANSITION_INVALID` instead of a unit-specific code |
| Supply gap dismiss | PASS: reason required, days outside 1..90 `400`, dismiss 1 day gives `DISMISSED` with `dismissed_until`, accept of a dismissed gap `SUPPLY_GAP_NOT_OPEN`, a refresh keeps it dismissed |
| Notices (`/notices`, `/notices/{id}/read`) | PASS: list, mark read (idempotent), another user `404`, unknown id `404`, guest `401`. Low (G43-a): no unread count in the list response, so the web bell must count itself |
| Throttles | Tracking code spam: `404` x30 then `429` with `Retry-After: 56` (PASS). **G43-b (Low):** eight guest SOS from one phone and IP within seconds were all accepted; confirm the intended ceiling (`SOS_RATE_CEILING`) and whether the duplicate lane should catch them |

## D. Not tested

Google sign-in, the mobile app, relief points and vehicles (no API path found in the Logistics controllers: `stock`, `supply-gaps`, `supply-requests`, `need-proposals`), claim expiry after 15 minutes and a position going stale in the middle of a route (both need waiting), email and push delivery, report exports, and clicks inside dialogs and the dispatch planner (the flows ran through the API; the web sweep opened only top-level pages). Still worth running: grouped route with a stale-position external team, two coordinators claiming the same SOS.

## E. State left on the demo database

SOS `40XZ83HPPE` reopened (`TRIAGED`), `QT1KM7XYJB` closed, `QH61ND5XBV` duplicate, `C08DM94A1Y` open after failed stop, `K3N0VH13SS` assigned to the external boat team (en route), `2HPF0V59W7` and `VEFFCSX83X` closed with delivered goods, `AEG01Z70HJ` cancelled; three Huế SOS (`7GM3ABKQ3S`, `46AEP9SNZK`, `CVS21Q2BF0`) triaged, `G4S2W5ZY04` duplicate. Reset before presenting.
