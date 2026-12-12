"""Spec and plan lint wired into the preflight (spec 0038 T016, ADR-8..12)."""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest
from click.testing import CliRunner

from aiadev.commands.preflight import preflight_command
from aiadev.preflight import check

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests" / "fixtures" / "spec_lint"
SLUGS = sorted(p.name for p in FIXTURES.iterdir() if p.is_dir())
WARN = {"AIADEV_PREFLIGHT": "warn"}
STRICT: dict[str, str] = {}


def feature(tmp_path: Path, slug: str = "0030-lean-pipeline") -> Path:
    """A feature dir holding the 0030 fixture spec, plan and a tasks.md."""
    directory = tmp_path / "specs" / slug
    directory.mkdir(parents=True)
    src = FIXTURES / "0030-lean-pipeline"
    shutil.copy(src / "spec.md", directory / "spec.md")
    shutil.copy(src / "plan.md", directory / "plan.md")
    (directory / "tasks.md").write_text("# Tasks\n", encoding="utf-8")
    return directory


def run(skill: str, directory: Path, env: dict[str, str] | None = None):
    return check(
        skill,
        directory,
        env=STRICT if env is None else env,
        current_branch=lambda: f"feature/{directory.name}",
        repo_root=directory.parents[1],
    )


def blank_section(path: Path, name: str) -> None:
    """Empty the body of spec section ``name``, keeping its anchor."""
    text = path.read_text(encoding="utf-8")
    start = text.index(f"<!-- section: {name} -->") + len(f"<!-- section: {name} -->")
    stop = text.index("<!-- section:", start)
    path.write_text(text[:start] + "\n\n" + text[stop:], encoding="utf-8")


def messages(issues, *, abort: bool) -> list[str]:
    return [i.message for i in issues if i.would_abort is abort]


# --- Acceptance: check("plan") returns the spec lint ------------------------


def test_plan_returns_spec_lint_aborts(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    blank_section(directory / "spec.md", "Problem")
    found = messages(run("plan", directory), abort=True)
    assert any("'Problem'" in m and "empty" in m for m in found)


def test_plan_returns_spec_lint_warnings(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    spec = directory / "spec.md"
    text = spec.read_text(encoding="utf-8").replace("**Language:** pt-BR", "**Language:** xx-XX")
    spec.write_text(text, encoding="utf-8")
    found = messages(run("plan", directory), abort=False)
    assert any("vague-qualifier check skipped" in m for m in found)


def test_plan_reports_a_real_vague_qualifier_with_its_line(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    spec = directory / "spec.md"
    lines = spec.read_text(encoding="utf-8").splitlines()
    at = next(i for i, ln in enumerate(lines) if "<!-- section: Success criteria -->" in ln)
    lines.insert(at + 1, "- O sistema deve ser rápido.")
    spec.write_text("\n".join(lines) + "\n", encoding="utf-8")
    found = messages(run("plan", directory), abort=False)
    assert any(f"line {at + 2}" in m and "vague qualifier" in m for m in found)


def test_plan_does_not_duplicate_a_missing_anchor(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    spec = directory / "spec.md"
    spec.write_text(
        spec.read_text(encoding="utf-8").replace("<!-- section: Problem -->", ""),
        encoding="utf-8",
    )
    found = messages(run("plan", directory), abort=True)
    assert sum("'Problem'" in m for m in found) == 1


def test_other_skills_do_not_run_the_spec_lint(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    blank_section(directory / "spec.md", "Problem")
    for skill in ("clarify", "tasks", "implement", "analyze"):
        assert not any("'Problem'" in i.message for i in run(skill, directory)), skill


# --- Acceptance: check("tasks") returns the plan lint ------------------------


def test_tasks_returns_plan_lint_aborts(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    plan = directory / "plan.md"
    plan.write_text(
        plan.read_text(encoding="utf-8").replace("PASS (com task)", ""), encoding="utf-8"
    )
    found = messages(run("tasks", directory), abort=True)
    assert any("Constitution check" in m for m in found)


def test_tasks_returns_plan_lint_warnings(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    plan = directory / "plan.md"
    plan.write_text(
        plan.read_text(encoding="utf-8").replace("## Summary", "## Resumo"), encoding="utf-8"
    )
    found = messages(run("tasks", directory), abort=False)
    assert any("no heading 'Summary'" in m for m in found)


def test_plan_lint_does_not_run_for_the_plan_skill(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    plan = directory / "plan.md"
    plan.write_text("# empty plan\n", encoding="utf-8")
    assert not any("plan.md" in i.message for i in run("plan", directory))


# --- Acceptance: warn mode downgrades every lint abort -----------------------


def test_warn_mode_downgrades_spec_and_plan_lint_aborts(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    blank_section(directory / "spec.md", "Problem")
    plan = directory / "plan.md"
    plan.write_text(
        "# Plan\n\n## Summary\n\n## Constitution check\n\nnone\n", encoding="utf-8"
    )
    assert messages(run("plan", directory), abort=True)
    assert messages(run("tasks", directory), abort=True)
    for skill in ("plan", "tasks"):
        strict = run(skill, directory)
        warned = run(skill, directory, WARN)
        assert [i.message for i in warned] == [i.message for i in strict]
        assert not any(i.would_abort for i in warned)


def test_tasks_aborts_on_an_empty_plan_and_warn_mode_downgrades_it(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    plan = directory / "plan.md"
    plan.write_text(
        "# Plan\n\n**Language:** pt-BR\n\n## Summary\n\n## Constitution check\n\nnone\n",
        encoding="utf-8",
    )
    strict = run("tasks", directory)
    assert any("'Summary'" in m for m in messages(strict, abort=True))
    assert any("no article" in m for m in messages(strict, abort=True))
    assert not any(i.would_abort for i in run("tasks", directory, WARN))


# --- Acceptance: the six fixture pairs produce zero abort --------------------


@pytest.mark.parametrize("slug", SLUGS)
def test_fixture_spec_has_no_abort_through_check(tmp_path: Path, slug: str) -> None:
    directory = tmp_path / "specs" / "demo"
    directory.mkdir(parents=True)
    shutil.copy(FIXTURES / slug / "spec.md", directory / "spec.md")
    assert messages(run("plan", directory), abort=True) == []


@pytest.mark.parametrize("slug", SLUGS)
def test_fixture_plan_has_no_abort_through_check(tmp_path: Path, slug: str) -> None:
    directory = tmp_path / "specs" / slug
    directory.mkdir(parents=True)
    shutil.copy(FIXTURES / slug / "spec.md", directory / "spec.md")
    shutil.copy(FIXTURES / slug / "plan.md", directory / "plan.md")
    assert messages(run("tasks", directory), abort=True) == []


def test_six_fixture_pairs_exist() -> None:
    assert len(SLUGS) == 6
    assert all((FIXTURES / s / n).is_file() for s in SLUGS for n in ("spec.md", "plan.md"))


# --- Acceptance: --format json carries the items in the existing keys --------


def test_cli_json_carries_lint_items(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    directory = feature(tmp_path)
    blank_section(directory / "spec.md", "Problem")
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("AIADEV_PREFLIGHT", raising=False)
    result = CliRunner().invoke(
        preflight_command, ["plan", "--feature", "0030-lean-pipeline", "--format", "json"]
    )
    payload = json.loads(result.stdout)
    lint = [i for i in payload["issues"] if "'Problem'" in i["message"]]
    assert lint and lint[0]["would_abort"] is True
    assert set(lint[0]) == {"message", "would_abort"}
    assert payload["ok"] is False


# --- Follow-up A: a malformed team.toml is an item, not a traceback ----------


def test_malformed_team_toml_is_a_visible_non_abort_item(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    config = tmp_path / "_aiadev"
    config.mkdir()
    (config / "team.toml").write_text("[lint.vague_qualifiers\nen = [\n", encoding="utf-8")
    issues = run("plan", directory)
    notes = [i for i in issues if "team.toml" in i.message]
    assert len(notes) == 1
    assert notes[0].would_abort is False
    assert "team.toml:" in notes[0].message  # file:line from customization
    assert "vague-qualifier check skipped" in notes[0].message


def test_malformed_team_toml_still_runs_the_other_spec_rules(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    config = tmp_path / "_aiadev"
    config.mkdir()
    (config / "team.toml").write_text("not = [valid\n", encoding="utf-8")
    blank_section(directory / "spec.md", "Problem")
    issues = run("plan", directory)
    assert any("'Problem'" in m for m in messages(issues, abort=True))
    skipped = [i for i in issues if "vague-qualifier" in i.message]
    assert len(skipped) == 1  # no second "no list" note


def test_malformed_team_toml_does_not_crash_the_cli(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    feature(tmp_path)
    config = tmp_path / "_aiadev"
    config.mkdir()
    (config / "team.toml").write_text("[[[\n", encoding="utf-8")
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("AIADEV_PREFLIGHT", raising=False)
    result = CliRunner().invoke(preflight_command, ["plan", "--feature", "0030-lean-pipeline"])
    assert result.exception is None or isinstance(result.exception, SystemExit)
    assert "team.toml" in result.output


# --- Circular import guard ---------------------------------------------------


@pytest.mark.parametrize(
    "code",
    [
        "import aiadev.spec_lint; import aiadev.preflight",
        "import aiadev.preflight; import aiadev.spec_lint",
        "import aiadev.preflight",
        "import aiadev.spec_lint",
    ],
)
def test_import_order_has_no_cycle(code: str) -> None:
    done = subprocess.run(
        [sys.executable, "-c", code], capture_output=True, text=True, cwd=ROOT
    )
    assert done.returncode == 0, done.stderr


# --- docs/articles/preflight.md (task T029) ----------------------------------

ARTICLE = ROOT / "docs" / "articles" / "preflight.md"


def _article_checks() -> str:
    text = ARTICLE.read_text(encoding="utf-8")
    return text.split("## What it checks", 1)[1].split("\n## ", 1)[0]


def test_article_names_the_spec_lint_aborts_of_preflight_plan() -> None:
    section = " ".join(_article_checks().split())
    assert "preflight plan" in section
    assert "template text" in section
    assert "fewer than 3" in section
    assert "Given" in section and "When" in section and "Then" in section


def test_article_names_the_vague_qualifier_warning_and_its_override() -> None:
    section = " ".join(_article_checks().split())
    assert "vague qualifier" in section
    assert "templates/lint/vague-qualifiers.toml" in section
    assert "[lint.vague_qualifiers]" in section
    assert "_aiadev/team.toml" in section
    assert "does not abort" in section


def test_article_names_the_plan_lint_aborts_of_preflight_tasks() -> None:
    section = " ".join(_article_checks().split())
    assert "preflight tasks" in section
    assert "Constitution Check" in section
    assert "Status" in section
    assert "Technical context" in section
    assert "English titles" in section
    assert "AIADEV_PREFLIGHT=warn" in section


# --- T030: team.toml qualifier override and time budget through check("plan") --


def _add_criteria(spec: Path, *sentences: str) -> None:
    """Insert one bullet per sentence right under the Success criteria anchor."""
    lines = spec.read_text(encoding="utf-8").splitlines()
    at = next(i for i, ln in enumerate(lines) if "<!-- section: Success criteria -->" in ln)
    lines[at + 1 : at + 1] = [f"- {sentence}" for sentence in sentences]
    spec.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _vague_notes(issues) -> list[str]:
    return [i.message for i in issues if "vague qualifier" in i.message]


def test_team_override_replaces_the_language_list_through_plan(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    _add_criteria(
        directory / "spec.md", "O sistema deve ser rápido.", "O sistema deve ser turbinado."
    )

    # Control: with no override the default pt-BR list flags "rápido" and not "turbinado".
    control = run("plan", directory)
    before = _vague_notes(control)
    assert any("rápido" in m for m in before)
    assert not any("turbinado" in m for m in before)

    # The override replaces the whole pt-BR list, so the result flips both ways.
    config = tmp_path / "_aiadev"
    config.mkdir()
    (config / "team.toml").write_text(
        '[lint.vague_qualifiers]\npt-BR = ["turbinado"]\n', encoding="utf-8"
    )
    issues = run("plan", directory)
    after = _vague_notes(issues)
    assert any("turbinado" in m for m in after)
    assert not any("rápido" in m for m in after)
    # A warning, never an abort, and no "skipped" note replaces it.
    assert not any(i.would_abort for i in issues if "vague qualifier" in i.message)
    assert messages(issues, abort=True) == messages(control, abort=True)
    assert not any("skipped" in i.message for i in issues)


def test_plan_on_a_300_line_spec_finishes_under_one_second(tmp_path: Path) -> None:
    directory = feature(tmp_path)
    spec = directory / "spec.md"
    stories = []
    for n in range(7, 27):
        stories.append(
            f"### Story {n} — Cenário {n} (P2)\n\n"
            f"Como usuário, quero o item {n}.\n\n"
            "**Acceptance scenarios** (≥ 3 per story):\n\n"
            + "\n".join(
                f"{i}. Given um estado {n}.{i}, When uma ação {n}.{i}, Then um resultado {n}.{i}."
                for i in (1, 2, 3)
            )
            + "\n"
        )
    text = spec.read_text(encoding="utf-8")
    anchor = "<!-- section: Clarifications -->"
    spec.write_text(text.replace(anchor, "\n".join(stories) + "\n" + anchor, 1), encoding="utf-8")
    lines = spec.read_text(encoding="utf-8").count("\n") + 1
    assert lines >= 300

    best = float("inf")
    for _ in range(3):
        started = time.perf_counter()
        issues = run("plan", directory)
        best = min(best, time.perf_counter() - started)
    # A real, full pass: the spec is valid (no abort) and the lint did run on it.
    assert messages(issues, abort=True) == []
    assert best < 1.0, f"preflight plan took {best:.3f}s on {lines} lines"
