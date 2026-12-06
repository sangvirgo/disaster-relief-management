# Grouped SOS route reproduction — local stack, 2026-12-06

Objective: reproduce a coordinator grouping nearby SOS reports, positioning an external team, computing the road route, and offering the mission. The test wrote labelled synthetic records to the existing C48 primary databases. It did not reset or delete data.

## Executed cases

1. Three `FLOOD` SOS reports near 10.775–10.778 N, 106.700–106.708 E; an all-skills `COORDINATOR`-reported team positioned at 10.775 N, 106.698 E. Human verification and priorities P3/P1/P3 completed. The nearby suggestions contained both other new SOS reports. Draft `9df76ce0-95af-46aa-9334-c01768d7647f` moved `QUEUED → READY` on the first two-second poll; the OSRM road route had three stops and 3,149.3 m. Offer succeeded as mission `019c1871-df4f-4886-80a9-f2c15cb19b6b` with `route_state=READY`.
2. Same positions with the third SOS also requesting relief goods. Under the external-team rule, the team brings its own supplies and the route has no warehouse stop. Draft `45c71e8a-4c53-4b2e-8521-894cc0748b2b` likewise moved `QUEUED → READY` on the first poll; offer succeeded as mission `4bb1ea10-0b3a-4e15-b4c7-3fe37ae09e3e` with three stops and `route_state=READY`.

The browser's `MissionPlanner` creates the same `POST /mission-drafts` payload as these API runs. Its draft list polls every five seconds when the document is visible; the prepared-mission dialog polls every four seconds. The authenticated coordinator click path was not exercised in a browser in this session.

## Finding and narrow correction

The local Response database had an earlier draft `6b98fa5a-1feb-4604-b103-0d0d1bb6b6d5` with `FAILED/ROUTE_NOT_FOUND` after one attempt. Its external team and nearly identical points rule out a permanent distance or skill constraint as an explanation for that old case; the fresh runs succeeded. The exact upstream response at the time was not logged, so intermittent OSRM demo behavior is a plausible cause, not a proven cause. The application uses `router.project-osrm.org` when `C48_ROUTING_URL` is unset. The [OSRM demo-server documentation](https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server) gives no uptime or latency guarantee.

Previously, only `ROUTING_UNAVAILABLE` retried automatically. The draft worker now also retries `ROUTE_NOT_FOUND` up to three attempts with 20-second spacing; permanent failure still appears with the same error and manual retry action. Web tells the coordinator when this retry is underway. No new routing service or Docker resource was added.

## Verification

- Direct OSRM table request from the Response container returned HTTP 200 / `Ok` for the trial points in 782 ms.
- `mission-routing-jobs.spec.ts`: 4 passed after adding a bounded NoRoute retry case.
- The grouped-route script is `backend/scripts/dev/repro-grouped-route-local.mjs`; it writes only local record identifiers/status to `test-artifacts/grouped-route-repro-2026-12-06*.json` and prints no credentials or tracking codes.
- Exact SOS/draft identifiers for the owner's stuck session have not yet been supplied. Inspect that draft's `status`, `attempts`, `error_code`, positions and computed input before attributing the owner's case to OSRM.
