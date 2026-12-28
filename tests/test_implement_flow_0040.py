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


def test_cli_has_no_withdrawn_commands() -> None:
    from aiadev.cli import main

    assert "review-package" not in main.commands
    assert set(main.commands["tasks"].commands) == {"done", "check"}
    assert "preflight" in main.commands


def test_old_batch_field_is_ignored_by_the_reader(tmp_path: Path) -> None:
    from aiadev import preflight

    feature = tmp_path / "specs" / "0001-x"
    feature.mkdir(parents=True)
    (feature / "spec.md").write_text("# S\n\n## User stories\n\n### Story 1 — A\n\n1. dado x\n", encoding="utf-8")
    (feature / "plan.md").write_text("# P\n", encoding="utf-8")
    (feature / "tasks.md").write_text(
        "# T\n\n### T001 — X\n\n- **Spec scenarios:** Story 1\n- **Batch:** B1, B2\n- **Files:**\n  - create: `a.py`\n",
        encoding="utf-8",
    )
    assert preflight.check("implement", feature, env={}, current_branch=lambda: "", repo_root=tmp_path) == []


def test_changelog_ships_only_what_stays() -> None:
    text = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    body = text[text.index("## [Unreleased]") : text.index("\n## [0.31.0]")]
    shipped, withdrawn = body.split("### Not shipped")
    assert "preflight implement" in shipped and "Co-Authored-By" in shipped and "12657" in shipped
    assert not WITHDRAWN.search(shipped)
    assert "**failed**" in withdrawn and "1.14" in withdrawn and "1.05" in withdrawn
    assert "522986d" in (ROOT / "CREDITS.md").read_text(encoding="utf-8")
