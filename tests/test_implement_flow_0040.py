"""Story 6 of spec 0040: the `implement` flow is back to 0.31.0, plus the commit-trailer rule."""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PRODUCT_TEXT = ("skills", "agents", "templates", "commands", "rules", "presets")
WITHDRAWN = re.compile(
    r"review-package|tasks scan|model-tiers|fix-loop|references/batching|minors\.md|\*\*Batch:\*\*|barato\|intermediário"
)


def test_implement_forbids_the_trailer_unless_project_rules_ask() -> None:
    """The orchestrator wrote the trailers in the 0.31.0 arm, so the rule sits where it commits (step 7)."""
    text = (ROOT / "skills/implement/SKILL.md").read_text(encoding="utf-8")
    step7 = text[text.index("7. **Close the task, atomically**") : text.index("\n8. ")]
    assert "No `Co-Authored-By` trailer in any commit unless project rules ask" in step7


def test_product_text_does_not_mention_what_was_withdrawn() -> None:
    hits = [
        str(p.relative_to(ROOT))
        for top in PRODUCT_TEXT
        for p in (ROOT / top).rglob("*.md")
        if WITHDRAWN.search(p.read_text(encoding="utf-8"))
    ]
    assert hits == []
    refs = {p.name for p in (ROOT / "skills/implement/references").iterdir()}
    assert refs == {"task-context.md"}
