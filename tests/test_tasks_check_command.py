"""``aiadev tasks check``.

Spec: specs/0041-upstream-adoptions (T013, T014; Story 2 scenarios 1-4 and 6-8).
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

- **Status:** done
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


# Story 2 scenarios 1-4, 6 and 7 (T014): what git says against Files.


def _block(task_id: str, *modify: str, status: str = "pending", deps: str = "") -> str:
    items = "".join(f"  - modify: `{p}`\n" for p in modify)
    dep = f"- **Depends on:** {deps}\n" if deps else ""
    return f"### {task_id} — t\n\n- **Status:** {status}\n{dep}- **Files:**\n{items}\n"


def _commit(repo: Path, tasks: str, *files: str) -> None:
    (repo / TASKS_REL).write_text(tasks, encoding="utf-8")
    for name in files:
        (repo / name).parent.mkdir(parents=True, exist_ok=True)
        (repo / name).write_text(f"{name}\n", encoding="utf-8")
    _git(repo, "add", "-A")
    _git(repo, "commit", "-qm", "setup")


def _write(repo: Path, *files: str) -> None:
    for name in files:
        (repo / name).parent.mkdir(parents=True, exist_ok=True)
        (repo / name).write_text("new content\n", encoding="utf-8")


def _lines(*files: str, task_id: str = "T001", code: int = 0) -> list[str]:
    result = _run(task_id, "--feature", SLUG, *files)
    assert result.exit_code == code, result.output + result.stderr
    return result.stdout.splitlines()


def test_no_deviation_is_one_ok_line(repo: Path) -> None:
    _write(repo, "keep.txt")
    assert _lines("keep.txt") == ["T001: ok, no deviation from Files"]


def test_outside_declared_and_declared_but_not_changed(repo: Path) -> None:
    _commit(repo, _block("T001", "a.txt", "b.txt"), "a.txt", "b.txt")
    _write(repo, "a file é.txt")
    out = _lines("a file é.txt", "b.txt")
    assert out == [
        "T001: outside Files: a file é.txt",
        "T001: in Files but not changed: a.txt",
        "T001: in Files but not changed: b.txt",
    ]


def test_declared_changed_but_not_delivered(repo: Path) -> None:
    _commit(repo, _block("T001", "a.txt", "b.txt"), "a.txt", "b.txt")
    _write(repo, "a.txt", "b.txt")
    assert _lines("a.txt") == [
        "T001: changed and in Files, but missing from your file list "
        "(add it before `tasks done`): b.txt"
    ]


def test_own_spec_dir_is_ignored(repo: Path) -> None:
    _write(repo, "keep.txt", f"specs/{SLUG}/notes.md")
    (repo / TASKS_REL).write_text(TASKS + "\n", encoding="utf-8")
    assert _lines("keep.txt", TASKS_REL) == ["T001: ok, no deviation from Files"]


def test_declared_and_delivered_directory_covers_its_content(repo: Path) -> None:
    _commit(repo, _block("T001", "pkg"), "pkg/a.py")
    _write(repo, "pkg/a.py", "pkg/sub/new.py")
    assert _lines("pkg") == ["T001: ok, no deviation from Files"]


def test_rename_counts_both_paths_and_deletion_counts_as_delivered(repo: Path) -> None:
    _commit(repo, _block("T001", "old.txt", "gone.txt"), "old.txt", "gone.txt")
    _git(repo, "config", "status.renames", "true")
    _git(repo, "mv", "old.txt", "new.txt")
    (repo / "gone.txt").unlink()
    assert _lines("old.txt", "new.txt", "gone.txt") == [
        "T001: outside Files: new.txt",
        _staged_warning("old.txt"),
        _staged_warning("new.txt"),
    ]


def test_ownerless_is_cut_at_twenty_with_the_total(repo: Path) -> None:
    _commit(repo, _block("T001", "keep.txt") + _block("T002", "theirs.txt"))
    _write(repo, "keep.txt", "theirs.txt", *(f"loose/{n:02}.txt" for n in range(25)))
    out = _lines("keep.txt")
    assert len(out) == 21
    assert out[0] == "T001: changed, not in your list and in no task's Files: loose/00.txt"
    assert out[-1] == "T001: 25 changed files have no owner in total; first 20 listed"
    assert not any("theirs.txt" in line for line in out)


def test_conflict_exits_three_until_the_dependency_is_declared(repo: Path) -> None:
    tasks = _block("T001", "keep.txt") + _block("T002", "shared.txt")
    _commit(repo, tasks, "shared.txt")
    _write(repo, "shared.txt", "loose.txt")
    out = _lines("shared.txt", code=3)
    line = "- **Depends on:** T001"
    assert (
        "T001: CONFLICT: T002 (not done) also modifies shared.txt. "
        f"In {TASKS_REL}, give T002 this line: `{line}`"
    ) in out
    assert any("in Files but not changed: keep.txt" in x for x in out)
    assert any("no task's Files: loose.txt" in x for x in out)

    head, sep, tail = tasks.partition("### T002")
    (repo / TASKS_REL).write_text(
        head + sep + tail.replace("- **Files:**", f"{line}\n- **Files:**"), encoding="utf-8"
    )
    assert not any("CONFLICT" in x for x in _lines("shared.txt"))


def test_conflict_line_keeps_the_dependencies_already_declared(repo: Path) -> None:
    tasks = (
        _block("T001", "keep.txt")
        + _block("T002", "shared.txt", deps="T003")
        + _block("T003", "x.txt", status="done")
    )
    _commit(repo, tasks, "shared.txt")
    _write(repo, "shared.txt")
    out = _lines("shared.txt", code=3)
    assert any("`- **Depends on:** T003, T001`" in x for x in out)


def test_done_task_is_not_a_conflict(repo: Path) -> None:
    tasks = _block("T001", "keep.txt") + _block("T002", "shared.txt", status="done")
    _commit(repo, tasks, "shared.txt")
    _write(repo, "keep.txt", "shared.txt")
    assert _lines("keep.txt", "shared.txt") == ["T001: outside Files: shared.txt"]


def test_user_git_config_and_subdirectory_do_not_change_the_result(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _git(repo, "config", "status.showUntrackedFiles", "no")
    _git(repo, "config", "status.relativePaths", "true")
    _write(repo, "sub/untracked.txt")
    monkeypatch.chdir(repo / "sub")
    assert _lines("untracked.txt")[0] == "T001: outside Files: sub/untracked.txt"


def test_writes_neither_the_index_nor_the_tree(repo: Path) -> None:
    _commit(repo, _block("T001", "keep.txt"), "keep.txt")
    _write(repo, "new.txt")
    (repo / "keep.txt").touch()  # stale stat: a plain `git status` would refresh the index
    index = (repo / ".git" / "index").read_bytes()

    def tree() -> list[tuple[Path, bytes]]:
        files = (p for p in repo.rglob("*") if p.is_file() and ".git" not in p.parts)
        return sorted((p, p.read_bytes()) for p in files)

    before = tree()

    _lines("new.txt")

    assert (repo / ".git" / "index").read_bytes() == index
    assert tree() == before


# T034: what `check` cannot verify, or `done` will refuse.


def test_unreadable_line_of_another_pending_task_is_a_warning(repo: Path) -> None:
    line = TASKS.splitlines().index("  - create: the new module") + 1
    head, _, tail = TASKS.rpartition("**Status:** done")
    (repo / TASKS_REL).write_text(head + "**Status:** pending" + tail, encoding="utf-8")
    _write(repo, "keep.txt")
    out = _lines("keep.txt")
    assert out == [
        f"T001: WARNING: T003 (not done): unreadable Files line at {TASKS_REL}:{line}: "
        "create: the new module; conflicts with it could not be checked"
    ]


def test_unreadable_line_of_a_done_task_is_silent(repo: Path) -> None:
    _write(repo, "keep.txt")
    assert _lines("keep.txt") == ["T001: ok, no deviation from Files"]


def test_unreadable_warning_keeps_the_conflict_exit_code(repo: Path) -> None:
    tasks = (
        _block("T001", "keep.txt")
        + _block("T002", "shared.txt")
        + "### T003 — t\n\n- **Status:** pending\n- **Files:**\n  - create: the new module\n"
    )
    _commit(repo, tasks, "shared.txt")
    _write(repo, "keep.txt", "shared.txt")
    out = _lines("keep.txt", "shared.txt", code=3)
    assert any("CONFLICT: T002" in x for x in out)
    assert any("WARNING: T003" in x for x in out)


def _staged_warning(path: str) -> str:
    return (
        f"T001: WARNING: {path} already has staged changes; `tasks done` will refuse it "
        f"until you run `git restore --staged -- {path}`"
    )


@pytest.mark.parametrize("change", [("add", "keep.txt"), ("rm", "-q", "-f", "keep.txt")])
def test_staged_delivered_path_is_a_warning(repo: Path, change: tuple[str, ...]) -> None:
    _commit(repo, _block("T001", "keep.txt"))
    _write(repo, "keep.txt")
    _git(repo, *change)
    index = (repo / ".git" / "index").read_bytes()
    assert _lines("keep.txt") == [_staged_warning("keep.txt")]
    assert (repo / ".git" / "index").read_bytes() == index


def test_delivered_directory_with_a_staged_change_is_a_warning(repo: Path) -> None:
    _commit(repo, _block("T001", "pkg"), "pkg/a.py")
    _write(repo, "pkg/a.py")
    _git(repo, "add", "pkg/a.py")
    assert _lines("pkg") == [_staged_warning("pkg")]


def test_suggested_unstage_path_works_from_a_subdirectory(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _commit(repo, _block("T001", "sub"), "sub/a b.txt")
    _write(repo, "sub/a b.txt")
    _git(repo, "add", "-A")
    monkeypatch.chdir(repo / "sub")
    assert any("`git restore --staged -- 'a b.txt'`" in x for x in _lines("a b.txt"))


def test_declared_path_with_spaces_is_compared(repo: Path) -> None:
    """Finding F002 of spec 0041."""
    tasks = TASKS.replace("  - modify: `keep.txt`", '  - create: `"docs/my file.md"`', 1)
    (repo / TASKS_REL).write_text(tasks, encoding="utf-8")
    (repo / "docs").mkdir()
    (repo / "docs" / "my file.md").write_text("x\n")

    result = _run("T001", "--feature", SLUG, "docs/my file.md")

    assert result.exit_code == 0, result.output
    assert "my file.md" not in result.output


HINT = 'quote a path with spaces inside the backticks: `"docs/my file.md"`'


@pytest.mark.parametrize("value", ["`Release Notes.md`", '"Release Notes.md"'])
def test_unreadable_line_with_a_spaced_token_says_how_to_write_the_path(
    repo: Path, value: str
) -> None:
    tasks = TASKS.replace("`keep.txt`", value, 1)
    (repo / TASKS_REL).write_text(tasks, encoding="utf-8")
    _fails(HINT, "T001", "keep.txt")


def test_other_unreadable_lines_do_not_get_the_hint(repo: Path) -> None:
    result = _run("T003", "--feature", SLUG, "keep.txt")
    assert result.exit_code == 1 and HINT not in result.stderr
