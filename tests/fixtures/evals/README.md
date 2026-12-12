# Eval output sample

`plugin-eval-output.sample.json` is the real `--json` result of the first
recording of the behaviour evals (task T023 of spec 0038): `claude plugin eval`
on Claude Code 2.1.346, 2026-12-12, six cases with five runs each,
`--ablation none`. It replaced a sample that had been assembled by hand from
the documentation (<https://code.claude.com/docs/en/plugin-evals.md>).

Two things were changed after the capture, and nothing else: the absolute path
of the repository became `<repo>` and each temporary run directory became
`<tmp>`. The prompts and fixtures inside it are the fictional ones of the
cases under `evals/`.

`scripts/evals_record.py` reads these fields, all named in one block of
constants (`F_*`): `schemaVersion`, `partial`, `partialReason`,
`suite.plugins[]` (`name`, `problem`), `cases[].name` (equal to the case
directory name) and, per run under `cases[].arms.with[]`, `score`, `error`,
`aborted` and `skippedPaidGraders`. `aborted` does not appear in this capture;
it is documented for runs cut short by the cost ceiling.

When a new version of the agent changes the result format, record again and
replace this file with the new output, with the same two substitutions.
