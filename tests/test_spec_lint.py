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


# --- T012: required sections (ADR-8) -----------------------------------------

import pytest  # noqa: E402

from aiadev import spec_lint  # noqa: E402

TEMPLATE_PATH = ROOT / "templates" / "spec-template.md"
REQUIRED = (
    "Problem",
    "Users and stakeholders",
    "Success criteria",
    "Non-goals",
    "User stories",
)
OPTIONAL = ("Clarifications", "Data touched", "Out-of-band effects", "Open risks")
ALL_SECTIONS = REQUIRED + OPTIONAL


def _spec(overrides: dict[str, str] | None = None) -> str:
    """A spec with every checked anchor filled, except where overridden."""
    bodies = {name: "Real content here." for name in ALL_SECTIONS}
    bodies.update(overrides or {})
    parts = ["# Feature specification: demo\n"]
    for name in ALL_SECTIONS:
        parts.append(f"<!-- section: {name} -->\n## {name}\n\n{bodies[name]}\n")
    return "\n".join(parts)


def _template() -> str:
    return TEMPLATE_PATH.read_text(encoding="utf-8")


def _aborting(items: list) -> list[str]:
    return [i.message for i in items if i.would_abort]


def test_filled_spec_has_no_items() -> None:
    assert spec_lint.check_required_sections(_spec()) == []
    assert spec_lint.check_required_sections(_spec(), _template()) == []


@pytest.mark.parametrize("section", REQUIRED)
@pytest.mark.parametrize("body", ["", "   \n\n", "-", "- \n-", "*", "<!-- only a comment -->"])
def test_required_section_empty_aborts_and_names_it(section: str, body: str) -> None:
    items = spec_lint.check_required_sections(_spec({section: body}))
    assert len(items) == 1
    assert items[0].would_abort is True
    assert f"'{section}'" in items[0].message


@pytest.mark.parametrize("section", REQUIRED)
def test_required_section_equal_to_template_body_aborts(section: str) -> None:
    template = _template()
    # Re-insert the exact template body (comments and all) into a filled spec.
    raw = _raw_template_section(template, section)
    items = spec_lint.check_required_sections(_spec({section: raw}), template)
    assert [i.message for i in items if f"'{section}'" in i.message]
    assert all(i.would_abort for i in items)


@pytest.mark.parametrize("section", REQUIRED)
def test_required_section_equal_to_nonempty_template_text_aborts(section: str) -> None:
    placeholder = f"Describe the {section.lower()} here."
    template = _spec({name: f"Template text for {name}." for name in REQUIRED})
    template = template.replace(f"Template text for {section}.", placeholder)
    items = spec_lint.check_required_sections(_spec({section: placeholder}), template)
    assert len(items) == 1 and items[0].would_abort is True
    assert f"'{section}'" in items[0].message
    # Same text without the template: the equality check is skipped.
    assert spec_lint.check_required_sections(_spec({section: placeholder})) == []


def _raw_template_section(template: str, section: str) -> str:
    start = template.index(f"<!-- section: {section} -->")
    start = template.index("\n", start) + 1
    nxt = template.find("\n<!-- section:", start)  # at line start, not the nested one
    raw = template[start : nxt if nxt != -1 else len(template)]
    # drop the heading line so the body can be placed under the helper heading
    return re.sub(r"^## .*\n", "", raw, count=1)


@pytest.mark.parametrize("section", OPTIONAL)
@pytest.mark.parametrize("body", ["", "-", "<!-- note -->"])
def test_optional_sections_empty_never_flagged(section: str, body: str) -> None:
    assert spec_lint.check_required_sections(_spec({section: body})) == []
    assert spec_lint.check_required_sections(_spec({section: body}), _template()) == []


def test_template_comment_with_inner_close_leaves_no_residue() -> None:
    # The template's Problem section holds a comment that itself contains
    # `<!-- section: X -->`; a non-greedy strip would leave `) are read ... -->`.
    template = _template()
    assert "`<!-- section: X -->`" in template
    # Without a template: only the empty-body check runs, and the comment-only
    # Problem body must count as empty (no residue text).
    items = spec_lint.check_required_sections(template)
    assert "'Problem'" in " ".join(i.message for i in items)
    bodies = spec_lint.section_bodies(template)
    assert bodies["Problem"] == ""
    assert "X" not in bodies  # the inner anchor-looking text is not an anchor


def test_inner_comment_text_does_not_hide_real_content() -> None:
    nested = "<!-- Anchors (`<!-- section: X -->`) are read by validators. -->"
    items = spec_lint.check_required_sections(_spec({"Problem": f"{nested}\n\nReal problem."}))
    assert items == []


def test_whole_template_flags_exactly_the_five_required_sections() -> None:
    template = _template()
    items = spec_lint.check_required_sections(template, template)
    named = {n for n in REQUIRED if any(f"'{n}'" in i.message for i in items)}
    assert named == set(REQUIRED)
    assert len(items) == len(REQUIRED)
    assert all(i.would_abort for i in items)
    for name in OPTIONAL:
        assert not any(f"'{name}'" in i.message for i in items)


def test_without_template_only_empty_body_check_runs() -> None:
    template_body = _raw_template_section(_template(), "User stories")
    spec = _spec({"User stories": template_body})
    # Template text alone is not "empty": no template -> no equality check.
    assert spec_lint.check_required_sections(spec) == []
    assert spec_lint.check_required_sections(spec, _template()) != []


def test_whitespace_differences_do_not_hide_template_text() -> None:
    template = "<!-- section: Problem -->\n## Problem\n\nDescribe   it\nhere.\n"
    spec = "<!-- section: Problem -->\n## Problem\n\nDescribe it   here.\n\n\n"
    items = spec_lint.check_required_sections(spec, template)
    assert [i.would_abort for i in items] == [True]


def test_translated_heading_still_compared() -> None:
    template = _template()
    spec = _template().replace("## User stories", "## Histórias de usuário")
    items = spec_lint.check_required_sections(spec, template)
    assert any("'User stories'" in i.message for i in items)


def test_unclosed_comment_is_literal_text_not_swallowing_the_spec() -> None:
    spec = _spec({"Problem": "<!-- never closed\n\nReal problem."})
    assert spec_lint.check_required_sections(spec) == []


def test_missing_anchor_is_not_this_rules_business() -> None:
    spec = "# demo\n\n<!-- section: Problem -->\n## Problem\n\nSomething.\n"
    assert spec_lint.check_required_sections(spec) == []


def test_lint_spec_aggregates_required_sections() -> None:
    items = spec_lint.lint_spec(_spec({"Non-goals": ""}), template_text=_template())
    assert [i.would_abort for i in items] == [True]
    assert "'Non-goals'" in items[0].message


@pytest.mark.parametrize("slug", SLUGS)
def test_frozen_fixtures_have_no_required_section_abort(slug: str) -> None:
    text = (FIXTURES / slug / "spec.md").read_text(encoding="utf-8")
    items = spec_lint.check_required_sections(text, _template())
    assert [i.message for i in items if i.would_abort] == []


def test_anchor_mentioned_in_prose_does_not_shadow_the_real_one() -> None:
    spec = (
        "<!-- section: Problem -->\n## Problem\n\n"
        "This spec renames the anchor <!-- section: Non-goals -->\n\n"
        "<!-- section: Non-goals -->\n## Non-goals\n\n- Nothing else.\n"
    )
    messages = [i.message for i in spec_lint.check_required_sections(spec)]
    assert not any("Non-goals" in m for m in messages)
    assert not any("Problem" in m for m in messages)


def test_numbered_marker_alone_counts_as_empty() -> None:
    spec = "<!-- section: Problem -->\n## Problem\n\n1.\n"
    issues = spec_lint.check_required_sections(spec)
    assert any("Problem" in i.message and i.would_abort for i in issues)
