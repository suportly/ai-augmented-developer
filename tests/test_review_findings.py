"""Tests for the deferred/contested findings record (spec 0041, ADR-1)."""
from __future__ import annotations

import datetime
import json
import re
import subprocess
from pathlib import Path

import pytest
from click.testing import CliRunner

from aiadev.cli import main
from aiadev.pipeline_state import pipeline_snapshot
from aiadev.review_findings import (
    FINDINGS_FILE,
    Batch,
    Finding,
    FindingsError,
    append_events,
    mark,
    plan_events,
    read_findings,
)

_TS = "2026-12-27T10:00:00Z"


def _opening(finding_id: str = "F001", **overrides: object) -> dict:
    event: dict = {
        "id": finding_id,
        "kind": "deferred",
        "task_id": "T002",
        "file": "src/a.py",
        "line": 7,
        "text": "rename helper",
        "timestamp": _TS,
    }
    event.update(overrides)
    return event


def _change(finding_id: str = "F001", **overrides: object) -> dict:
    event: dict = {"id": finding_id, "state": "fixed", "by": "reviewer", "timestamp": _TS}
    event.update(overrides)
    return event


def _write(feature_dir: Path, *lines: object) -> None:
    text = "".join(
        (line if isinstance(line, str) else json.dumps(line)) + "\n" for line in lines
    )
    (feature_dir / FINDINGS_FILE).write_text(text, encoding="utf-8")


def test_missing_file_yields_no_findings(tmp_path: Path) -> None:
    assert FINDINGS_FILE == ".review-findings.jsonl"
    assert read_findings(tmp_path) == []


def test_deferred_opening_is_open_and_undecided(tmp_path: Path) -> None:
    _write(tmp_path, _opening())

    assert read_findings(tmp_path) == [
        Finding("F001", "deferred", "T002", "src/a.py", 7, "rename helper", "open", None)
    ]


def test_state_is_the_last_event_of_each_id_in_opening_order(tmp_path: Path) -> None:
    no_line = _opening("F002", kind="contested")
    del no_line["line"]
    _write(
        tmp_path,
        _opening("F001"),
        "",
        no_line,
        _opening("F003", kind="contested", line=None),
        _change("F002", state="withdrawn"),
        "   ",
        _change("F001", state="fixed"),
        _change("F001", state="discarded", by="person"),
    )

    found = read_findings(tmp_path)

    assert [(f.id, f.state, f.by, f.line) for f in found] == [
        ("F001", "discarded", "person", 7),
        ("F002", "withdrawn", "reviewer", None),
        ("F003", "open", None, None),
    ]


@pytest.mark.parametrize(
    "bad",
    [
        "{not json",
        "[1, 2]",
        _opening("F002", kind="nit"),
        _opening("F002", kind=["deferred"]),
        _opening("F002", task_id=2),
        _opening("F002", file=None),
        _opening("F002", line="7"),
        _opening("F002", line=True),
        {k: v for k, v in _opening("F002").items() if k != "text"},
        {k: v for k, v in _opening("F002").items() if k != "timestamp"},
        _opening("F001"),
        _change("F009"),
        _change(state="kept"),
        _change(state=["fixed"]),
        _change(by="alice"),
        {k: v for k, v in _change().items() if k != "by"},
        {k: v for k, v in _change().items() if k != "id"},
    ],
)
def test_bad_line_aborts_with_file_and_line_number(tmp_path: Path, bad: object) -> None:
    _write(tmp_path, _opening(), "", bad)

    with pytest.raises(FindingsError, match=r"\.review-findings\.jsonl:3: "):
        read_findings(tmp_path)


def test_contested_does_not_accept_deferred_states(tmp_path: Path) -> None:
    _write(tmp_path, _opening(kind="contested"), _change(state="fixed"))

    with pytest.raises(FindingsError, match=r":2: "):
        read_findings(tmp_path)


def test_undecodable_bytes_abort_with_line_number(tmp_path: Path) -> None:
    path = tmp_path / FINDINGS_FILE
    path.write_bytes(json.dumps(_opening()).encode() + b"\n\xff\xfe\n")

    with pytest.raises(FindingsError, match=r":2: "):
        read_findings(tmp_path)


def _record(feature_dir: Path, task_id: str = "T002", **items: tuple) -> list[dict]:
    events = plan_events(feature_dir, task_id, Batch(**items))
    append_events(feature_dir, events)
    return events


def _bytes(feature_dir: Path) -> bytes:
    return (feature_dir / FINDINGS_FILE).read_bytes()


def test_batch_defaults_to_nothing_and_creates_no_file(tmp_path: Path) -> None:
    assert Batch() == Batch((), (), (), ())
    assert plan_events(tmp_path, "T002", Batch()) == []

    append_events(tmp_path, [])

    assert not (tmp_path / FINDINGS_FILE).exists()


def test_planning_writes_nothing(tmp_path: Path) -> None:
    events = plan_events(tmp_path, "T002", Batch(deferred=("a.py — x",)))

    assert len(events) == 1
    assert not (tmp_path / FINDINGS_FILE).exists()


def test_deferred_items_round_trip(tmp_path: Path) -> None:
    events = _record(
        tmp_path,
        deferred=(
            "src/a.py:7 — rename helper — and its test",
            "docs/c: notes.md — typo",
        ),
    )

    assert read_findings(tmp_path) == [
        Finding("F001", "deferred", "T002", "src/a.py", 7,
                "rename helper — and its test", "open", None),
        Finding("F002", "deferred", "T002", "docs/c: notes.md", None,
                "typo", "open", None),
    ]
    assert all(
        re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z", e["timestamp"])
        for e in events
    )
    assert all("by" not in e for e in events)


@pytest.mark.parametrize(
    "item",
    ["a.py", "a.py - dash", " — text", "a.py — ", ":7 — text", "a.py — one\ntwo"],
)
@pytest.mark.parametrize("field", ["deferred", "withdrawn", "kept"])
def test_malformed_item_writes_nothing(tmp_path: Path, field: str, item: str) -> None:
    items: dict = {"deferred": ("ok.py — fine",)}
    items[field] = items.get(field, ()) + (item,)

    with pytest.raises(FindingsError) as error:
        plan_events(tmp_path, "T002", Batch(**items))

    assert repr(item) in str(error.value)
    assert not (tmp_path / FINDINGS_FILE).exists()


def test_identical_open_deferred_is_not_duplicated(tmp_path: Path) -> None:
    _record(tmp_path, deferred=("a.py:1 — x", "a.py:1 —  x"))
    assert [f.id for f in read_findings(tmp_path)] == ["F001"]
    before = _bytes(tmp_path)

    assert _record(tmp_path, deferred=("a.py:1 — x",)) == []
    assert _bytes(tmp_path) == before

    _record(tmp_path, "T003", deferred=("a.py:1 — x",))
    mark(tmp_path, "F001", "discarded")
    _record(tmp_path, deferred=("a.py:1 — x",))

    assert [f.id for f in read_findings(tmp_path)] == ["F001", "F002", "F003"]


def test_the_line_is_part_of_the_identity_of_a_deferred(tmp_path: Path) -> None:
    _record(tmp_path, deferred=("a.py:10 — m", "a.py:80 — m", "a.py — m"))

    assert [(f.id, f.line) for f in read_findings(tmp_path)] == [
        ("F001", 10),
        ("F002", 80),
        ("F003", None),
    ]
    assert _record(tmp_path, deferred=("a.py:80 — m", "a.py — m")) == []


def test_contested_on_different_lines_are_decided_apart(tmp_path: Path) -> None:
    _record(tmp_path, withdrawn=("a.py:10 — m",), kept=("a.py:80 — m",))

    assert [(f.id, f.line, f.state) for f in read_findings(tmp_path)] == [
        ("F001", 10, "withdrawn"),
        ("F002", 80, "kept"),
    ]


def test_fixed_closes_open_deferred_by_reviewer(tmp_path: Path) -> None:
    _record(tmp_path, deferred=("a.py — x",))

    _record(tmp_path, fixed=("F001", "F001"))

    [finding] = read_findings(tmp_path)
    assert (finding.state, finding.by) == ("fixed", "reviewer")
    assert len(_bytes(tmp_path).splitlines()) == 2


def test_redeferring_what_the_same_batch_fixes_opens_a_new_one(tmp_path: Path) -> None:
    _record(tmp_path, deferred=("a.py — x",))

    _record(tmp_path, deferred=("a.py — x",), fixed=("F001",))

    assert [(f.id, f.state) for f in read_findings(tmp_path)] == [
        ("F001", "fixed"),
        ("F002", "open"),
    ]


@pytest.mark.parametrize("finding_id", ["F009", "F002", "F003"])
def test_fixed_needs_an_open_deferred(tmp_path: Path, finding_id: str) -> None:
    _write(
        tmp_path,
        _opening("F001"),
        _opening("F002", kind="contested"),
        _opening("F003"),
        _change("F003"),
    )
    before = _bytes(tmp_path)

    with pytest.raises(FindingsError, match=finding_id):
        plan_events(tmp_path, "T002", Batch(deferred=("b.py — y",), fixed=(finding_id,)))

    assert _bytes(tmp_path) == before


def test_contested_outcomes_open_then_decide_by_reviewer(tmp_path: Path) -> None:
    _record(tmp_path, withdrawn=("a.py:3 — x",), kept=("b.py — y",))

    assert [(f.id, f.kind, f.line, f.state, f.by) for f in read_findings(tmp_path)] == [
        ("F001", "contested", 3, "withdrawn", "reviewer"),
        ("F002", "contested", None, "kept", "reviewer"),
    ]


def test_contested_again_reuses_the_id(tmp_path: Path) -> None:
    _record(tmp_path, kept=("a.py — x",))

    [event] = _record(tmp_path, withdrawn=("a.py — x",))

    assert (event["id"], event["state"]) == ("F001", "withdrawn")
    assert "kind" not in event
    assert [f.state for f in read_findings(tmp_path)] == ["withdrawn"]


def test_ids_continue_from_the_highest_and_lines_are_not_glued(tmp_path: Path) -> None:
    path = tmp_path / FINDINGS_FILE
    path.write_text(json.dumps(_opening("F041")), encoding="utf-8")

    _record(tmp_path, deferred=("b.py — y",))

    assert [f.id for f in read_findings(tmp_path)] == ["F041", "F042"]


@pytest.mark.parametrize(
    "kind,state",
    [
        ("deferred", "fixed"),
        ("deferred", "discarded"),
        ("contested", "withdrawn"),
        ("contested", "kept"),
    ],
)
def test_mark_records_the_person(tmp_path: Path, kind: str, state: str) -> None:
    _write(tmp_path, _opening(kind=kind))

    mark(tmp_path, "F001", state)

    [finding] = read_findings(tmp_path)
    assert (finding.state, finding.by) == (state, "person")


def test_person_may_overrule_a_kept_contest(tmp_path: Path) -> None:
    _record(tmp_path, kept=("a.py — x",))

    mark(tmp_path, "F001", "withdrawn")

    [finding] = read_findings(tmp_path)
    assert (finding.state, finding.by) == ("withdrawn", "person")


@pytest.mark.parametrize(
    "finding_id,state",
    [
        ("F009", "fixed"),
        ("F001", "kept"),
        ("F001", "open"),
        ("F002", "discarded"),
        ("F003", "discarded"),
    ],
)
def test_refused_mark_writes_nothing(tmp_path: Path, finding_id: str, state: str) -> None:
    _write(
        tmp_path,
        _opening("F001"),
        _opening("F002", kind="contested"),
        _opening("F003"),
        _change("F003"),
    )
    before = _bytes(tmp_path)

    with pytest.raises(FindingsError, match=finding_id):
        mark(tmp_path, finding_id, state)

    assert _bytes(tmp_path) == before


def test_same_item_withdrawn_and_kept_is_refused(tmp_path: Path) -> None:
    batch = Batch(
        deferred=("ok.py — fine",),
        withdrawn=("a.py:3 — x",),
        kept=("a.py:3 —  x",),
    )

    with pytest.raises(FindingsError, match=r"a\.py:3 — x"):
        plan_events(tmp_path, "T002", batch)

    assert not (tmp_path / FINDINGS_FILE).exists()


@pytest.mark.parametrize("decided", ["withdrawn", "kept"])
@pytest.mark.parametrize("field", ["withdrawn", "kept"])
def test_reviewer_cannot_override_a_person(
    tmp_path: Path, decided: str, field: str
) -> None:
    _record(tmp_path, kept=("a.py — x",))
    mark(tmp_path, "F001", decided)
    before = _bytes(tmp_path)

    with pytest.raises(FindingsError, match=r"'F001'.*person"):
        plan_events(
            tmp_path,
            "T002",
            Batch(deferred=("b.py — y",), **{field: ("a.py — x",)}),
        )

    assert _bytes(tmp_path) == before
    mark(tmp_path, "F001", "kept")


@pytest.mark.parametrize("field", ["withdrawn", "kept"])
def test_repeated_contested_item_yields_one_state_event(
    tmp_path: Path, field: str
) -> None:
    events = _record(tmp_path, **{field: ("a.py:1 — x", "a.py:1 —  x")})

    assert [("kind" in e, e.get("state")) for e in events] == [
        (True, None),
        (False, field),
    ]


@pytest.mark.parametrize("dash", ["-", "\u2013"])
def test_line_range_keeps_the_first_line(tmp_path: Path, dash: str) -> None:
    _record(tmp_path, deferred=(f"a.py:3{dash}5 — x",))

    [finding] = read_findings(tmp_path)
    assert (finding.file, finding.line) == ("a.py", 3)


# --- the record is not a review round and does not expire the approval -------

_YESTERDAY = (
    datetime.datetime.now(datetime.timezone.utc).date() - datetime.timedelta(days=1)
).isoformat()


def _git(repo: Path, *args: str) -> None:
    subprocess.run(
        ["git", "-c", "user.name=t", "-c", "user.email=t@example.com",
         "-c", "commit.gpgsign=false", *args],
        cwd=repo, check=True, capture_output=True,
    )


def _cli(*args: str) -> str:
    result = CliRunner().invoke(main, list(args))
    assert result.exit_code == 0, result.output
    return result.output


def _log(feature: str, task: str, verdict: str, *extra: str) -> None:
    _cli("review", "log", "--feature", feature, "--task", task,
         "--verdict", verdict, "--why-block", *extra)


def _reviewed_repo(repo: Path, monkeypatch: pytest.MonkeyPatch) -> list[Path]:
    """Finished, approved features whose logs and records come from the CLI."""
    monkeypatch.chdir(repo)
    _git(repo, "init", "-q", "-b", "feature/a")
    features = ["0041-a", "0042-b"]
    for number, feature in enumerate(features, start=41):
        directory = repo / "specs" / feature
        directory.mkdir(parents=True)
        (directory / "spec.md").write_text(
            f"# Feature specification: {feature}\n\n"
            f"**Branch:** `feature/{feature[5:]}`\n**Created:** {_YESTERDAY}\n"
            f"**Status:** Merged\n**Spec ID:** {number:04d}\n**Language:** en\n",
            encoding="utf-8",
        )
        (directory / "plan.md").write_text("# Plan\n", encoding="utf-8")
        (directory / "tasks.md").write_text(
            "# Tasks\n\n### T001 \u2014 one\n\n- **Status:** done\n"
            "\n### T002 \u2014 two\n\n- **Status:** done\n",
            encoding="utf-8",
        )
        for reviewer in ("plan-document-reviewer", "code-reviewer"):
            task = "doc-review" if reviewer != "code-reviewer" else "T001"
            _log(feature, task, "CHANGES_REQUESTED", "--reviewer", reviewer)
            _log(feature, task, "APPROVED", "--reviewer", reviewer,
                 "--defer", f"a.py:1 \u2014 {reviewer}")
        # Approved on the first pass: counting its finding as a round would show.
        _log(feature, "T002", "APPROVED", "--reviewer", "code-reviewer",
             "--defer", "b.py:2 \u2014 clean first pass")
        # Dated yesterday, so the approval below is newer than every log line.
        log = directory / ".review-log.jsonl"
        entries = [json.loads(line) for line in log.read_text().splitlines()]
        log.write_text("".join(
            json.dumps({**e, "timestamp": f"{_YESTERDAY}T10:0{i}:00Z"}) + "\n"
            for i, e in enumerate(entries)
        ))
    (repo / ".gitignore").write_text(".aiadev/\n", encoding="utf-8")
    (repo / ".aiadev").mkdir()
    (repo / ".aiadev" / "review.yaml").write_text(
        f'status: approved\ntimestamp: "{_YESTERDAY}T11:00:00Z"\n', encoding="utf-8"
    )
    _git(repo, "add", "-A")
    _git(repo, "commit", "-qm", "reviewed")
    return [repo / "specs" / feature for feature in features]


@pytest.mark.parametrize(
    "command,expected",
    [
        (("metrics", "--since", "2000-01-01", "--tasks"), "T001"),
        (("metrics", "--since", "2000-01-01", "--format", "json"), "code-reviewer"),
        (("metrics", "--feature", "0041-a", "--tasks"), "T001"),
        (("learn", "--format", "json"), "plan-document-reviewer"),
        (("next", "--feature", "0041-a"), "next: /aia:finishing-a-branch"),
    ],
)
def test_record_changes_no_reader_output(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    command: tuple[str, ...],
    expected: str,
) -> None:
    features = _reviewed_repo(tmp_path, monkeypatch)
    records = [directory / FINDINGS_FILE for directory in features]
    assert all(record.stat().st_size for record in records)

    with_record = _cli(*command)
    snapshot = pipeline_snapshot(tmp_path, feature="0041-a")
    for record in records:
        record.unlink()

    assert expected in with_record
    assert _cli(*command) == with_record
    assert pipeline_snapshot(tmp_path, feature="0041-a") == snapshot


def test_mark_and_its_commit_keep_the_approval(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    feature_dir = _reviewed_repo(tmp_path, monkeypatch)[0]
    log = (feature_dir / ".review-log.jsonl").read_bytes()

    _cli("review", "mark", "F001", "--feature", "0041-a", "--as", "discarded")
    _git(tmp_path, "add", f"specs/0041-a/{FINDINGS_FILE}")
    _git(tmp_path, "commit", "-qm", "record the decision")

    _cli("preflight", "finishing-a-branch", "--feature", "0041-a")
    assert "next: /aia:finishing-a-branch" in _cli("next", "--feature", "0041-a")
    assert (feature_dir / ".review-log.jsonl").read_bytes() == log
