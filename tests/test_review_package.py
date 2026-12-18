"""Review package: commits + stat + diff of BASE..HEAD written to .aiadev/implement/<slug>/."""

from __future__ import annotations

import subprocess
from pathlib import Path

import pytest

from aiadev.review_package import ReviewPackageError, write_review_package

ENV = {
    "GIT_AUTHOR_NAME": "t",
    "GIT_AUTHOR_EMAIL": "t@example.com",
    "GIT_COMMITTER_NAME": "t",
    "GIT_COMMITTER_EMAIL": "t@example.com",
}


def git(repo: Path, *args: str) -> str:
    import os

    proc = subprocess.run(
        ["git", *args],
        cwd=repo,
        capture_output=True,
        text=True,
        check=True,
        env={**os.environ, **ENV},
    )
    return proc.stdout.strip()


def commit(repo: Path, name: str, text: str) -> str:
    (repo / name).write_text(text)
    git(repo, "add", name)
    git(repo, "commit", "-q", "-m", f"add {name}")
    return git(repo, "rev-parse", "HEAD")


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    git(tmp_path, "init", "-q", "-b", "main")
    return tmp_path


def _no_output(repo: Path) -> bool:
    return not (repo / ".aiadev").exists()


def test_writes_package(repo: Path) -> None:
    base = commit(repo, "a.txt", "one\n")
    commit(repo, "b.txt", "two\n")
    head = commit(repo, "c.txt", "three\n")
    path, size = write_review_package(repo, "0040-x", base, head)
    assert path == repo / ".aiadev/implement/0040-x" / f"review-{base[:7]}..{head[:7]}.diff"
    data = path.read_bytes()
    assert size == len(data)
    text = data.decode()
    assert "add b.txt" in text and "add c.txt" in text
    assert "add a.txt" not in text
    assert "b.txt | 1 +" in text
    assert "+two" in text and "+three" in text


def test_refuses_empty_range(repo: Path) -> None:
    base = commit(repo, "a.txt", "one\n")
    with pytest.raises(ReviewPackageError, match="empty"):
        write_review_package(repo, "s", base, base)
    assert _no_output(repo)


def test_refuses_non_descendant(repo: Path) -> None:
    commit(repo, "a.txt", "one\n")
    git(repo, "checkout", "-q", "-b", "other")
    other = commit(repo, "o.txt", "o\n")
    git(repo, "checkout", "-q", "main")
    main = commit(repo, "m.txt", "m\n")
    with pytest.raises(ReviewPackageError, match="descend"):
        write_review_package(repo, "s", other, main)
    assert _no_output(repo)


def test_refuses_unresolvable_rev(repo: Path) -> None:
    base = commit(repo, "a.txt", "one\n")
    with pytest.raises(ReviewPackageError, match="commit"):
        write_review_package(repo, "s", base, "deadbeef" * 5)
    assert _no_output(repo)


def test_refuses_dash_argument(repo: Path) -> None:
    base = commit(repo, "a.txt", "one\n")
    with pytest.raises(ReviewPackageError, match="-"):
        write_review_package(repo, "s", "--output=x", base)
    with pytest.raises(ReviewPackageError, match="-"):
        write_review_package(repo, "s", base, "-p")
    assert _no_output(repo)


@pytest.mark.parametrize("slug", ["", "../x", "a/b", "-x", "a b", "a..b", ".hidden"])
def test_refuses_bad_slug(repo: Path, slug: str) -> None:
    base = commit(repo, "a.txt", "one\n")
    head = commit(repo, "b.txt", "two\n")
    with pytest.raises(ReviewPackageError, match="slug"):
        write_review_package(repo, slug, base, head)
    assert _no_output(repo)


def test_latin1_file_does_not_break(repo: Path) -> None:
    base = commit(repo, "a.txt", "one\n")
    (repo / "l.txt").write_bytes(b"caf\xe9\n")
    git(repo, "add", "l.txt")
    git(repo, "commit", "-q", "-m", "add latin1")
    head = git(repo, "rev-parse", "HEAD")
    path, size = write_review_package(repo, "s", base, head)
    assert path.is_file() and size > 0
    assert "add latin1" in path.read_text(encoding="utf-8")


def test_ignores_user_diff_config(repo: Path) -> None:
    base = commit(repo, "a.txt", "one\n")
    git(repo, "config", "color.ui", "always")
    git(repo, "config", "diff.external", "false")
    head = commit(repo, "b.txt", "two\n")
    path, _ = write_review_package(repo, "s", base, head)
    text = path.read_text(encoding="utf-8")
    assert "\x1b[" not in text
    assert "+two" in text
