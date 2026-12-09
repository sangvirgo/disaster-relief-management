# Direct associations and interaction rounds — 2026-12-09

Report-only follow-up to the owner's rejection of shared UC connector buses and tiny activation rectangles.

- Diagram 3.6 uses one column of use cases and direct actor-to-use-case lines. Authenticated actors stay on the left; guest actions occupy a separate corner. The simple actor generalization spine is preserved. All prior user-facing goals and UC identifiers remain.
- Diagrams 3.9–3.11 have three browser activations and three API activations, corresponding to the three user-driven functional rounds. Intermediate returns and immediately following actions stay inside their round. The one-message square-like bars are removed.
- Diagram 3.8 already has two substantial browser activations and three substantial API intervals, so it has no micro-bars to merge. Database query/result rectangles remain distinct.
- Closed black borders, transparent message labels, and redraw ordering are preserved. No application code or database data changed.

Verified by XeLaTeX builds, source checks of activation counts and gaps, `git diff --check`, and full-page rendered inspection of 3.6 and the three affected sequences. This follow-up supersedes the earlier activation counts and UC association routing in `design-review-20261209-b.md`.

Static PDF scope: UI detector, keyboard, responsive modes and runtime performance are not applicable.
