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


# --- T005: per-task reviewer receives paths only (Story 1 scenario 4, SC #4) ---
SKILL = pathlib.Path(__file__).resolve().parent.parent / "skills" / "implement" / "SKILL.md"
REVIEWER = pathlib.Path(__file__).resolve().parent.parent / "agents" / "code-reviewer.md"
REQ_REVIEW = (
    pathlib.Path(__file__).resolve().parent.parent
    / "skills" / "requesting-code-review" / "SKILL.md"
)


def _reviewer_prompt() -> str:
    text = SKILL.read_text(encoding="utf-8")
    start = text.index("## Reviewer prompt")
    return text[start: text.index("\n## ", start + 5)]


def test_reviewer_prompt_passes_only_paths() -> None:
    section = _reviewer_prompt()
    assert "embedded" not in section
    assert "the diff, the test output" not in section
    assert "task-<id>-report.md" in section
    assert "review-<base7>..<head7>.diff" in section
    assert "tasks.md" in section
    assert "file:line" in section


def test_orchestrator_builds_package_and_cleans_up() -> None:
    text = SKILL.read_text(encoding="utf-8")
    assert "aiadev review-package --feature <slug> <base> <head>" in text
    assert "aiadev review-package --feature <slug> --clean" in text


def test_code_reviewer_agent_takes_paths_not_embedded() -> None:
    body = REVIEWER.read_text(encoding="utf-8")
    assert "embedded" not in body
    assert "file:line" in body


def test_requesting_code_review_does_not_embed_diff() -> None:
    body = REQ_REVIEW.read_text(encoding="utf-8")
    assert "the reviewer reads the diff" in body
    assert "embedded" not in body


# --- T005 round 1: implementer commits the code; `tasks done` commits only the status ---
def test_implementer_commits_code_with_task_id_subject() -> None:
    body = _body()
    assert "commit" in body.lower()
    assert "T<NNN> <title>" in body
    assert "tasks.md" in body


def test_tasks_done_commits_only_the_status_flip() -> None:
    text = SKILL.read_text(encoding="utf-8")
    line = next(ln for ln in text.splitlines() if "aiadev tasks done <TID>" in ln)
    assert "FILES" not in line
    assert '"<TID> status"' in line
    assert "one commit with code, tests and the status flip" not in text
    assert "One commit per task" not in text


def test_package_base_is_head_before_dispatch_and_head_after() -> None:
    text = SKILL.read_text(encoding="utf-8")
    assert "HEAD before" in text and "HEAD after" in text
