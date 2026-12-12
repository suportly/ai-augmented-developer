"""Plan lint (spec 0038 T015, ADR-11)."""
from __future__ import annotations

from pathlib import Path

import pytest

from aiadev.spec_lint import lint_plan

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests" / "fixtures" / "spec_lint"
TEMPLATE = (ROOT / "templates" / "plan-template.md").read_text(encoding="utf-8")
SLUGS = sorted(p.name for p in FIXTURES.iterdir() if (p / "plan.md").is_file())

SECTIONS = (
    "Summary",
    "Technical context",
    "Constitution check",
    "Architecture decisions",
    "Project structure changes",
    "Phase breakdown",
)

_TABLE = """| Article | Applies? | Status | Evidence |
|---|---|---|---|
| I. Spec-first | Yes | PASS | approved |
| II. Test-first | Yes | {status} | tests first |
"""

_BODIES = {
    "Summary": "Adds a lint.",
    "Technical context": "| Field | Value |\n|---|---|\n| Language | Python |",
    "Constitution check": _TABLE.format(status="PASS"),
    "Architecture decisions": "- Decision: pure functions.",
    "Project structure changes": "```text\nsrc/x.py (new)\n```",
    "Phase breakdown": "### Phase 1 — Lint\n\n- write the rules",
}


def make_plan(**override: str | None) -> str:
    """A valid plan; ``Section_name=None`` drops the section, a string replaces its body."""
    parts = ["# Implementation plan: demo", "", "**Language:** en", ""]
    for name in SECTIONS:
        key = name.replace(" ", "_")
        body = override.get(key, _BODIES[name])
        if body is None:
            continue
        parts += [f"## {name}", "", body, ""]
    return "\n".join(parts)


def aborts(plan: str, template: str | None = TEMPLATE) -> list[str]:
    return [i.message for i in lint_plan(plan, template) if i.would_abort]


def warnings(plan: str, template: str | None = TEMPLATE) -> list[str]:
    return [i.message for i in lint_plan(plan, template) if not i.would_abort]


def test_valid_plan_has_no_items() -> None:
    assert lint_plan(make_plan(), TEMPLATE) == []


@pytest.mark.parametrize("section", SECTIONS)
def test_empty_section_aborts_and_names_it(section: str) -> None:
    plan = make_plan(**{section.replace(" ", "_"): ""})
    found = aborts(plan)
    assert len(found) == 1
    assert f"'{section}'" in found[0] and "empty" in found[0]


def _template_body(section: str) -> str:
    """The plan template's own text under ``## section``."""
    heading = f"## {section}"
    start = TEMPLATE.index(heading)
    stops = [
        at
        for at in (TEMPLATE.index(f"## {s}") for s in (*SECTIONS, "Risks and mitigations"))
        if at > start
    ]
    return TEMPLATE[start + len(heading) : min(stops)]


@pytest.mark.parametrize("section", SECTIONS)
def test_section_equal_to_template_aborts_and_names_it(section: str) -> None:
    plan = make_plan(**{section.replace(" ", "_"): _template_body(section)})
    found = [m for m in aborts(plan) if f"section '{section}'" in m]
    assert len(found) == 1, aborts(plan)
    # Summary and Architecture decisions are only a comment and a bare bullet
    # in the template, so they read as empty; the rest as template text.
    assert "empty" in found[0] or "template" in found[0]


@pytest.mark.parametrize(
    "section", ["Technical context", "Constitution check", "Project structure changes", "Phase breakdown"]
)
def test_template_text_is_reported_as_template_not_empty(section: str) -> None:
    plan = make_plan(**{section.replace(" ", "_"): _template_body(section)})
    found = [m for m in aborts(plan) if f"section '{section}'" in m]
    assert found and "still the template text" in found[0]


def test_unfilled_template_aborts_for_every_required_section() -> None:
    found = " ".join(aborts(TEMPLATE))
    for section in SECTIONS:
        assert f"'{section}'" in found


def test_comment_only_section_counts_as_empty() -> None:
    plan = make_plan(Summary="<!-- One paragraph. -->")
    assert any("'Summary'" in m and "empty" in m for m in aborts(plan))


def test_without_template_only_empty_bodies_abort() -> None:
    assert aborts(TEMPLATE, None) != []  # Summary comment, Architecture "-" are empty
    assert not any("still the template text" in m for m in aborts(TEMPLATE, None))


def test_headings_match_ignoring_case() -> None:
    plan = make_plan().replace("## Constitution check", "## Constitution Check")
    assert lint_plan(plan, TEMPLATE) == []


def test_fenced_hash_line_does_not_end_a_section() -> None:
    body = "```text\n# NEW\nsrc/x.py\n# MODIFIED\n```"
    plan = make_plan(Project_structure_changes=body)
    assert lint_plan(plan, TEMPLATE) == []


def test_phase_subsections_belong_to_phase_breakdown() -> None:
    plan = make_plan(Phase_breakdown="### Phase 1 — Lint\n\n- real work")
    assert lint_plan(plan, TEMPLATE) == []


def test_empty_status_aborts_and_names_the_article() -> None:
    found = aborts(make_plan(Constitution_check=_TABLE.format(status="")))
    assert len(found) == 1
    assert "'II. Test-first'" in found[0] and "Status" in found[0]


def test_template_status_text_aborts_and_names_the_article() -> None:
    found = aborts(make_plan(Constitution_check=_TABLE.format(status="PASS / FAIL / N/A")))
    assert len(found) == 1
    assert "'II. Test-first'" in found[0] and "PASS / FAIL / N/A" in found[0]


@pytest.mark.parametrize("status", ["PASS (com task)", "PASS", "N/A", "FAIL", "**PASS**", "`N/A`"])
def test_real_statuses_pass(status: str) -> None:
    assert aborts(make_plan(Constitution_check=_TABLE.format(status=status))) == []


def test_bold_template_status_still_aborts() -> None:
    found = aborts(make_plan(Constitution_check=_TABLE.format(status="**PASS / FAIL / N/A**")))
    assert len(found) == 1


def test_status_column_is_found_by_header_not_position() -> None:
    table = (
        "| Status | Article | Evidence |\n|---|---|---|\n"
        "| PASS | I. Spec-first | ok |\n"
        "| | II. Test-first | ok |\n"
    )
    found = aborts(make_plan(Constitution_check=table))
    assert len(found) == 1 and "'II. Test-first'" in found[0]


def test_row_missing_the_status_cell_aborts() -> None:
    table = "| Article | Applies? | Status |\n|---|---|---|\n| VII. Attribution | Yes |\n"
    found = aborts(make_plan(Constitution_check=table))
    assert len(found) == 1 and "'VII. Attribution'" in found[0]


def test_bold_article_name_is_reported_plain() -> None:
    table = "| Article | Status |\n|---|---|\n| **I. Spec-first** | |\n"
    found = aborts(make_plan(Constitution_check=table))
    assert "'I. Spec-first'" in found[0]


def test_table_outside_constitution_check_is_ignored() -> None:
    other = "| Field | Status |\n|---|---|\n| a | |\n"
    plan = make_plan(Technical_context=other)
    assert aborts(plan) == []


def test_missing_titles_warn_and_do_not_abort() -> None:
    plan = (
        make_plan()
        .replace("## Summary", "## Resumo")
        .replace("## Phase breakdown", "## Fases")
    )
    assert aborts(plan) == []
    found = warnings(plan)
    assert len(found) == 2
    assert any("'Summary'" in m for m in found)
    assert any("'Phase breakdown'" in m for m in found)


def test_fully_translated_plan_never_aborts() -> None:
    plan = "# Plano\n\n## Resumo\n\n## Contexto técnico\n\n## Verificação\n\n| A | Status |\n|--|--|\n| x | |\n"
    assert aborts(plan) == []
    assert len(warnings(plan)) == len(SECTIONS)


@pytest.mark.parametrize("slug", SLUGS)
def test_frozen_fixture_plans_have_no_aborts(slug: str) -> None:
    text = (FIXTURES / slug / "plan.md").read_text(encoding="utf-8")
    assert aborts(text) == []


def test_six_plan_fixtures_exist() -> None:
    assert len(SLUGS) == 6


# --- Constitution check with no marked article (Story 2, scenario 4) ---------


def test_section_with_no_table_aborts_saying_no_article_is_marked() -> None:
    found = aborts(make_plan(Constitution_check="We follow the constitution."))
    assert len(found) == 1
    assert "Constitution check" in found[0] and "no article" in found[0]


def test_table_with_header_only_aborts_saying_no_article_is_marked() -> None:
    table = "| Article | Applies? | Status |\n|---|---|---|\n"
    found = aborts(make_plan(Constitution_check=table))
    assert len(found) == 1 and "no article" in found[0]


def test_table_without_a_status_column_aborts_saying_no_article_is_marked() -> None:
    table = "| Article | Applies? |\n|---|---|\n| I. Spec-first | Yes |\n"
    found = aborts(make_plan(Constitution_check=table))
    assert len(found) == 1 and "no article" in found[0]


def test_plan_without_the_constitution_section_only_warns() -> None:
    plan = make_plan(Constitution_check=None)
    assert aborts(plan) == []
    assert any("'Constitution check'" in m for m in warnings(plan))


def test_marked_articles_do_not_trigger_the_no_article_abort() -> None:
    assert not any("no article" in m for m in aborts(make_plan()))


def test_no_real_plan_or_fixture_aborts_on_the_constitution_rule() -> None:
    plans = [*FIXTURES.glob("*/plan.md"), *(ROOT / "specs").glob("*/plan.md")]
    assert len(plans) >= 12
    bad = {
        p.relative_to(ROOT).as_posix(): aborts(p.read_text(encoding="utf-8"))
        for p in plans
        if any("no article" in m for m in aborts(p.read_text(encoding="utf-8")))
    }
    assert bad == {}


def test_empty_constitution_section_is_reported_once_as_empty() -> None:
    found = aborts(make_plan(Constitution_check=""))
    assert len(found) == 1 and "is empty" in found[0]
