# Rater label files

One CSV per rater, named `<rater_id>.csv` (for example `rater1.csv`), in this folder. Start from `template.csv`.

Format (header required, UTF-8, one row per case, all 120 cases):

```
case_id,label,note
C-001,P1,"water at roof, 2 children"
C-002,INSUFFICIENT,"no location of danger"
```

- `case_id`: `C-001` … `C-120`, as in `../priority-cases.json`.
- `label`: exactly one of `P1`, `P2`, `P3`, `P4`, `INSUFFICIENT`. Criteria are in `../priority-protocol.md`.
- `note`: optional short reason; quote it if it contains a comma.

Rate blind: do not look at system output, other raters' files, or discuss. Do not edit `priority-cases.json`.
