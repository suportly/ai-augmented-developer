"""T020 — second fixed micro-feature of benchmark 0040 (spec 0040, SC #2, ADR-6)."""
from __future__ import annotations

import pathlib
import re

from aiadev.tasks_graph import batch_violations, parse_tasks, shared_file_pairs

BENCH = pathlib.Path(__file__).resolve().parents[1] / "docs" / "benchmark-0030"
MICRO = BENCH / "microfeature-0040.md"
PROMPT = BENCH / "prompt-0040.txt"


def _expected_tasks():
    text = MICRO.read_text(encoding="utf-8")
    m = re.search(r"```markdown\n(.*?)```", text, re.S)
    assert m, "microfeature-0040.md needs a fenced ```markdown block with the expected tasks.md"
    return parse_tasks(m.group(1))


def test_files_exist():
    assert MICRO.is_file()
    assert PROMPT.is_file()


def test_at_least_six_tasks():
    assert len(_expected_tasks()) >= 6


def test_exactly_three_tasks_share_batch_b1():
    marks = [t.batch for t in _expected_tasks() if t.batch]
    assert marks == ["B1", "B1", "B1"]


def test_batch_tasks_follow_the_batch_rules():
    tasks = _expected_tasks()
    assert batch_violations(tasks) == []
    for t in tasks:
        if t.batch:
            assert not t.create and t.modify


def test_no_blocking_shared_file_pair():
    assert [p for p in shared_file_pairs(_expected_tasks()) if p.severity == "block"] == []


def test_defect_key_exists_in_microfeature_but_not_in_prompt():
    micro = MICRO.read_text(encoding="utf-8")
    prompt = PROMPT.read_text(encoding="utf-8")
    assert "## Gabarito do defeito (não vai no prompt)" in micro
    assert "DEFEITO-PLANTADO" in micro
    for leak in ("DEFEITO-PLANTADO", "Gabarito", "off-by-one", "planted"):
        assert leak not in prompt


def test_prompt_declares_the_fixed_decomposition_and_avoids_savings_talk():
    prompt = PROMPT.read_text(encoding="utf-8")
    for t in _expected_tasks():
        assert t.id in prompt
    assert prompt.count("Batch: B1") == 3
    assert "token" not in prompt.lower()
