# Web flow retest, 2026-12-06 (deployed site, headless Chrome)

Target: https://reliva.tansang.dpdns.org (the bundle already contains the 2026-12-06 fixes, for example the "Rà soát thất bại" dialog and the 1000 cap). Method: headless Chrome through `playwright-core`; accounts `citizen1`, `coord1`, `coord3`, `vol_leader2`, `vol_free1`, `ops_mgr`, `reviewer1`, `reviewer2`, `admin`. The SOS flow was tested on a phone viewport (390x844 and 320x568, touch, mocked GPS); every other flow on desktop (1366x850). Nothing was fixed; this file only records results.

Severity: **High** = wrong or unsafe result; **Medium** = confusing or misleading, workaround exists; **Low** = cosmetic or minor.

## A. Findings from 2026-12-05: status now

| # | Status | Evidence |
|---|---|---|
| F1 failed mission cannot be reviewed | FIXED | "Rà soát thất bại" in the dispatch history; three conclusions (no further action / replacement done / referred); the overview tab shows a banner that a failed mission needs review |
| F2 leader gets 403 on grouped supply request | NOT RETESTED in its exact form | In the test the warehouse was the first stop, so the batch request worked (201). The case "anchor SOS already completed before the warehouse" was not built |
| F3 team stuck after refusal | FIXED for an individual mission | After the warehouse cancelled, the leader sees "Chưa có yêu cầu hàng cứu trợ", can request again, and "Xem 1 yêu cầu trước" shows the reason. Grouped missions not retested |
| F4 no upper bound on supply quantity | PARTLY | Form refuses more than 1000 per item and disables the button; the cap is flat (2 people can ask for 1000 units) and no message explains it (N3). Server side not retested |
| F5 cancelled request leaves a red gap | NOT VERIFIED | The old 998,506-bottle gap from the earlier test is still listed (it predates the fix). A new cancel did not create a gap, but the cap prevented reproducing the huge quantity |
| F6 distant external team | MITIGATED | Distance and "quá 10 km" are shown; assignment needs a position under 30 minutes old within 10 km, otherwise only "Báo vị trí" is offered |
| F7 counter resolves the complaint | FIXED | `reviewer1` got 403 "Người kiểm đếm không được tự duyệt phiếu của mình" (wording says "duyệt phiếu", for a complaint it should say "giải quyết khiếu nại") |
| F8, F27 past deadline / end date | NOT TESTED (UI creation starts with a map click inside a warehouse circle) |
| F9 no upper bound on declared quantity | PARTLY | Declaration field has `max=10000` |
| F10 drive over target | NOT FIXED | Declared 20 litres when only 15 were needed: no warning |
| F11 reviewer 403 on warehouses | FIXED | no 403 while using the intake page |
| F12 coordinator not told about failure | FIXED | notice "Nhiệm vụ gặp trở ngại, cần điều phối viên rà soát" plus the banner |
| F13 mission code | FIXED | same `NV-xxxxxxxx` for coordinator and team |
| F14 history order | FIXED | verifying, verified, priority in order |
| F15 progress bar | PARTLY | see N6 |
| F16 offered wording | FIXED in the bundle (string present); the offered state was not looked at |
| F19 dashboard "ready" count | FIXED | "Đội có thể xét giao 0/35" |
| F21 two dialogs for external team | FIXED | one confirmation |
| F22 map `getZoom` error | NOT REPRODUCED | no console error on the routed mission page (phone) |
| F24 prefill | PARTLY | donation form prefills the name but not the phone; SOS form prefills neither (N2) |
| F25, F26 expired goods / held without reason | PARTLY | held or rejected quantity needs the general note (the submit stays disabled). The count form has no expiry field for water cans, so F25 could not be tried in the UI |
| F28 temporary password | FIXED, wording off | API call with a must-change-password session returns 401, but with code `SESSION_EXPIRED` and message "Phiên đăng nhập đã hết hạn" (N14) |
| F29 citizen notices | FIXED | notice page works (but see N8) |
| F30 disabled button without reason | NOT FIXED | N4 |
| F31 audit shows UUID | NOT TESTED (no user changes today, list empty) |
| Q2 reopen SOS | FIXED | "Mở lại yêu cầu" on a closed SOS |

## B. New findings

| # | Severity | Area | Finding |
|---|---|---|---|
| N1 | Medium | Citizen SOS (phone) | The floating "Gửi yêu cầu SOS" button covers the "Có dấu hiệu nguy hiểm tính mạng" checkbox at some scroll positions: `elementFromPoint` at the checkbox returns the submit button |
| N2 | Medium | Citizen SOS | A signed-in citizen retypes name and phone for every SOS and in the proxy form |
| N3 | Medium | SOS and supply forms | Submit is disabled with no reason: no pin placed (SOS), quantity above 1000 (supply request), password under 10 characters is the only form that explains itself |
| N4 | Medium | Team mission | Warehouse stop: "Đã nhận hàng tại kho, chuyển điểm" stays disabled after the hand-over until the free-text "Kết quả tại điểm / lý do" is filled; nothing says so. "Hoàn thành SOS này" and the failure button behave the same |
| N5 | High | Grouped SOS | After a grouped mission ended "Hoàn thành một phần" and the failed stop was reviewed (no further action), that SOS (`AQ35H1BTRZ`) stayed "Đã xác định ưu tiên" with only "Hủy yêu cầu" and "Giao nhiệm vụ" offered; no way to close it as resolved. The group-level "Kết thúc xử lý nhiệm vụ" closed only the completed SOS. Confirm the intended closing path |
| N6 | Low | Citizen tracking | Closed SOS: step 5 "Hoàn tất" is not ticked; the last two history rows ("Yêu cầu đã được xử lý" and "…đã được đóng") share a timestamp and mean the same |
| N7 | Low | Citizen tracking | Two identical "Cập nhật tình hình" buttons, one under the other |
| N8 | Medium | Notices | Citizen notices read "Trạng thái SOS đã thay đổi / Hồ sơ SOS" and coordinator notices "SOS cần được xử lý sớm / Hồ sơ SOS": no SOS code, no new status; duplicates share a timestamp |
| N9 | Low | Dispatch | External team table shows every team as "Sẵn sàng" (green) even with "Thiếu kỹ năng" and a 20-hour-old position |
| N10 | Low | Dispatch | Verifying P2 takes a form and then a confirmation; P1 only the confirmation |
| N11 | Low | History | Grouped mission events are titled "Có cập nhật mới" with no content |
| N12 | Low | Login | `[GSI_LOGGER] The given origin is not allowed for the given client ID` (Google sign-in will not work on this domain); Cloudflare beacon blocked by CSP on every page |
| N13 | Low | Address | Reverse geocoding still writes "Thừa Thiên Huế" |
| N14 | Medium | Account | Must-change-password session gets `SESSION_EXPIRED` / "Phiên đăng nhập đã hết hạn" from the Response API; it should say the password must be changed (clients branch on the code) |
| N15 | Medium | Admin users | Search matches only the start of a name: "tài khoản" finds nothing for "[TEST] tài khoản", "tmp_1206" nothing for `qa_tmp_1206` |
| N16 | Low | Admin users | Avatar of a display name that starts with "[" shows "0[" |
| N17 | Low | Citizen SOS | Description counter says 2.000 characters but 2,001 can be typed |
| N18 | Medium | Volunteer without team | `vol_free1` triggers `GET /missions/mine` 403 twice on the missions page; the page text is fine but the console and network show errors. The team page says only "Chưa có dữ liệu trong phạm vi của bạn" instead of "Bạn chưa thuộc đội" |
| N19 | Medium | Supply gaps | A gap row shows "Còn thiếu -3 lít" (negative); the same warehouse and item appear twice (one yellow "Mới", one red "Đã tạo đợt quyên góp") |
| N20 | Low | Donation | Public drive list contains junk entries ("Hút Sisa / ccc") and `[TEST]` drives |
| N21 | Low | Guest SOS | A second SOS from the same phone and place 16 seconds later is accepted with no "bạn vừa gửi" warning to the reporter (the coordinator does see a duplicate hint) |
| N22 | Low | Relief-only SOS | A relief-only SOS (type "Thiếu nhu yếu phẩm", priority P4) is dispatched through the same rescue-team flow with no wording that says it is a goods-only request. Confirm this is the intended flow |

## C. Flows that passed

**Citizen SOS on phone (390x844 and 320x568)**
- Tap a pin or use the GPS button; the location confirms itself after 5 seconds; address shown.
- Validation: children above total, phone length, empty need type, bad file type; phone accepted as `+84 912 345 678` and `0912-345-678`.
- Need types: rescue only, rescue plus goods (suggested items), goods only; proxy form with relation, source, time and contact ability.
- Draft restored after reload with an explicit "Bỏ bản nháp"; special characters kept as text.
- Guest SOS with one PNG attached (accepted, "Đã tải lên 1 tệp"); guest tracking by code; no horizontal overflow at 320 px.
- Tracking page: full history in the right order for a closed SOS.

**Coordinator**
- Auto attach to the campaign by position, duplicate hint, AI assessment (Vietnamese, with weather), claim, verify P1 and P2, close, reopen button.
- External team (Hue boat team): report position by address search, one-step assignment, four contact reports (reporter and result required), SOS closed, citizen sees every step.
- App team, individual, rescue only (medical team): offer, accept, depart, arrive, report, finish, close.
- App team, grouped (two SOS, warehouse then SOS then SOS): select nearby SOS, choose team, route preview (45.9 km, warehouse first), offer, accept, one batch supply request with suggested quantities, wrong code refused, right code hands over, stops completed in order, one SOS failed, status "Hoàn thành một phần", failure review recorded, completed SOS closed.
- App team, individual with goods: request with suggested items; warehouse cancel with a required reason; the leader sees the reason.

**Donation**: citizen declares (name prefilled), first reviewer counts blind, second reviewer counts independently, match posts to stock, donor sees declared vs counted, complaint opens, counter blocked from resolving it, held/rejected need a note.

**Admin**: create user (weak temporary password explained), forced password-change dialog on first login, dashboard counts, user list.

## D. Not tested

F8/F27 (map-first drive and campaign creation), F25 expiry date in the UI, F2 exact case, F31, role grant, team creation, Google sign-in, notice read-state, push/email, offline mode, camera capture, real GPS denial, mobile app (React Native).

## E. State left on the demo database (reset before presenting)

- SOS: `7VH75TGFCZ`, `PXWG1TMYNY`, `TRDPMEX6BA` closed; `AQ35H1BTRZ` stuck (N5); `XM3JFZCQ8E` verified P4 and unassigned; `9DK0VMXA8R` assigned to the medical team and accepted (supply request cancelled); guest SOS `2576PX6YDW` and `HHRRK0VGXB` untouched.
- Receipt `04CNZF1W2FFTFG0D` posted (15 litres of water, Kho demo Quảng Bình); its complaint is open.
- User `qa_tmp_1206` (password change pending) still active; disable it or reset.
- Positions of the Hue boat team and the medical team (`vol_leader2`) updated.

## F. How to fix (recommended direction)

File hints come from a quick search of `main` at `9d42f20`; confirm before editing and add a regression test with each fix. All new user-facing text must be Vietnamese.

Suggested order: N5, N1, N4 + N3, N8, N14, N15, N18, N19, then the rest.

| # | Fix | Where | Done when |
|---|---|---|---|
| N5 | Decide the closing path for a failed stop that is reviewed. Recommended: once every failed stop of the SOS has a review, show "Kết thúc xử lý SOS" for that SOS (ground `NO_FURTHER_ACTION`), and let the group-level "Kết thúc xử lý nhiệm vụ" close every SOS whose failure is reviewed, not only the completed ones | `RoutedMissionPanel.tsx` (`closeout`, `can_closeout`), `Coordinator.tsx` header buttons, `can_closeout` and resolution guard in the Response service | A reviewed failed SOS of a grouped mission can be closed from the web |
| N1 | Keep the sticky submit bar from covering form controls: add bottom padding to the form equal to the bar height, or make the bar non-overlapping (`position: sticky` inside the form, not `fixed`), and check at 320 px | `SosForm.tsx` (`sos-submit-bar`) and its CSS | `elementFromPoint` at the life-threat checkbox returns the checkbox at every scroll position |
| N2 | Prefill name and phone from the signed-in profile (editable); keep the field empty for guests | `SosForm.tsx` | Signed-in user opens the form with both fields filled |
| N3 | Show the reason next to every disabled submit: "Chạm bản đồ để đặt vị trí" (SOS), "Mỗi vật phẩm tối đa 1.000" (supply request); show the cap in the field hint. Optionally tie the cap to `people_affected` | `SosForm.tsx`, supply request form (`RouteSupplyRequest.tsx`, `MissionSupplyPanel.tsx`), backend `assertQuantityCap` call in supply requests | No disabled primary button without a visible reason |
| N4 | Show "Nhập kết quả tại điểm để tiếp tục" beside the disabled stop buttons, or drop the note requirement for the warehouse stop (the hand-over already proves it) | `RoutedMissionPanel.tsx` | The reason is visible; warehouse stop needs no free text |
| N6 | Tick step 5 when the SOS is `RESOLVED` or `CLOSED`; merge or de-duplicate the two closing events (or give them distinct wording and times) | `TrackingProgress.tsx`, `citizen/rescueProgress.ts`, tracking timeline in Response | Closed SOS shows all five steps ticked |
| N7 | Remove one of the two "Cập nhật tình hình" buttons (keep the one inside the status card) | `TrackingActions.tsx`, `TrackingProgress.tsx` | One button |
| N8 | Put the SOS code and the new status in the notice title or body for citizens and coordinators (codes and ids only in the payload, Vietnamese text from the catalog); do not create two notices for one transition | notice catalog in Response, `notices` page | Notice reads for example "SOS 7VH75TGFCZ: Đã xác định ưu tiên" |
| N9 | Show "Sẵn sàng" only when the team is also skill-eligible and has a fresh position; otherwise a neutral or amber badge | `ExternalTeamsPanel.tsx` | A team marked "Thiếu kỹ năng" is not green |
| N10 | Use one verification step for every priority (a form with a basis and a note, confirm inside the same dialog) | `verificationPriority.ts`, `Coordinator.tsx` | P1 and P2 follow the same steps |
| N11 | Give grouped mission events a real title and content (stop reached, delivered, failed) | Response timeline mapper | No event titled only "Có cập nhật mới" |
| N12 | Add the web origin to the Google OAuth client, or hide the Google button on origins that are not allowed; add `static.cloudflareinsights.com` to the CSP `script-src` or remove the Cloudflare beacon | Google console, nginx CSP | No console errors on a clean load |
| N13 | Normalise province names from the geocoder ("Thừa Thiên Huế" to "Huế" and other merged provinces) or show the geocoder text only as a hint | geocoding helper in web | Address matches current administrative names |
| N14 | Return a dedicated code such as `PASSWORD_CHANGE_REQUIRED` (403) from the Response and Logistics services while `must_change_password` is set; web shows the change-password dialog on that code | `identity/auth/auth.guard.ts`, Response and Logistics introspection | Code is not `SESSION_EXPIRED` |
| N15 | Match username and display name with a case- and accent-insensitive substring (`ILIKE '%q%'`, or `unaccent`) and escape `%` and `_` | `backend/apps/identity/src/users/users.service.ts` (list query) | "tài khoản" finds "[TEST] tài khoản" |
| N16 | Build the avatar initial from the first letter or digit of the display name | avatar helper in web | No "0[" |
| N17 | Set `maxLength={2000}` so the counter and the limit agree | `SosForm.tsx` | 2,001st character is refused |
| N18 | Do not call `/missions/mine` for a volunteer without a team; show "Bạn chưa thuộc đội cứu hộ" on the team page | `Volunteer.tsx` (lines near 295 and 365) | No 403 in the network log for `vol_free1` |
| N19 | Clamp negative gaps to 0 and show "Đủ hàng"; merge gap rows by warehouse and item (or show the drive link in the same row) | `SupplyGapInbox.tsx`, gap computation in Logistics | No negative shortage; one row per warehouse and item |
| N20 | Hide or purge test and junk drives from the public list before a demo (reset demo data) | data only | List shows real drives |
| N21 | Warn the reporter when the same phone sent an SOS within a few minutes at about the same place, and offer "Xem SOS đã gửi" | `SosForm.tsx`, duplicate check in Response | Second submit shows a warning |
| N22 | **Decide**. Recommended: label a goods-only SOS in the dispatch tab ("SOS chỉ cần hàng") and explain which team type handles it | `Coordinator.tsx` dispatch tab | Coordinator understands what to assign |
| F10 | Warn when the declared quantity exceeds what the drive still needs ("Đã đủ mục tiêu", offer to continue) | donation declaration form (`Donations.tsx`) | Warning shown at 20 against a need of 15 |
| F24 | Also prefill the phone number in the donation form | `Donations.tsx` | Both fields filled |
| F30 | Same as N4 for every note-gated button | `RoutedMissionPanel.tsx` | See N4 |
| F7 text | Use "Người kiểm đếm không được giải quyết khiếu nại của phiếu mình" for the dispute path | `donation-receipts.service.ts` (`resolveDispute`) | Message matches the action |
| F5 | Re-test after the next reset with a request near the cap, cancel it and confirm the gap disappears | n/a | Gap list unchanged after cancel |
| F2 | Build the case: anchor SOS completed before the warehouse stop, then the leader requests supplies; expect 201, and 403 for a non-member | supply request batch path | Both results hold |
