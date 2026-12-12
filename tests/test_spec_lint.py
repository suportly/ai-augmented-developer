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


# --- T013: stories and scenarios (ADR-9) -------------------------------------

LABEL = "**Acceptance scenarios** (≥ 3 per story):"
VALID = "Given a state, When an action, Then a result."


def _story(n: int, scenarios: list[str], label: str | None = LABEL) -> str:
    parts = [f"### Story {n} — Title {n} (P1)\n", f"As a user, I want {n}.\n"]
    if label is not None:
        parts.append(label + "\n")
    parts.extend(f"{i}. {text}" for i, text in enumerate(scenarios, 1))
    return "\n".join(parts) + "\n"


def _stories_spec(*stories: str) -> str:
    return _spec({"User stories": "\n".join(stories)})


def _story_items(*stories: str) -> list[str]:
    return _aborting(spec_lint.check_stories_and_scenarios(_stories_spec(*stories)))


def test_three_valid_scenarios_yield_no_item() -> None:
    assert spec_lint.check_stories_and_scenarios(_stories_spec(_story(1, [VALID] * 3))) == []


def test_two_scenarios_abort_and_name_the_story() -> None:
    items = spec_lint.check_stories_and_scenarios(
        _stories_spec(_story(1, [VALID] * 3), _story(2, [VALID] * 2))
    )
    assert len(items) == 1
    assert items[0].would_abort is True
    assert "Story 2" in items[0].message
    assert "Story 1" not in items[0].message


def test_story_without_scenarios_label_counts_zero() -> None:
    items = _story_items(_story(1, [VALID] * 3, label=None))
    assert len(items) == 1 and "Story 1" in items[0]


@pytest.mark.parametrize(
    ("scenario", "missing"),
    [
        ("When an action, Then a result.", "Given"),
        ("Given a state, Then a result.", "When"),
        ("Given a state, When an action.", "Then"),
    ],
)
def test_scenario_missing_a_clause_names_story_and_number(scenario: str, missing: str) -> None:
    items = _story_items(_story(3, [VALID, scenario, VALID]))
    assert len(items) == 1
    assert "Story 3" in items[0] and "scenario 2" in items[0]
    assert missing in items[0]


@pytest.mark.parametrize(
    "scenario",
    [
        "Then a result, When an action, Given a state.",
        "When an action, Given a state, Then a result.",
        "Given a state, Then a result, When an action.",
    ],
)
def test_scenario_out_of_order_names_story_and_number(scenario: str) -> None:
    items = _story_items(_story(2, [VALID, VALID, scenario]))
    assert len(items) == 1
    assert "Story 2" in items[0] and "scenario 3" in items[0]
    assert "order" in items[0]


@pytest.mark.parametrize(
    "scenario",
    [
        "Dado um estado, Quando uma ação, Então um resultado.",
        "dado um estado, quando uma ação, então um resultado.",
        "GIVEN a state, WHEN an action, THEN a result.",
        "given a state, when an action, then a result.",
        "Dado um estado, When an action, Então um resultado.",
        "Given a state, When an action, Then a result, And more, E ainda.",
    ],
)
def test_accepted_spellings(scenario: str) -> None:
    assert _story_items(_story(1, [scenario] * 3)) == []


@pytest.mark.parametrize(
    "scenario",
    [
        "Given a state, Whenever it changes, Then a result.",
        "Given a state, When an action, Thence a result.",
        "Dados um estado, Quando uma ação, Então um resultado.",
        "Given a state, Quandoquer, Then a result.",
    ],
)
def test_clauses_match_whole_words_only(scenario: str) -> None:
    items = _story_items(_story(1, [VALID, VALID, scenario]))
    assert len(items) == 1 and "scenario 3" in items[0]


@pytest.mark.parametrize(
    "label",
    [
        "**Acceptance scenarios** (≥ 3 per story):",
        "**Acceptance scenarios** (Given / When / Then, ≥ 3 per story):",
        "**Acceptance scenarios:**",
        "**Acceptance scenarios**:",
        "**Acceptance scenarios**",
        "Acceptance scenarios (≥ 3 per story)",
        "#### Acceptance scenarios",
        "#### Acceptance scenarios (≥ 3 per story)",
        "**Cenários de aceite** (≥ 3 por story):",
        "**Cenários de aceitação:**",
    ],
)
def test_label_variants_are_recognised(label: str) -> None:
    assert _story_items(_story(1, [VALID] * 2, label=label))  # 2 scenarios: found, too few
    assert _story_items(_story(1, [VALID] * 3, label=label)) == []


def test_scenario_may_span_lines_and_sub_bullets() -> None:
    body = (
        "### Story 1 — Multi (P1)\n\n"
        f"{LABEL}\n\n"
        "1. Given a state\n"
        "   that takes two lines,\n"
        "   When an action happens,\n"
        "   Then a result follows.\n"
        "2. Given a state,\n"
        "   - When an action happens,\n"
        "   - Then a result follows.\n"
        "   - And another thing.\n"
        "3. Given a state\n"
        "\n"
        "   When an action happens after a blank line\n"
        "   Then a result follows.\n"
    )
    assert _story_items(body) == []


def test_numbered_sub_items_are_not_extra_scenarios() -> None:
    body = _story(1, [VALID, VALID]) + "   1. Given a, When b, Then c.\n"
    items = _story_items(body)
    assert len(items) == 1 and "Story 1" in items[0]


def test_trailing_paragraph_is_not_part_of_the_last_scenario() -> None:
    body = (
        _story(1, [VALID, VALID, "Given a state, When an action."])
        + "\nWhen reviewed, Then this note must not rescue scenario 3.\n"
    )
    items = _story_items(body)
    assert len(items) == 1 and "scenario 3" in items[0] and "Then" in items[0]


def test_text_after_the_list_does_not_become_a_scenario() -> None:
    body = _story(1, [VALID] * 3) + "\nA nota final fala dos cenários 1 a 3.\n\n10. not a scenario\n"
    assert _story_items(body) == []


def test_each_story_is_judged_on_its_own_scenarios() -> None:
    # Story 1 carries 3 valid scenarios; Story 2's label is missing; Story 3 is fine.
    items = _story_items(
        _story(1, [VALID] * 3), _story(2, [VALID] * 3, label=None), _story(3, [VALID] * 3)
    )
    assert len(items) == 1 and "Story 2" in items[0]


def test_comments_inside_stories_are_ignored() -> None:
    body = (
        "### Story 1 — Title <!-- optional -->\n\n"
        f"{LABEL}\n\n"
        "1. Given a, <!-- When x --> Then c.\n"
        "2. Given a, When b, Then c.\n"
        "3. Given a, When b, Then c.\n"
    )
    items = _story_items(body)
    assert len(items) == 1 and "scenario 1" in items[0] and "When" in items[0]


def test_only_the_user_stories_section_is_linted() -> None:
    spec = _spec(
        {
            "Problem": _story(1, [VALID]),
            "Success criteria": "1. nothing at all",
            "User stories": _story(1, [VALID] * 3),
        }
    )
    assert spec_lint.check_stories_and_scenarios(spec) == []


def test_stories_after_the_section_ends_are_not_linted() -> None:
    spec = _spec({"User stories": _story(1, [VALID] * 3), "Clarifications": _story(2, [VALID])})
    assert spec_lint.check_stories_and_scenarios(spec) == []


def test_missing_user_stories_section_is_not_this_rules_business() -> None:
    spec = "<!-- section: Problem -->\n## Problem\n\nSomething.\n"
    assert spec_lint.check_stories_and_scenarios(spec) == []
    assert spec_lint.check_stories_and_scenarios(_spec({"User stories": ""})) == []
    assert spec_lint.check_stories_and_scenarios(_spec({"User stories": "No headings."})) == []


def test_lint_spec_includes_the_stories_rule() -> None:
    items = spec_lint.lint_spec(_stories_spec(_story(2, [VALID] * 2)), _template())
    assert any(i.would_abort and "Story 2" in i.message for i in items)


@pytest.mark.parametrize("slug", SLUGS)
def test_frozen_fixtures_have_no_abort_from_any_rule(slug: str) -> None:
    text = (FIXTURES / slug / "spec.md").read_text(encoding="utf-8")
    items = spec_lint.lint_spec(text, _template())
    assert [i.message for i in items if i.would_abort] == []


def test_fixtures_actually_contain_stories_the_rule_reads() -> None:
    for slug in SLUGS:
        text = (FIXTURES / slug / "spec.md").read_text(encoding="utf-8")
        assert spec_lint.story_scenarios(text), slug
