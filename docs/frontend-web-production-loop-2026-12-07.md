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
