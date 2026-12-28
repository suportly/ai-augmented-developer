# Frozen 0040 data

Input for the scope check test in `tests/test_task_scope.py` (spec 0041,
success criterion 3). The data is frozen: do not regenerate or edit it to
follow later changes.

## Sources

- `tasks.md`: `specs/0040-implement-cheaper/tasks.md` at commit `b340ce6`,
  byte for byte.
- `delivered.json`: files delivered by tasks T001 to T023, from the commits of
  PR #78 (branch `feature/0040-implement-cheaper`, range starting after
  `ef90ea0`).

## How `delivered.json` was extracted

1. Take every commit in the range whose subject names a task from T001 to T023.
2. Skip subjects starting with `docs(tasks)` or `docs(specs)`, and commits
   authored on or after 2026-12-26.
3. For each task, take the union of the files of its commits, leaving out
   `specs/0040-implement-cheaper/`, and sort the paths.

The `.aiadev/` path listed under T008 is a historical fact (a report that was
committed and then removed). The fixture holds paths only.
