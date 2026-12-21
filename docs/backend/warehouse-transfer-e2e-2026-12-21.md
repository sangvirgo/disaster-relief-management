# Transfer E2E evidence · 2026-12-21

## Private two-stage handover follow-up

The earlier scenarios below predate the private credential change. DC numbers now identify slips only. The following checks used the current local APIs and PostgreSQL. Chrome used Web on port 5174. No live credential or QR is included in this report.

| Local slips | Evidence |
| --- | --- |
| DC-000062 and DC-000063 | Checked manager, coordinator, administrator, other team and other warehouse denials. The first harness stopped on a validation field name and cancelled its slip. The corrected test distinguished a field label from a secret value. Reassignment revoked access and a previous code was rejected. Five incorrect attempts locked the handover. Replaying the same failed command counted once. Cancellation cleared the hold and private state. |
| DC-000064 | Real Web pickup and delivery. Decoded both on-screen QR images in memory with ZXing and matched their digits. The two codes differed. A wrong pickup and a receipt attempt using the pickup code were refused. Each stage hid after use. The browser URL history captured by the harness, session storage and local storage did not contain the codes. Each warehouse posted its quantity once. |
| DC-000065 | Returned the two items through a reverse transfer. After 5 failed attempts the correct code was also blocked. Waited 303 seconds without modifying the clock. A count difference prevented dispatch until the team corrected it. Premature receipt was refused. Concurrent identical receipts returned the same success and a stale new key failed. One credit was posted. Audit records had no private code or QR field. |
| DC-000066 and DC-000067 | External carrier and reverse transfer. No application code could be revealed. The document reference was absent from standard views in transit. Wrong reference and legacy slip-only receipt were refused. Correct references posted both transfers. |
| DC-000068 | The source display hid the secret after about 45 seconds in Chrome. An explicit second reveal returned the same valid pickup credential. Cancelling the transfer released the reservation once. |
| DC-000069 | After removing the initial reveal button, opening the authorized detail displayed digits and QR automatically at both stages. The list did not fetch a code. QR decoding, timed hiding, redisplay, wrong-code refusal and one receipt credit passed on Web. |

The test decoded rendered QR images rather than using physical cameras. Native device operation remains unverified. These checks do not establish protection against someone sharing a screenshot or deliberately revealing a code to the wrong person.

FR-LOG-02 / UR-10 / TC-17. [Transfer plan](../c48-inter-warehouse-transfer-plan.md) and [Logistics contract](04-logistics-api.md).

## Environment and scope

Local headless Chrome through Web port 5174, separate authenticated browser contexts, main C48 APIs and PostgreSQL. The browser used real commands and manual slip codes. The concurrency check called the local APIs directly. The network test deliberately dropped a real committed dispatch reply and switched a browser context offline before receipt. No reset or ledger deletion. All quantities, carrier names, plates and losses below are test data. These are local records, not production transfers.

## Results

| Slip | Test and expected outcome | Observed |
| --- | --- | --- |
| DC-000008 | Attempt invalid quantities, a duplicate item, double-click create, issue 3 of 4, reject first team, reassign, try another code and report pickup of 2. Repeat dispatch and receipt in stale tabs. | One request created. Wrong code blocked. A discrepancy kept the state ACCEPTED. Reopening incorrectly suggested 3. Old dispatch and receipt were refused with 409. Test resumed on the same slip after harness corrections. |
| DC-000009 | External carrier, missing handover reference, lost dispatch response, retry, offline receipt and reload | Required reference blocked empty submission. The committed dispatch replayed successfully. No credit offline. Exactly one issue and one receipt of 1 after reconnection. |
| DC-000010 | Rerun the entire internal test after fixing recount defaults and stale-tab recovery | Chrome retained 2 until explicitly changed to 3. Both warehouses saw the simulated plate. A different team lost access after rejection. Two stale tabs received 409 and the UI directed the user to reopen the updated record. One debit of 3, one credit of 1, one damaged, one missing. Manager reconciled. |
| DC-000011 and DC-000012 | Reserve 0.5 kg on each slip, concurrently assign the same team, race accept against reject and try access from an unrelated warehouse | Exactly one assignment succeeded. The other returned 409. Accept succeeded and the obsolete rejection returned 409. Unauthorized seen and dispatch calls returned 404. Both cancelled before departure. Each held and released 0.5 kg exactly once. |
| DC-000013 | Open the Hàng Bạc water alert by keyboard, change 22 to 1, dispatch through an internal team, watch the destination without reloading | The prefill did not reopen on reload. One badge appeared about 9.5 s after issue and returned about 13.9 s after arrival, including browser observation time. Opening the slip cleared it. The warehouse received one bottle. |

Post-run checks found zero team duties and zero pending releases. The demo team plate was restored to its original empty value. The transfer retains its assignment snapshot. Bottled water on hand changed from 254 to 246 at the source, 505 to 508 in Huế and 2 to 3 at Hàng Bạc. The difference is two damaged and two simulated missing bottles across the two discrepancy tests. No bottled water remained reserved at these warehouses.

## Reproduction and limits

1. Use local destination and source staff, a SYSTEM manager, a SYSTEM coordinator and two available APP leaders. Choose active inventory with adequate free stock. Record balances before acting.
2. Follow the table in order with fresh slips. Open the same action in two tabs before submitting one. Confirm the other is stale and compare actual movements by transfer line. Compare individual counts in the slip and audit history.
3. Run the Web tests and build, plus Mobile TypeScript. The Web suite passed 220 tests. Independently decoded a rendered QR on four existing screenshots at 375, 768, 1280 and 1920 px using the installed ZXing reader. Physical camera and native device behavior remain unverified. Road routing was not verified against a live road service.
4. These results cover the transfer flow only. They do not supersede the earlier failures in the separate backend operational script suite.

## Multi-source follow-up · 500 raincoats

Local Web port 5174, actual C48 API containers and primary databases. The public request was left untouched. Distances used the PostGIS estimate. The local campaign snapshot differs from the hosted demo.

| Case | Observed |
| --- | --- |
| DC-000014 to DC-000020 | When every eligible source held 80, opening the manager form proposed six shares of 80 and one of 20. Submitting twice and attempting a stale tab submission produced only seven slips. The stale tab received 409. One internal and six documented external handovers credited 500 at Huế, increasing stock from 80 to 580. Separate reverse transfers returned the demo quantities. |
| DC-000028 group | After rebuilding Web and all three services and restarting Vite, changed the last source from Hải Phòng to Khánh Hòa and changed 80/20 to 70/30. Verified seven selected slips in PostgreSQL, including 30 for Khánh Hòa and none for Hải Phòng. Selecting a duplicate was unavailable. Adding, removing and restoring rows worked. |
| DC-000035 and DC-000036 | A competing reservation reduced one source from 80 to 10. Submission returned 409 without splitting the stale request. Reopening recomputed the missing share. A request for 9,999 showed a shortage and disabled submission. One click cancelled each eligible slip with no second dialog and released held stock. |
| HTTP validation | Same source twice, destination as source, in-zone source, unknown or duplicate item, fractional raincoat, under/over totals, insufficient stock and wrong role were rejected. A mixed request for 100 raincoats and 0.5 kg of rice succeeded with three sources. Replay preserved the same group. A source decline and reallocation moved only its 20 raincoats. |
| DC-000043 to DC-000047 | Inputs 1, 81, 161 and 500 produced 1, 2, 3 and 7 prefilled rows. Changing items preserved edits, validation covered the entire request and restoring defaults cleared manual changes. |
| DC-000048 to DC-000054 | Final rebuilt Web run with editable warehouse dropdowns. Replaced Hải Phòng with Khánh Hòa and confirmed 70 + 5 × 80 + 30. All seven receipts reached RECEIVED, totaling 500 with no loss. The local demo was replenished by seven reverse transfers. PostgreSQL confirmed all 27 demo balances at 80, no reservations for raincoats, no pending team releases and no remaining team duties. |

The option list aligned within 1 px of the control at viewport widths 375, 768, 1280 and 1920. The final Web suite passed 229 tests. All 19 targeted Logistics tests passed. The Compose environment and OpenAPI checks passed.
