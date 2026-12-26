# Fix loop (read on demand)

Read this when a reviewer returns CHANGES_REQUESTED. Re-read this file before
each round (a compacted session forgets it).

## Rounds

- Rounds 1-3: resume the same implementer (context intact) with the open findings and
  `Base` = HEAD before the round (the `<head7>` of the last package) and
  `Commit` = the task id (batch: ids joined by `+`) + a short description of the fix, in
  the style of the task's message. It commits the fix and closes in one command, as in the first dispatch.
- Re-review: dispatch with the package path it returns if the name starts with that
  `Base` and its `<head7>` is the last commit hash of the reply; else build it: `aiadev review-package --feature <slug> <base> <head>` with
  base = HEAD before the fix round and head = the fix commit. No fix commit: send
  only the findings and the report. The reviewer
  receives only the diff of the fix commit, not the whole task, plus the open
  findings and the report path.
- Rounds 4-5: dispatch a new implementer, one tier above the previous one
  (table in `model-tiers.md`), with the same `Base` and `Commit` rules, the open findings and the
  report path of what was already tried. If the previous implementer was already `capaz`, stay at `capaz`.
- A `HEAD` finding (commits after the package): rebuild the package from the same base to
  HEAD and dispatch the reviewer again; it counts as a round. A commit that is not of
  the task: ask the user.
- After round 5: escalate to the user with the open findings. There is no round 6.

## Rejection that stopped at pass 1

That reviewer skipped quality, and a re-review sees only the fix diff. Once
those findings are resolved, and before `aiadev tasks done`, the reviewer must
run pass 2 over the WHOLE task package (task base..current HEAD; batch: the
whole batch package). Build it with `aiadev review-package` and ask the
`code-reviewer` for pass 2. Its findings open further rounds under the same
5-round cap; its Non-blocking ones go to `minors.md`. The re-dispatch gate
applies to it, on the task diff. If unsure whether pass 2 ran, run it.

## Minor findings

A finding the reviewer lists as Non-blocking does not open a round. Append it to
`.aiadev/implement/<slug>/minors.md` (outside git), one line per finding:
`Tn: arquivo:linha — achado`, and move on. At the end, the branch reviewer receives
the path of this list and triages which are `required` before merge.

## Fallback

In rounds 1-3, if the target cannot resume a subagent, dispatch a new
implementer at the same tier with the report file as memory. In rounds 4-5 the tier still goes up.
