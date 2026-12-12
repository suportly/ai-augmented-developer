"""Mapa de cobertura dos evals de comportamento (spec 0038, Story 3, T017).

Confere que cada caso em ``evals/`` tem entrada em ``evals/coverage.yaml`` (e
vice-versa), que cada entrada declara ``covers`` (caminhos existentes) e um
``min_k`` inteiro, e que o resultado de execução não é versionado. Nenhum caso
é executado aqui.
"""
from __future__ import annotations

from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
EVALS = ROOT / "evals"
COVERAGE = EVALS / "coverage.yaml"

REQUIRED_COVERED = {
    "skills/specify/SKILL.md",
    "skills/plan/SKILL.md",
    "skills/tasks/SKILL.md",
    "skills/implement/SKILL.md",
    "agents/spec-document-reviewer.md",
    "agents/code-reviewer.md",
}


def _coverage() -> dict:
    assert COVERAGE.is_file(), "evals/coverage.yaml is missing"
    data = yaml.safe_load(COVERAGE.read_text(encoding="utf-8"))
    assert isinstance(data, dict) and isinstance(data.get("cases"), dict), (
        "coverage.yaml needs a top-level 'cases' mapping"
    )
    return data["cases"]


def _case_dirs() -> set[str]:
    if not EVALS.is_dir():
        return set()
    return {
        p.name for p in EVALS.iterdir()
        if p.is_dir() and p.name != "results"
    }


def test_every_case_dir_has_a_coverage_entry_and_vice_versa() -> None:
    cases = set(_coverage())
    dirs = _case_dirs()
    assert dirs - cases == set(), f"case dirs without coverage entry: {sorted(dirs - cases)}"
    assert cases - dirs == set(), f"coverage entries without case dir: {sorted(cases - dirs)}"


def test_each_entry_has_existing_covers_and_integer_min_k() -> None:
    for name, entry in _coverage().items():
        covers = entry.get("covers")
        assert isinstance(covers, list) and covers, f"{name}: covers must be a non-empty list"
        for rel in covers:
            assert (ROOT / rel).is_file(), f"{name}: covered path does not exist: {rel}"
        min_k = entry.get("min_k")
        assert isinstance(min_k, int) and not isinstance(min_k, bool), f"{name}: min_k must be an integer"
        assert min_k >= 1, f"{name}: min_k must be positive"


def test_covered_files_include_pipeline_skills_and_reviewers() -> None:
    covered = {rel for entry in _coverage().values() for rel in entry["covers"]}
    assert REQUIRED_COVERED <= covered, f"not covered: {sorted(REQUIRED_COVERED - covered)}"


def test_each_case_has_prompt_and_a_grader() -> None:
    assert _case_dirs(), "no eval cases under evals/"
    for name in _case_dirs():
        case = EVALS / name
        assert (case / "prompt.md").is_file(), f"{name}: prompt.md missing"
        assert list((case / "graders").glob("*.md")), f"{name}: no graders/*.md"


def test_results_dir_is_gitignored() -> None:
    lines = {
        ln.strip() for ln in (ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()
    }
    assert "evals/results/" in lines


# Keys and grader types documented for `claude plugin eval` (Claude Code 2.1.x);
# an unknown frontmatter key makes the agent refuse to load the case.
PROMPT_KEYS = {
    "schema_version", "name", "description", "tags", "plugins", "runs",
    "expected_outcome", "model", "max_turns", "timeout_seconds", "allowed_tools",
    "disallowed_tools", "append_system_prompt", "env",
}
GRADER_TYPES = {"regex", "tool_order", "tool_used", "file_exists", "llm", "baseline"}


def _frontmatter(path: Path) -> dict:
    text = path.read_text(encoding="utf-8")
    assert text.startswith("---\n"), f"{path}: no frontmatter"
    return yaml.safe_load(text.split("---", 2)[1])


def test_case_frontmatter_uses_only_documented_keys_and_grader_types() -> None:
    for name in _case_dirs():
        keys = set(_frontmatter(EVALS / name / "prompt.md"))
        assert keys <= PROMPT_KEYS, f"{name}: unknown prompt.md keys {sorted(keys - PROMPT_KEYS)}"
        for grader in (EVALS / name / "graders").glob("*.md"):
            assert _frontmatter(grader).get("type") in GRADER_TYPES, f"{grader}: bad grader type"


TRIGGER_SKILLS = ("specify", "plan", "tasks", "implement")
DEFECT_CASES = ("defect-spec-contradiction", "defect-weakened-test")


def _graders(case: str) -> list[dict]:
    return [_frontmatter(g) for g in sorted((EVALS / case / "graders").glob("*.md"))]


def test_trigger_cases_have_one_skill_invoked_grader() -> None:
    for skill in TRIGGER_SKILLS:
        case = f"trigger-{skill}"
        graders = _graders(case)
        assert len(graders) == 1, f"{case}: expected exactly one grader, got {len(graders)}"
        grader = graders[0]
        assert grader.get("type") == "tool_used", f"{case}: grader must be tool_used"
        assert grader.get("tool") == "Skill", f"{case}: grader must check the Skill tool"
        assert skill in str(grader.get("input_match", "")), f"{case}: input_match must name {skill}"
        assert grader.get("min", 1) >= 1, f"{case}: min must be at least 1"


def test_trigger_cases_withhold_the_edit_tools() -> None:
    for skill in TRIGGER_SKILLS:
        fm = _frontmatter(EVALS / f"trigger-{skill}" / "prompt.md")
        allowed = set(fm.get("allowed_tools", []))
        disallowed = set(fm.get("disallowed_tools", []))
        assert {"Write", "Edit"} <= disallowed, f"trigger-{skill}: disallowed_tools must hold Write and Edit"
        assert not ({"Write", "Edit"} & allowed), f"trigger-{skill}: Write/Edit must not be in allowed_tools"
        assert fm.get("max_turns", 0) >= 20, f"trigger-{skill}: max_turns must be at least 20"


def test_defect_cases_check_reviewer_dispatch_and_an_llm_verdict() -> None:
    cases = _coverage()
    for case in DEFECT_CASES:
        stems = {Path(rel).stem for rel in cases[case]["covers"] if rel.startswith("agents/")}
        assert len(stems) == 1, f"{case}: coverage must name exactly one agent file"
        graders = _graders(case)
        dispatch = [g for g in graders if g.get("type") == "tool_used"]
        llm = [g for g in graders if g.get("type") == "llm"]
        assert len(dispatch) == 1 and len(llm) == 1 and len(graders) == 2, (
            f"{case}: expected one tool_used and one llm grader"
        )
        assert dispatch[0].get("tool") == "Agent", f"{case}: dispatch grader must check the Agent tool"
        assert dispatch[0].get("min", 1) >= 1
        assert all(s in str(dispatch[0].get("input_match", "")) for s in stems), (
            f"{case}: input_match must name {sorted(stems)}"
        )
