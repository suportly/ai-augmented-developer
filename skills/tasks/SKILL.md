---
name: tasks
description: Decompose an approved plan.md into an ordered tasks.md ready for `implement`. Each task = one test + one implementation + one commit.
metadata:
  aiadev:
    version: 0.2.0
    inputs:
    - type: file
      path: specs/<branch>/plan.md
    outputs:
    - type: file
      path: specs/<branch>/tasks.md
    requires:
    - constitution
    - templates/tasks-template.md
    handoffs:
    - implement
    - analyze
---

# Tasks

## Preconditions

- Run `aiadev preflight tasks --feature <slug>`; abort on non-zero exit unless `AIADEV_PREFLIGHT=warn`.
- `plan.md` exists with a fully ticked Constitution Check.

## Loop

1. **Copy the template** to `specs/<branch>/tasks.md`.
2. **For each phase in the plan**, produce its tasks.
3. **For every task, fill the block**:
   - `T<NNN>` id, monotonic in the file.
   - Title that fits in a commit message.
   - `Status: pending`; `Depends on:` task ids or `—`.
   - `Files:` create / modify / test lists. Exact paths.
   - `Interfaces:` each consumed item is in the repo or an earlier task produces it; else fix or flag before hand-off.
   - `Spec scenarios:` canonical notation from the template.
   - `Acceptance:` every task's closing checklist (test failed, then passed, no regression, commit).
4. **Size rule.** A task takes 2-15 minutes: bigger, split; smaller, fold.
5. **Parallelization hints.** Group tasks touching disjoint files under "Parallel group"; the rest is serial.
6. **Post-task checklist.** Fill `{{TEST_COMMAND}}` from the active preset.
7. **Dispatch review** with a task reviewer agent if one exists, else the user reads the list.

## Rules

- Every spec scenario appears in at least one task: run `aiadev preflight implement --feature <slug>` and fix the coverage errors it reports.
- Quote data-model constraints (size, enum values, nullability) verbatim in the task that touches them.
- Each `Uncovered inputs` entry becomes a test in a task, or goes back to `clarify` if it needs a scope decision.
- Task dependencies form a DAG; `implement` refuses cycles.
- No task without a test step; no time estimates.
- Tasks are `### T<NNN> — Title` (H3); group by phase with a bold paragraph, never a deeper heading.
- Status is one of `pending`, `in_progress`, `blocked`, `done`.

## Hand-off

- Reviewed → `implement`; drift suspected → `analyze` first.
