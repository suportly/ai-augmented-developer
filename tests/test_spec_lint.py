"""Spec lint (spec 0038 T011): frozen fixtures of specs/plans 0030-0035."""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests" / "fixtures" / "spec_lint"
SLUGS = (
    "0030-lean-pipeline",
    "0031-context-hygiene",
    "0032-find-skills",
    "0033-design-step",
    "0034-frontend-design-quality",
    "0035-frontend-design-attribution",
)


def test_twelve_fixtures_exist() -> None:
    found = [
        FIXTURES / slug / name
        for slug in SLUGS
        for name in ("spec.md", "plan.md")
        if (FIXTURES / slug / name).is_file()
    ]
    assert len(found) == 12


def test_fixtures_have_no_relative_links() -> None:
    link = re.compile(r"\]\((?!https?://|#|mailto:)[^)\s]+\)")
    for path in FIXTURES.rglob("*.md"):
        assert not link.search(path.read_text(encoding="utf-8")), path


def _story_2_scenario_2(text: str) -> str:
    story = re.search(r"^### Story 2\b.*?(?=^### Story 3\b)", text, re.M | re.S)
    assert story, "Story 2 not found"
    scenario = re.search(r"^2\.\s+(.*?)(?=^\d+\.\s|\Z)", story.group(0), re.M | re.S)
    assert scenario, "scenario 2 not found"
    return scenario.group(1)


def test_0032_story_2_scenario_2_has_given_when_then_in_order() -> None:
    text = (FIXTURES / "0032-find-skills" / "spec.md").read_text(encoding="utf-8")
    scenario = _story_2_scenario_2(text)
    positions = [scenario.find(word) for word in ("Given", "When", "Then")]
    assert all(p >= 0 for p in positions), scenario
    assert positions == sorted(positions), scenario
