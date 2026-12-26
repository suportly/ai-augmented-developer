# Eval output sample

`plugin-eval-output.sample.json` is the real `--json` result of the
recording made for spec 0040 (task T024): `claude plugin eval` on Claude Code
2.1.355, 2026-12-26, seven cases with five runs each, `--ablation none`,
`--scaffold`, four runs at a time. It replaced the capture of 2026-12-12
(spec 0038, T023, six cases). Format:
<https://code.claude.com/docs/en/plugin-evals.md>.

Two things were changed after the capture, and nothing else: the absolute path
of the repository became `<repo>` and each temporary run directory (and its home) became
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
