# Eval output sample

`plugin-eval-output.sample.json` was assembled by hand from the `--json` result
documentation of `claude plugin eval` (https://code.claude.com/docs/en/plugin-evals.md,
section "JSON result") on 2026-12-12. It was **not captured from a run**: a
real capture needs a paid execution of the suite.

What comes from the documentation: `schemaVersion`, `partial`, `partialReason`,
`aggregates.*`, `cases[].name`, `cases[].aggregates.score`,
`cases[].arms.with[].error`, `cases[].arms.with[].aborted`,
`cases[].arms.with[].skippedPaidGraders`, `costUsd`, `durationSeconds`,
`claudeVersion`.

What is assumed (the page does not name it): the per-run field `score` (the page
says "a run's score is the fraction of its graders that passed" and speaks of
"a run that scored 1.0") and the shape of the per-grader entries. The numbers
(scores, cost, duration) are invented.

Task T023 (first paid recording, by the maintainer) replaces this file with real
output and corrects the field-name constants in `scripts/evals_record.py`
(`F_*`, all in one block) if they differ.

Field names confirmed by a refused probe run on 2026-12-12 (Claude Code 2.1.346,
whose plugin manifest did not load, so no case ran and the run produced no
grader entries): `schemaVersion`, `claudeVersion`, `partial`, `suite.threshold`,
`suite.plugins[]` (`name`, `path`, `problem`), `aggregates.casesTotal` and
`aggregates.casesPassed`, `cases[].name` (equal to the case directory name),
`cases[].aggregates.score` and `passRate`, and per run under `cases[].arms.with[]`:
`score`, `passed`, `turns`, `costUsd`, `judgeCostUsd`, `error`, `tracePath`,
`skippedPaidGraders` and `graders`. That probe is not a full capture; the sample
above is still hand-assembled and stays so until T023.
