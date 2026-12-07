# Production test/fix loop — 2026-12-07

Target: https://reliva.tansang.dpdns.org (commit `93738d4`). Headless Chrome (`playwright-core`), at most three rounds. Claude tests and dispatches; Codex implements.

## Round 1 — retest of the 2026-12-06 evening findings

G1–G43, N4, N21 and the REG flows were re-run through the live API: all passed, except one assertion that does not apply behind Cloudflare (an upload without `Content-Length` returns 201, not 411, because the proxy buffers the body). N12: no CSP beacon error seen in this sweep.

## Round 1 — new findings and recommended fixes

| # | Severity | Finding | Recommended fix |
|---|---|---|---|
| L1 | High | `GET /logistics/supply-requests/queue` returns 500 whenever there are more rows than the page size (`status=HANDED_OVER`, or `status=CANCELLED&limit=1`). The ops "Giao hàng cho đội" page shows a system error and an empty table | `supply-requests-queries.service.ts` `queue()`: `supplyRequestSelect.replace('SELECT s.id,', …)` no longer matches (the select now starts with `s.routed_delivery`), so `cursor_created_at` is missing. Replace `'SELECT '` as `forMission()` does; add a regression test with a second page |
| L2 | Medium | At 360 px the page scrolls sideways: ops handover (+536 px), "Đội cứu hộ" for coordinator and admin (+392 px). SOS drawer "Lịch sử SOS" text is clipped | Keep wide tables inside their own horizontal scroll container (`min-width: 0` on grid/flex ancestors); wrap filter bars and descriptions |
| L3 | Medium | Coordinator notices are mostly "Có cập nhật mới / Hồ sơ SOS": no event name and no SOS code, 189 unread rows cannot be told apart. The SOS history has the same generic row | Map every emitted notice/event code to a specific Vietnamese label; show the SOS tracking code in the notice subtitle when the data is available |
| L4 | Medium | Goods-only SOS after a delivery mission: banner says "Đội đã hoàn thành nhiệm vụ cứu hộ…"; overview shows "Cứu hộ: Chưa khai báo" although rescue is explicitly not needed | Word the banner by mission kind; show "Không cần" for `needs_rescue=false`, "Chưa khai báo" only for null |
| L5 | Low | The SOS form shows "Loại sự cố là bắt buộc." in red on first load, before any interaction | Show the error only after the field is touched or submit is attempted |
| L6 | Low | SOS tracking codes break mid-code in the "SOS chưa có chiến dịch" table; receipt codes do the same in donation review | `white-space: nowrap` for code cells |
| L7 | Low | Ops handover: an empty "Hàng đội trả về kho" card with a full-width "Làm mới" button sits above the main list | Compact the card (small button; one-line empty state) or place it below the list |

Not code: Google sign-in is refused on production ("origin is not allowed for the given client ID"). The owner must add `https://reliva.tansang.dpdns.org` to the OAuth client's authorized JavaScript origins.

Test data left on production is labelled `[QA-EVENING]`.

## Round 2 — retest of commit d4ec758

L1 verified fixed on production (200 with a second page). L2 still overflows at 360 px; the owner removed responsive checks from this loop, so it stays open and is not worked on. Scope from here: unstyled or broken popups and flows that need too many steps.

| # | Severity | Finding | Recommended fix |
|---|---|---|---|
| P1 | Medium | Dialogs open already scrolled, hiding the first content under the header ("Kết thúc xử lý SOS": first option cut; "Giao hàng cho đội": warehouse line cut) | Open `DetailSurface` bodies at scroll top (autofocus with `preventScroll`, or focus without scrolling); fix in the shared component |
| P2 | Medium | "Hủy yêu cầu" popup is bare: no warning colour or text, no back button, destructive button is a pale outline. Other popups differ from each other | Same layout as the other confirm popups: warning box naming the consequence, "Quay lại" + solid danger button, footer aligned right. Apply the same footer/tone to similar destructive forms |
| P3 | Low | Leaving with unsaved work uses the native `window.confirm` (`app/useUnsavedWork.ts`) | Use the styled `confirmAction` with `tone: 'warning'` if the navigation guard can be async; keep `beforeunload` for tab close |
| P4 | Low | "Sửa định mức" shows its title twice and neutral helper text in orange-red like an error | `hideTitle` on the form; muted helper colour |
| F1 | High (flow) | Verify + priority needs form submit **and then** a second "Xác nhận thao tác" popup that repeats the button text. Attach campaign: "Chọn" → "Gắn…" → another confirm | Drop `confirmAction` where the user has just filled a form or picked a row and the submit button names the action. Keep confirms for cancel, referral, detach, close, delete and stock movements |
| F2 | High (flow) | Attaching a campaign releases the coordinator's claim (intended server rule for hand-over), so the same coordinator must press "Nhận xử lý" again before continuing; nothing says so | Keep the server rule. In the attach popup offer primary "Gắn và tiếp tục xử lý" (attach, then claim) and secondary "Gắn và bàn giao"; if the claim call fails, say so |
| F3 | Medium (flow) | "Kết thúc xử lý SOS" preselects nothing even when exactly one basis is valid for the finished mission | Preselect the basis matching the completed mission kind (rescue → rescue completed, delivery → supplies delivered); the human still writes the reason and submits |
| F4 | Medium (flow) | Dispatch tab, external teams: teams hundreds of km away and teams lacking skills are listed above usable ones; "Báo vị trí" opens an inline form far below the table, off screen | Sort: assignable first, then needs-position by distance, then lacking skill; open the position form in a `DetailSurface` popup |
| F5 | Low (flow) | The "Đã cập nhật. Trạng thái hiện tại…" banner stays in the drawer after later actions | Clear it on the next command or use the existing toast |

## Round 3 — retest of commit 81d4a84 (handoff: not fixed, for a coworker)

Passed on production: F1 (no second confirm after verify or attach), F2 ("Gắn và tiếp tục xử lý" keeps the claim), F4 (position form is a popup), P4 (norm editor). F3, F5 and P3 were not exercised in the browser.

| # | Severity | Open bug | Measured cause and fix |
|---|---|---|---|
| R1 | High | "Hủy yêu cầu" popup: the "Xác nhận hủy" button is blank (white text on transparent) | `.sos-head__actions .button { background: 0 0 }` also matches buttons of dialogs rendered inside `.sos-head__actions`. Scope the rule to the header's own buttons (for example `> .button` or exclude `dialog`); check the other dialogs opened there |
| R2 | Medium | "Kết thúc xử lý SOS" popup hides the legend "Căn cứ kết thúc *" | Not a scroll problem (scrollTop is 0). In `.sos-closeout-dialog` the sticky `.detail-surface-header` (margin-top -28px) sits at y=175, height 82, while the content starts at y=244: 13 px overlap. Make the header flush |
| R3 | Low | 360 px horizontal overflow on ops handover and the team list (former L2) | `table.team-table` has min-width 740px and `main.content--records` does not constrain it. Left out by owner decision |

P1 as first written ("dialogs open scrolled") was a wrong diagnosis; the handover dialog is not clipped.

## Round 4 — SOS rescue and goods cases on production (handoff: not fixed, for a coworker)

Method: one single-SOS mission walked in the Web UI; goods, grouped and external cases driven through the production API with `[QA-EVENING]` SOS. SOS cancellation was done by `coord1`.

### Passed
- Web UI: verify P2 → attach campaign → assign → accept → en route → on scene → complete → "Kết thúc xử lý SOS" (correct basis preselected) → closed.
- Slip requested but not handed over, single mission: mission cancel is blocked (`ROUTE_PICKUP_REQUIRED`); cancelling the slip releases the reservation and the mission can then be cancelled.
- Single mission holding goods: failure is blocked (`UNSETTLED_ISSUED_GOODS`); after return and warehouse confirmation, failure succeeds and the SOS returns to TRIAGED.
- Grouped: warehouse stop cannot be completed or skipped while the slip is open.
- Grouped: a failed SOS stop replans the remaining stops; its goods share can be returned and confirmed after the mission ends (stock restored); the failed SOS returns to TRIAGED; closeout closes only completed ones.
- Grouped: cancelling a goods SOS before pickup removes its target; cancelling all goods SOS also cancels the warehouse stop and replans.
- External grouped mission: fail and SOS cancellation both replan.

### Findings
| Id | Severity | Finding | Expected / suggested fix |
|----|----------|---------|--------------------------|
| S1 | High | Grouped mission: coordinator cancels the whole mission (`route-actions` `CANCEL`) while a slip is READY → 200. The slip stays READY, stock stays reserved, and the warehouse **can still hand it over** to the CANCELLED mission (200). The goods can then not be returned (`STATE_TRANSITION_INVALID`). Single-mission cancel blocks this. | Apply the same `ROUTE_PICKUP_REQUIRED` guard (or cancel the slip in the same operation); refuse hand-over when the mission is terminal. |
| S2 | High | Single SOS cancelled after goods were handed over: SOS and mission become CANCELLED, the return can be requested but confirming it fails (`CYCLE_FROZEN`). Goods are stuck. | Allow return confirmation on a frozen/cancelled cycle. |
| S3 | High | Grouped: one goods SOS cancelled after pickup: its share cannot be returned (`STATE_TRANSITION_INVALID`) or delivered; the mission still finishes and the slip stays HANDED_OVER. | Allow returning the share of a cancelled stop. |
| S4 | Medium | SOS cancelled while its slip is READY: the mission is cancelled but the slip and reservation remain until someone cancels it or it expires (hand-over is correctly refused). | Cancel the slip and release stock automatically. |
| S5 | Low | Inconsistent rule: a single mission cannot report failure until the warehouse confirms the return; a grouped `FAIL_STOP` is accepted while goods are still held. | Owner decision on one rule. |

S1 and S2 were reproduced against the QA warehouse. S3 was reproduced against a seeded demo warehouse, so one SOS share of that stock stays issued until fixed or the demo data is reset.

Not covered: rescue UI for goods, grouped and external cases (API only); guest and proxy SOS; mobile.

### Fix and retest (commit 24cdb78, deployed 2026-12-07)

Production API retest:
- S1 fixed: grouped cancel with a READY slip returns `ROUTE_PICKUP_REQUIRED`; after the slip is cancelled the mission cancels.
- S2 fixed: return of goods held for a cancelled SOS is confirmed and stock is credited.
- S3 fixed: the share of a cancelled stop can be returned, during and after the mission. Goods stuck by earlier Round 4 tests were returned this way.
- S4 fixed: cancelling the SOS cancels the READY slip and releases stock (a grouped slip is released whole; remaining stops request a new one).

Production Web check: R1 and R2 fixed (cancel button, closeout legend, verify dialog intro).

Still open: S5 (owner decision), R3 (not requested). Not exercised: the Web and Mobile slip-cancel and goods-return buttons.

## Round 5 — phone layouts and S5 (commit c167241, deployed 2026-12-07)

Production check at 390x844 for guest, citizen, volunteer leader, coordinator, operations manager and admin: no page-level horizontal overflow and no horizontally scrolling data table (tab and weather chip bars still scroll by design). M1 tables show name, status and action with "Xem thêm" for the rest; M2 (includes R3), M3, M5 fixed; M4 donation map redraws after viewport resize.

S5 fixed: a single mission can report FAILED while holding goods; resolution is refused (`RESOLUTION_BLOCKED`); the goods are then returned and stock credited.

Not exercised: dialogs and drawers at phone width, "Xem thêm" expansion, Web/Mobile return buttons, real devices.
