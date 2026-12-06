# Demo account roles

Updated 2026-12-06. Passwords are never stored in documentation; use the locally configured `SEED_PASSWORD`. Production and local seeds may use different passwords.

| Account | Scope and intended use |
|---|---|
| `admin` | SYSTEM administration: accounts, grants and audit. Not a donation reviewer by default. |
| `coord1`, `coord_seed` | SYSTEM coordinators: shared intake, human verification/priority, campaigns and dispatch. |
| `coord2`, `coord3` | CAMPAIGN coordinators. Engage a campaign before reading its SOS. Cannot create campaigns or attach/detach SOS globally. Both may report external-team positions. |
| `ops_mgr`, `ops_seed` | SYSTEM operations managers: warehouses, donation drives, stock and hand-over/return confirmation. Cannot create/activate campaigns or estimate/confirm individual SOS needs. Existing campaign pause permission is retained. |
| `ops_camp1` | Campaign-scoped operations manager; global warehouse/catalog administration is not granted. |
| `reviewer1`, `reviewer2` | SYSTEM donation reviewers. A previous counter/reviewer/poster cannot adjudicate the same delivery's dispute. |
| `citizen3` | CITIZEN plus REVIEWER in the updated additive seed, matching the deployed demo's third independent reviewer. Use a different donor when testing this account as reviewer. The local grant was added through the audited admin API during this retest. |
| `citizen1`, `citizen2` | Citizen reporting, tracking and donations. |
| `vol_leader1`–`vol_leader4`, `vol_leader_seed` | Team leaders. APP membership is owned by Response, separate from Identity grants. |
| `vol_member1`, `vol_free1`, `vol_free2` | Volunteers; the latter accounts start without a team. |

The recovery-code scenario is removed. A signed-in citizen links an unowned SOS using `POST /requests/claim` with its tracking code. A lost code has no public phone lookup or self-service recovery.

Test scripts create explicitly labelled `[QA-EVENING]` records on the primary local stack. They never delete append-only audit data. Do not reseed/reset solely to make a login work: check the configured local password first.
