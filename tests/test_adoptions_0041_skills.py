"""Spec 0041: text the skills must carry for the adopted behaviours."""

from __future__ import annotations

import importlib.util
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GATE = ROOT / "skills/requesting-code-review/references/review-gate.md"
PATH_TOTAL_LIMIT_0041 = 12957  # 12657 + 300 (spec 0041, cl-3)
GATE_TOKEN_LIMIT = 521  # ADR-11: the gate does not grow


def _gate() -> str:
    return re.sub(r"\s+", " ", GATE.read_text(encoding="utf-8"))


def test_gate_logs_through_the_cli() -> None:
    gate = _gate()
    assert "aiadev review log --feature <slug> --task <TID|branch-review> --verdict" in gate
    assert "--why-block" in gate
    assert "append_review_entry" not in gate


def test_gate_names_both_verdicts_and_maps_issues_found() -> None:
    gate = _gate()
    assert "--verdict APPROVED|CHANGES_REQUESTED" in gate
    assert re.search(r"`ISSUES_FOUND`[^.]*logged as `CHANGES_REQUESTED`", gate)


def test_gate_applies_finding_flags_to_any_log_call() -> None:
    assert re.search(r"[Oo]n any `review log` call[^.]*--defer", _gate())


def test_gate_notes_the_warning_on_the_same_log_call() -> None:
    assert re.search(r"that verdict's step 2 call[^.]*--note", _gate())


def test_gate_defers_unfixed_findings_and_marks_fixed_ones() -> None:
    gate = _gate()
    assert re.search(r'non-blocking finding left unfixed[^.]*--defer "file:line — text"', gate)
    assert re.search(r"fixed later[^.]*--fixed F001[^.]*approved", gate)
    assert re.search(r"[Nn]ever defer security findings", gate)


def test_gate_logs_document_reviews_with_an_explicit_reviewer() -> None:
    assert re.search(r"--task doc-review --reviewer <name>", _gate())


def test_gate_records_the_exhausted_budget_warning_with_note() -> None:
    assert re.search(r'--note "WARNING: reviewer exhausted re-dispatch budget', _gate())


def test_gate_stays_within_its_token_limit() -> None:
    assert math.ceil(len(GATE.read_text(encoding="utf-8")) / 4) <= GATE_TOKEN_LIMIT


def test_pipeline_path_stays_within_the_0041_limit() -> None:
    spec = importlib.util.spec_from_file_location("instruction_budget", ROOT / "scripts" / "instruction_budget.py")
    budget = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(budget)
    entries = json.loads((ROOT / "docs" / "instruction-budget.json").read_text(encoding="utf-8"))["entries"]
    assert budget.measure_all()["path:total"] <= PATH_TOTAL_LIMIT_0041
    assert entries["path:total"]["teto"] <= PATH_TOTAL_LIMIT_0041
