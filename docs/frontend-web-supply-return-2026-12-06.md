# Routed goods return and citizen navigation — local verification, 2026-12-06

The owner decided that a FAILED SOS in a partially completed routed mission stays open; completed SOS targets close normally. A team with unused issued goods requests physical return to the original warehouse after the route ends. An operations manager counts and confirms the full return before stock is credited. This work does not add an external-team supply flow or a separate Compose resource.

## Changes

- Response mission closeout again processes only COMPLETED SOS stops. FAILED stops remain available for reassignment even after a failure review. The `NO_ACTION_REQUIRED` preflight still blocks unsettled issued goods.
- Logistics migration `AddRoutedSupplyReturn1796860800000` adds `supply_return`, `commitment.returned_quantity`, and an append-only `RETURN` stock movement tied to the return and commitment. It preserves the primary databases and existing movement history. Only full remaining quantities may be confirmed; the requester cannot self-confirm.
- Web mission route shows **Yêu cầu trả hàng** for a failed SOS target with issued, undelivered goods. The operations hand-over page has a paginated return queue with team, original warehouse and goods only, followed by an explicit count confirmation. The citizen workspace no longer has the Notices page; a previous citizen notices URL routes to SOS. Volunteer and coordinator notices remain.
- Need fulfillment subtracts returned quantity from `issued_unsettled`; reconciliation checks returned counters against RETURN movements and balances. The SOS need remains open after return.

## Local scenario and evidence

The labelled fixture in `test-artifacts/grouped-goods-failure-2026-12-06.json` went P1 SOS → warehouse → second SOS. The leader completed P1, created a grouped supply request **after the anchor SOS was completed** (HTTP 201); a nonmember received HTTP 403 (F2). Warehouse staff handed over one bag of rice. The second stop failed, the coordinator recorded `NO_FURTHER_ACTION`, and baseline closeout closed one SOS while reporting one blocked. After the return change:

- The leader requested return; stock remained unchanged while the request waited.
- The warehouse queue showed one item and quantity, without SOS, mission or pickup code fields. A nonmember could not request the return; the leader could not confirm it.
- Operations confirmed. Original warehouse on-hand increased by exactly one; one `RETURN` movement was present; issued-unsettled became zero. The failed SOS remained `TRIAGED`.
- A new confirmation key with the stale version returned `409 VERSION_CONFLICT`, with no second stock credit. Reconciliation returned `balance_mismatch=false` and `commitment_counter_mismatch=false`.
- Re-running mission closeout returned one closed target, zero blocked, and did not include the failed SOS.

The declared `logistics-migrate` Compose job applied one additive migration and exited 0. Response and Logistics API containers were rebuilt in the existing `c48` stack and reported healthy. FE 5174 runs through the local ingress. No DB reset or production deployment occurred. Web typecheck and 113 Web tests passed; six targeted backend suites passed 46 tests. The return was verified by API and database readback; the authenticated browser click path still requires visual confirmation.

The full-return workflow does not settle partial, missing or damaged goods. Operations must leave such a return pending; an explicit discrepancy/loss policy would be needed before supporting those cases. A follow-up corrected the cancelled-request restoration guard: previously issued goods count as still held only to the extent they have not been returned. The focused cancellation test passed (2/2), and the Logistics local image was rebuilt and restarted healthy. F5's original 998,506-bottle historical gap has not been reproduced or removed; cancelling a READY request can legitimately retain confirmed SOS demand, so it needs a separate live scenario before marking F5 closed.
