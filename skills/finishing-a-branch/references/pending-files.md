# Pending files before cleanup

Read this when `git status` in the worktree leaves files after the exceptions, or fails, or `git worktree remove` fails.

`git worktree remove` silently deletes ignored files such as `.env`; never `--force`.

Ask ONE single question listing the files: commit, move, delete or keep. Group ignored files by directory; never offer them for commit.

Command fails or no answer: worktree, files and branch stay as they are, and the final message lists them.

After the answer:

- **commit**: commit only modified and untracked files, then push. The merge does not include that commit: tell the person and keep the local and remote branch unless they say otherwise. Ignored files are still pending: they need move, delete or keep.
- **move**: move them outside the worktree, to the place the person names.
- **delete**: delete only the files listed in the question. For a tracked change, discard only that change.
- **keep**: the worktree and the local and remote branches stay. Say where the worktree is in the final message.

After commit, move or delete, run the status command again. Only when nothing is left after the exceptions, delete the exception entries it lists as `??` and remove the worktree.
