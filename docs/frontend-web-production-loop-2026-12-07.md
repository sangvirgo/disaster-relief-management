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
