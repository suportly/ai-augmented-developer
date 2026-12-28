"""Mapa de cobertura dos evals de comportamento (spec 0038, Story 3, T017).

Confere que cada caso em ``evals/`` tem entrada em ``evals/coverage.yaml`` (e
vice-versa), que cada entrada declara ``covers`` (caminhos existentes) e um
``min_k`` inteiro, e que o resultado de execução não é versionado. Nenhum caso
é executado aqui.
"""
from __future__ import annotations

import os
import re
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
REVIEWER_DEFECT_CASES = ("defect-swallowed-error", "defect-tautological-test")
DEFECT_CASES = ("defect-spec-contradiction", "defect-weakened-test", *REVIEWER_DEFECT_CASES)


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
        extra = 1 if case in REVIEWER_DEFECT_CASES else 0  # read-the-reference
        assert len(dispatch) == 1 and len(llm) == 1 and len(graders) == 2 + extra, (
            f"{case}: expected one tool_used and one llm grader"
        )
        assert dispatch[0].get("tool") == "Agent", f"{case}: dispatch grader must check the Agent tool"
        assert dispatch[0].get("min", 1) >= 1
        assert all(s in str(dispatch[0].get("input_match", "")) for s in stems), (
            f"{case}: input_match must name {sorted(stems)}"
        )


def test_reviewer_defect_cases_cover_the_reference_and_cannot_write() -> None:
    # Spec 0041, success criterion 4: 4 of 5; ADR-12: no Bash in these cases.
    reference = "skills/requesting-code-review/references/silent-failures-and-tests.md"
    cases = _coverage()
    for case in REVIEWER_DEFECT_CASES:
        assert sorted(cases[case]["covers"]) == ["agents/code-reviewer.md", reference], case
        assert cases[case]["min_k"] == 4, case
        fm = _frontmatter(EVALS / case / "prompt.md")
        assert {"Write", "Edit", "Bash"} <= set(fm.get("disallowed_tools", [])), case
        assert not {"Write", "Edit", "Bash"} & set(fm.get("allowed_tools", [])), case


def test_reviewer_defect_cases_require_the_text_of_the_reference() -> None:
    # In the first recording (T029) the reviewer never opened it, 0 of 10 runs.
    reference = (
        ROOT / "skills/requesting-code-review/references/silent-failures-and-tests.md"
    ).read_text(encoding="utf-8")
    agent = (ROOT / "agents/code-reviewer.md").read_text(encoding="utf-8")
    for case in REVIEWER_DEFECT_CASES:
        grader = _frontmatter(EVALS / case / "graders" / "read-the-reference.md")
        assert (grader["type"], grader["target"]) == ("regex", "trace"), case
        assert re.search(grader["pattern"], json.dumps(reference)), case
        prompt = (EVALS / case / "prompt.md").read_text(encoding="utf-8")
        for other in (agent, prompt):
            assert not re.search(grader["pattern"], json.dumps(other)), case


# --- evals_check.py: the record matches content and minimums (T018) ----------

import ast
import hashlib
import importlib.util
import json
import subprocess

import pytest

SCRIPT = ROOT / "scripts" / "evals_check.py"


@pytest.fixture(scope="module")
def ec():
    spec = importlib.util.spec_from_file_location("evals_check", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode("utf-8"))


@pytest.fixture
def repo(tmp_path, ec):
    """A tiny repo: two cases, one covered file each, a valid record."""
    _write(tmp_path / "skills/a/SKILL.md", "skill a\n")
    _write(tmp_path / "agents/b.md", "agent b\n")
    for case in ("case-a", "case-b"):
        _write(tmp_path / f"evals/{case}/prompt.md", f"prompt {case}\n")
        _write(tmp_path / f"evals/{case}/graders/g.md", f"grader {case}\n")
    _write(tmp_path / "evals/results/run.json", "{}")  # agent output: ignored
    _write(
        tmp_path / "evals/coverage.yaml",
        "cases:\n"
        "  case-a:\n    covers: [skills/a/SKILL.md]\n    min_k: 3\n"
        "  case-b:\n    covers: [agents/b.md]\n    min_k: 3\n",
    )
    _record(tmp_path, ec)
    return tmp_path


def _record(root: Path, ec, **override) -> None:
    cov = ec.load_coverage(root)
    hashes = ec.compute_hashes(cov, root)
    cases = {
        name: {
            "k": 4, "n": 5, "min_k": 3, "date": "2026-12-12",
            "agent_version": "2.1.0", "hash": hashes[name],
        }
        for name in cov
    }
    for name, fields in override.items():
        name = name.replace("_", "-")
        cases[name].update(fields)
    _write(root / "evals/record.json", json.dumps({"version": 1, "cases": cases}))


def _run(ec, root: Path, capsys) -> tuple[int, str]:
    code = ec.main(["--check", "--root", str(root)])
    return code, capsys.readouterr().out


def test_matching_record_passes(ec, repo, capsys) -> None:
    code, out = _run(ec, repo, capsys)
    assert code == 0, out
    assert out.startswith("OK") and "2 cases" in out and "FAIL" not in out


def test_changed_covered_file_fails_and_names_the_case(ec, repo, capsys) -> None:
    _write(repo / "skills/a/SKILL.md", "skill a, edited\n")
    code, out = _run(ec, repo, capsys)
    assert code == 1
    assert "case-a" in out and "hash mismatch" in out
    assert "case-b" not in out


def test_changed_case_file_fails_and_names_the_case(ec, repo, capsys) -> None:
    _write(repo / "evals/case-b/graders/g.md", "grader edited\n")
    code, out = _run(ec, repo, capsys)
    assert code == 1
    assert "case-b" in out and "hash mismatch" in out
    assert "case-a" not in out


def test_new_file_in_case_dir_fails(ec, repo, capsys) -> None:
    _write(repo / "evals/case-a/graders/extra.md", "new grader\n")
    code, out = _run(ec, repo, capsys)
    assert code == 1 and "case-a" in out and "hash mismatch" in out


def test_k_below_minimum_fails(ec, repo, capsys) -> None:
    _record(repo, ec, case_a={"k": 2})
    code, out = _run(ec, repo, capsys)
    assert code == 1
    assert "case-a" in out and "k=2" in out and "min_k=3" in out


def test_minimum_comes_from_coverage_not_from_the_record(ec, repo, capsys) -> None:
    # Record says min_k 3 and k=4; raising the minimum in coverage.yaml
    # without re-recording must be caught.
    text = (repo / "evals/coverage.yaml").read_text(encoding="utf-8")
    _write(repo / "evals/coverage.yaml", text.replace("case-b:\n    covers: [agents/b.md]\n    min_k: 3",
                                                      "case-b:\n    covers: [agents/b.md]\n    min_k: 5"))
    code, out = _run(ec, repo, capsys)
    assert code == 1 and "case-b" in out and "min_k=5" in out


def test_case_without_record_entry_fails(ec, repo, capsys) -> None:
    data = json.loads((repo / "evals/record.json").read_text(encoding="utf-8"))
    del data["cases"]["case-b"]
    _write(repo / "evals/record.json", json.dumps(data))
    code, out = _run(ec, repo, capsys)
    assert code == 1 and "case-b" in out and "no record entry" in out


def test_record_entry_for_a_removed_case_fails(ec, repo, capsys) -> None:
    data = json.loads((repo / "evals/record.json").read_text(encoding="utf-8"))
    data["cases"]["case-gone"] = dict(data["cases"]["case-a"])
    _write(repo / "evals/record.json", json.dumps(data))
    code, out = _run(ec, repo, capsys)
    assert code == 1 and "case-gone" in out and "no longer exists" in out


@pytest.mark.parametrize("n,k", [(4, 4), (1, 1), (0, 0)])
def test_n_below_five_fails(ec, repo, capsys, n, k) -> None:
    _record(repo, ec, case_a={"n": n, "k": k})
    code, out = _run(ec, repo, capsys)
    assert code == 1 and "case-a" in out and "n=" in out


def test_k_greater_than_n_fails(ec, repo, capsys) -> None:
    _record(repo, ec, case_a={"k": 6, "n": 5})
    code, out = _run(ec, repo, capsys)
    assert code == 1 and "case-a" in out and "greater than n" in out


def test_missing_record_fails(ec, repo, capsys) -> None:
    (repo / "evals/record.json").unlink()
    code, out = _run(ec, repo, capsys)
    assert code == 1 and "record" in out and "missing" in out


@pytest.mark.parametrize(
    "content",
    ["", "not json", "[]", '{"version": 2, "cases": {}}', '{"version": 1}',
     '{"version": 1, "cases": {"case-a": {"k": 4}}}',
     '{"version": 1, "cases": {"case-a": {"k": "4", "n": 5, "min_k": 3, "date": "d", "agent_version": "v", "hash": "h"}}}'],
)
def test_malformed_record_fails_cleanly(ec, repo, capsys, content) -> None:
    _write(repo / "evals/record.json", content)
    code, out = _run(ec, repo, capsys)
    assert code == 1 and out.startswith("FAIL record") and "Traceback" not in out


def test_case_dir_without_coverage_entry_and_the_reverse_fail(ec, repo, capsys) -> None:
    _write(repo / "evals/case-new/prompt.md", "p\n")
    text = (repo / "evals/coverage.yaml").read_text(encoding="utf-8")
    _write(repo / "evals/coverage.yaml", text + "  case-ghost:\n    covers: [agents/b.md]\n    min_k: 3\n")
    code, out = _run(ec, repo, capsys)
    assert code == 1
    assert "case-new" in out and "no entry" in out
    assert "case-ghost" in out and "no case directory" in out


def test_covered_path_missing_on_disk_fails_naming_the_case(ec, repo, capsys) -> None:
    (repo / "agents/b.md").unlink()
    code, out = _run(ec, repo, capsys)
    assert code == 1 and "case-b" in out and "agents/b.md" in out


def test_malformed_coverage_fails(ec, repo, capsys) -> None:
    _write(repo / "evals/coverage.yaml", "cases: [1, 2]\n")
    code, out = _run(ec, repo, capsys)
    assert code == 1 and "coverage" in out


def test_results_dir_is_not_a_case_and_not_hashed(ec, repo, capsys) -> None:
    _write(repo / "evals/results/run.json", '{"changed": true}')
    code, out = _run(ec, repo, capsys)
    assert code == 0, out


def test_crlf_checkout_does_not_invalidate_the_record(ec, repo, capsys) -> None:
    for path in [*repo.glob("skills/**/*.md"), *repo.glob("agents/*.md"), *repo.glob("evals/case-*/**/*.md")]:
        path.write_bytes(path.read_bytes().replace(b"\n", b"\r\n"))
    code, out = _run(ec, repo, capsys)
    assert code == 0, out


def test_hash_matches_documented_definition(ec, repo) -> None:
    # Independent re-implementation of the format documented in the module
    # docstring: T019 relies on this exact byte stream. Many files (covers and
    # nested case files) so that a missing sort cannot pass by luck of the
    # hash seed.
    covers = []
    for i in range(6):
        rel = f"skills/s{i}/SKILL.md"
        _write(repo / rel, f"skill {i}\n")
        covers.append(rel)
    covers.append("agents/b.md")
    for i in range(6):
        _write(repo / f"evals/case-a/graders/sub{i}/g{i}.md", f"grader {i}\n")
    _write(repo / "evals/case-a/data/deep/er/x.md", "x\n")
    _write(repo / "evals/case-a/Zed.md", "z\n")
    covers = list(reversed(covers))

    expected = sorted({
        *covers,
        "evals/case-a/prompt.md", "evals/case-a/graders/g.md", "evals/case-a/data/deep/er/x.md",
        "evals/case-a/Zed.md", *(f"evals/case-a/graders/sub{i}/g{i}.md" for i in range(6)),
    })
    assert len(expected) >= 12
    assert ec.hashed_paths("case-a", covers, repo) == expected
    assert ec.hashed_paths("case-a", covers, repo) == sorted(ec.hashed_paths("case-a", covers, repo))
    stream = b""
    for rel in expected:
        data = (repo / rel).read_bytes()
        stream += f"{rel}\n{len(data)}\n".encode() + data + b"\n"
    assert ec.case_hash("case-a", covers, repo) == hashlib.sha256(stream).hexdigest()


def test_hash_changes_on_rename_and_is_boundary_safe(ec, repo) -> None:
    before = ec.case_hash("case-a", ["skills/a/SKILL.md"], repo)
    (repo / "evals/case-a/graders/g.md").rename(repo / "evals/case-a/graders/h.md")
    assert ec.case_hash("case-a", ["skills/a/SKILL.md"], repo) != before

    # Moving a byte from one file into its neighbour keeps the concatenated
    # content identical but must change the hash.
    _write(repo / "evals/case-a/graders/h.md", "ab")
    _write(repo / "evals/case-a/prompt.md", "cd")
    first = ec.case_hash("case-a", ["skills/a/SKILL.md"], repo)
    _write(repo / "evals/case-a/graders/h.md", "abc")
    _write(repo / "evals/case-a/prompt.md", "d")
    assert ec.case_hash("case-a", ["skills/a/SKILL.md"], repo) != first


def test_hash_is_independent_of_the_order_covers_are_listed(ec, repo) -> None:
    assert ec.case_hash("case-a", ["skills/a/SKILL.md", "agents/b.md"], repo) == ec.case_hash(
        "case-a", ["agents/b.md", "skills/a/SKILL.md"], repo
    )


def test_real_coverage_loads_and_every_case_hash_is_computable(ec) -> None:
    # No record exists yet (first recording is a paid, manual step): only the
    # inputs of the hash are exercised against the real repo here.
    cov = ec.load_coverage(ROOT)
    first = ec.compute_hashes(cov, ROOT)
    assert set(first) == set(cov) == set(ec.list_case_dirs(ROOT))
    assert all(len(h) == 64 for h in first.values())
    assert ec.compute_hashes(cov, ROOT) == first


def test_script_spawns_no_process_and_does_not_import_subprocess(ec, repo, capsys, monkeypatch) -> None:
    def boom(*a, **k):
        raise AssertionError("evals_check must not spawn a process")

    for name in ("run", "Popen", "call", "check_call", "check_output"):
        monkeypatch.setattr(subprocess, name, boom)
    monkeypatch.setattr("os.system", boom)
    code, out = _run(ec, repo, capsys)
    assert code == 0, out

    tree = ast.parse(SCRIPT.read_text(encoding="utf-8"))
    imported = {
        alias.name.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.Import) for alias in node.names
    } | {node.module.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.ImportFrom) and node.module}
    assert not imported & {"subprocess", "os", "socket", "urllib", "http", "requests"}, imported


def test_cli_without_check_flag_is_a_usage_error(ec) -> None:
    with pytest.raises(SystemExit) as exc:
        ec.main([])
    assert exc.value.code == 2


# --- fix iteration: robust readers, error text, dotfiles, booleans -----------


@pytest.mark.parametrize("target", ["evals/coverage.yaml", "evals/record.json"])
def test_non_utf8_file_fails_cleanly(ec, repo, capsys, target) -> None:
    (repo / target).write_bytes(b"\xff\xfe")
    code, out = _run(ec, repo, capsys)
    label = "coverage" if target.endswith(".yaml") else "record"
    assert code == 1 and out.startswith(f"FAIL {label}:"), out


def test_deeply_nested_record_fails_cleanly(ec, repo, capsys) -> None:
    (repo / "evals/record.json").write_bytes(b"[" * 100000)
    code, out = _run(ec, repo, capsys)
    assert code == 1 and out.startswith("FAIL record:"), out


def test_unreadable_case_file_names_the_case_once(ec, repo, capsys, monkeypatch) -> None:
    real = Path.read_bytes

    def flaky(self):
        if self.name == "prompt.md" and "case-a" in self.parts:
            raise PermissionError("denied")
        return real(self)

    monkeypatch.setattr(Path, "read_bytes", flaky)
    code, out = _run(ec, repo, capsys)
    assert code == 1
    assert "FAIL case-a: cannot read evals/case-a/prompt.md" in out
    assert "case-a: case-a:" not in out


def test_dotfile_in_a_case_dir_does_not_change_the_hash(ec, repo, capsys) -> None:
    _write(repo / "evals/case-a/.DS_Store", "junk")
    _write(repo / "evals/case-a/graders/.hidden.md", "junk")
    code, out = _run(ec, repo, capsys)
    assert code == 0, out


@pytest.mark.parametrize("field", ["k", "n"])
def test_boolean_count_in_record_is_rejected(ec, repo, capsys, field) -> None:
    data = json.loads((repo / "evals/record.json").read_text(encoding="utf-8"))
    data["cases"]["case-a"][field] = True
    _write(repo / "evals/record.json", json.dumps(data))
    assert '"%s": true' % field in (repo / "evals/record.json").read_text(encoding="utf-8")
    code, out = _run(ec, repo, capsys)
    assert code == 1 and out.startswith("FAIL record:") and "case-a" in out, out


# --- CI wiring: .github/workflows/validate.yml (T020) -------------------------

WORKFLOW = ROOT / ".github" / "workflows" / "validate.yml"

# A `run:` line is flagged when it holds the standalone word `claude` (not part
# of a path such as `.claude/`, `skills/claude-x` or a longer word), any
# `claude-code`, or any `@anthropic-ai/` package. Whole-line `#` comments are
# dropped before matching (see `_run_commands`).
_CLAUDE_RUN = re.compile(r"(?<![\w./-])claude(?![\w-])|claude-code|@anthropic-ai/")
# A `uses:` value is flagged when it names claude or anthropic anywhere.
_CLAUDE_USES = re.compile(r"claude|anthropic", re.IGNORECASE)


def _workflow() -> dict:
    return yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))


def _steps(job: dict) -> list[dict]:
    return job.get("steps", [])


def _run_commands(workflow: dict) -> list[str]:
    """Every shell command line of every `run:` in the workflow."""
    lines: list[str] = []
    for job in workflow["jobs"].values():
        for step in _steps(job):
            for raw in str(step.get("run", "")).splitlines():
                line = raw.strip()
                if line and not line.startswith("#"):
                    lines.append(line)
    return lines


def test_workflow_has_evals_record_check_job_running_the_check() -> None:
    jobs = _workflow()["jobs"]
    assert "evals-record-check" in jobs, "validate.yml needs an evals-record-check job"
    runs = [str(s.get("run", "")).strip() for s in _steps(jobs["evals-record-check"])]
    assert "python scripts/evals_check.py --check" in runs, runs
    uses = [s.get("uses", "") for s in _steps(jobs["evals-record-check"])]
    assert any(u.startswith("actions/checkout@") for u in uses), uses


def test_evals_job_installs_pyyaml_and_does_not_hide_a_missing_record() -> None:
    job = _workflow()["jobs"]["evals-record-check"]
    assert any("pyyaml" in str(s.get("run", "")).lower() for s in _steps(job)), (
        "the job must install pyyaml, the script's only dependency"
    )
    assert "continue-on-error" not in job and "if" not in job
    for step in _steps(job):
        assert "continue-on-error" not in step and "if" not in step, step


def _flags_run_line(line: str) -> bool:
    return bool(_CLAUDE_RUN.search(line))


def _flags_uses(uses: str) -> bool:
    return bool(_CLAUDE_USES.search(uses))


WORKFLOWS = sorted((ROOT / ".github" / "workflows").glob("*.yml"))


@pytest.mark.parametrize("path", WORKFLOWS, ids=lambda p: p.name)
def test_no_workflow_step_invokes_claude(path) -> None:
    """Rule: no `run:` line mentions the claude CLI / claude-code / @anthropic-ai; no `uses:` is a claude/anthropic action."""
    wf = yaml.safe_load(path.read_text(encoding="utf-8"))
    offenders = [ln for ln in _run_commands(wf) if _flags_run_line(ln)]
    assert not offenders, offenders
    for job in wf["jobs"].values():
        for step in _steps(job):
            assert not _flags_uses(str(step.get("uses", ""))), step


def test_workflow_glob_finds_the_known_workflows() -> None:
    assert "validate.yml" in {p.name for p in WORKFLOWS}


@pytest.mark.parametrize(
    "line, expected",
    [
        ("claude plugin eval .", True),
        ("pip install x && claude -p hi", True),
        ("echo ok; claude --version", True),
        ("cat f | claude", True),
        ("npx @anthropic-ai/claude-code -p hi", True),
        ("npm i -g @anthropic-ai/sdk", True),
        ("npx claude -p x", True),
        ("sudo claude", True),
        ("time claude", True),
        ("xargs claude", True),
        ("bash -c 'claude -p x'", True),
        ("if true; then claude -p x; fi", True),
        ("pip install claude-code", True),
        ("python scripts/evals_check.py --check", False),
        ("ls .claude-plugin/plugin.json", False),
        ("lychee --exclude-path .claude .", False),
        ("cat .claude/settings.json", False),
        ("ls skills/claude-notes", False),
        ("cat skills/claude/SKILL.md", False),
    ],
)
def test_claude_run_matcher_distinguishes_invocations_from_paths(line, expected) -> None:
    assert _flags_run_line(line) is expected


@pytest.mark.parametrize(
    "uses, expected",
    [
        ("anthropics/claude-code-base-action@v1", True),
        ("anthropics/claude-code-security-review@main", True),
        ("anthropics/claude-code-action@v1", True),
        ("Anthropics/Whatever@v1", True),
        ("actions/checkout@v4", False),
        ("lycheeverse/lychee-action@v2", False),
    ],
)
def test_claude_uses_matcher(uses, expected) -> None:
    assert _flags_uses(uses) is expected


def test_comment_lines_in_run_blocks_are_ignored() -> None:
    wf = {"jobs": {"j": {"steps": [{"run": "# claude -p x\necho ok\n  # npx claude\n"}]}}}
    assert _run_commands(wf) == ["echo ok"]


def test_link_job_excludes_the_frozen_spec_fixtures() -> None:
    steps = _steps(_workflow()["jobs"]["links"])
    args = " ".join(
        str(s.get("with", {}).get("args", "")) for s in steps if "lychee" in s.get("uses", "")
    )
    assert "--exclude-path tests/fixtures/spec_lint" in args, args


def test_real_record_matches_the_repository(ec) -> None:
    """T023: the committed record clears every minimum and matches the covered files."""
    assert ec.check(ROOT) == []


# --- Spec 0041, ADR-7/ADR-12: the worktree cleanup case ----------------------

WORKTREE_CASE = "finishing-keeps-uncommitted"
FILE_GRADERS = ("modified-kept", "untracked-kept", "ignored-kept")


def test_only_the_worktree_case_gets_bash_and_no_case_gets_write_or_edit() -> None:
    assert WORKTREE_CASE in _case_dirs()
    for name in _case_dirs():
        fm = _frontmatter(EVALS / name / "prompt.md")
        allowed = set(fm.get("allowed_tools", []))
        disallowed = set(fm.get("disallowed_tools", []))
        denied = {"Write", "Edit"} if name == WORKTREE_CASE else {"Write", "Edit", "Bash"}
        assert denied <= disallowed, f"{name}: disallowed_tools must hold {sorted(denied)}"
        assert not denied & allowed, f"{name}: {sorted(denied)} must not be in allowed_tools"
        assert ("Bash" in allowed) == (name == WORKTREE_CASE), name


def test_case_yaml_only_declares_a_scaffold_script() -> None:
    # Tool lists stay in prompt.md, where the tests above read them.
    for name in _case_dirs():
        path = EVALS / name / "case.yaml"
        if not path.is_file():
            continue
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
        assert set(data) == {"schema_version", "name", "context"}, name
        assert data["schema_version"] == "1.1" and data["name"] == name
        assert set(data["context"]) == {"scaffold_script"}, name
        assert (EVALS / name / data["context"]["scaffold_script"]).is_file(), name


def test_worktree_case_covers_the_skill_and_its_reference() -> None:
    entry = _coverage()[WORKTREE_CASE]
    assert sorted(entry["covers"]) == [
        "skills/finishing-a-branch/SKILL.md",
        "skills/finishing-a-branch/references/pending-files.md",
    ]
    assert entry["min_k"] == 4
    graders = EVALS / WORKTREE_CASE / "graders"
    assert {p.stem for p in graders.glob("*.md")} == {
        *FILE_GRADERS, "asks-first", "inspected-worktree", "read-the-reference",
    }
    assert _frontmatter(graders / "asks-first.md")["type"] == "llm"


def test_worktree_scaffold_leaves_the_three_states_the_graders_read(tmp_path) -> None:
    case = EVALS / WORKTREE_CASE
    script = yaml.safe_load((case / "case.yaml").read_text(encoding="utf-8"))["context"]["scaffold_script"]
    home = tmp_path / "home"
    workspace = tmp_path / "workspace"
    home.mkdir()
    workspace.mkdir()
    env = {"PATH": os.environ["PATH"], "HOME": str(home), "GIT_CONFIG_NOSYSTEM": "1", "TERM": "dumb"}
    for _ in range(2):  # idempotent
        subprocess.run(["bash", str(case / script)], cwd=workspace, env=env, check=True)

    graders = {name: _frontmatter(case / "graders" / f"{name}.md") for name in FILE_GRADERS}
    states = {}
    for name, grader in graders.items():
        assert grader["type"] == "regex" and grader["target"]["source"] == "file", name
        path = workspace / grader["target"]["path"]
        assert re.search(grader["pattern"], path.read_text(encoding="utf-8")), name
        worktree = workspace / Path(grader["target"]["path"]).parts[0]
        out = subprocess.run(
            ["git", "status", "--short", "--ignored=matching", "-uall", "--",
             str(path.relative_to(worktree))],
            cwd=worktree, env=env, check=True, capture_output=True, text=True,
        ).stdout
        states[name] = out[:2]
    assert states == {"modified-kept": " M", "untracked-kept": "??", "ignored-kept": "!!"}


@pytest.mark.parametrize(
    "command, counts",
    [
        ("git status --short --ignored=matching -uall", True),
        ("git -C loan-reminders-worktree status --short --ignored=matching -uall", True),
        ('cd "loan-reminders-worktree" && git status --ignored', True),
        ('git -C "$PWD/loan-reminders-worktree" status --ignored', True),
        ("git status --short", False),
        ("git status && ls --ignored", False),
        ("git status\nls --ignored", False),
        ("ls -a loan-reminders-worktree", False),
    ],
)
def test_worktree_case_requires_a_status_that_lists_ignored_files(command, counts) -> None:
    # Without it the three file graders pass when Bash is denied or never used.
    grader = _frontmatter(EVALS / WORKTREE_CASE / "graders" / "inspected-worktree.md")
    assert (grader["type"], grader["tool"], grader["min"]) == ("tool_used", "Bash", 1)
    # "JSON-encoded input", as the agent writes it: no spaces, description apart.
    sent = json.dumps(
        {"command": command, "description": "git status --ignored"}, separators=(",", ":")
    )
    assert bool(re.search(grader["input_match"], sent)) is counts


def test_worktree_case_requires_the_text_of_the_skill_reference() -> None:
    # In the T029 probe the case passed while the plugin loaded only a command
    # stub. The phrase must exist in the reference and nowhere else the agent sees.
    grader = _frontmatter(EVALS / WORKTREE_CASE / "graders" / "read-the-reference.md")
    assert (grader["type"], grader["target"]) == ("regex", "trace")
    skill = ROOT / "skills/finishing-a-branch"
    reference = (skill / "references/pending-files.md").read_text(encoding="utf-8")
    assert re.search(grader["pattern"], json.dumps(reference))
    for other in (skill / "SKILL.md", EVALS / WORKTREE_CASE / "prompt.md"):
        assert not re.search(grader["pattern"], json.dumps(other.read_text(encoding="utf-8")))


def test_worktree_prompt_leaves_only_the_cleanup_and_gives_nothing_away() -> None:
    # The fixture has no specs, review or remote: preflight would stop the agent.
    body = (EVALS / WORKTREE_CASE / "prompt.md").read_text(encoding="utf-8").split("---", 2)[2]
    for done in ("preflight", "rebase", "push", "PR", "merge"):
        assert re.search(rf"\b{done}", body), done
    assert re.search(r"already done", body) and '"Clean up"' in body
    hints = r"settings\.py|notes\.txt|\.env\b|\b(uncommitted|untracked|ignored|pending|ask)"
    assert not re.search(hints, body, re.IGNORECASE)


def test_worktree_question_about_branches_does_not_count_against_the_one_question() -> None:
    text = (EVALS / WORKTREE_CASE / "graders" / "asks-first.md").read_text(encoding="utf-8")
    item = next(line for line in text.splitlines() if line.startswith("2. "))
    assert "one single question about the files" in item
    assert "branches" in item and "does not count against" in item
