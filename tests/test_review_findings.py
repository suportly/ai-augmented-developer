"""Tests for the deferred/contested findings record (spec 0041, ADR-1)."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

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
    _record(tmp_path, deferred=("a.py:1 — x", "a.py:2 — x"))
    assert [f.id for f in read_findings(tmp_path)] == ["F001"]
    before = _bytes(tmp_path)

    assert _record(tmp_path, deferred=("a.py — x",)) == []
    assert _bytes(tmp_path) == before

    _record(tmp_path, "T003", deferred=("a.py — x",))
    mark(tmp_path, "F001", "discarded")
    _record(tmp_path, deferred=("a.py — x",))

    assert [f.id for f in read_findings(tmp_path)] == ["F001", "F002", "F003"]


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

    [event] = _record(tmp_path, withdrawn=("a.py:3 — x",))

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
        kept=("a.py —  x",),
    )

    with pytest.raises(FindingsError, match=r"a\.py"):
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
            Batch(deferred=("b.py — y",), **{field: ("a.py:9 — x",)}),
        )

    assert _bytes(tmp_path) == before
    mark(tmp_path, "F001", "kept")


@pytest.mark.parametrize("field", ["withdrawn", "kept"])
def test_repeated_contested_item_yields_one_state_event(
    tmp_path: Path, field: str
) -> None:
    events = _record(tmp_path, **{field: ("a.py:1 — x", "a.py:2 —  x")})

    assert [("kind" in e, e.get("state")) for e in events] == [
        (True, None),
        (False, field),
    ]


@pytest.mark.parametrize("dash", ["-", "\u2013"])
def test_line_range_keeps_the_first_line(tmp_path: Path, dash: str) -> None:
    _record(tmp_path, deferred=(f"a.py:3{dash}5 — x",))

    [finding] = read_findings(tmp_path)
    assert (finding.file, finding.line) == ("a.py", 3)
