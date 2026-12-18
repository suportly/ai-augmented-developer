# Fix loop (read on demand)

Read this when a reviewer returns CHANGES_REQUESTED. Re-read this file before
each round (a compacted session forgets it).

## Rounds

- Rounds 1-3: resume the same implementer (context intact) with the open findings. It commits the fix.
- Re-review: `aiadev review-package --feature <slug> <base> <head>` with
  base = HEAD before the fix round and head = the fix commit. The reviewer
  receives only the diff of the fix commit, not the whole task, plus the open
  findings and the report path.
- Rounds 4-5: dispatch a new implementer, one tier above the previous one
  (table in `model-tiers.md`), with the open findings and the report path of
  what was already tried. If the previous implementer was already `capaz`, stay at `capaz`.
- After round 5: escalate to the user with the open findings. There is no round 6.

## Minor findings

A finding the reviewer lists as Non-blocking does not open a round. Append it to
`.aiadev/implement/<slug>/minors.md` (outside git), one line per finding:
`Tn: arquivo:linha — achado`, and move on. At the end, the branch reviewer receives
the path of this list and triages which are `required` before merge.

## Fallback

In rounds 1-3, if the target cannot resume a subagent, dispatch a new
implementer at the same tier with the report file as memory. In rounds 4-5 the tier still goes up.
