"""Record of deferred and contested review findings (spec 0041, ADR-1).

``specs/<slug>/.review-findings.jsonl`` is append-only, one event per line:

* opening: ``id``, ``kind`` (``deferred`` or ``contested``), ``task_id``,
  ``file``, ``line`` (optional), ``text``, ``timestamp``;
* state change: ``id``, ``state``, ``by`` (``reviewer`` or ``person``),
  ``timestamp``.

The current state of a finding is the last event of its ``id``. A finding
with no state change is ``open`` with ``by`` None. That includes a
``contested`` one, which is then still undecided: ``withdrawn`` and ``kept``
are the only states an event may give it.

Unlike the review log, a line that cannot be understood aborts the read,
because skipping it would lose a finding.

Stdlib only. No I/O happens at import time.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from pathlib import Path

FINDINGS_FILE = ".review-findings.jsonl"

_STATES = {
    "deferred": ("open", "fixed", "discarded"),
    "contested": ("withdrawn", "kept"),
}

_AUTHORS = ("reviewer", "person")


@dataclass(frozen=True)
class Finding:
    """One finding and its current state."""

    id: str
    kind: str
    task_id: str
    file: str
    line: int | None
    text: str
    state: str
    by: str | None


@dataclass(frozen=True)
class Batch:
    """The findings of one reviewer answer, as raw strings.

    ``fixed`` holds ids; the others hold ``file[:line] — text`` items.
    """

    deferred: tuple[str, ...] = ()
    fixed: tuple[str, ...] = ()
    withdrawn: tuple[str, ...] = ()
    kept: tuple[str, ...] = ()


class FindingsError(ValueError):
    """The findings record cannot be read, or a change to it is refused."""


def _text(event: dict, field: str) -> str:
    """Return the string value of ``field``, or raise ValueError."""
    value = event.get(field)
    if not isinstance(value, str) or not value:
        raise ValueError(f"'{field}' must be a non-empty string")
    return value


def _apply(findings: dict[str, Finding], event: object) -> None:
    """Fold one event into ``findings``, or raise ValueError."""
    if not isinstance(event, dict):
        raise ValueError("not a JSON object")
    finding_id = _text(event, "id")
    _text(event, "timestamp")
    if "kind" in event:
        kind = _text(event, "kind")
        if kind not in _STATES:
            raise ValueError(f"unknown kind '{kind}'")
        if finding_id in findings:
            raise ValueError(f"duplicate id '{finding_id}'")
        line = event.get("line")
        if line is not None and type(line) is not int:
            raise ValueError("'line' must be an integer")
        findings[finding_id] = Finding(
            id=finding_id,
            kind=kind,
            task_id=_text(event, "task_id"),
            file=_text(event, "file"),
            line=line,
            text=_text(event, "text"),
            state="open",
            by=None,
        )
        return
    finding = findings.get(finding_id)
    if finding is None:
        raise ValueError(f"unknown id '{finding_id}'")
    state = _text(event, "state")
    if state not in _STATES[finding.kind]:
        raise ValueError(f"state '{state}' not allowed for {finding.kind}")
    by = _text(event, "by")
    if by not in _AUTHORS:
        raise ValueError(f"'by' must be one of {', '.join(_AUTHORS)}")
    findings[finding_id] = replace(finding, state=state, by=by)


def read_findings(feature_dir: Path) -> list[Finding]:
    """Return the findings of ``feature_dir`` in opening order."""
    path = feature_dir / FINDINGS_FILE
    if not path.exists():
        return []
    findings: dict[str, Finding] = {}
    for number, raw in enumerate(path.read_bytes().split(b"\n"), start=1):
        if not raw.strip():
            continue
        try:
            _apply(findings, json.loads(raw.decode("utf-8")))
        except ValueError as error:
            raise FindingsError(f"{path}:{number}: {error}") from error
    return list(findings.values())


def _parse(item: str) -> tuple[str, int | None, str]:
    """Split ``file[:line] — text``, or raise FindingsError."""
    location, _, text = item.partition(" — ")
    location, text = location.strip(), text.strip()
    line = None
    numbered = re.fullmatch(r"(.*):([0-9]+)(?:[-\u2013][0-9]+)?", location)
    if numbered:
        location, line = numbered[1].strip(), int(numbered[2])
    if not location or not text or "\n" in item or "\r" in item:
        raise FindingsError(f"expected 'file[:line] — text' on one line, got {item!r}")
    return location, line, text


def _require(findings: dict[str, Finding], finding_id: str, state: str) -> None:
    """Raise FindingsError unless ``finding_id`` may move to ``state``.

    A ``deferred`` finding must still be open. A ``contested`` one may be
    decided again, so a person can overrule what the reviewer kept.
    """
    finding = findings.get(finding_id)
    if finding is None:
        raise FindingsError(f"unknown id '{finding_id}'")
    if state == "open" or state not in _STATES[finding.kind]:
        raise FindingsError(
            f"{finding_id}: state '{state}' not allowed for {finding.kind}"
        )
    if finding.kind == "deferred" and finding.state != "open":
        raise FindingsError(f"{finding_id} is already {finding.state}")


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def plan_events(feature_dir: Path, task_id: str, batch: Batch) -> list[dict]:
    """Validate ``batch`` and return its events, writing nothing."""
    if not task_id:
        raise FindingsError("task id must not be empty")
    findings = {f.id: f for f in read_findings(feature_dir)}
    deferred = [_parse(item) for item in batch.deferred]
    contested = [
        (state, _parse(item))
        for state, items in (("withdrawn", batch.withdrawn), ("kept", batch.kept))
        for item in items
    ]
    outcomes: dict[tuple[str, int | None, str], str] = {}
    for state, (file, line, text) in contested:
        if outcomes.setdefault((file, line, text), state) != state:
            where = file if line is None else f"{file}:{line}"
            raise FindingsError(f"both withdrawn and kept: '{where} — {text}'")
    fixed = tuple(dict.fromkeys(batch.fixed))
    for finding_id in fixed:
        _require(findings, finding_id, "fixed")

    timestamp = _now()
    number = max(
        (int(i[1:]) for i in findings if re.fullmatch(r"F[0-9]+", i)), default=0
    )
    events: list[dict] = []
    # (kind, file, line, text) -> id of what this task already has on record;
    # no line is a value of its own
    known = {
        (f.kind, f.file, f.line, f.text): f.id
        for f in findings.values()
        if f.task_id == task_id
        and (f.kind == "contested" or (f.state == "open" and f.id not in fixed))
    }

    def opening(kind: str, file: str, line: int | None, text: str) -> str:
        nonlocal number
        number += 1
        finding_id = f"F{number:03d}"
        event = {"id": finding_id, "kind": kind, "task_id": task_id, "file": file}
        if line is not None:
            event["line"] = line
        events.append({**event, "text": text, "timestamp": timestamp})
        known[kind, file, line, text] = finding_id
        return finding_id

    def change(finding_id: str, state: str) -> None:
        events.append(
            {"id": finding_id, "state": state, "by": "reviewer", "timestamp": timestamp}
        )

    for file, line, text in deferred:
        if ("deferred", file, line, text) not in known:
            opening("deferred", file, line, text)
    for finding_id in fixed:
        change(finding_id, "fixed")
    decided: set[str] = set()
    for state, (file, line, text) in contested:
        finding_id = known.get(("contested", file, line, text))
        if finding_id in findings and findings[finding_id].by == "person":
            raise FindingsError(f"'{finding_id}' was already decided by the person")
        finding_id = finding_id or opening("contested", file, line, text)
        if finding_id not in decided:
            decided.add(finding_id)
            change(finding_id, state)
    return events


def append_events(feature_dir: Path, events: list[dict]) -> None:
    """Append ``events`` to the record of ``feature_dir`` in one write."""
    if not events:
        return
    data = "".join(json.dumps(event) + "\n" for event in events).encode("utf-8")
    with (feature_dir / FINDINGS_FILE).open("a+b") as handle:
        if handle.seek(0, 2):
            handle.seek(-1, 2)
            if handle.read(1) != b"\n":
                data = b"\n" + data
        handle.write(data)


def mark(feature_dir: Path, finding_id: str, state: str) -> None:
    """Record a person's decision about ``finding_id``."""
    _require({f.id: f for f in read_findings(feature_dir)}, finding_id, state)
    append_events(
        feature_dir,
        [{"id": finding_id, "state": state, "by": "person", "timestamp": _now()}],
    )
