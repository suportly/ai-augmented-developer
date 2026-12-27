"""``aiadev tasks`` — task bookkeeping commands.

Spec: ``specs/0030-lean-pipeline`` (T027, Story 2 scenario 2).

``tasks done`` flips a task to ``done``, stages the files plus ``tasks.md``
and commits with exactly the message given. The feature's ``.review-log.jsonl``
and ``.review-findings.jsonl`` go in the same commit when they exist and git
does not ignore them. If staging or committing fails (typically a pre-commit hook) the status line is reverted and the paths this
command staged are unstaged again; nothing else in the tree is touched.

Choice: a task that is already ``done`` is not an error. ``mark_done`` is
idempotent, so the command still stages and commits whatever is staged; if
there is nothing to commit, git fails and the command exits 1 (the status
stays ``done`` because it was ``done`` before).

Index safety: the command refuses (exit 1, nothing changed) if any path it
would commit (FILES, ``tasks.md``, review files) already has staged changes, so
rollback never needs an index snapshot. The commit uses ``--only -- <paths>``, so unrelated staged files
stay staged and out of the commit. FILES resolve against the cwd; pathspecs
are literal (no globbing or magic).

``tasks check`` (spec 0041, ADR-3) validates the same FILES list before
``done``; it writes nothing. Invalid input exits 1 with the reason on stderr
(usage errors stay 2). Unlike ``done``, it also accepts a path that only HEAD
still has (a staged deletion, or the old side of a staged rename).
"""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path
from typing import Callable

import click

from ..review_findings import FINDINGS_FILE
from ..session_context import context_lines
from ..tasks_graph import read_tasks
from ..tasks_status import TasksMdError, mark_done, parse, restore_status, validate


class _GitError(Exception):
    pass


def _git(repo: Path, *args: str) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "GIT_LITERAL_PATHSPECS": "1"}
    if args[0] == "check-ignore":  # rejects literal pathspec mode; takes plain paths
        del env["GIT_LITERAL_PATHSPECS"]
    return subprocess.run(
        ["git", *args], cwd=repo, capture_output=True, text=True, check=False, env=env
    )


def _git_ok(repo: Path, *args: str) -> str:
    proc = _git(repo, *args)
    if proc.returncode != 0:
        detail = (proc.stderr + proc.stdout).strip() or f"exit {proc.returncode}"
        raise _GitError(f"git {args[0]} failed: {detail}")
    return proc.stdout


def _fail(message: str) -> None:
    click.echo(f"ERROR: {message}", err=True)
    sys.exit(1)


def _tracked(repo: Path, path: Path) -> bool:
    """True when git tracks ``path`` (a deletion to commit); literal pathspec."""
    rel = path.relative_to(repo).as_posix()
    proc = _git(repo, "--literal-pathspecs", "ls-files", "--error-unmatch", "--", rel)
    return proc.returncode == 0


def _in_head(repo: Path, path: Path) -> bool:
    """True when HEAD has ``path``, even if it was already removed from the index."""
    rel = path.relative_to(repo).as_posix()
    return _git(repo, "cat-file", "-e", f"HEAD:{rel}").returncode == 0


def _resolve_files(
    repo: Path,
    cwd: Path,
    files: tuple[str, ...],
    known: Callable[[Path, Path], bool] = _tracked,
) -> list[str]:
    out: list[str] = []
    for raw in files:
        path = (cwd / raw).resolve()
        if not path.is_relative_to(repo):
            _fail(f"{raw}: outside the repository")
        if not path.exists() and not known(repo, path):
            _fail(f"{raw}: file does not exist")
        out.append(path.relative_to(repo).as_posix())
    return out


def _locate(feature: str) -> tuple[Path, Path, Path]:
    """Return ``(cwd, repo root, tasks.md)`` for the ``--feature`` slug."""
    if not feature or "/" in feature or "\\" in feature or ".." in feature:
        raise click.UsageError(f"invalid --feature slug: {feature!r}")

    cwd = Path.cwd().resolve()
    try:
        top = _git_ok(cwd, "rev-parse", "--show-toplevel").strip()
    except _GitError as exc:
        _fail(str(exc))
    repo = Path(top).resolve()
    tasks_md = repo / "specs" / feature / "tasks.md"
    if not tasks_md.is_file():
        _fail(f"{tasks_md.relative_to(repo).as_posix()} not found")
    return cwd, repo, tasks_md


def _review_trail(repo: Path, feature_dir: Path) -> list[str]:
    """Review files of the feature that exist and that git does not ignore."""
    out: list[str] = []
    for name in (".review-log.jsonl", FINDINGS_FILE):
        path = feature_dir / name
        if not path.is_file():
            continue
        rel = path.relative_to(repo).as_posix()
        proc = _git(repo, "check-ignore", "-q", "--", rel)
        if proc.returncode not in (0, 1):
            detail = proc.stderr.strip() or f"exit {proc.returncode}"
            _fail(f"git check-ignore failed: {detail}")
        if proc.returncode == 1:
            out.append(rel)
    return out


@click.group("tasks", help="Task bookkeeping for specs/<slug>/tasks.md.")
def tasks_command() -> None:
    """Group; subcommands do the work."""


@tasks_command.command("done")
@click.argument("task_id")
@click.option("--feature", required=True, help="Feature slug under specs/.")
@click.option("--commit", "message", required=True, help="Commit message (used verbatim).")
@click.argument("files", nargs=-1)
def done_command(task_id: str, feature: str, message: str, files: tuple[str, ...]) -> None:
    """Mark TASK_ID done, stage FILES + tasks.md + review files and commit."""
    cwd, repo, tasks_md = _locate(feature)

    rel_files = _resolve_files(repo, cwd, files)
    tasks_rel = tasks_md.relative_to(repo).as_posix()

    try:
        row = next((r for r in parse(tasks_md) if r.id == task_id), None)
    except (TasksMdError, OSError, UnicodeDecodeError) as exc:
        _fail(str(exc))
    if row is None:
        _fail(f"task {task_id} not found in {tasks_rel}")
    original_status = row.status

    trail = _review_trail(repo, tasks_md.parent)
    to_add = list(dict.fromkeys([*rel_files, tasks_rel, *trail]))
    for p in to_add:
        if _git(repo, "diff", "--cached", "--quiet", "--", p).returncode != 0:
            _fail(f"{p} already has staged changes; unstage it first (nothing was changed)")

    try:
        mark_done(tasks_md, task_id)
    except (TasksMdError, OSError) as exc:
        _fail(str(exc))

    try:
        _git_ok(repo, "add", "--", *to_add)
        _git_ok(repo, "commit", "-m", message, "--only", "--", *to_add)
        summary = _git_ok(repo, "log", "-1", "--format=%h %s").strip()
    except _GitError as exc:
        # Only the status line and the paths we staged: no checkout/reset.
        causes = [str(exc)]
        if original_status != "done":
            try:
                restore_status(tasks_md, task_id, original_status)
            except (TasksMdError, OSError) as rexc:
                causes.append(f"rollback of {task_id} status failed: {rexc}")
        has_head = _git(repo, "rev-parse", "--verify", "-q", "HEAD").returncode == 0
        undo = (
            ("restore", "--staged", "--") if has_head else ("rm", "--cached", "-f", "-q", "--")
        )
        proc = _git(repo, *undo, *to_add)
        if proc.returncode != 0:
            causes.append(f"unstaging failed: {(proc.stderr + proc.stdout).strip()}")
        _fail("; ".join(causes))

    click.echo(summary)
    for line in context_lines(repo):
        click.echo(line)


@tasks_command.command("check")
@click.argument("task_id")
@click.option("--feature", required=True, help="Feature slug under specs/.")
@click.argument("files", nargs=-1)
def check_command(task_id: str, feature: str, files: tuple[str, ...]) -> None:
    """Check the FILES that TASK_ID is about to deliver. Writes nothing."""
    cwd, repo, tasks_md = _locate(feature)
    tasks_rel = tasks_md.relative_to(repo).as_posix()
    if not files:
        _fail("no files given; pass the list that will go to `tasks done`")
    _resolve_files(repo, cwd, files, lambda r, p: _tracked(r, p) or _in_head(r, p))

    try:
        for row in parse(tasks_md):
            validate([row])  # one at a time: status only, not the done-order rule
        task = next((t for t in read_tasks(tasks_md) if t.id == task_id), None)
    except (TasksMdError, OSError, UnicodeDecodeError) as exc:
        _fail(str(exc))
    if task is None:
        _fail(f"task {task_id} not found in {tasks_rel}")
    if task.unreadable:
        _fail(
            "; ".join(
                f"{tasks_rel}:{n}: unreadable Files line: {text}" for n, text in task.unreadable
            )
        )
    if not (task.create or task.modify or task.test):
        _fail(f"task {task_id} declares no file in Files ({tasks_rel})")

    click.echo(f"{task_id}: input is valid")
