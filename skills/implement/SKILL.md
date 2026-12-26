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

Turn an approved `plan.md` + `tasks.md` into code.

## When to use

Needs a clean `spec.md`, a `plan.md` with a ticked Constitution Check and a `tasks.md` with a ready task; else invoke the upstream skill.

## The loop

Run the steps for each task in declared order.

The **orchestrator** (you), not the implementer, owns `tasks.md`; the subagent's file list never includes it. No parallel implementers on tasks touching the same files.

0. **First call**, in parallel: `aiadev preflight implement --feature <slug> --format json` and `Read` of `tasks.md`, `plan.md`, `spec.md`. Paths: JSON `docs`; test command: `test_command`. `ok: false` aborts (`AIADEV_PREFLIGHT=warn` downgrades), except file-conflict and batch issues: resolve those as a Block below and re-run preflight until `ok`.
   Before the first task run `aiadev tasks scan --feature <slug>`; judge its table (task text vs plan, producer × consumer, tests vs code). Block: fix in the artifacts before T001 (declare `Depends on` or adjust the task), or ask the user if it is scope. Warning: decide, one line in the task's Notes.
   With artifact fixes committed, run `aiadev review-package --feature <slug> --init && git rev-parse HEAD`: it git-ignores reports before the first is written and prints the first `Base`. Re-read it if you commit between tasks.
1. **Read the row** with the rules of `aiadev.tasks_status`. Malformed status, a value outside `pending|in_progress|blocked|done`, or a `done`-prefix violation: halt non-zero, surface the error verbatim, no auto-repair.
2. **Skip if `done`**. `in_progress` counts as `pending`: re-dispatch.
3. **Task context.** When `task_context: true` in `preset.yaml` or `--task-context`, follow `references/task-context.md`.
4. **Dispatch the `implementer` agent** with the prompt below, `description` `implement: <TID> <title>` (reviewer: `review: <TID> <title>`). Hand-craft the context, no history.
   Every dispatch names a level `barato|intermediário|capaz` from `references/model-tiers.md` (read once per session); Claude Code: pass its model as `model` of `Agent`.
5. **Act on the return status** (below).
6. **Prose tier: no reviewer.** If every file of the task is prose markdown under `docs/` or root docs (README, CHANGELOG, CONTRIBUTING), run `npx markdownlint-cli2 <files>` (plus `python3 scripts/validate_skills.py` if it exists), append the result to the `--commit` text of step 7 (without the `echo`) and do not dispatch a reviewer. Not prose: `docs/instruction-budget.json`, `docs/pipeline-path.yaml`, anything under `skills/`, `agents/`, `rules/`, `templates/`, `commands/`, `src/`, `tests/`.
   Otherwise, after `DONE`, dispatch the single reviewer (prompt below), no command in between, with the package path from the reply if its name starts with `review-<Base7>..` and its `<head7>` is the last commit hash of the reply. Missing or another name: build it, `aiadev review-package --feature <slug> <base> <head>` (base = HEAD before the task's FIRST dispatch; on resume, the parent of the first hash of `git log --reverse --format=%h -E --grep='<TID>([^0-9]|$)' $(git merge-base HEAD main)..HEAD`; head = HEAD after the implementer returns, reviewed even with no new commit; an empty range is refused: review with task and report only).
7. **Close the task.** ONE command: log entry of the closing `APPROVED` (the gate logs other answers), atomic status flip, next `Base`:
   `echo '<entry>' >> specs/<slug>/.review-log.jsonl && aiadev tasks done <TID> --feature <slug> --commit "<TID> status" && git rev-parse HEAD`
   If the commit fails (hook, signing error), `tasks done` rolls the marker back and unstages; retry without the `echo`. Never `--no-verify`.
   Fallback: `aiadev.tasks_status.mark_done`, `git add tasks.md`, commit; on commit failure `git restore --staged tasks.md && git checkout -- tasks.md`.
8. Not green: fix and re-dispatch; the row stays `pending` until step 7 lands.
9. `tasks.md` has `Batch` on ≥2 tasks: read `references/batching.md`.

After the last clean review, hand off to `analyze` and then `requesting-code-review` (owns the branch review). Do not run `--clean` here: the branch reviewer still triages `minors.md`.

## Implementer prompt

```markdown
Task: <TID> <title from tasks.md>
Feature: <slug>
Base: <hash>
Commit: <exact message from tasks.md>

Spec context (relevant excerpt only):
<minimum spec slice this task depends on>

Plan context:
<full task entry from plan.md, with acceptance criteria>

Files to create or modify:
<exact file list, no wildcards>

Level: <barato|intermediário|capaz>
```

## Status handling

- **DONE** — advance to review.
- **DONE_WITH_CONCERNS** — blocks the spec? fix before review; else pass to the reviewer.
- **NEEDS_CONTEXT** — provide exactly what was asked; never guess.
- **BLOCKED** — find the root cause first (task order, design conflict: escalate, environment: `systematic-debugging`).

## Reviewer prompt

Dispatch `code-reviewer`:

```markdown
You are the single reviewer for one task: pass 1 conformance, then pass 2 quality.

Inputs, paths only (no diff or test output):
- task: `specs/<slug>/tasks.md`, entry <TID>
- report: `.aiadev/implement/<slug>/task-<id>-report.md`
- package: `.aiadev/implement/<slug>/review-<base7>..<head7>.diff`
- constraints tying the task: <spec scenarios, preset rules>
Read them and run `git rev-parse HEAD` in one parallel call; cite `file:line`.
`HEAD` other than `<head7>` is a finding.
If pass 1 has findings: STOP. Return CHANGES_REQUESTED with only those, skip quality.

Level: <barato|intermediário|capaz>
```

Correction loop: `references/fix-loop.md`; after 5 fix rounds on one task, escalate to the user.

## Reviewer re-dispatch gate

After each reviewer answer, run the gate in `skills/requesting-code-review/references/review-gate.md`.

If the loop itself fails: pause, note it in `tasks.md` under the task, tell the user what failed and what you need.
