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
