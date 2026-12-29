"""``aiadev review log`` and ``aiadev review mark``.

Spec: specs/0041-upstream-adoptions (T004, T005; Story 1 scenarios 4, 5, 6, 9
and Story 4 scenario 6).
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest
from click.testing import CliRunner

from aiadev.cli import main
from aiadev.review_findings import (
    FINDINGS_FILE,
    Batch,
    append_events,
    plan_events,
    read_findings,
)

SLUG = "0099-demo"
LOG = ".review-log.jsonl"
TASKS = """# Tasks

### T001 — first

- **Status:** pending
"""


@pytest.fixture
def repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    for slug in ("0001-other", SLUG):
        (tmp_path / "specs" / slug).mkdir(parents=True)
    (tmp_path / "specs" / SLUG / "tasks.md").write_text(TASKS)
    monkeypatch.chdir(tmp_path)
    return tmp_path


def _run(*args: str, task: str = "T001", verdict: str = "APPROVED", feature: str = SLUG):
    return CliRunner().invoke(
        main,
        ["review", "log", "--feature", feature, "--task", task, "--verdict", verdict, *args],
    )


def _feature(repo: Path) -> Path:
    return repo / "specs" / SLUG


def _log(repo: Path) -> list[dict]:
    return [json.loads(x) for x in (_feature(repo) / LOG).read_text().splitlines()]


def _nothing_written(repo: Path) -> None:
    assert not list(repo.glob(f"specs/*/{LOG}"))
    assert not list(repo.glob(f"specs/*/{FINDINGS_FILE}"))


def test_log_without_findings_writes_only_the_log(repo: Path) -> None:
    res = _run("--why-block")
    assert res.exit_code == 0, res.output
    (entry,) = _log(repo)
    assert entry.pop("timestamp").endswith("Z")
    assert entry == {
        "reviewer": "code-reviewer",
        "verdict": "APPROVED",
        "has_why_no_issues_block": True,
        "task_id": "T001",
    }
    assert not (_feature(repo) / FINDINGS_FILE).exists()
    assert not (repo / "specs" / "0001-other" / LOG).exists()
    assert len(res.output.splitlines()) == 1


def test_log_records_findings_and_lists_open_ones_from_a_subdirectory(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sub = repo / "src" / "deep"
    sub.mkdir(parents=True)
    monkeypatch.chdir(sub)
    res = _run(
        "--defer", "a.py:3 — first", "--defer", "b.py — second", "--note", "limit reached",
        "--kept", "c.py:1 — contested", verdict="CHANGES_REQUESTED",
    )
    assert res.exit_code == 0, res.output
    assert res.output.splitlines()[1:] == [
        "F001 a.py:3 — first",
        "F002 b.py — second",
        "F003 kept — c.py:1 — contested",
    ]
    (entry,) = _log(repo)
    assert entry["note"] == "limit reached"
    assert entry["has_why_no_issues_block"] is False
    assert set(entry) == {
        "timestamp", "reviewer", "verdict", "has_why_no_issues_block", "task_id", "note",
    }

    res = _run("--fixed", "F001", "--withdrawn", "d.py:2 — wrong")
    assert res.exit_code == 0, res.output
    # only the contested ones touched by this call: F003 is not repeated
    assert res.output.splitlines()[1:] == [
        "F002 b.py — second",
        "F004 withdrawn — d.py:2 — wrong",
    ]
    states = {f.id: (f.state, f.by) for f in read_findings(_feature(repo))}
    assert states["F001"] == ("fixed", "reviewer")
    assert states["F003"] == ("kept", "reviewer")
    assert states["F004"] == ("withdrawn", "reviewer")
    assert len(_log(repo)) == 2


@pytest.mark.parametrize("task", ["branch-review", "doc-review"])
def test_non_task_reviews_work_without_tasks_md(repo: Path, task: str) -> None:
    (_feature(repo) / "tasks.md").unlink()
    res = _run("--reviewer", "spec-document-reviewer", task=task)
    assert res.exit_code == 0, res.output
    assert _log(repo)[0]["task_id"] == task


def test_doc_review_requires_explicit_reviewer(repo: Path) -> None:
    res = _run(task="doc-review")
    assert res.exit_code == 2
    assert "--reviewer" in res.output
    _nothing_written(repo)


@pytest.mark.parametrize(
    ("kwargs", "args", "message"),
    [
        ({"task": "T009"}, (), "T009 not found"),
        ({"feature": "0404-none"}, (), "not found"),
        ({"feature": ".."}, (), "invalid --feature"),
        ({}, ("--defer", "a.py:1 — ok", "--fixed", "F009"), "unknown id"),
        ({}, ("--defer", "no separator"), "expected"),
    ],
)
def test_invalid_input_writes_nothing(repo: Path, kwargs, args, message: str) -> None:
    res = _run(*args, **kwargs)
    assert res.exit_code != 0
    assert message in res.output
    assert isinstance(res.exception, SystemExit)
    _nothing_written(repo)


def test_task_id_without_tasks_md_fails(repo: Path) -> None:
    (_feature(repo) / "tasks.md").unlink()
    res = _run()
    assert res.exit_code == 1
    assert "tasks.md not found" in res.output
    _nothing_written(repo)


def test_undecodable_tasks_md_fails_cleanly(repo: Path) -> None:
    (_feature(repo) / "tasks.md").write_bytes(b"\xff\xfe")
    res = _run()
    assert res.exit_code == 1
    assert res.output.startswith("ERROR:")
    assert isinstance(res.exception, SystemExit)
    _nothing_written(repo)


def test_log_write_failure_says_findings_were_recorded(repo: Path) -> None:
    (_feature(repo) / LOG).mkdir()
    res = _run("--defer", "a.py:1 — kept on disk")
    assert res.exit_code == 1
    assert "review log NOT written" in res.output
    assert "findings were recorded" in res.output
    assert [f.id for f in read_findings(_feature(repo))] == ["F001"]


def test_findings_write_failure_leaves_no_log(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def boom(*_args: object) -> None:
        raise OSError("disk full")

    monkeypatch.setattr("aiadev.commands.review.append_events", boom)
    res = _run("--defer", "a.py:1 — x")
    assert res.exit_code == 1
    assert "review log NOT written" in res.output
    assert "disk full" in res.output
    assert not (_feature(repo) / LOG).exists()


def test_rerun_after_log_failure_recovers(repo: Path) -> None:
    append_events(_feature(repo), plan_events(_feature(repo), "T001", Batch(("a.py:1 — x",))))
    (_feature(repo) / LOG).mkdir()
    res = _run("--fixed", "F001", "--defer", "b.py:2 — y")
    assert res.exit_code == 1
    assert "findings were recorded" in res.output

    res = _run("--defer", "b.py:2 — y")  # still blocked, nothing new to write
    assert res.exit_code == 1
    assert "no new findings were recorded" in res.output
    assert "nothing was recorded" not in res.output

    (_feature(repo) / LOG).rmdir()
    res = _run("--defer", "b.py:2 — y")
    assert res.exit_code == 0, res.output
    assert len(_log(repo)) == 1
    states = {f.id: f.state for f in read_findings(_feature(repo))}
    assert states == {"F001": "fixed", "F002": "open"}


def _mark(finding_id: str, state: str, feature: str = SLUG):
    return CliRunner().invoke(
        main, ["review", "mark", finding_id, "--feature", feature, "--as", state]
    )


def _seed(repo: Path) -> None:
    batch = Batch(("a.py:3 — first", "b.py — second"), kept=("c.py:1 — contested",))
    append_events(_feature(repo), plan_events(_feature(repo), "T001", batch))


def _snapshot(repo: Path) -> dict[str, bytes]:
    return {p.name: p.read_bytes() for p in _feature(repo).iterdir()}


def test_mark_records_the_person_and_leaves_the_log_alone(
    repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _seed(repo)
    log = b'{"verdict": "APPROVED"}\n{"cut'
    (_feature(repo) / LOG).write_bytes(log)
    sub = repo / "src" / "deep"
    sub.mkdir(parents=True)
    monkeypatch.chdir(sub)

    for finding_id, state, line in [
        ("F001", "discarded", "F001 discarded — a.py:3 — first"),
        ("F002", "fixed", "F002 fixed — b.py — second"),
        ("F003", "withdrawn", "F003 withdrawn — c.py:1 — contested"),
        ("F003", "kept", "F003 kept — c.py:1 — contested"),
    ]:
        res = _mark(finding_id, state)
        assert res.exit_code == 0, res.output
        assert res.output == line + "\n"
        item = {f.id: f for f in read_findings(_feature(repo))}[finding_id]
        assert (item.state, item.by) == (state, "person")

    assert (_feature(repo) / LOG).read_bytes() == log


def test_mark_does_not_create_the_log(repo: Path) -> None:
    _seed(repo)
    res = _mark("F001", "discarded")
    assert res.exit_code == 0, res.output
    assert not (_feature(repo) / LOG).exists()


@pytest.mark.parametrize(
    ("seeded", "finding_id", "state", "feature", "code", "message"),
    [
        (True, "F009", "discarded", SLUG, 1, "unknown id"),
        (True, "F001", "kept", SLUG, 1, "not allowed for deferred"),
        (True, "F003", "discarded", SLUG, 1, "not allowed for contested"),
        (False, "F001", "discarded", SLUG, 1, "unknown id"),
        (True, "F001", "discarded", "0404-none", 1, "not found"),
        (True, "F001", "discarded", "..", 2, "invalid --feature"),
    ],
)
def test_refused_mark_writes_nothing(
    repo: Path, seeded: bool, finding_id: str, state: str, feature: str,
    code: int, message: str,
) -> None:
    if seeded:
        _seed(repo)
    before = _snapshot(repo)
    res = _mark(finding_id, state, feature)
    assert res.exit_code == code, res.output
    assert message in res.output
    assert isinstance(res.exception, SystemExit)
    assert _snapshot(repo) == before


@pytest.mark.parametrize(
    ("task", "args"),
    [
        ("T001", ("--defer", "a.py:80 — first")),
        ("T001", ("--defer", "a.py:3 — first")),
        ("branch-review", ("--defer", "a.py — first")),
        ("T001", ("--kept", "a.py:9 — first")),
    ],
)
def test_log_warns_when_a_new_finding_repeats_a_person_decision(
    repo: Path, task: str, args: tuple[str, str]
) -> None:
    _seed(repo)
    assert _mark("F001", "discarded").exit_code == 0
    res = _run(*args, task=task)
    assert res.exit_code == 0, res.output
    assert res.output.splitlines()[-1] == (
        "F004 repeats F001, which the person already marked discarded"
    )
    assert res.output.count("repeats") == 1
    assert len(_log(repo)) == 1


def test_log_warns_once_per_new_finding_naming_the_most_recent_match(repo: Path) -> None:
    _seed(repo)
    assert _mark("F001", "discarded").exit_code == 0
    assert _run("--defer", "a.py:80 — first").exit_code == 0
    assert _mark("F004", "fixed").exit_code == 0
    res = _run("--defer", "a.py:90 — first", "--defer", "c.py:2 — contested")
    assert res.exit_code == 0, res.output
    assert [x for x in res.output.splitlines() if "repeats" in x] == [
        "F005 repeats F004, which the person already marked fixed"
    ]


def test_log_gives_no_notice_without_a_person_decision(repo: Path) -> None:
    _seed(repo)  # F003 was kept by the reviewer only
    res = _run("--defer", "a.py:80 — first", "--defer", "c.py:5 — contested")
    assert res.exit_code == 0, res.output
    assert "repeats" not in res.output

    assert _mark("F001", "discarded").exit_code == 0
    res = _run("--defer", "a.py:80 — first", "--defer", "z.py:3 — first")
    assert res.exit_code == 0, res.output
    assert "repeats" not in res.output  # nothing new matches the decided one
