# Batch execution (read on demand)

Read this when `tasks.md` has `Batch: B<n>` on 2 or more tasks. A task without a mark
is dispatched and reviewed alone, as in `SKILL.md`.

## Dispatch

- ONE implementer for the whole batch and ONE reviewer, each with the list of
  file and change per task of the batch.
- Level: `barato` if the code is complete in the plan and each task touches 1-2
  files; otherwise `intermediário`.
- The prompt has one `Commit:` line per task.
- The implementer makes one commit per task of the batch, each with its task id, then
  one report (`task-<first id>-report.md`) and ONE package for the whole batch, from the
  `Base` you passed, all in one command.

## Review

- The package covers BASE..HEAD of the whole batch (base = HEAD before the batch's first dispatch; on resume,
  as in `SKILL.md`, with one `--grep` per task id).
- The batch is ONE task-scoped review: the same two passes
  (conformance before quality, stop if pass 1 has findings) and `### Why no issues` on APPROVED, with
  non-trivial measured on the diff BASE..HEAD of the batch.
- The reviewer checks the diff file by file against the batch list. A listed file
  with no change in the diff is a finding `faltando`.
- `faltando` (or any finding): the verdict is CHANGES_REQUESTED, logged right after the answer
  with the composite `task_id`. The verdict closes nothing: no `tasks done` for any task of the batch,
  the faltante and the already-fine ones alike, so NOT closed until the re-review of the fix
  approves. The fix follows `fix-loop.md` with the batch as one unit
  (same implementer in rounds 1-3; the re-review gets only the fix diff;
  a rejection that stopped at pass 1 still gets pass 2 over the whole batch package).

## Close

- Approved: in ONE command, as in step 7 of `SKILL.md`: the log entry, then
  `aiadev tasks done <TID> --feature <slug> --commit "<TID> status"` for EACH task of
  the batch, in order (one status commit per task), then `git rev-parse HEAD`.
  If a `tasks done` fails, retry without the log entry and the tasks already closed.
- `.review-log.jsonl` gets ONE entry per answer (not one per task), `task_id` = the ids joined by `+`
  (e.g. `T004+T005+T006`).
- Fix rounds follow `fix-loop.md` for the batch as a unit.
