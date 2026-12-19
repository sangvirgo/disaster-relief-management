# Proposal: score relief SOS priority independently of rescue

**Status** · Proposal for the Reliva demo, not implemented. Weights and cases are test material, not validated for field triage. Revised 2026-12-19 after a code review of the first draft (changes listed in section 9).

**Decision summary**

- After the intake split (`request-branch.ts`), each branch is assessed with the rubric for its own need. A relief branch is never scored by the rescue rules or the rescue rubric.
- The AI extracts facts (items, shortage, supply access, evidence). The backend validates them and computes the score. The coordinator still sets the official priority. AI never sets a priority or dispatches.
- The citizen flow is unchanged. Coordinators additionally see the citizen's own item text (`relief_items_text`) verbatim in the queue and the SOS detail, because today it is stored but never shown.
- An incomplete relief report still gets a floor suggestion, but cannot be fast-tracked.

## 1. Why the current scoring fails for relief

A relief child inherits the parent's `description`. Three things then score it as if it were the rescue branch:

1. **Rules engine.** `scoreRequestRisk` (`ai-risk.ts`) scans the description. "sập nhà … mắc kẹt" adds 80 (`CATASTROPHIC_TRAPPING`), and flooding or being trapped adds 25.
2. **AI rubric.** `ai-rubric.ts` scores threat, escape, trend and weather. Shortage is worth at most 5 points.
3. **Merge.** `assessFastTrack` keeps the more urgent of the rules and AI levels, so the inherited rescue signal always wins.

Result: blankets for people trapped by smoke are suggested P1, while three days without water scores P2. In the offline benchmark (section 7.2), the relief branch matched the expected priority in 4 of 8 cases with today's scoring.

The relief branch also loses the citizen's words. `relief_items_text` is copied to the child, but:

- the queue API does not return it;
- the detail only exposes `supply_categories` (`WATER` or `FOOD`);
- the AI input (`loadAssessmentFacts`) does not include it.

## 2. What a relief branch reads

| Field | Use |
|---|---|
| `relief_items_text` | Requested goods, verbatim. Primary item source. If empty, items explicitly stated in `description` are used. |
| `description` | Evidence for shortage, timing and supply access only. Rescue wording ("mắc kẹt", "ngạt khói") adds no relief points unless it states a supply effect, for example "cầu sập nên không nhận được hàng". |
| `incident_category_code` | Context. It adds no points. |
| `people_affected`, `children_count`, `elderly_count` | Stored counts. Unknown stays unknown. |
| `needs_rescue`, `needs_relief_supplies` | Select the rubric and the prompt. |

Do not send: phone numbers, tracking codes, exact coordinates, the rescue branch's P, its AI result, or `reporter_declared_danger`. A relief child never carries that flag. PII is stripped from both text fields with the existing `sanitizeAiDescription`.

### Extracted facts (internal schema)

```json
{
  "items": [
    { "name": "Mì tôm", "category": "FOOD", "shortage": "DEPLETED", "evidence": "Đã hết mì tôm." },
    { "name": "nước uống", "category": "WATER", "shortage": "LOW", "evidence": "Nước uống còn đủ 2 ngày." }
  ],
  "supply_access": "NORMAL",
  "access_evidence": "Đường tiếp tế bình thường."
}
```

- `category`: `WATER | MEDICINE | FOOD | INFANT_FOOD | SHELTER | HYGIENE | HOUSEHOLD | UNKNOWN`. `WATER` and `FOOD` reuse the existing `StatedSupplyCategory` codes.
- `shortage`: `DEPLETED | UNDER_24H | SHORT | SUFFICIENT_RESERVE | UNKNOWN`.
- `supply_access`: `ISOLATED | DISRUPTED | DIFFICULT | NORMAL | UNKNOWN`.
- Each `evidence` value must be a substring of the sanitized text, otherwise that fact is treated as `UNKNOWN`.
- Negation and timing:
  - "chưa hết nước" is not `DEPLETED`.
  - "hôm qua hết, hôm nay đã được tiếp tế" uses the current state.
  - Never infer what remains from the requested quantity.

## 3. Relief rubric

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

**Reserve exception.** P4 is suggested only when every requested item is a confirmed reserve and nothing in the report contradicts that. Items are scored independently: when water is a reserve and rice is depleted, the rice score decides.

**Unknown items.** Goods whose use cannot be determined get `UNKNOWN` and need coordinator review. They are never scored as household items. Stock levels and warehouse distance belong to Logistics supply planning, not to priority.

## 4. Missing facts: floor suggestion, no fast-track

Citizens usually write only the goods, for example "1 kí gạo". Shortage and access are then unknown. The first draft returned "Chưa đủ dữ kiện chọn P" whenever a missing fact could change the band. In the benchmark, that would have hidden the suggestion on half the relief SOS, including this one.

Revised rule (the coordinator UI already has these chips):

1. Compute the score twice, filling every missing fact with its lowest valid value (min) and its highest (max). An unknown B counts as `SHORT` (10) at minimum: a request implies at least a partial shortage, unless the text says the goods are a reserve.
2. If no item has a known category, set `suggestion_confidence = LOW` ("Chưa đủ dữ kiện chọn P") and suggest nothing.
3. Otherwise suggest the band of the min score ("Gợi ý P…").
4. If the max score lands in a higher band, set the fast-track blocker `INSUFFICIENT_DATA` ("Cần rà soát kỹ"). The explanation says what would raise it, for example "Có thể lên P1 nếu xác nhận bị cô lập."
5. If one item already reaches P1 with complete evidence, another item's unknowns do not block it.

Example: "1 kí gạo", 3 adults, access unknown. Min = 25 + 10 + 0 + 0 + 0 = 35, so the suggestion is P3. Max = 25 + 30 + 20 = 75, so the result is P3 with "Cần rà soát kỹ".

## 5. Pipeline

1. **Rules.** `scoreRequestRisk` and its v3 rule advisory run only on rescue branches. A relief branch gets a relief rule pass instead: it reuses `statedSupplyTerms` and the shortage and decline markers in `stated-supply-categories.ts`, and outputs facts in the section 2 schema.
2. **AI.** The relief prompt extracts facts only. The backend validates the structure, the enum values and the evidence substrings. Model-set scores or priorities are ignored. Ollama output passes the same validation and is stored as a fallback result.
3. **Merge per fact.** A fact found by both rules and AI is counted once. The AI may fill a fact the rules left unknown. If the rules and the AI conflict on a fact, it is unknown and the report needs review. The higher value is never chosen to settle a conflict. This replaces the "AI may only raise the level" merge for relief branches; rescue keeps that merge.
4. **Score** per section 3 and section 4. Write the result to the existing advisory and fast-track fields so the queue, the detail and fast-track show the same result. Never write the official priority.
5. **Rescue branch.** When a branch has `needs_relief_supplies = false`, the rescue rubric's `supplies` item is set to `null` (not scored). The relief branch scores goods now, so counting them on rescue too would count them twice.

   Side effect: in the benchmark, the newborn case drops from 49 to 44 (P2 to P3). Fix: count an infant (or a sick person who needs medicine) as vulnerable on the rescue branch. This needs a rescue rubric change agreed with whoever owns `ai-rubric.ts`.

## 6. Re-assessment and cost

- Add `relief_items_text` to `assessmentFields` and to the hash input in `aiAssessmentHash`. A supplement that changes only the goods then re-runs the relief branch.
- Adding the field changes every hash, so all existing advisories become stale once. Relief results from the old shared scorer are discarded. A priority already confirmed by a coordinator is never overwritten.
- An official-P change alone triggers no AI call.

| Case | Rescue call | Relief call | Logistics extraction (existing) |
|---|---:|---:|---:|
| Rescue only | 1 | 0 | 0 |
| Relief only | 0 | 1 | 1 |
| Both needs | 1 | 1 | 1 |
| Goods edited | 0 | 1 | 1 |

The first draft omitted the Logistics need-extraction sweep (`need-extraction-sweep.service.ts`). It already sends `relief_items_text` to Gemini to map catalog items, and it shares the daily Gemini quota.

**Open:** merging the two extractions. Response would own the priority facts and Logistics the catalog mapping, and both read the same text. Keeping them separate respects the database ownership boundary but doubles the cost per relief SOS. No cost or latency has been measured.

## 7. Test cases

### 7.1 Rubric cases

All cases are synthetic. Default: 4 adults with normal access, unless the row says otherwise. Expected results, not measurements.

| ID | Facts | A + B + C + D + E | Expected |
|---|---|---|---|
| R01 | Water depleted, isolated | 30 + 30 + 20 + 0 + 0 = 80 | P1 |
| R02 | Noodles depleted, 5 people with children | 25 + 30 + 0 + 5 + 3 = 63 | P2 |
| R03 | Water left for 2 days | 30 + 10 + 0 + 0 + 0 = 40 | P3 |
| R04 | Reserve blankets | 15 + 0 + 0 + 0 + 0 = 15 | P4 |
| R05 | Water for a week, reserve only | 30 | P4 (reserve exception) |
| R06 | "Nhà bị ngập", noodles and water, nothing else | min 40, max 80 | P3, blocked from fast-track |
| R07 | Rice depleted, water 2 days | Rice 55, water 40 | P2 (rice) |
| R08 | R03 + "sập nhà, mắc kẹt" | 40 | Still P3; the rescue branch carries the threat |
| R09 | Water depleted, access unknown | min 60, max 80 | P2, blocked from fast-track |
| R10 | Water depleted, route disrupted | 30 + 30 + 15 + 0 + 0 = 75 | P2 (see open question) |
| R11 | Noodles depleted, route disrupted, 10 people | 25 + 30 + 15 + 0 + 6 = 76 | P1 |
| R12 | "1 kí gạo", 3 adults, nothing else | min 35, max 75 | P3, blocked from fast-track |
| R13 | Infant formula depleted, normal access, 5 people | 30 + 30 + 0 + 5 + 3 = 68 | P2 |
| R14 | Item category unknown | — | LOW, no suggestion |

Also test:

- the boundary pairs 19/20, 44/45 and 75/76;
- that changing only the rescue P leaves the relief result unchanged;
- that editing only the goods refreshes the relief result;
- a Gemini failure, an Ollama structure error and negated facts;
- that the label is the same in the queue, the detail and the verify form.

**Open policy question (R10 against R11).** Depleted water with a disrupted route is P2 for 4 adults, but depleted noodles with a disrupted route is P1 for 10 people. Scale outweighs the item. Options: keep it, or set a P1 floor for depleted `WATER` or `MEDICINE` combined with `DISRUPTED` or worse access.

### 7.2 Offline benchmark (2026-12-19)

The benchmark has 8 synthetic SOS with both needs. Rubric selections were labelled by hand, so it tests the formula, not the model. It made no AI calls and no database writes.

| Formula | Rescue in expected range | Relief in expected range |
|---|---:|---:|
| Current shared rubric | 8/8 | 4/8 |
| Split (an earlier relief weight set, not section 3; rescue without `supplies`) | 7/8 | 8/8 |

The relief benchmark should be rerun with the section 3 weights before implementation. The one rescue miss is the newborn case (44, one point under P2). It is handled in step 5 of section 5.

A live Gemini run of R01–R14 and these 8 cases has not been done.

## 8. UI changes (display only)

| Place | Change |
|---|---|
| Citizen Web and Mobile | None. |
| Coordinator queue | A relief row shows the first ~40 characters of `relief_items_text` under the "Cứu trợ" chip, with the full text on hover. Suggestion chips stay as they are today. |
| SOS detail | A "Hàng người dân yêu cầu" block shows the verbatim text next to the recognised categories. The explanation names each item's shortage and access evidence, and what is still missing. |
| Verify and dispatch | Unchanged. No score table, no new dialog, no new button. |

API: add `relief_items_text` to the queue item and the request detail for relief branches. The read permission is the same as for `description`.

## 9. Changes from the first draft

1. Section 1: names the rules engine and the max-merge as the cause of the P1 suggestion on relief children. Swapping the AI rubric alone would not fix it.
2. Section 4: replaces "no suggestion when a fact is unknown" with a floor suggestion that is blocked from fast-track, so typical goods-only reports still get a P.
3. Section 5: removes the `supplies` item from the rescue branch and records the resulting newborn regression.
4. Section 6: adds the existing Logistics Gemini extraction to the cost table.
5. Section 2: aligns the category codes with `StatedSupplyCategory`. Section 3: moves infant formula from 25 (food) to 30, with water and medicine.
6. Section 8: shows the citizen's goods text to coordinators, which the first draft's "keep the UI unchanged" left hidden.
7. Section 7: adds cases R12–R14, the open R10/R11 question and the benchmark results.

## 10. Code touch points

- `backend/apps/response/src/requests/request-branch.ts`, `request-intake.service.ts`: the split and the per-branch advisory queue.
- `backend/apps/response/src/ai/ai-risk.ts`, `ai-rubric.ts`, `ai-advisory-input.ts`, `ai-advisory-prompts.ts`: per-need rules, rubric, input, hash and prompt.
- `backend/apps/response/src/operations/request-operations.fast-track.ts`: the per-need merge and the floor and blocker rule.
- `backend/apps/response/src/operations/request-operations.queries.service.ts`: `relief_items_text` in the queue and the detail.
- `backend/packages/technical/src/text/stated-supply-categories.ts`: the relief rule pass.
- `frontend/web/src/features/coordinator/Coordinator.tsx`: the goods text in the queue row and the detail.
- `backend/apps/logistics/src/need-extraction/need-extraction-sweep.service.ts`: the shared quota and the open merge question.
