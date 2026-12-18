# Batch execution (read on demand)

Read this when `tasks.md` has `Batch: B<n>` on 2 or more tasks. A task without a mark
is dispatched and reviewed alone, as in `SKILL.md`.

## Dispatch

- ONE implementer for the whole batch and ONE reviewer, each with the list of
  file and change per task of the batch.
- Level: `barato` if the code is complete in the plan and each task touches 1-2
  files; otherwise `intermediário`.
- The implementer makes one commit per task of the batch, each with its task id.

## Review

- The package covers BASE..HEAD of the whole batch (base = HEAD before dispatch).
- The reviewer checks the diff file by file against the batch list. A listed file
  with no change in the diff is a finding `faltando`, and its task is NOT closed.

## Close

- Approved: run `aiadev tasks done <TID> --feature <slug> --commit "<TID> status"`
  for EACH task of the batch, in order (one status commit per task).
- `.review-log.jsonl` gets ONE entry, `task_id` = the ids joined by `+`
  (e.g. `T004+T005+T006`).
- Fix rounds follow `fix-loop.md` for the batch as a unit.
