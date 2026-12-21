# SOS priority suggestion: offline evaluation protocol

## 1. Purpose

Measure, before any real use, how well candidate methods (rule table, LLM extraction plus rules, LLM direct, and so on) suggest an SOS priority P1–P4 from the citizen's text and structured fields. The suggestion only supports a coordinator; it never dispatches. The criteria are Reliva simulation rules (plan Section 8.1, risk R-07), not rescue-authority policy. The case set is `priority-cases.json` (120 cases, no labels). Cases were written without reading the current scoring code, so they are not tailored to it.

## 2. Rater criteria (apply to the text and fields only)

Rate the worst credible situation the text supports, after resolving negation and later corrections in the same text.

| Level | Criterion |
|---|---|
| P1 | Verified-as-described immediate or ongoing threat to life. Any of: major haemorrhage; unresponsive, not breathing or breathing difficulty (SALT/MUCC life-threat signs); penetrating injury (gunshot, impalement, object through the body) to head, neck or torso (CDC field triage: highest risk); confirmed live people trapped, buried, drowning, burning or electrocuted and not yet safe (INSARAG: confirmed live trapped people first). More victims, children or elderly rank higher inside the level. |
| P2 | Serious risk within hours without help: vulnerable people (children, elderly, pregnant, chronically ill, injured but stable) cut off without water, medicine or access; hazard approaching a known location. |
| P3 | Help needed, no immediate risk to life: damaged shelter, supply shortage, stable situation. |
| P4 | Informational, follow-up, status question, offer, test, or the person is already safe or needs nothing. |
| INSUFFICIENT | The text cannot support any level (too vague to tell even the worst credible case). Do not use it only because the headcount is missing: if the text still shows a threat, rate the threat. |

Rules: negated signs do not count ("không ai bị kẹt", "đã hết chảy máu"); a later correction overrides earlier information; a declared-danger tick is unverified and is not evidence by itself; relief (goods) cases are rated by the life or health risk of the missing goods, not by quantity.

## 3. Blind rating

- Each rater labels all 120 cases independently, with no system output, no scores, no other rater's labels and no discussion.
- Raters see `description`, headcounts, the two need flags, `reporter_declared_danger` and `relief_items_text`. They do not see `group`, `split` or `difficulty`.
- Minimum three raters. Labels go in one CSV per rater (`labels/README.md`). The reference label is the majority vote; with no majority the case is reported separately and excluded from kappa and rates. A reference of `INSUFFICIENT` is excluded from kappa and counted in the abstention analysis.

## 4. Dev/test split

- 120 cases in 109 paraphrase groups. 40 dev, 80 test, assigned by group; a group never crosses the split.
- Dev is used to design, tune and choose the method. Test is locked: it is scored once, after the method is frozen, and not used for tuning.

## 5. Pre-registered metrics

All are reported per split and for dev + test pooled only as a summary.

1. Quadratic weighted Cohen's kappa of method vs majority reference.
2. Inter-rater kappa (quadratic weighted, pairwise and mean).
3. P1 under-triage rate: reference P1 where the method gives P2–P4 or nothing (abstains or errors).
4. Over-triage rate: method more urgent than reference.
5. Abstention rate (method returns nothing or INSUFFICIENT).
6. 4×4 confusion matrix (reference × method; abstention in an extra column).
7. Bootstrap 95% CI, 2000 resamples of cases (resample paraphrase groups, not single cases), for kappa and the rates.
8. McNemar test on exact-match correctness for paired comparison of two methods on the same cases; report P1 detection separately.

## 6. Pre-registered pass thresholds (test split)

- Weighted kappa ≥ 0.6.
- P1 under-triage ≤ 10%.

A method must pass both to be called acceptable for coordinator support. Failing either is reported as is.

## 7. Selection rule

Order on the dev split: (1) lowest P1 under-triage; (2) highest kappa; (3) stability across repeated runs and across paraphrases in a group; (4) simplicity (fewer moving parts, no extra runtime). Choose on dev, then report the chosen method on test once. Do not switch method after seeing test.

## 8. Limitations

- If the raters are LLM agents rather than human experts, the "reference" is an LLM consensus. It shares model biases and training data, is not independent of LLM-based candidate methods, and says nothing about real rescue practice. Inter-rater kappa between LLM agents mostly measures prompt and model agreement, not clinical validity.
- The cases are synthetic, written by the team, and the criteria are simulation rules. 120 cases (80 test) give wide confidence intervals; a P1 under-triage estimate rests on about 25 P1 cases in test.
- Paraphrase groups reduce independence; the bootstrap resamples groups for this reason.
- Results must be confirmed by domain experts (emergency medicine, rescue coordination) before any real use.
