"""``aiadev tasks check`` — invalid inputs.

Spec: specs/0041-upstream-adoptions (T013, Story 2 scenario 8).
"""
from __future__ import annotations

import subprocess
from pathlib import Path

import pytest
from click.testing import CliRunner

from aiadev.cli import main

SLUG = "0099-demo"
TASKS_REL = f"specs/{SLUG}/tasks.md"
TASKS = """# Tasks

### T001 — first

- **Status:** pending
- **Files:**
  - modify: `keep.txt`

### T002 — no files

- **Status:** pending

### T003 — unreadable

- **Status:** pending
- **Files:**
  - modify: `keep.txt`
  - create: the new module
"""


def _git(repo: Path, *args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=repo, check=True, capture_output=True, text=True
    ).stdout


@pytest.fixture
def repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "repo"
    root.mkdir()
    _git(root, "init", "-q")
    _git(root, "config", "user.email", "t@example.com")
    _git(root, "config", "user.name", "T")
    _git(root, "config", "commit.gpgsign", "false")
    (root / "specs" / SLUG).mkdir(parents=True)
    (root / TASKS_REL).write_text(TASKS, encoding="utf-8")
    (root / "keep.txt").write_text("base\n")
    _git(root, "add", "-A")
    _git(root, "commit", "-qm", "init")
    monkeypatch.chdir(root)
    return root


def _run(*args: str):
    try:
        runner = CliRunner(mix_stderr=False)  # click 8.1; 8.2 always separates
    except TypeError:
        runner = CliRunner()
    return runner.invoke(main, ["tasks", "check", *args])


def _fails(reason: str, task_id: str, *files: str) -> None:
    result = _run(task_id, "--feature", SLUG, *files)
    assert result.exit_code == 1, result.output
    assert reason in result.stderr
    assert result.stdout == ""


def test_valid_input_exits_zero_names_the_task_and_writes_nothing(repo: Path) -> None:
    (repo / "keep.txt").write_text("changed\n")
    before = _git(repo, "status", "--porcelain")

    result = _run("T001", "--feature", SLUG, "keep.txt")

    assert result.exit_code == 0, result.output
    assert len(result.stdout.splitlines()) == 1 and "T001" in result.stdout
    assert _git(repo, "status", "--porcelain") == before


def test_unknown_task(repo: Path) -> None:
    _fails("task T009 not found", "T009", "keep.txt")


def test_empty_file_list(repo: Path) -> None:
    _fails("no files", "T001")


def test_task_without_declared_path(repo: Path) -> None:
    _fails("T002 declares no file", "T002", "keep.txt")


def test_unreadable_files_line_is_quoted_with_its_number(repo: Path) -> None:
    line = TASKS.splitlines().index("  - create: the new module") + 1
    _fails(f"{TASKS_REL}:{line}: unreadable Files line: create: the new module", "T003", "keep.txt")


@pytest.mark.parametrize(
    "content",
    [TASKS.replace("- **Status:** pending\n", "", 1), TASKS.replace("pending", "finished", 1)],
)
def test_malformed_tasks_md(repo: Path, content: str) -> None:
    (repo / TASKS_REL).write_text(content, encoding="utf-8")
    _fails("malformed", "T001", "keep.txt")


def test_undecodable_tasks_md(repo: Path) -> None:
    (repo / TASKS_REL).write_bytes(b"\xff")
    _fails("utf-8", "T001", "keep.txt")


def test_done_out_of_order_is_not_malformed(repo: Path) -> None:
    head, _, tail = TASKS.rpartition("**Status:** pending")
    (repo / TASKS_REL).write_text(head + "**Status:** done" + tail, encoding="utf-8")
    assert _run("T001", "--feature", SLUG, "keep.txt").exit_code == 0


def test_file_outside_the_repository(repo: Path) -> None:
    (repo.parent / "other.txt").write_text("x\n")
    _fails("outside the repository", "T001", "../other.txt")


def test_missing_untracked_file(repo: Path) -> None:
    _fails("does not exist", "T001", "nope.txt")


@pytest.mark.parametrize(
    "change",
    [("rm", "-q", "keep.txt"), ("mv", "keep.txt", "moved.txt")],
)
def test_staged_deletion_and_rename_old_path_resolve(repo: Path, change: tuple[str, ...]) -> None:
    _git(repo, *change)
    result = _run("T001", "--feature", SLUG, "keep.txt")
    assert result.exit_code == 0, result.output


def test_usage_error_stays_two(repo: Path) -> None:
    assert _run("T001", "keep.txt").exit_code == 2
    assert _run("T001", "--feature", "../x", "keep.txt").exit_code == 2
