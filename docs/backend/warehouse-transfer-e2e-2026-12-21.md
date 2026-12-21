# Transfer E2E evidence · 2026-12-21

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
