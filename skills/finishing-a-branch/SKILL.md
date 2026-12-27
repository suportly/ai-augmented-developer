---
name: finishing-a-branch
description: Use after code review is approved to finalize, push, open PR, and clean up the development branch.
---

## Pre-Flight Checklist

- [ ] `aiadev preflight finishing-a-branch --feature <slug>` exits 0 (needs `.aiadev/review.yaml` `status: approved`; bypass `AIADEV_PREFLIGHT=warn`, debug only).
- [ ] No outstanding CHANGES_REQUESTED (or the person decided: `contested-findings.md`); tests, types, lint, migrations (if any) clean
- [ ] Review records changed? `git add 'specs/<feature>/.review-*.jsonl' && git commit -m 'chore: review records'`. First, only on the person's word, discard: `aiadev review mark <ID> --feature <slug> --as discarded`. Marks changed after preflight? Rerun it.
- [ ] Rebased: `git fetch origin && git rebase origin/main`

## Push and open PR

Commits: `feat(<app>): short description`, body bullets.

`git push origin <branch-name>`, then open the PR: Summary (what was built; key decisions), Traceability (`Closes #<issue>`, spec and plan paths), Test Plan (exact commands run, Article IV; manual smoke test).

PR body adds only what preflight printed: open findings (`file:line — text`), discarded count, person's decisions; plus `review.yaml`'s `reason` with `approved`. No empty section.

Then set the spec's status to `PR Open — #<PR number>` and notify reviewers.

## Merge and clean up

When approved and CI passes, squash merge (preferred), then `git push origin --delete <branch>` and `git branch -d <branch>`.

If `references/stack.md` exists beside this file, read it for stack-specific guidance.
