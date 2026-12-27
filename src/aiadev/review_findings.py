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
from dataclasses import dataclass, replace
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


class FindingsError(ValueError):
    """The findings record cannot be read."""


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
