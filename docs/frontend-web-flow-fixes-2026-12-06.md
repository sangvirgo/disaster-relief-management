# Web flow follow-up — 2026-12-06

> Later local follow-up: [routed goods return and citizen navigation](frontend-web-supply-return-2026-12-06.md) implements the owner's clarified N5 policy, verifies F2 with a completed anchor before warehouse pickup, and removes the citizen Notices page. The historical status below records the earlier partial implementation.

Source findings: [web flow retest](frontend-web-flow-test-2026-12-06.md). This note records code changes separately from the deployed-site test. No production deployment, database reset, or production data change was performed.

## Frontend changes

- N1, N3, N17: the SOS submit action now follows the form content instead of covering controls; disabled submission has a visible reason; descriptions stop at 2,000 characters. A 320 px browser check found the life-threat checkbox as the actual hit target.
- N2 (name), N6, N7: signed-in SOS reporter name pre-fills from `/me`; the final tracking step is checked for resolved/closed requests; closing history labels describe distinct transitions; the duplicate update action was removed.
- N3, N4, F30: route and supply forms explain quantity caps, empty lines, and required notes beside disabled actions.
- N5 (partial): the route panel offers closeout for a reviewed failed stop and reports partial closure honestly. The original grouped goods scenario is still blocked when the team holds issued goods after a failed SOS stop; this needs an audited settlement/return path before it can be called fixed.
- N9, N11, N16, N18, N19, N22: external teams with a missing skill, stale/remote position, or active mission are not marked ready; route progress has a Vietnamese history label; avatars skip leading punctuation; volunteers without teams avoid `/missions/mine`; negative displayed gaps read “Đủ hàng” and the default gap queue shows only OPEN rows; goods-only SOS dispatch has explicit guidance.
- N13: provider-supplied legacy “Thừa Thiên Huế” text is normalized to “Huế” in map addresses. This is limited to the verified rename in [National Assembly Resolution 175/2024/QH15](https://xaydungchinhsach.chinhphu.vn/nghi-quyet-so-175-2024-qh15-thanh-lap-thanh-pho-hue-truc-thuoc-trung-uong-119241205102339073.htm); user-entered addresses are unchanged.
- N21: a second SELF SOS in the same browser tab/session near the previous successful submission within three minutes shows a warning before submission; session storage keeps only actor ID, approximate coordinates and time, with no tracking capability.
- F10: donation entry warns when a declaration exceeds the drive's remaining target, without blocking legitimate extra goods.
- Image follow-ups: the SOS map uses a labelled “GPS của tôi” pill at its lower corner; the donation status filter omits an unnecessary text search; the admin grant row's “Xóa” opens a confirmation and sends an audit reason with a generated reference. The duplicate “Thu hồi quyền” menu and select form were removed.

## Backend changes

- N5 (conditional): route reads expose `failure_closeout_ready` when the current failed stop has a `NO_FURTHER_ACTION` review. Mission closeout may resolve that stop with `SUPPLY_ONLY` for already delivered and settled goods, or `NO_ACTION_REQUIRED` when no goods were delivered, through the existing guards. A routed warehouse hand-over alone does **not** deliver goods to the SOS; it leaves issued stock with the team. A failed stop then cannot call the existing delivery command (which requires ON_SCENE), and a handed-over supply request cannot use the READY-only cancel path. The original reported path is therefore not solved. The Response preflight now rejects NO_ACTION_REQUIRED with `UNSETTLED_ISSUE` before creating an intent rather than leaving it to Logistics finalization.
- N8: new SOS status and overdue notices include the tracking code in the scoped payload; Web renders the code and translated status where available. Existing notices retain their original payload.
- N14: Identity introspection distinguishes a valid must-change-password session from expiry. Identity, Response and Logistics now return `PASSWORD_CHANGE_REQUIRED` (403); Web refreshes `/me` to open its forced password-change view.
- N15: admin user search uses an escaped, case-insensitive substring and folds Vietnamese accents without a new database extension.
- F7 wording: a receipt counter blocked from resolving a dispute gets a dispute-specific Vietnamese message; the receipt-review message remains unchanged.

## Remaining evidence or decisions

- N2/F24 phone prefill needs a profile phone field and consent/ownership decision. The current Identity `/me` contract provides no phone. The forms still allow manual entry.
- N10 is the existing expedited fast-track flow versus standard verification; changing it would add a required form to urgent eligible SOS cases. This was left as a workflow decision.
- N12 requires the deployed Google OAuth origin and Cloudflare CSP/beacon settings, not a local API change.
- N19's historical ACCEPTED gap and new OPEN gap are distinct records. The OPEN default avoids duplicate-looking active rows without hiding the history; the all-status view can still show both. Negative quantities remain valid YELLOW threshold values in the backend schema.
- N8's old notices and same-timestamp duplicate-looking transitions were not changed; only new scoped notice payloads gain codes/status copy. N11 gained a translated title but no stop-specific event content. N13 normalizes only the verified Huế rename. N21 warns only in the same browser tab/session, without a phone-based server check or a "view previous SOS" action.
- The donation status dropdown's search field was removed in code, but its final appearance was not inspected in a signed-in browser. The admin revoke confirmation was typechecked but not exercised with a real grant. The full N5 grouped goods case was not run end to end.
- N20 is demo data cleanup. No public drive was hidden or deleted and no database reset was run.
- F2 and F5 need the exact live scenario after a planned demo reset; existing backend routed-supply tests cover admission of a remaining target after anchor completion. F8/F27, F25 and F31 were not reproduced in this follow-up. N8 duplicate notices, N21 cross-device duplicates and the exact grouped closeout UI flow have not been verified end to end.

## Checks run

- Web: `npm run typecheck`, `npm test` — 113 passed. Browser at `http://localhost:5174` checked the 320 px and 390 px SOS layout, visible GPS pill and life-threat checkbox hit target.
- Backend: `npm run build`, `npm run contracts:export`, `npm run contracts:check`; focused Jest suites for mission closeout, user search and introspection — 20 passed before the final N5 refinement; the closeout suite passed 7/7 afterward, including delivered-goods and no-goods branches. A later audit added a NO_ACTION_REQUIRED unsettled-issued guard; the resolution-rules and closeout suites passed 18/18 and the Response Docker image was rebuilt and healthy. A further six-suite run covering auth, permissions, notices, AI grounding, shared errors and closeout passed 39/39 before that last guard. A live local Identity read using the seeded admin returned HTTP 200 with five results for each of the accent-folded `dieu phoi` and substring `oord` queries; no credential was printed. A full Jest invocation passed 1,194 tests (8 skipped); a subsequent unrelated Node script runner was invoked with misplaced Jest arguments and failed, so the combined `npm test` command did not pass.
- Built `identity-api`, `response-api`, `logistics-api` in the main Compose project and recreated only those API containers; all three reported healthy. Web 5174 returned HTTP 200, and its local proxy returned the expected unauthenticated HTTP 401 for `/api/v1/identity/me`. Web 5173 remained up against the deployed ingress.
