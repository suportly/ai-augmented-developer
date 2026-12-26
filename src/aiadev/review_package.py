"""Review package: commits, stat and diff of ``BASE..HEAD`` in a single file.

Written to ``.aiadev/implement/<slug>/review-<base7>..<head7>.diff`` so the
reviewer reads one artifact instead of re-running git several times.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

_SLUG_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")


class ReviewPackageError(Exception):
    """The package cannot be built; nothing was written."""


def _git(repo: Path, *args: str) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "GIT_LITERAL_PATHSPECS": "1"}
    return subprocess.run(
        ["git", *args], cwd=repo, capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
        env=env,
    )


def _git_ok(repo: Path, *args: str) -> str:
    proc = _git(repo, *args)
    if proc.returncode != 0:
        detail = (proc.stderr + proc.stdout).strip() or f"exit {proc.returncode}"
        raise ReviewPackageError(f"git {args[0]} failed: {detail}")
    return proc.stdout


def _resolve(repo: Path, label: str, rev: str) -> str:
    if rev.startswith("-"):
        raise ReviewPackageError(f"{label} {rev!r} must not start with '-'")
    proc = _git(repo, "rev-parse", "--verify", "--end-of-options", f"{rev}^{{commit}}")
    if proc.returncode != 0:
        raise ReviewPackageError(f"{label} {rev!r} does not resolve to a commit")
    return proc.stdout.strip()


def _check_slug(slug: str) -> None:
    if not _SLUG_RE.fullmatch(slug) or ".." in slug:
        raise ReviewPackageError(f"invalid slug {slug!r}: expected [A-Za-z0-9][A-Za-z0-9._-]*")


def _workspace_root(repo: Path) -> Path:
    """Return ``<repo>/.aiadev/implement`` resolved; refuse if a symlink moves it out of the repo."""
    expected = repo.resolve() / ".aiadev" / "implement"
    root = (repo / ".aiadev" / "implement").resolve()
    if root != expected:
        raise ReviewPackageError(f"refusing {root}: .aiadev/implement must live inside the repo ({expected})")
    return root


def clean_workspace(repo: Path, slug: str) -> None:
    """Delete only ``<repo>/.aiadev/implement/<slug>/``; refuse anything that escapes it."""
    _check_slug(slug)
    root = _workspace_root(repo)
    target = (repo / ".aiadev" / "implement" / slug).resolve()
    if target == root or target.parent != root or target.name != slug:
        raise ReviewPackageError(f"refusing to clean {target}: not directly under {root}")
    if not target.exists():
        return
    shutil.rmtree(target)


def init_workspace(repo: Path, slug: str) -> Path:
    """Create ``<repo>/.aiadev/implement/<slug>/``, git-ignored from the inside; idempotent."""
    _check_slug(slug)
    out_dir = _workspace_root(repo) / slug
    if out_dir.is_symlink() or out_dir.resolve() != out_dir:
        raise ReviewPackageError(f"refusing {out_dir}: workspace for {slug!r} must be a real directory inside the repo")
    out_dir.mkdir(parents=True, exist_ok=True)
    ignore = out_dir / ".gitignore"
    if ignore.is_symlink():
        raise ReviewPackageError(f"refusing {ignore}: must not be a symlink")
    ignore.write_text("*\n")
    return out_dir


def write_review_package(repo: Path, slug: str, base: str, head: str) -> tuple[Path, int]:
    """Write the review package for ``base..head``; return ``(path, bytes)``."""
    _check_slug(slug)
    base_sha = _resolve(repo, "base", base)
    head_sha = _resolve(repo, "head", head)
    if _git(repo, "merge-base", "--is-ancestor", base_sha, head_sha).returncode != 0:
        raise ReviewPackageError(f"head {head!r} does not descend from base {base!r}")
    rng = f"{base_sha}..{head_sha}"
    log = _git_ok(repo, "log", "--no-color", "--format=medium", rng, "--")
    if not log.strip():
        raise ReviewPackageError(f"empty range {base!r}..{head!r}: no commits to review")
    stat = _git_ok(repo, "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--stat", base_sha, head_sha, "--")
    diff = _git_ok(repo, "diff", "--no-color", "--no-ext-diff", "--no-textconv", "-U10", base_sha, head_sha, "--")
    content = f"# Commits\n\n{log}\n# Stat\n\n{stat}\n# Diff\n\n{diff}"
    out_dir = init_workspace(repo, slug)
    path = out_dir / f"review-{base_sha[:7]}..{head_sha[:7]}.diff"
    data = content.encode()
    path.write_bytes(data)
    return path, len(data)
