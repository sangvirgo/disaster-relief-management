# Proposal: score relief SOS priority independently of rescue

**Status** · Applied in the Reliva demo implementation (2026-12-19). Weights and cases are test material, not validated for field triage. The first draft was revised after a code review; section 10 lists what changed.

## Agreed decisions (2026-12-19)

| # | Decision |
|---|---|
| D1 | After the intake split (`request-branch.ts`), each branch is assessed only with the rules and rubric for its own need. A relief branch never passes through `scoreRequestRisk`, the rescue AI rubric or the rescue "more urgent wins" merge. |
| D2 | **Rescue:** the rubric's `supplies` item (0/2/5) is removed for every rescue branch. Its 5 points move into *vulnerable people*, which becomes 0 / 7 / 13 / 20 (was 0 / 5 / 10 / 15). *Scale* (2–10) is unchanged. The threat, escape, trend and weather items, the keyword rules, the merge and the bands are unchanged. |
| D3 | **Relief:** an independent per-item rubric (section 3). Scale stays a criterion. In R10 against R11, the larger group may outrank a smaller group missing a more critical item. The formula stays as written. |
| D4 | **One AI call per relief branch.** Response makes a single call at intake that returns both the priority facts and the raw item lines. Logistics no longer calls Gemini for need extraction. It maps those item lines to its catalog with the alias table and the default bundle (section 5). |
| D5 | **Missing facts:** suggest the floor level and block fast-track when missing facts could raise it (section 4). |
| D6 | **Display only:** coordinators see the citizen's verbatim `relief_items_text` in the queue and the SOS detail. No citizen form change, and no new dialog or button. |
| D7 | The AI extracts facts. The backend validates them and computes the score. The coordinator sets the official priority. The AI never sets a priority or dispatches. |
| D8 | This document is kept in English only. |

## 1. Why the current scoring fails for relief

A relief child inherits the parent's `description`. Three things then score it as if it were the rescue branch:

1. **Rules engine.** `scoreRequestRisk` (`ai-risk.ts`) scans the description. "sập nhà … mắc kẹt" adds 80 (`CATASTROPHIC_TRAPPING`); flooding or being trapped adds 25.
2. **AI rubric.** `ai-rubric.ts` scores threat, escape, trend and weather. Shortage is worth at most 5 points.
3. **Merge.** `assessFastTrack` keeps the more urgent of the rule level and the AI level, so the inherited rescue signal always wins.

As a result, blankets for people trapped by smoke are suggested P1, while three days without water scores P2. In the offline benchmark (section 8), relief matched the expected level in 4 of 8 cases under the current scoring.

The relief branch also loses the citizen's words. `relief_items_text` is copied to the child, but:

- the queue API does not return it;
- the detail exposes only `supply_categories` (`WATER` or `FOOD`);
- `loadAssessmentFacts` does not pass it to the AI.

## 2. Rescue rubric change (D2)

| Item | Current | Agreed |
|---|---|---|
| `supplies` | 0 / 2 / 5 | Removed. Shortage is scored on the relief branch. |
| Vulnerable people (children + elderly: 1 / 2–3 / ≥4) | 5 / 10 / 15 | **7 / 13 / 20** |
| Scale | 2 / 4 / 6 / 8 / 10 | Unchanged |
| Threat, escape, trend, weather, P1 floor at threat 35 | — | Unchanged |

The maximum total stays 100. In `gradeRubric`, `supplies` leaves the rubric keys, the schema and the prompt for rescue branches. `supported` then checks threat, escape and trend only.

Tests to update:

- `ai-rubric.spec.ts`;
- `ai-advisory-quality.live.spec.ts` (`rising-water` expects `vulnerable` 20 instead of 15);
- the `ai-advisory.service.spec.ts` fixtures that score supplies.

Bump the prompt version so old results are recognised as made with the previous prompt.

## 3. Relief input and rubric

### 3.1 Input

| Field | Use |
|---|---|
| `relief_items_text` | Requested goods, verbatim. Primary item source. If empty, items explicitly stated in `description` are used. |
| `description` | Evidence for shortage, timing and supply access only. Rescue wording ("mắc kẹt", "ngạt khói") adds no relief points unless it states a supply effect, for example "cầu sập nên không nhận được hàng". |
| `incident_category_code` | Context. It adds no points. |
| `people_affected`, `children_count`, `elderly_count` | Stored counts. Unknown stays unknown. |
| `needs_rescue`, `needs_relief_supplies` | Select the rubric and the prompt. |

Do not send:

- phone numbers, tracking codes or exact coordinates;
- the rescue branch's P or its AI result;
- `reporter_declared_danger` (a relief child never carries it).

Strip PII from both text fields with `sanitizeAiDescription`.

### 3.2 Rubric

Score each item i as **Sᵢ = min(100, Aᵢ + Bᵢ + C + D + E)**. If access applies to one item only, add C to that item only. The SOS score is the highest Sᵢ. Item scores are never summed.

| Factor | Evidence | Points |
|---|---|---:|
| A · Category | Drinking water, essential medicine, infant formula | 30 |
| | Food | 25 |
| | Blankets, warmth, shelter items | 15 |
| | Hygiene | 10 |
| | Ordinary household items | 5 |
| B · Shortage | Depleted | 30 |
| | Runs out within 24 h | 20 |
| | Short but usable (for example 2 days left) | 10 |
| | Confirmed sufficient, reserve request | 0 |
| C · Supply access | Completely isolated, cannot receive goods | 20 |
| | Route disrupted, isolation not confirmed | 15 |
| | Difficult but still receiving | 8 |
| | Normal | 0 |
| D · Vulnerable people | Children present +5, elderly present +5 | 0–10 |
| E · Scale | 1–4 / 5–9 / 10–19 / 20+ people | 0 / 3 / 6 / 10 |

Bands are the same as for rescue: **76–100 P1 · 45–75 P2 · 20–44 P3 · 0–19 P4**.

**Reserve exception.** P4 is suggested only when every requested item is a confirmed reserve and nothing contradicts that. Items are scored independently: if water is a reserve and rice is depleted, the rice score decides.

**Unknown items.** Goods whose use cannot be determined get `UNKNOWN` and need coordinator review. They are never scored as household items. Stock levels and warehouse distance belong to Logistics supply planning, not to priority.

## 4. Missing facts (D5)

1. Compute the score twice: once with every missing fact at its lowest valid value (min), once at its highest (max). An unknown B counts as `SHORT` (10) at minimum, because a request implies at least a partial shortage unless the text says it is a reserve.
2. If no item has a known category, set `suggestion_confidence = LOW` ("Chưa đủ dữ kiện chọn P") and make no suggestion.
3. Otherwise suggest the band of the min score ("Gợi ý P…").
4. If the max score falls in a higher band, add the fast-track blocker `INSUFFICIENT_DATA` ("Cần rà soát kỹ"). The explanation names what would raise the level, for example "Có thể lên P1 nếu xác nhận bị cô lập."
5. If one item already reaches P1 with complete evidence, unknowns on another item do not block it.

Example: "1 kí gạo", 3 adults, access unknown. Min = 25 + 10 + 0 + 0 + 0 = 35 (P3), max = 25 + 30 + 20 = 75 (P2). Result: P3 with "Cần rà soát kỹ".

## 5. One AI call for priority and items (D4)

### 5.1 Today

| Step | Service | When | Input |
|---|---|---|---|
| Priority advisory | Response | At intake (`SUBMITTED`) | Description and counts |
| Need extraction | Logistics (`need-extraction-sweep.service.ts`) | After verification (`VERIFIED`, `TRIAGED`, `DISPATCHED`, `IN_PROGRESS`) | `relief_items_text` or the approved description, plus the Logistics catalog and norms |

A both-needs report therefore costs three model calls: rescue, relief priority, and need extraction. Both relief calls read the same text.

### 5.2 Agreed flow

1. **Response, at intake:** one relief call with one structured schema. It returns:
   - the priority facts (section 3);
   - the item lines: name as written, category, quantity and unit text as written, and evidence;
   - access facts.

   The backend validates the schema, the enums and the evidence substrings. Ollama output passes the same validation and is labelled as a fallback.
2. **Merge with the relief rules.** A relief rule pass reuses `statedSupplyTerms` and the shortage and decline markers in `stated-supply-categories.ts`.
   - A fact found by both the rules and the AI is counted once.
   - The AI may fill a fact the rules left unknown.
   - If the two conflict on a fact, it becomes unknown and needs review. The higher value is never chosen.
3. **Score** with sections 3 and 4. Write the result to the existing advisory and fast-track fields, so the queue, the detail and the verify form show the same result. Never write the official priority.
4. **Handover to Logistics.** The validated item lines are stored with the advisory and returned by the existing supply-candidates integration (`supply-candidates.service.ts` → `response-supply-candidates.client.ts`) for the branch's `work_cycle`. Logistics reads no Response table, and Response never reads the Logistics catalog.
5. **Logistics, after verification:** the sweep takes the item lines and maps them to catalog items with the alias table and the norms. Unmatched or ambiguous lines fall back to the default bundle, which is today's no-Gemini path. The sweep stops calling Gemini, so `takeDailyGeminiCall` is no longer used for need extraction. Quantities follow the existing norms. Supply requests still need human confirmation as today.
6. **Re-run.** If the coordinator corrects the description, the needs or the goods while verifying, or an accepted supplement changes them, the relief branch is assessed once more. Logistics uses the item lines for the current `work_cycle` and verification revision.

### 5.3 Calls per report

| Case | Rescue call | Relief call (priority + items) | Logistics Gemini |
|---|---:|---:|---:|
| Rescue only | 1 | 0 | 0 |
| Relief only | 0 | 1 | 0 |
| Both needs | 1 | 1 | 0 |
| Goods edited or corrected at verification | 0 | 1 | 0 |
| Official P changed only | 0 | 0 | 0 |

The table assumes the first call succeeds. A retry or an Ollama fallback adds calls. No cost or latency has been measured.

**Trade-off accepted.** Today Gemini sees the Logistics catalog. Matching by alias is weaker for unusual item names, which then fall back to the default bundle more often. The catalog and norms stay inside Logistics, which keeps the database ownership boundary.

### 5.4 Freshness

- Add `relief_items_text` to `assessmentFields` and to the `aiAssessmentHash` input. A supplement that changes only the goods then re-runs the relief branch.
- Adding the field changes every hash once, so existing advisories become stale. Old shared-scorer results on relief branches are discarded.
- A priority already confirmed by a coordinator is never overwritten.

## 6. UI (D6)

| Place | Change |
|---|---|
| Citizen Web and Mobile | None. |
| Coordinator queue | A relief row shows the first ~40 characters of `relief_items_text` under the "Cứu trợ" chip, with the full text on hover. The existing suggestion chips stay ("Gợi ý P…", "Chưa đủ dữ kiện chọn P", "Cần rà soát kỹ"). |
| SOS detail | A "Hàng người dân yêu cầu" block shows the verbatim text and the extracted items. The explanation names each item's shortage and access evidence, and what is still missing. |
| Verify and dispatch | Unchanged. |

API: add `relief_items_text` to the queue item and the request detail for relief branches. It uses the same read permission as `description`.

## 7. Rubric test cases

All cases are synthetic. Default: 4 adults and normal access, unless the row says otherwise. Expected results, not measurements.

| ID | Facts | A + B + C + D + E | Expected |
|---|---|---|---|
| R01 | Water depleted, isolated | 30 + 30 + 20 + 0 + 0 = 80 | P1 |
| R02 | Noodles depleted, 5 people with children | 25 + 30 + 0 + 5 + 3 = 63 | P2 |
| R03 | Water left for 2 days | 30 + 10 + 0 + 0 + 0 = 40 | P3 |
| R04 | Reserve blankets | 15 + 0 + 0 + 0 + 0 = 15 | P4 |
| R05 | Water for a week, reserve only | 30 | P4 (reserve exception) |
| R06 | "Nhà bị ngập", noodles and water, nothing else | min 40, max 80 | P3, fast-track blocked |
| R07 | Rice depleted, water 2 days | Rice 55, water 40 | P2 (rice) |
| R08 | R03 + "sập nhà, mắc kẹt" | 40 | Still P3; the rescue branch carries the threat |
| R09 | Water depleted, access unknown | min 60, max 80 | P2, fast-track blocked |
| R10 | Water depleted, route disrupted | 30 + 30 + 15 + 0 + 0 = 75 | P2 (kept, D3) |
| R11 | Noodles depleted, route disrupted, 10 people | 25 + 30 + 15 + 0 + 6 = 76 | P1 (kept, D3) |
| R12 | "1 kí gạo", 3 adults, nothing else | min 35, max 75 | P3, fast-track blocked |
| R13 | Infant formula depleted, normal access, 5 people | 30 + 30 + 0 + 5 + 3 = 68 | P2 |
| R14 | Item category unknown | — | LOW, no suggestion |

Also test:

- the boundary pairs 19/20, 44/45 and 75/76, for relief and for the new rescue vulnerable weights;
- that changing only the rescue P leaves the relief result unchanged;
- that editing only the goods refreshes the relief result and the Logistics item lines;
- a Gemini failure, an Ollama structure error and negated facts;
- that Logistics maps item lines without calling Gemini and falls back to the default bundle for unknown names;
- that the queue, the detail and the verify form show the same label.

## 8. Offline benchmark (2026-12-19)

The benchmark has 8 synthetic SOS with both needs. Rubric selections and relief facts were labelled by hand, so it tests the formulas, not the model. It made no AI calls and no database writes. The expected levels are the reviewer's judgement.

| Case | Rescue: expected | Current | Agreed (D2) | Relief: expected | Agreed (sections 3–4) |
|---|---|---|---|---|---|
| Roof, rising water, + 1 kg rice | P1 | 83 P1 | 84 P1 | P2/P3 | 48–88 → P2, blocked |
| Road cut, no water 3 days, 2 children + 2 elderly | P2/P3 | 51 P2 | 51 P2 | P1 | 88 → P1 |
| Insulin running out, isolated | P2 | 52 P2 | 49 P2 | P1/P2 | 75 → P2 |
| Trapped by smoke, + blankets | P1 | 76 P1 | 76 P1 | P4 | 25–65 → **P3**, blocked |
| Shelter, food for tonight, 20 people | P3 | 30 P3 | 28 P3 | P3 | 45–85 → **P2**, blocked |
| Newborn, formula out | P2 | 49 P2 | 46 P2 | P1/P2 | 68–88 → P2, blocked |
| House collapsed, 2 trapped, + water | P1 | 76 P1 | 76 P1 | P3 | 40–80 → P3, blocked |
| Safe house, 1 kg rice | P4 | 6 P4 | 4 P4 | P3/P4 | 35–55 → P3, blocked |
| **In expected range** | | 8/8 | **8/8** | | **6/8** (current scoring: 4/8) |

Findings:

- With the D2 weights the newborn case stays at P2 (46). Removing `supplies` without moving the points would have given 44 (P3).
- Both relief misses come from the D5 floor ("unknown B counts as SHORT"):
  - blankets for 4 people get P3 instead of P4;
  - dinner for 20 sheltered people gets P2 instead of P3.

  Both are blocked from fast-track, so a coordinator reviews them.
- 6 of 8 relief branches are blocked from fast-track, because citizens rarely state supply access.

A live Gemini run of R01–R14 and these 8 cases has not been done.

## 9. Open questions

1. **Relief D.** Keep the flat +5 for children and +5 for elderly, or switch to a count-based scale like rescue?
2. **D5 floor for low-criticality goods.** Should an unknown shortage on shelter, hygiene or household items count as 0 instead of 10, so that blankets can be P4? Section 8 shows the effect.
3. **Fast-track blocking rate.** If most relief branches end up blocked in the demo, consider an `UNKNOWN` access default taken from campaign-level isolation data. No such data exists today.

## 10. Changes from the first draft

1. Names the rules engine and the max-merge as the cause of the P1 suggestion on relief children (section 1).
2. Replaces "no suggestion when a fact is unknown" with a floor suggestion that blocks fast-track (D5).
3. Rescue: removes `supplies` and moves its 5 points into vulnerable people (D2).
4. Merges relief priority and item extraction into one Response call. Logistics need extraction stops calling Gemini (D4).
5. Aligns the category codes with `StatedSupplyCategory` and moves infant formula to 30.
6. Shows the citizen's goods text to coordinators (D6).
7. Adds cases R12–R14, keeps R10/R11 by decision (D3) and adds the benchmark.

## 11. Code touch points

- `backend/apps/response/src/requests/request-branch.ts`, `request-intake.service.ts`: the split and the per-branch advisory queue.
- `backend/apps/response/src/ai/ai-rubric.ts`, `ai-risk.ts`, `ai-advisory-input.ts`, `ai-advisory-prompts.ts`, `ai-advisory.service.ts`: the per-need rubric, rules, input, hash, prompt and schema.
- `backend/apps/response/src/operations/request-operations.fast-track.ts`: the per-need merge, the floor and the blocker.
- `backend/apps/response/src/operations/request-operations.queries.service.ts`: `relief_items_text` and the item lines in the queue and the detail.
- `backend/apps/response/src/supply-candidates/supply-candidates.service.ts`, `backend/apps/logistics/src/integrations/response/response-supply-candidates.client.ts`: the item-line handover.
- `backend/apps/logistics/src/need-extraction/need-extraction-sweep.service.ts`: alias mapping without Gemini.
- `backend/packages/technical/src/text/stated-supply-categories.ts`: the relief rule pass.
- `frontend/web/src/features/coordinator/Coordinator.tsx`: the goods text in the queue row and the detail.


## 12. Implementation and rollout

Response uses rescue prompt v29, relief prompt v30 and input schema v7. Relief extraction omits off-topic content and displays unclassified items as an unresolved need without quoting them in advice. The original text remains visible in the scoped staff record. Open requests with earlier advisories can be reassessed by the existing backfill. Verification accepts optional corrections to the description and goods text. Coordinators retain control of official priority and dispatch.

The Logistics migration `AddNeedExtractionRevision1797632000000` adds a nullable revision to the sweep log. Response sends an opaque revision derived from the approved report revision and current validated item lines. When it changes, the sweep may replace untouched estimates it generated previously. Coordinator-edited, confirmed and declared needs are preserved. The Logistics catalog, norms and stock remain in Logistics.

The R01–R14 scoring cases use synthetic facts. A live model benchmark and field validation remain outstanding.
