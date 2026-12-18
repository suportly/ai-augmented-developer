"""Spec 0040 Story 1 scenario 3 / SC #6: implementer writes report to a file, replies short."""
from __future__ import annotations

import pathlib

AGENT = pathlib.Path(__file__).resolve().parent.parent / "agents" / "implementer.md"


def _body() -> str:
    return AGENT.read_text(encoding="utf-8")


def test_agent_writes_full_report_to_file() -> None:
    body = _body()
    assert ".aiadev/implement/<slug>/task-<id>-report.md" in body
    assert "test output" in body


def test_agent_reply_limited_to_15_lines() -> None:
    body = _body()
    assert "at most 15 lines" in body
    assert "status on the first line" in body


def test_orchestrator_does_not_read_the_file() -> None:
    assert "does not read the file" in _body()
