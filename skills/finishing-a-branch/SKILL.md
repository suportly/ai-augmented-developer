---
name: finishing-a-branch
description: Use after code review is approved to finalize, push, open PR, and clean up the development branch.
---

- `aiadev preflight finishing-a-branch --feature <slug>` exits 0 (needs `.aiadev/review.yaml` `status: approved`; debug: `AIADEV_PREFLIGHT=warn`).
- No outstanding CHANGES_REQUESTED (or the person decided: `skills/requesting-code-review/references/contested-findings.md`); tests, types, lint, migrations clean
- Review records changed? `git add 'specs/<feature>/.review-*.jsonl' && git commit -m 'chore: review records' -- 'specs/<feature>/.review-*.jsonl'`. First, only on the person's word, discard: `aiadev review mark <ID> --feature <slug> --as discarded`. Marks changed after preflight? Rerun it.
- `git fetch origin && git rebase origin/main`

Commits: `feat(<app>): short description`.

`git push origin <branch-name>`; PR: Summary, Traceability (`Closes #<issue>`, spec, plan), Test Plan (exact commands, Article IV; smoke test).

PR body adds only what preflight printed: open findings (`file:line — text`), discarded count, person's decisions; plus `review.yaml`'s `reason` with `approved`. No empty section.

Spec status: `PR Open — #<n>`; notify reviewers.

## Clean up

Approved and green: prefer squash.

Own worktree: first run in it `git status --short --ignored=matching -uall`. Of `??`/`!!` entries only, drop `.aiadev/` and directories named exactly `__pycache__`, `.pytest_cache`, `.mypy_cache`, `.ruff_cache`, `node_modules`; tracked changes always count. Nothing left: no question; delete the dropped `??` entries, then `git worktree remove`, never `--force`. Anything left or any failure: remove nothing, follow `references/pending-files.md`.

Main checkout: remove only the branch, no files; run `git switch --no-overwrite-ignore main` (fails: stop, ask, never force).

Delete branches only if one `gh pr view <PR> --json state,headRefOid` shows `MERGED` and `headRefOid` equals both `git rev-parse <branch>` and `git ls-remote origin <branch>` (empty, exit 0: already gone, skip the push): `git push origin --delete <branch>`, `git branch -D <branch>`. Else, or without `gh`, ask.

If `references/stack.md` exists beside this file, read it for stack-specific guidance.
