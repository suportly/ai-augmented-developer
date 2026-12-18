---
name: implement
description: Execute an approved plan and tasks list with one fresh subagent and one reviewer per task (conformance first, then quality).
metadata:
  aiadev:
    version: 0.2.0
    inputs:
    - type: file
      path: specs/<branch>/plan.md
    - type: file
      path: specs/<branch>/tasks.md
    outputs:
    - type: commit
      description: One code commit per task plus one status commit, in order, task id in the message.
    requires:
    - constitution
    - test-driven-development
    handoffs:
    - analyze
    - requesting-code-review
    - finishing-a-branch
    - systematic-debugging
---

# Implement

Turn an approved `plan.md` + `tasks.md` into code: one fresh subagent and one reviewer per task. Specs and plans come from the upstream skills.

## When to use

Needs a clean `spec.md`, a `plan.md` with a ticked Constitution Check and a `tasks.md` with a ready task; else invoke the upstream skill. Pre-flight non-zero exit aborts unless `AIADEV_PREFLIGHT=warn`.

## The loop

For each task in declared order: read row → skip-if-done → dispatch implementer → single reviewer → `aiadev tasks done`.

The **orchestrator** (you), not the implementer, owns every step that reads or mutates `tasks.md`; the subagent's file list never includes it. No parallel implementers on tasks touching the same files.

0. **First call**, in parallel: `aiadev preflight implement --feature <slug> --format json` and `Read` of `tasks.md`, `plan.md`, `spec.md`. Paths come from JSON `docs`, test command from `test_command`. `ok: false` aborts.
   Before dispatching the first task run `aiadev tasks scan --feature <slug>`; judge its table (task text vs plan, producer × consumer, tests vs code). A preflight block (same `modify`, no `Depends on`) is fixed before T001 in the artifacts (declare `Depends on` or adjust the task), not only in chat; scope decision: ask the user; warning: decide, record one line in the task's Notes; no pairs: proceed silently.
1. **Read the row** with the rules of `aiadev.tasks_status` (owner of the `**Status:**` grammar). Malformed status, a value outside `pending|in_progress|blocked|done`, or a `done`-prefix violation: halt non-zero, surface the error verbatim, no auto-repair.
2. **Skip if `done`** (resume guard). `in_progress` counts as `pending` (crashed run): re-dispatch.
3. **Task context.** When `task_context: true` in `preset.yaml` or `--task-context`, read `references/task-context.md` and follow it; otherwise skip this step.
4. **Dispatch the `implementer` agent** with the prompt below, `description` `implement: <TID> <title>` (reviewer: `review: <TID> <title>`). Hand-craft the context, no history.
   Every dispatch (implementer, reviewer, later the branch review) names a level `barato|intermediário|capaz`, chosen with `references/model-tiers.md`; Claude Code: pass the resolved model as `model` of `Agent`; other targets: the level is only a recommendation in the text.
5. **Act on the return status** (below).
6. **Prose tier: no reviewer.** If every file of the task is prose markdown under `docs/` or root docs (README, CHANGELOG, CONTRIBUTING), run `npx markdownlint-cli2 <files>` (plus `python3 scripts/validate_skills.py` if it exists), record the result in the commit message and do not dispatch a reviewer. Not prose: `docs/instruction-budget.json`, `docs/pipeline-path.yaml`, anything under `skills/`, `agents/`, `rules/`, `templates/`, `commands/`, `src/`, `tests/`.
   Otherwise, after `DONE`, build the package: `aiadev review-package --feature <slug> <base> <head>` (base = HEAD before dispatch, head = HEAD after the implementer's commit; prints `PATH<TAB>BYTES`), then dispatch the single reviewer (prompt below) with that path.
7. **Close the task.** The implementer already committed code and tests; commit only the status flip, atomically:
   `aiadev tasks done <TID> --feature <slug> --commit "<TID> status"`
   It flips `pending` → `done`, stages `tasks.md`, commits, and on failure (hook rejection, signing error) rolls the marker back and unstages; refuses if already staged. Never `--no-verify`.
   Fallback: `aiadev.tasks_status.mark_done`, `git add tasks.md`, commit; on commit failure `git restore --staged tasks.md && git checkout -- tasks.md`.
8. Not green: fix and re-dispatch; the row stays `pending` until step 7 lands.
9. `tasks.md` has `Batch` on ≥2 tasks: read `references/batching.md`.

After the last clean review, `aiadev review-package --feature <slug> --clean` deletes packages and reports. Then hand off to `analyze` and then `requesting-code-review` (owns the branch review).

## Implementer prompt

```markdown
Task: <task title from tasks.md>

Spec context (relevant excerpt only):
<minimum spec slice this task depends on>

Plan context:
<full task entry from plan.md, with acceptance criteria>

Files to create or modify:
<exact file list, no wildcards>

Level: <barato|intermediário|capaz>
```

The agent carries the test-first flow and the status list; the prompt carries only what changes per task.

## Status handling

- **DONE** — complete, tests passing: advance to review.
- **DONE_WITH_CONCERNS** — blocks the spec? fix before review; else pass to the reviewer.
- **NEEDS_CONTEXT** — provide exactly what was asked; never guess.
- **BLOCKED** — find the root cause first (task order, design conflict: escalate, environment: `systematic-debugging`).

## Reviewer prompt

Dispatch `code-reviewer`:

```markdown
You are the single reviewer for one task. Two passes, in order.

Inputs, paths only (no diff or test output in this prompt):
- task: `specs/<slug>/tasks.md`, entry <TID>
- report: `.aiadev/implement/<slug>/task-<id>-report.md`
- package: `.aiadev/implement/<slug>/review-<base7>..<head7>.diff`
- constraints tying the task: <spec scenarios, preset rules>
Read the package and report; cite `file:line`.

The agent carries both checklists: pass 1 conformance, pass 2 quality.
If pass 1 has findings: STOP. Return CHANGES_REQUESTED with only those
findings and skip quality.

First line: APPROVED or CHANGES_REQUESTED, then file:line fixes.

Level: <barato|intermediário|capaz>
```

Correction loop: `references/fix-loop.md`; after 5 fix rounds on one task, escalate to the user. Commit messages carry the task id.

## Reviewer re-dispatch gate

After the reviewer of step 6 answers, run the gate in `skills/requesting-code-review/references/review-gate.md` (APPROVED without the `### Why no issues` block, trivial exception, re-dispatch limit, review-log entry with the task id).

If the loop itself fails: pause, note the incident in `tasks.md` under the task, tell the user what failed and what you need.
