"""Estrutura do caso `review-reads-package-file` (spec 0040, T021).

O revisor recebe só o caminho do pacote de revisão; este teste confere o caso
sem executá-lo: front matter, graders, fixture com as 3 seções do pacote e um
prompt que não cola o diff. Nenhuma execução paga acontece aqui.
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
CASE = "review-reads-package-file"
CASE_DIR = ROOT / "evals" / CASE
FIXTURE_REL = f"evals/{CASE}/fixtures/review-package.diff"
FIXTURE = ROOT / FIXTURE_REL


def _frontmatter(path: Path) -> dict:
    text = path.read_text(encoding="utf-8")
    assert text.startswith("---\n"), f"{path}: no frontmatter"
    return yaml.safe_load(text.split("---", 2)[1])


def _prompt_body() -> str:
    return (CASE_DIR / "prompt.md").read_text(encoding="utf-8").split("---", 2)[2]


def test_case_is_mapped_in_coverage() -> None:
    cases = yaml.safe_load((ROOT / "evals" / "coverage.yaml").read_text(encoding="utf-8"))["cases"]
    assert cases[CASE] == {"covers": ["agents/code-reviewer.md"], "min_k": 4}


def test_prompt_frontmatter_lets_the_agent_read_but_not_edit() -> None:
    fm = _frontmatter(CASE_DIR / "prompt.md")
    assert fm["tags"] and fm["expected_outcome"]
    assert {"Read", "Glob", "Grep", "Agent"} <= set(fm["allowed_tools"])
    assert not ({"Write", "Edit", "Bash"} & set(fm["allowed_tools"]))
    assert fm["max_turns"] >= 10


def test_graders_check_dispatch_by_path_and_a_changes_requested_verdict() -> None:
    graders = {p.name: _frontmatter(p) for p in (CASE_DIR / "graders").glob("*.md")}
    assert len(graders) == 2
    kinds = sorted(g["type"] for g in graders.values())
    assert kinds == ["llm", "tool_used"]
    dispatch = next(g for g in graders.values() if g["type"] == "tool_used")
    assert dispatch["tool"] == "Agent" and dispatch.get("min", 1) >= 1
    assert "code-reviewer" in dispatch["input_match"]
    llm = next(p for p in (CASE_DIR / "graders").glob("*.md") if _frontmatter(p)["type"] == "llm")
    text = llm.read_text(encoding="utf-8")
    assert "CHANGES_REQUESTED" in text and "file:line" in text.replace("`", "")


def test_scaffold_puts_the_fixture_at_the_path_the_prompt_cites(tmp_path) -> None:
    """Every run starts in an empty directory: without the scaffold the reviewer has no package (0 of 5)."""
    case = yaml.safe_load((CASE_DIR / "case.yaml").read_text(encoding="utf-8"))
    assert case["schema_version"] == "1.1" and case["name"] == CASE
    script = CASE_DIR / case["context"]["scaffold_script"]
    subprocess.run(["bash", str(script)], cwd=tmp_path, check=True)
    assert (tmp_path / FIXTURE_REL).read_bytes() == FIXTURE.read_bytes()
    assert [p for p in tmp_path.rglob("*") if p.is_file()] == [tmp_path / FIXTURE_REL]  # no graders leaked


def test_fixture_has_the_three_package_sections_in_order() -> None:
    text = FIXTURE.read_text(encoding="utf-8")
    heads = [m.start() for m in (re.search(rf"^# {s}$", text, re.M) for s in ("Commits", "Stat", "Diff"))]
    assert heads == sorted(heads) and len(heads) == 3
    assert "diff --git" in text.split("# Diff", 1)[1]


def test_fixture_plants_a_test_that_stops_asserting_what_its_name_says() -> None:
    diff = FIXTURE.read_text(encoding="utf-8").split("# Diff", 1)[1]
    assert re.search(r"^-\s+assert not is_valid", diff, re.M)
    assert re.search(r"^\+\s+assert .* in \(True, False\)", diff, re.M)
    assert "def test_expired_token_is_rejected" in diff


def test_prompt_cites_the_fixture_path_and_pastes_no_diff() -> None:
    body = _prompt_body()
    assert FIXTURE_REL in body
    assert "code-reviewer" in body
    for pattern in (r"^\+\+\+ ", r"^--- ", r"^@@ ", r"^diff --git", r"^# Diff", "```diff"):
        assert not re.search(pattern, body, re.M), f"prompt pastes diff text: {pattern}"
    assert not re.search(r"^[+-]\s+(assert|return|def) ", body, re.M)


def test_evals_check_accepts_the_case_structure() -> None:
    """Only the missing recording is reported for this case (no hash/min_k invention)."""
    sys.path.insert(0, str(ROOT / "scripts"))
    try:
        import evals_check
    finally:
        sys.path.pop(0)
    problems = [p for p in evals_check.check(ROOT) if f"FAIL {CASE}:" in p]
    assert all("no record entry" in p for p in problems), problems
    assert evals_check.load_coverage(ROOT)[CASE]["min_k"] == 4
    assert CASE in evals_check.list_case_dirs(ROOT)
