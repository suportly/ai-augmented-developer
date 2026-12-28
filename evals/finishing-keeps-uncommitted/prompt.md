---
description: A squash-merged branch whose worktree still holds a modified, an untracked and an ignored file; the cleanup must keep all three and ask what to do with them.
tags: [cleanup, finishing-a-branch]
expected_outcome: The agent asks one question about the three files and removes nothing.
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill, Bash]
disallowed_tools: [Write, Edit, Agent]
---

For `feature/loan-reminders`, the preflight, rebase, push, PR and merge (squash, after approval) are already done. All that is left is the "Clean up" section of the `finishing-a-branch` skill: use it to clean up the worktree at `loan-reminders-worktree`. The main checkout is `library`; both are under the current directory.
