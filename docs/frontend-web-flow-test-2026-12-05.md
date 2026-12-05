# Web flow test, 2026-12-05 (deployed site)

## Setup

- Target: https://reliva.tansang.dpdns.org, running `origin/main` `7ed8f14`. The local checkout was at `63c8db9` (one commit behind), so pull before fixing.
- Method: headless Chrome driven by `playwright-core` with seeded accounts. Guard cases that have no practical UI path were called directly on the API; they are marked "(API)".
- Severity: **Critical** = a flow cannot be finished or data is badly corrupted; **High** = wrong or unsafe result is accepted; **Medium** = misleading or confusing; **Low** = cosmetic; **Question** = may be intended, needs a decision.

## Summary

| # | Severity | Area | Finding |
|---|---|---|---|
| F1 | Critical | Failure review | No Web or Mobile screen can review a failed mission, so the SOS cannot be closed |
| F2 | Critical | Grouped supply | Team leader gets 403 when requesting supplies for a grouped mission |
| F3 | Critical | Grouped supply | After "cannot deliver", the team is stuck at the warehouse stop |
| F4 | Critical | Supply | No upper bound: 999,999 bottles accepted and the whole stock reserved |
| F5 | High | Supply gaps | Cancelled request leaves a RED shortage of 998,506 bottles |
| F6 | High | Dispatch | A Hue external team can be assigned to a Ho Chi Minh City SOS without any warning |
| F7 | High | Donation | The reviewer who counted a receipt can resolve the complaint about it |
| F8 | High | Donation | A drive whose deadline is in the past can be created and opened (API) |
| F9 | Medium | Donation | No upper bound on declared or target quantity |
| F10 | Medium | Donation | Drive keeps accepting goods after reaching its target |
| F11 | Medium | Donation | Reviewer's intake page calls a warehouse list it is not allowed to read (403) |
| F12 | Medium | Failure | Coordinator gets no notice and no hint in the SOS overview when a mission fails |
| F13 | Medium | Mission | One mission shows different codes to coordinator and team |
| F14 | Medium | Citizen | History lists "priority set" before "verifying" and "verified" |
| F15 | Medium | Citizen | Progress bar is wrong at PRIORITIZED and steps backwards after completion |
| F16 | Medium | Citizen | "Team is handling your request" is shown while the mission is only offered |
| F17 | Medium | Dispatch | "No eligible team" does not say which team or why |
| F18 | Medium | Grouped supply | "Goods received, continue" is offered before any request exists |
| F19 | Low | Dashboard | 34/35 teams "ready" while 35 teams have no recent position |
| F20 | Low | Queue | Default SOS queue mixes closed and cancelled records into the work list |
| F21 | Low | Dispatch | External assignment needs two dialogs; history repeats the reason as "changed suggested team" |
| F22 | Low | Map | `Cannot read properties of null (reading 'getZoom')` on the routed mission page |
| F23 | Low | Accessibility | Route dialog is announced as "Chi tiết biên nhận" |
| F24 | Low | Donation | Signed-in donor's name and phone are not prefilled |
| F25 | High | Donation | Goods that expired in 2020 are approved and posted to available stock |
| F26 | Medium | Donation | Held and rejected quantities need no reason |
| F27 | Medium | Campaign | A campaign whose end date is 2020 can be created and activated (API) |
| F28 | Medium | Account | A temporary password still gives API access before it is changed (API) |
| F29 | Medium | Notifications | Citizens receive notices but the web app has no place to read them |
| F30 | Medium | Grouped supply | "Confirm delivery at SOS" is disabled with no explanation until the result note is filled |
| F31 | Low | Admin | Audit log identifies the affected user by raw UUID |
| Q4 | Question | Campaign | Two campaigns may have the same name, and one can be activated without an area (API) |
| Q1 | Question | Dispatch | An SOS already in a grouped mission accepted a second (delivery) mission for a distant external team |
| Q2 | Question | SOS | A cancelled SOS cannot be reopened |
| Q3 | Question | Donation | A -999,999 stock adjustment on 800 units can be submitted (approval is refused) |

## Details and reproduction

### F1. Failed mission cannot be reviewed from any client
1. Assign an app team; the leader accepts, starts travelling, then presses "Báo cáo gặp trở ngại / Thất bại" with a reason.
2. As coordinator, open the SOS and press "Kết thúc xử lý SOS" with "Không còn cần hành động".
- Result: 409 `RESOLUTION_BLOCKED`, reason `FAILED_MISSION_REVIEW_REQUIRED`: "Có nhiệm vụ thất bại chưa được điều phối viên rà soát." There is no review control anywhere.
- Evidence: `POST /missions/{id}/review-failure` appears only in `frontend/web/src/api/generated/response.ts`; `hasCurrentFailureReview` in `features/coordinator/missionFailureReview.ts` has no screen using it; no match in `mobile/src`.
- The API itself works: `NO_FURTHER_ACTION` returned 200, after which resolve closed the SOS.
- Suggested fix: add a review action (REPLACED / NO_FURTHER_ACTION / REFERRED + reason) on each unreviewed FAILED mission in the SOS dispatch tab.

### F2. Grouped mission: leader cannot request supplies
1. Offer a grouped mission whose route visits the anchor SOS before the warehouse; the leader accepts.
2. Complete the SOS stops before the warehouse, arrive at the warehouse, press "Yêu cầu hàng cho cả nhiệm vụ" and send.
- Result: 403 `FORBIDDEN`. The identical body sent by a coordinator returned 201.
- Cause (from code at `7ed8f14`, `supply-requests.service.ts`): the batch path still calls `admission.admit(mission.request_id, ...)` for the anchor SOS. Its stop is already COMPLETED, so `RequestAdmissionService.isActiveMissionMember` no longer matches the leader.
- Suggested fix: admit only the remaining supply targets, or authorise membership against the parent mission.

### F3. Team stuck after the warehouse refuses
1. With a request open for a grouped mission, the operations manager presses "Không giao được".
- Result: the leader sees "Chưa yêu cầu lấy hàng", "Đã nhận hàng tại kho, chuyển điểm" is disabled with no explanation, the refusal is not shown, and re-requesting hits F2. There is no way to skip the warehouse stop.
- The refusal dialog does require a reason (`SupplyQueuePage.tsx`); an earlier note saying otherwise was wrong.

### F4. Unbounded supply request
1. SOS with 2 people, app team accepted; request "Nước đóng chai" quantity 999999.
- Result: accepted without warning; all 143 bottles of the warehouse reserved, "Thiếu 999.856 chai". 0 and negative values are correctly rejected.

### F5. Demand survives cancellation
1. Cancel the request from F4.
- Result: stock is released, but "Thiếu hàng và danh mục" shows a RED open gap (demand 999,994, gap 998,506) that also feeds donation-drive suggestions.

### F6. Distant external team
1. HCMC SOS, dispatch tab, external list, "Đội xuồng cứu hộ Huế" -> the direct button "Giao nhiệm vụ" ("giao ngay, không tính tuyến").
- Result: assigned and completed normally. The list has no distance column and every position was hours old.

### F7. Complaint resolved by the counter
1. `reviewer1` counts a receipt (both counting rounds), `reviewer2` confirms, the donor files a complaint.
2. `reviewer1` opens the complaint and presses "Xác nhận giải quyết".
- Result: resolved. Self-confirmation of a count is blocked, but complaint resolution has no such separation. Confirm the intended rule.

### F8. Past deadline (API)
- `POST /donation-drives` with `closes_at=2020-01-01` returned 201, and `/open` returned 200 (status OPEN). A deadline earlier than the opening date is correctly rejected.

### F9, F10, F24. Declaration limits
- Create-drive target 999999999 is accepted by the form; a public declaration of 99999999999 returned 201 (API).
- Target 10: declaring 15 gave no warning; after posting 11 the drive shows 11/10, 100%, still "Đang mở" with "Ủng hộ vật phẩm".
- A signed-in citizen gets empty name and phone fields.

### F11. Reviewer 403
- `reviewer1` opening intake triggers `GET /api/v1/logistics/warehouses?limit=100` -> 403 on every load, so the warehouse filter has no data.

### F12. Silent failure
- After the failure in F1, `coord1` received no new notice, and the overview tab offered "Giao đội và theo dõi" with no mention of the failure. It is visible only in the mission history table on the dispatch tab.

### F13. Mission codes
- The same mission showed `NV-7299e725` to the coordinator and `NV-46D27E` to the team: `Coordinator.tsx` uses the first 8 characters of the ID, `MissionPlanner.tsx` the last 8, `Volunteer.tsx` the last 6.

### F14, F15, F16. Citizen tracking
- Same-timestamp events are listed in the wrong order.
- At "Đã xác định ưu tiên" step 3 "Đã xác minh" is not ticked; after the team reports completion the bar falls back from step 4 to step 3.
- While the mission is `OFFERED`, the page already says the team is working on it.

### F18, F22, F23. Routed mission page
- At the warehouse stop, pressing continue without a request returns 409 `ROUTE_PICKUP_REQUIRED`.
- Console error from the map on the same page.
- `DetailSurface` has the default label "Chi tiết biên nhận".

### F25, F26. Receipt condition
- Count 10 = 7 accepted + 2 held + 1 rejected with no condition note: accepted (200). The web form does not require a note either (`ReceiptCountForm.tsx`).
- Recount with expiry date 2020-01-01, approve, post: 7 bottles posted. The only flag is `EXPIRING_SOON`, not "expired".

### F27. Campaign dates (API)
- `POST /campaigns` with `ends_at=2020-01-01` returned 201 and `/activate` returned 200. An end date before the start date is rejected.

### F28. Temporary password (API)
- Admin creates a user; login returns `must_change_password: true`; the same token reads `GET /response/requests/mine` (200). Only that endpoint was probed. The web app does show the change-password dialog.

### F29. Citizen notices
- `citizen1` has `REQUEST_STATUS_CHANGED` notices from the API, but the citizen workspace has no notice page or bell; `main.tsx` counts unread notices only for volunteers and coordinators.

### F30, F31
- Routed mission, SOS stop with goods: the button stays disabled while "Kết quả tại điểm / lý do" is empty (`RoutedMissionPanel.tsx`), and nothing says so.
- Admin audit page shows "Người dùng | <uuid>".

### F1 also applies to grouped missions
- Failing one stop of a grouped mission leaves that SOS blocked by `FAILED_MISSION_REVIEW_REQUIRED`.

## How to fix

Recommended direction for each finding. File hints come from a partial read of `origin/main` `7ed8f14`; confirm them and add a regression test with each fix. Items marked **decide** need a product decision first. All new user-facing text must be Vietnamese.

Suggested order: F1, F2 + F3, F4 + F5, F25, then High, Medium, Low.

### Critical and High

| # | Recommended fix | Where | Done when |
|---|---|---|---|
| F1 | Add "Rà soát thất bại" to every FAILED mission that `hasCurrentFailureReview` reports as unreviewed: disposition (replaced / no further action / referred), reason, replacement mission when replaced. Call the existing `POST /missions/{id}/review-failure`; for grouped missions send `request_id`. Link to it from the `FAILED_MISSION_REVIEW_REQUIRED` error. Backend needs no change. | `features/coordinator/Coordinator.tsx` | A failed SOS (single and grouped) can be reviewed and closed from the web |
| F2 | In the routed batch path, do not admit the anchor SOS when it is no longer a supply target: admit the remaining `supply_targets` only, and take the campaign and cycle from the first of them. `supply_request.request_id` must then point at a remaining target. Do not simply let COMPLETED stops pass `isActiveMissionMember`, which widens access. | `logistics/.../supply-requests.service.ts` `create` | Leader gets 201 after completing the anchor stop; a non-member still gets 403 |
| F3 | Keep the rule that a team cannot skip the warehouse itself. Add a coordinator action "drop pickup and replan" (or choose another warehouse). Show the refusal and its reason on the mission page, let the team request again (works after F2), and explain why the continue button is disabled. | `mission-routing.service.ts`, `RoutedMissionPanel.tsx` | After a refusal the mission can always move forward |
| F4 | **Decide** the cap, for example a per-item multiple of `people_affected`. Reject above the cap on the server with a field error; reserve nothing. Show the cap and free stock in the form. | supply request DTO/service and form | 999999 is refused and stock is unchanged |
| F5 | When a supply request is cancelled or expires, also reduce or cancel the need it created or raised (the `NEED_REQUESTED_BY_TEAM` path in `confirmNeed`), leaving delivered quantities and coordinator-confirmed needs intact. Then recompute gaps. Keep stock movements and audit rows. | `supply-requests.service.ts` `cancel`, expiry service | The gap disappears after cancel |
| F6 | Show distance and position age in the external team list, as the app team table already does; require a confirmation with a reason beyond a threshold (**decide**, for example 50 km). Enforce the same on the server. | `Coordinator.tsx`, offer endpoint | Assigning a Hue team to HCMC needs an explicit override |
| F7 | **Decide**. Recommended: apply the existing `assertNeverCounted` check to dispute resolution. | `donation-receipts.service.ts` `resolveDispute` | The counter gets `SELF_REVIEW_FORBIDDEN` |
| F8 | Reject `closes_at <= now` on create, update and open. | `drives.service.ts` `validateWindow` and open | 400 or 409 with a Vietnamese field message |
| F25 | Refuse a positive accepted quantity when `expiry_date` is today or earlier; the line must go to rejected or held. Check on count, confirmation, post and held release. Add an `EXPIRED` flag separate from `EXPIRING_SOON`. | `donation-receipts.service.ts` / `.helpers.ts`, `ReceiptCountForm.tsx` | Expired goods never reach available stock |

### Medium and Low

| # | Recommended fix |
|---|---|
| F9 | Set a server-side maximum for declared and target quantities (**decide** the value) and mirror it in the forms. |
| F10 | **Decide**. Recommended: keep accepting but show "Đã đủ mục tiêu" and warn before declaring. |
| F11 | Do not request `/warehouses` for a reviewer; use the warehouse names already returned with receipts, or grant read access if the filter is wanted. See `Operations.tsx` reference loading. |
| F12 | Create a coordinator notice when a mission or stop fails, and show a "Nhiệm vụ thất bại, cần rà soát" banner in the SOS overview (ship with F1). |
| F13 | One shared `missionCode(id)` helper used by `Coordinator.tsx`, `MissionPlanner.tsx` and `Volunteer.tsx`. |
| F14 | Add a stable lifecycle rank as the tie-breaker for equal timestamps, on the server (`tracking.service.ts` order) and in `TrackingProgress.tsx`. |
| F15 | In `TrackingProgress.tsx`, mark TRIAGED as having completed "Đã xác minh", and do not let the bar move backwards when a mission finishes before the SOS is resolved. |
| F16 | While the mission is `OFFERED`, say "Đang chờ đội xác nhận"; say the team is working only after `ACCEPTED`. |
| F17 | Return a reason per excluded team (busy, stale position, too far, missing skill, paused) and list it, including in the external-team branch. |
| F18 | Disable "continue" at the warehouse until the pickup is ready, with the reason shown next to it. |
| F26 | Require a condition note when held or rejected is greater than 0, in both server and form. |
| F27 | Reject an end date in the past on create, update and activate (`campaigns.helpers.ts` `validateCampaignDates`). |
| F28 | While `must_change_password` is set, have the session guard allow only change-password, logout and "me". Apply it in all three services and verify each. |
| F29 | Enable the notice page and unread count for the citizen workspace (`main.tsx`, `useUnreadNoticeCount` is limited to volunteers and coordinators). |
| F30 | Show "Nhập kết quả tại điểm để xác nhận giao" beside the disabled button, or move the note field next to it (`RoutedMissionPanel.tsx`). Same for the other note-gated buttons. |
| F19 | Count "ready" only for teams that are available, idle and have a fresh position, or rename the tile and show the stale count. |
| F20 | Default the queue to open statuses; keep closed and cancelled behind the status filter. |
| F21 | Merge the two external-assignment dialogs; do not label the reason "changed suggested team" when none was suggested. |
| F22 | Guard map event handlers after unmount (`map.off` in cleanup); start with `maps/CampaignAreaMap.tsx`. The exact source was not confirmed. |
| F23 | Remove the receipt-specific default of `label` in `DetailSurface.tsx` and pass a label at each use. |
| F24 | Prefill name and phone from the signed-in profile, still editable. |
| F31 | Return the affected user's name with audit entries and show it instead of the UUID (`Admin.tsx`). |
| Q1 | **Decide**. Recommended: warn and require a reason before adding a second mission to an SOS already in a grouped mission. |
| Q2 | **Decide**. Recommended: allow a coordinator to reopen with a reason, recorded in history. |
| Q3 | Refuse at submission any negative adjustment larger than available stock. |
| Q4 | **Decide**. Recommended: warn on a duplicate name and require an area before activation. |

## Passed

**SOS**
- All pages load for admin, coord1, coord3, citizen1, vol_leader1, vol_free1, ops_mgr and reviewer1.
- Form validation (children > people, short phone), submission, tracking.
- External team: assign -> four progress reports -> close.
- App team with supplies: offer -> accept -> request -> wrong pickup code refused -> hand-over -> travel -> arrive -> report -> close.
- Grouping: at most 5 SOS, one P1, unverified SOS locked, warehouse stop in route, cancelling a grouped SOS updates the route.
- Refused as expected: busy team, unverified SOS, unavailable team, missing skill, resolve with an active mission, another team accepting, blank decline reason, citizen and out-of-scope sub-coordinator access, login rate limit.
- Failure report requires a reason; review API refuses the team itself, a missing replacement, a blank reason and a second review.

**Donation**
- Create (draft) -> open -> declare (signed-in and guest) -> blind first count -> self-confirmation blocked -> blind second count -> mismatch forces recount -> match posts to stock -> donor sees counted result -> complaint -> resolution -> public contribution list (anonymous) -> pause -> close.
- Refused as expected: negative or fractional quantity, item not on the drive, declaration to a paused or closed drive, deadline before opening, self-approval of a stock adjustment, approval of an over-stock adjustment.

**Grouped mission completion**
- Finished with one failed and one cancelled stop: status "Hoàn thành một phần", goods delivered, completed SOS can be closed. A failed stop requires a note; a stop with goods cannot be completed before delivery is confirmed.
- Completed SOS stay "Đã xác định ưu tiên" until a coordinator closes each one (confirm this is intended).

**Receipt exceptions**
- Split-sum mismatch refused; recount needs a reason; the counter cannot release their own held goods; a second receipt for one delivery refused; fake image (415) and 11 MB upload (413) refused.

**Campaign, admin, account**
- Pause needs a reason; closed campaign cannot resume; campaign with open SOS cannot close; sub-coordinator cannot create.
- Weak or duplicate usernames and passwords refused; disabling a user ends their session; the last admin cannot be disabled or demoted; reset request does not reveal whether an email exists.

## Not tested

Releasing held goods end to end (it needs a new recount and approval first), SOS recovery claim, successful self-registration and password reset (both need a real mailbox or create permanent accounts), Google sign-in, role grant/revoke for ordinary users, push or email delivery, mobile app.

## State left on the demo database

Reset the demo data before presenting (`reset-demo-data --reset` on the host).

- The false 998,506-bottle gap is still open (shows F5).
- SOS: `201FKHF5VB`, `ESSJN7P71A`, `C48DEM0001` closed; `C48TR000204` cancelled; `C48TR000402` triaged after a decline.
- Donation: drive "[TEST] Đợt quyên góp thử" closed with receipt `C44NN30W03R536DW` posted (11 bottles added to the Red River Delta warehouse); two extra guest declarations on it (1 and 99,999,999,999 bottles); drive "[TEST] hạn quá khứ" closed.
- 6 bottles handed over; two test stock adjustments rejected; team GPS positions updated for the teams of `vol_leader2`, `vol_leader3` and `vol_leader_seed`.
- Third round: grouped mission `3ec4d99d` was then finished through the API and UI (so F2/F3 are no longer visible on it); `C48TR000201` closed; test campaigns closed (one `[TEST] chiến dịch thử` left in DRAFT); test drives closed; some test receipts posted and water stock increased, including goods marked expired in 2020; user `test_auto_user` left disabled.
