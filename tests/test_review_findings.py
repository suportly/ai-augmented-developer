"""Tests for the deferred/contested findings record (spec 0041, ADR-1)."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from aiadev.review_findings import (
    FINDINGS_FILE,
    Finding,
    FindingsError,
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
