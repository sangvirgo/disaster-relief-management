# Targeted diagram refinement — 2026-12-09, second follow-up

Applied `unslop-anything` treatment to static report diagrams 3.5–3.12, limited to the owner's identified presentation defects. The record stays under `report/` because the owner limited edits to the report.

- 3.5: a single fixed-height header grid gives all four lanes identical top/bottom coordinates and one stroke per shared border. Text boxes do not draw their own borders, so a two-line label cannot change the header height or darken an edge.
- 3.6: authenticated actors share the left side with a short local generalization spine; team leader specializes volunteer vertically. Guest functionality occupies a separate upper corner. Short association branches replace inherited links around the top of the full diagram. Existing goals and UC identifiers remain represented.
- 3.7: the generic actor's common-function connector descends from its feet; its label moves beside the actor to leave this line unobstructed.
- 3.8–3.11: browser activations are separate send/receive processing intervals, with visible gaps while waiting. API processing intervals are also separated around query waits. Database activations remain paired query/result spans. Every rectangle has a white interior and a complete black outline redrawn after labels; message labels remain transparent.
- 3.12: request data, mission specialization and team specialization occupy separated columns and rows. Shared inheritance stems have one hollow triangle; association multiplicities sit away from class borders. Long field identifiers use separate lines instead of hyphenation.

Verification uses XeLaTeX and full-resolution Poppler renders, including the four sequence pages. The UI detector, responsive modes, keyboard interaction and performance profiling do not apply to static TikZ/PDF assets. Application code, database state and the previously corrected ERDs are unchanged.

Review renders: `tmp/report-diagram-review-20261209-b/`. Editable source: the diagram `.tex` files plus the 3.5 swimlane in `main.tex`.

Completed checks: two final XeLaTeX runs; `git diff --check`; full-resolution review of all eight changed diagrams. Browser activation counts are 2, 8, 7 and 6 respectively, each drawn as an independent closed rectangle. Independent visual review confirmed equal lane headers, a separate guest corner and left-aligned authenticated actors in 3.6, a straight downward user connector in 3.7, segmented black execution rectangles, and no class-box/connector collisions in 3.12. The existing outer inheritance route of 3.7 is intentionally retained: the owner described that layout as good and requested only its user-to-common-functions connector be straightened. No new diagram overflow warnings were found; the pre-existing Chapter 2 comparison-table warning remains.
