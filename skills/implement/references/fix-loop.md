# Fix loop (read on demand)

Read this when a reviewer returns CHANGES_REQUESTED. Re-read this file before
each round (a compacted session forgets it).

## Rounds

- Rounds 1-3: resume the same implementer (context intact) with the open findings. It commits the fix.
- Re-review: build a new package with `aiadev review-package` for the fix
  commit; the reviewer receives only the diff of the fix commit, not the whole
  task, plus the open findings and the report path.
- Rounds 4-5: dispatch a new implementer, one tier above the previous one
  (table in `model-tiers.md`), with the open findings and the report path of
  what was already tried.
- After round 5: escalate to the user with the open findings. There is no round 6.

## Fallback

If the target cannot resume a subagent, dispatch a new implementer with the
same tier and the report file as memory.
