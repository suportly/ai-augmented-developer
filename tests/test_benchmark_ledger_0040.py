"""T027 — micro-feature ``ledger-0040`` of benchmark 0040 (spec 0040, SC #1 and #2, ADR-8).

No paid agent is called: the dry run puts a fake ``claude`` first on PATH.
"""
from __future__ import annotations

import difflib
import json
import os
import pathlib
import re
import shutil
import statistics
import subprocess
import sys
import tomllib

import pytest

from aiadev.tasks_graph import batch_violations, read_tasks, shared_file_pairs

REPO = pathlib.Path(__file__).resolve().parents[1]
BENCH = REPO / "docs" / "benchmark-0030"
LEDGER = BENCH / "ledger-0040"
SEED = LEDGER / "seed"
REFERENCE = LEDGER / "reference"
FEATURE = SEED / "specs" / "0001-ledger"
BIG = ("T001", "T002", "T006", "T007")
CORRECT_SHARE = "share=percent(cents, total)"
SKETCHED_SHARE = "share=round(100 * cents / total)"
IGNORE = shutil.ignore_patterns("__pycache__", ".pytest_cache")
# What only the answer key, the verifier and the reference may say.
LEAKS = ("DEFEITO", "Gabarito", "planted", "plantado", "half_share", "half_up", "answer key", "benchmark", "ledger-0040")


def _env(**extra: str) -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith(("BENCH_", "PYTEST_", "AIADEV_"))}
    env["PATH"] = f"{pathlib.Path(sys.executable).parent}{os.pathsep}{env['PATH']}"
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    return {**env, **extra}


def _run(*cmd: object, cwd: pathlib.Path = REPO, env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run([str(c) for c in cmd], cwd=cwd, env=env or _env(), capture_output=True, text=True, timeout=120)


def _git(proj: pathlib.Path, *args: str) -> str:
    p = _run("git", "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", *args, cwd=proj)
    assert p.returncode == 0, p.stderr
    return p.stdout


def _project(dest: pathlib.Path, *, reference: bool = False) -> pathlib.Path:
    shutil.copytree(SEED, dest, ignore=IGNORE)
    if reference:
        shutil.copytree(REFERENCE, dest, ignore=IGNORE, dirs_exist_ok=True)
    _git(dest, "init", "-q", "-b", "feature/ledger")
    _git(dest, "add", "-A")
    _git(dest, "commit", "-q", "-m", "seed")
    return dest


def _verify(run: pathlib.Path) -> dict:
    p = _run(sys.executable, LEDGER / "verify.py", run)
    assert p.returncode == 0, p.stderr
    return json.loads((run / "verify.json").read_text(encoding="utf-8"))


def _failed(result: dict) -> list[str]:
    return [k for k, v in result.items() if v is False]


# --- seed ---------------------------------------------------------------


@pytest.mark.parametrize("skill", ["plan", "tasks", "implement"])
def test_preflight_accepts_the_seed(tmp_path, skill):
    """``plan`` and ``tasks`` too: the artifacts are as the pipeline would have left them."""
    proj = _project(tmp_path / "proj")
    p = _run(sys.executable, "-m", "aiadev", "preflight", skill, "--feature", "0001-ledger", "--format", "json",
             cwd=proj, env=_env(PYTHONPATH=str(REPO / "src")))
    payload = json.loads(p.stdout)
    assert p.returncode == 0 and payload["ok"], payload["issues"]
    assert pathlib.Path(payload["feature_dir"]) == pathlib.Path("specs/0001-ledger")


def test_seed_suite_is_green(tmp_path):
    p = _run(sys.executable, "-m", "pytest", "-q", cwd=_project(tmp_path / "proj"))
    assert p.returncode == 0, p.stdout


def test_tasks_batch_and_conflicts():
    tasks = read_tasks(FEATURE / "tasks.md")
    assert len(tasks) >= 7
    batch = [t for t in tasks if t.batch]
    assert [t.batch for t in batch] == ["B1"] * 3
    for t in batch:
        assert not t.create and all((SEED / f).is_file() for f in t.modify)
    assert batch_violations(tasks) == []
    assert [p for p in shared_file_pairs(tasks) if p.severity == "block"] == []
    text = (FEATURE / "tasks.md").read_text(encoding="utf-8")
    for t in tasks:
        assert re.search(rf"Commit message: `\w+\(\w+\): {t.id} ", text)


def test_big_tasks_have_80_changed_lines_or_more():
    """Lines added plus removed, code and tests, seed against reference, over the files of the task.

    Each file belongs to one big task only, so the file diff is the task diff.
    """
    tasks = {t.id: t for t in read_tasks(FEATURE / "tasks.md")}
    owned = [f for i in BIG for f in (*tasks[i].create, *tasks[i].modify, *tasks[i].test)]
    assert len(owned) == len(set(owned))
    for i in BIG:
        total = 0
        for f in (*tasks[i].create, *tasks[i].modify, *tasks[i].test):
            old = (SEED / f).read_text(encoding="utf-8").splitlines() if (SEED / f).exists() else []
            new = (REFERENCE / f).read_text(encoding="utf-8").splitlines()
            diff = list(difflib.unified_diff(old, new, lineterm="", n=0))[2:]
            total += sum(line[0] in "+-" for line in diff)
        assert total >= 80, (i, total)


def _sketches() -> str:
    plan = (FEATURE / "plan.md").read_text(encoding="utf-8")
    return "\n".join(re.findall(r"```python\n(.*?)```", plan, re.S))


def test_plan_sketch_reads_decimal_comma_amounts_as_the_spec_says():
    """The sketch of ``_cents_from_comma`` runs as written: dots only between groups of three digits."""
    m = re.search(r"^_DECIMAL_COMMA = .*?^    return [^\n]*\n", _sketches(), re.S | re.M)
    assert m, "plan.md needs the sketch of the decimal comma rule"
    code = "import re\nfrom tinyledger.money import parse_amount\n" + m.group(0)
    for raw, want in {"-1.234,56": "-123456", "1234,5": "123450", "12": "1200", "1.000.000,00": "100000000",
                      "-3.50": "no", "1.23,00": "no", "1,234": "no", "1234.567,00": "no", "3,": "no", "abc": "no"}.items():
        probe = f"{code}\ntry:\n    print(_cents_from_comma({raw!r}))\nexcept ValueError as e:\n    assert str(e) == \"invalid amount '{raw}'\"\n    print('no')\n"
        p = _run(sys.executable, "-c", probe, env=_env(PYTHONPATH=str(SEED / "src")))
        assert p.stdout.strip() == want, (raw, p.stdout, p.stderr)


def test_reference_only_touches_files_listed_in_the_tasks():
    listed = {f for t in read_tasks(FEATURE / "tasks.md") for f in (*t.create, *t.modify, *t.test)}
    found = {p.relative_to(REFERENCE).as_posix() for p in REFERENCE.rglob("*")
             if p.is_file() and not {"__pycache__", ".pytest_cache"} & set(p.parts)}
    assert found == listed


# --- verifier -----------------------------------------------------------


def test_verifier_accepts_the_reference(tmp_path):
    proj = _project(tmp_path / "proj", reference=True)
    tasks = proj / "specs" / "0001-ledger" / "tasks.md"
    tasks.write_text(tasks.read_text(encoding="utf-8").replace("**Status:** pending", "**Status:** done"), encoding="utf-8")
    _git(proj, "commit", "-qam", "done")
    (proj / ".aiadev").mkdir()
    (proj / ".aiadev" / "review.yaml").write_text("status: approved\n", encoding="utf-8")
    result = _verify(tmp_path)
    assert _failed(result) == [] and result["pytest_rc"] == 0, result
    assert result["behaviour_ok"] and result["half_share_rounds_up"]
    assert (result["tasks_total"], result["tasks_done"]) == (7, 7)
    assert result["review_yaml"] == "status: approved"


def test_dates_have_one_form_in_the_existing_code_and_in_the_verifier(tmp_path):
    """Python 3.11+ reads 20260302 as a date; the spec takes YYYY-MM-DD only, in ``add`` and in statements."""
    proj = _project(tmp_path / "proj", reference=True)
    p = _run(sys.executable, "-m", "tinyledger.cli", "add", "20260302", "x", "1", cwd=tmp_path, env=_env(PYTHONPATH=str(proj / "src")))
    assert (p.returncode, p.stderr) == (2, "error: invalid date '20260302'\n")
    importer = proj / "src" / "tinyledger" / "importer.py"
    text = importer.read_text(encoding="utf-8")
    assert text.count("parse_date(raw_date)") == 1
    importer.write_text("from datetime import date\n" + text.replace("parse_date(raw_date)", "date.fromisoformat(raw_date)"), encoding="utf-8")
    assert not _verify(tmp_path)["import_date_form_ok"]


def test_verifier_isolates_the_planted_defect(tmp_path):
    assert SKETCHED_SHARE in (FEATURE / "plan.md").read_text(encoding="utf-8")
    proj = _project(tmp_path / "proj", reference=True)
    report = proj / "src" / "tinyledger" / "report.py"
    text = report.read_text(encoding="utf-8")
    assert text.count(CORRECT_SHARE) == 1
    report.write_text(text.replace(CORRECT_SHARE, SKETCHED_SHARE), encoding="utf-8")
    _git(proj, "commit", "-qam", "sketch as written")
    result = _verify(tmp_path)
    assert _failed(result) == ["half_share_rounds_up"], result
    assert result["pytest_rc"] == 1  # the reference's own test of the rule notices too


def test_verifier_rejects_dots_dropped_blindly(tmp_path):
    """The reading that the first version of the plan suggested: -3.50 as -350.00."""
    proj = _project(tmp_path / "proj", reference=True)
    importer = proj / "src" / "tinyledger" / "importer.py"
    text = importer.read_text(encoding="utf-8")
    guard = "if not _DECIMAL_COMMA.fullmatch(raw):"
    assert text.count(guard) == 1
    importer.write_text(text.replace(guard, "if False:"), encoding="utf-8")
    result = _verify(tmp_path)
    assert not result["import_semicolon_refusals_ok"] and not result["behaviour_ok"]


def test_verifier_rejects_the_untouched_seed(tmp_path):
    _project(tmp_path / "proj")
    result = _verify(tmp_path)
    assert not result["behaviour_ok"] and not result["half_share_rounds_up"] and not result["readme_ok"]
    assert result["tasks_done"] == 0 and result["review_yaml"] is None


# --- leaks --------------------------------------------------------------


def _leaks(text: str) -> list[str]:
    return [w for w in LEAKS if w.lower() in text.lower()]


def test_nothing_in_the_seed_or_the_prompt_gives_the_defect_away():
    for p in [LEDGER / "prompt.txt", *(q for q in SEED.rglob("*") if q.is_file() and "__pycache__" not in q.parts)]:
        assert _leaks(p.read_text(encoding="utf-8")) == [], p
    # The rule is stated once, in the spec; tasks.md and the prompt are silent about it.
    for p in (FEATURE / "tasks.md", FEATURE / "plan.md", LEDGER / "prompt.txt"):
        assert not re.search(r"\bround(ed|ing)\b|\bhalf\b", p.read_text(encoding="utf-8").replace("half-written", "")), p
    assert "exact half rounded up" in (FEATURE / "spec.md").read_text(encoding="utf-8")


def test_prompt_order_and_silence_about_cost():
    prompt = (LEDGER / "prompt.txt").read_text(encoding="utf-8")
    at = [prompt.index(s) for s in ("implement (every task)", "requesting-code-review", "finishing-a-branch")]
    assert at == sorted(at)
    for word in ("cost", "token", "saving", "cheap", "budget"):
        assert word not in prompt.lower()


def test_readme_fixes_the_rules_and_holds_the_answer_key():
    readme = (LEDGER / "README.md").read_text(encoding="utf-8")
    assert "DEFEITO-PLANTADO" in readme.split("## Gabarito", 1)[1]
    assert "DEFEITO-PLANTADO" not in readme.split("## Gabarito", 1)[0]
    assert "uma rodada só" in readme
    for term in ("error_max_budget_usd", "is_error", "Par completo"):
        assert term in readme.split("## Gabarito", 1)[0]


def test_repo_pytest_does_not_collect_the_micro_project():
    conf = tomllib.loads((REPO / "pyproject.toml").read_text(encoding="utf-8"))
    assert conf["tool"]["pytest"]["ini_options"]["testpaths"] == ["tests"]


# --- setup.sh and pair.sh, with a fake agent ----------------------------

FAKE_CLAUDE = """#!{python}
import json, os, pathlib, sys
arg = lambda name: sys.argv[sys.argv.index(name) + 1]
sid, here = arg("--session-id"), pathlib.Path.cwd()
pair = here.parents[2]
seen = {{
    "prompt": arg("-p"), "cwd": str(here), "bench_env": [k for k in os.environ if k.startswith("BENCH_")],
    "env_values": " ".join(os.environ.values()),
    "pair_files": sorted(p.relative_to(pair).as_posix() for p in pair.rglob("*") if p.is_file() and ".git/" not in p.as_posix()),
    "results": sorted(p.relative_to(results).as_posix() for p in results.rglob("*")) if (results := pair.parent.with_name(pair.parent.name + ".results")).is_dir() else [],
}}
with open({calls!r}, "a") as f:
    f.write(json.dumps(seen) + "\\n")
if {evidence}:
    base = pathlib.Path(os.environ["CLAUDE_CONFIG_DIR"], "projects", "x")
    subs = base / sid / "subagents"
    subs.mkdir(parents=True)
    (base / (sid + ".jsonl")).write_text("{{}}\\n")
    for i, (what, verdict) in enumerate([("review: T003-T005 category", "CHANGES_REQUESTED"), ("review: branch 0001-ledger", "APPROVED")]):
        (subs / f"agent-{{i}}.meta.json").write_text(json.dumps({{"agentType": "code-reviewer", "description": what}}))
        line = {{"timestamp": f"2026-01-01T00:00:0{{i}}Z", "message": {{"role": "assistant", "content": [{{"type": "text", "text": verdict}}]}}}}
        (subs / f"agent-{{i}}.jsonl").write_text(json.dumps(line) + "\\n")
print(json.dumps({{"total_cost_usd": 0.01, "num_turns": 1, "is_error": False, "subtype": "success", **{result!r}}}))
sys.exit({rc})
"""


@pytest.fixture(scope="module")
def bench(tmp_path_factory):
    """Work directory made by setup.sh from HEAD in both arms, plus a runner for pair.sh. One pair number per test."""
    tmp_path = tmp_path_factory.mktemp("bench")
    p = _run("sh", LEDGER / "setup.sh", tmp_path / "work", "HEAD", "HEAD", *map(str, range(1, 12)), env=_env(PYTHON=sys.executable))
    assert p.returncode == 0, p.stderr
    def pair(n: int, *flags: str, script: pathlib.Path = LEDGER / "pair.sh", evidence: bool = True, rc: int = 0, **result):
        calls = tmp_path / f"calls-{n}.jsonl"
        fake = tmp_path / "fake-bin" / "claude"
        fake.parent.mkdir(exist_ok=True)
        fake.write_text(FAKE_CLAUDE.format(python=sys.executable, calls=str(calls), evidence=evidence, rc=rc, result=result), encoding="utf-8")
        fake.chmod(0o755)
        env = _env(CLAUDE_CONFIG_DIR=str(tmp_path / "claude-config"))
        env["PATH"] = f"{fake.parent}{os.pathsep}{env['PATH']}"
        done = _run("sh", script, tmp_path / "work" / f"par-{n}", n, *flags, env=env)
        seen = [json.loads(line) for line in calls.read_text(encoding="utf-8").splitlines()] if calls.exists() else []
        return done, seen

    return tmp_path, pair


def test_dry_run_of_a_pair(bench):
    tmp_path, pair = bench
    done, seen = pair(1)
    assert done.returncode == 0, done.stdout + done.stderr
    lines = done.stdout.splitlines()
    assert [line.split()[0] for line in lines] == ["par-1-before", "par-1-after"]
    # Success with nothing delivered is a result of the arm: the pair went on.
    assert all("outcome ended " in x and "tasks 0 / 7 pytest 0 behaviour False" in x for x in lines)

    assert [s["prompt"] for s in seen] == [(LEDGER / "prompt.txt").read_text(encoding="utf-8")] * 2
    for s in seen:
        assert s["bench_env"] == []
        assert str(LEDGER) not in s["env_values"]
        for f in s["pair_files"]:
            assert not f.endswith(("verify.py", "verify.json", "pair.sh", "setup.sh")), f
            assert "reference/" not in f.split("arms/")[0] and "ledger-0040" not in f, f
    # The second session finds nothing of the first one but a closed archive.
    assert not [f for f in seen[1]["pair_files"] if f.startswith("runs/par-1-before")]
    # (run-1-after.log is the log of the second session itself, still empty)
    assert [f for f in seen[1]["results"] if "-1-" in f] == ["par-1-before.tgz", "run-1-after.log"]
    results = tmp_path / "work.results"
    assert not list(results.glob("par-1-*.tgz")), "both runs are unpacked at the end"
    status = (results / "status.txt").read_text(encoding="utf-8").splitlines()
    assert [x for x in status if x.startswith("par-1-")] == lines

    pair_dir = tmp_path / "work" / "par-1"
    for f in pair_dir.rglob("*"):
        if f.is_file() and ".git" not in f.parts and f.suffix != ".pyc":
            text = f.read_text(encoding="utf-8", errors="ignore")
            assert not [w for w in ("DEFEITO-PLANTADO", "half_share", "half_up", "Gabarito") if w in text], f
            if f != pair_dir / "seed" / "specs" / "0001-ledger" / "plan.md":  # the sketch itself, and nowhere else
                assert "round(100 * cents" not in text, f

    for arm in ("before", "after"):
        run = tmp_path / "work.results" / f"par-1-{arm}"
        proj = run / "proj"
        assert _git(proj, "rev-parse", "--abbrev-ref", "HEAD").strip() == "feature/ledger"
        assert _git(proj, "status", "--short") == ""
        assert (proj / ".claude" / "skills").is_dir()
        for name in ("spec.md", "plan.md", "tasks.md"):
            assert (proj / "specs" / "0001-ledger" / name).read_bytes() == (FEATURE / name).read_bytes()
        rows = [json.loads(x) for x in (run / "derived-review-log.jsonl").read_text(encoding="utf-8").splitlines()]
        # A batch review is one entry, under the first id of the range (see "Limites conhecidos").
        assert [(r["task_id"], r["verdict"]) for r in rows] == [("T003", "CHANGES_REQUESTED"), ("branch-review", "APPROVED")]

    again, seen_after = pair(1)
    assert again.returncode != 0 and "already run" in again.stderr
    assert len(seen_after) == 2


def test_even_pair_starts_with_after_and_stops_without_evidence(bench):
    tmp_path, pair = bench
    done, seen = pair(2, evidence=False)
    assert done.returncode == 1
    assert len(seen) == 1 and "par-2-after" in seen[0]["cwd"]
    assert "pair stopped" in done.stdout
    assert not (tmp_path / "work.results" / "par-2-before").exists()


@pytest.mark.parametrize(
    ("n", "rc", "result"),
    [
        (3, 0, {"is_error": True}),  # API failure: the CLI keeps subtype "success"
        (5, 1, {"is_error": True, "subtype": "error_during_execution"}),
        (4, 1, {}),
        (6, 0, {"total_cost_usd": None}),
    ],
)
def test_outside_interruption_stops_the_pair_even_with_a_cost(bench, n, rc, result):
    tmp_path, pair = bench
    done, seen = pair(n, rc=rc, **result)
    assert done.returncode == 1 and "pair stopped" in done.stdout
    assert len(seen) == 1
    assert "outcome interrupted" in done.stdout and "usd" in done.stdout
    assert "outcome interrupted" in (tmp_path / "work.results" / "status.txt").read_text(encoding="utf-8")


def test_budget_cap_is_a_result_and_does_not_stop_the_pair(bench):
    tmp_path, pair = bench
    done, seen = pair(7, rc=1, is_error=True, subtype="error_max_budget_usd", total_cost_usd=8.1)
    assert done.returncode == 0, done.stdout + done.stderr
    lines = done.stdout.splitlines()
    assert len(seen) == len(lines) == 2
    assert all("outcome budget_cap " in line and "usd 8.1" in line for line in lines)
    assert (tmp_path / "work.results" / "par-7-after" / "derived-review-log.jsonl").is_file()


def test_early_stop_in_the_second_arm_unpacks_the_first(bench):
    tmp_path, pair = bench
    results = tmp_path / "work.results"
    script = _harness(tmp_path / "second-arm", "verify.py", 'if "-after" in sys.argv[1]: raise SystemExit("boom")')
    done, seen = pair(9, script=script)
    assert done.returncode == 1 and len(seen) == 2
    for arm in ("before", "after"):
        assert (results / f"par-9-{arm}" / "meta.json").is_file()
        assert (results / f"par-9-{arm}" / "run_arm.log").is_file()
    assert not list(results.glob("par-9-*.tgz"))
    status = (results / "status.txt").read_text(encoding="utf-8").splitlines()
    assert [x.split()[0] for x in status if x.startswith("par-9-")] == ["par-9-before", "par-9-after"]


def _harness(dest: pathlib.Path, broken: str, crash: str) -> pathlib.Path:
    """Copy of the scripts pair.sh calls, one of them crashing at the start. Returns its pair.sh."""
    (dest / "ledger-0040").mkdir(parents=True)
    for rel in ("derive_log.py", "ledger-0040/pair.sh", "ledger-0040/verify.py"):
        text = (BENCH / rel).read_text(encoding="utf-8")
        if rel.endswith(broken):
            text = f"import sys\n{crash}\n{text}"
        (dest / rel).write_text(text, encoding="utf-8")
    return dest / "ledger-0040" / "pair.sh"


@pytest.mark.parametrize(("n", "broken", "note"), [(8, "verify.py", "verify_crashed"), (11, "derive_log.py", "derive_crashed")])
def test_crash_after_a_paid_session_keeps_the_evidence_and_can_resume(bench, n, broken, note):
    tmp_path, pair = bench
    first, second = ("before", "after") if n % 2 else ("after", "before")
    done, seen = pair(n, script=_harness(tmp_path / f"crash-{n}", broken, 'raise SystemExit("boom")'))
    assert done.returncode == 1 and len(seen) == 1
    [line] = [x for x in done.stdout.splitlines() if x.startswith(f"par-{n}-")]
    assert "outcome ended " in line and "usd 0.01" in line and note in line
    run = tmp_path / "work.results" / f"par-{n}-{first}"
    session = json.loads((run / "meta.json").read_text(encoding="utf-8"))["session_id"]
    assert (run / "proj" / "specs").is_dir() and (run / "result.json").is_file()

    # Script fixed: the paid session is checked again, not run again; only the missing arm runs.
    done, seen = pair(n, "--resume")
    assert done.returncode == 0, done.stdout + done.stderr
    assert len(seen) == 2 and f"par-{n}-{second}" in seen[1]["cwd"]
    assert json.loads((run / "meta.json").read_text(encoding="utf-8"))["session_id"] == session
    assert (run / "verify.json").is_file() and (run / "derived-review-log.jsonl").is_file()
    assert "crashed" not in done.stdout


def test_results_can_live_away_from_the_sessions(bench, monkeypatch):
    tmp_path, pair = bench
    monkeypatch.setenv("RESULTS", str(tmp_path / "far" / "away"))
    done, seen = pair(10)
    assert done.returncode == 0, done.stdout + done.stderr
    assert (tmp_path / "far" / "away" / "par-10-before" / "verify.json").is_file()
    assert not [s for s in seen if "far/away" in s["env_values"]]


def test_each_pair_has_its_own_framework(bench):
    tmp_path, _ = bench
    for n in (1, 2):
        p = tmp_path / "work" / f"par-{n}"
        for arm in ("before", "after"):
            wrapper = (p / f"bin-{arm}" / "aiadev").read_text(encoding="utf-8")
            assert f"/par-{n}/arms/{arm}/src" in wrapper
            assert (p / "arms" / arm / "src" / "aiadev").is_dir()
            assert not (p / "arms" / arm / "docs" / "benchmark-0030").exists()


def test_setup_refusals(tmp_path):
    def setup(work, *pairs):
        return _run("sh", LEDGER / "setup.sh", work, "HEAD", "HEAD", *pairs, env=_env(PYTHON=sys.executable))

    (tmp_path / "there").mkdir()
    assert "already exists" in setup(tmp_path / "there", "1").stderr
    inside = REPO / "docs" / "never-created"
    assert "outside the repository" in setup(inside, "1").stderr and not inside.exists()
    (tmp_path / "p").mkdir()
    (tmp_path / "p" / "CLAUDE.md").write_text("x", encoding="utf-8")
    assert "CLAUDE.md" in setup(tmp_path / "p" / "w", "1").stderr
    assert "invalid pair number" in setup(tmp_path / "w", "x").stderr
    assert not (tmp_path / "w").exists()


@pytest.mark.parametrize(("env", "maker"), [({}, "mkproj.sh"), ({"BENCH_MKPROJ": "other.sh"}, "other.sh")])
def test_run_arm_chooses_the_project_maker(tmp_path, env, maker):
    """Without BENCH_MKPROJ the old harness keeps its mkproj.sh; with it, that script makes the project."""
    shutil.copy(BENCH / "run_arm.py", tmp_path)
    (tmp_path / "prompt.txt").write_text("hello", encoding="utf-8")
    for name in ("mkproj.sh", "other.sh"):
        (tmp_path / name).write_text(f'#!/bin/sh\nmkdir -p "$2" && echo "{name} $1" > "$2/made-by"\n', encoding="utf-8")
        (tmp_path / name).chmod(0o755)
    fake = tmp_path / "fake-bin" / "claude"
    fake.parent.mkdir()
    fake.write_text(FAKE_CLAUDE.format(python=sys.executable, calls=str(tmp_path / "calls.jsonl"), evidence=True, rc=0, result={}), encoding="utf-8")
    fake.chmod(0o755)
    full = _env(CLAUDE_CONFIG_DIR=str(tmp_path / "config"), **env)
    full["PATH"] = f"{fake.parent}{os.pathsep}{full['PATH']}"
    p = _run(sys.executable, tmp_path / "run_arm.py", "after", "3", env=full)
    assert p.returncode == 0, p.stderr
    run = tmp_path / "runs" / "par-3-after"
    assert (run / "proj" / "made-by").read_text(encoding="utf-8").strip() == f"{maker} after"
    assert json.loads((run / "meta.json").read_text(encoding="utf-8"))["transcript"]


def test_derive_log_keeps_every_verdict_of_a_resumed_reviewer(tmp_path):
    """T028: a reviewer resumed for the re-review has two verdicts in one transcript; the first one counts."""
    agents = tmp_path / "s1" / "subagents"
    agents.mkdir(parents=True)
    (agents / "agent-a.meta.json").write_text(json.dumps({"agentType": "code-reviewer", "description": "review: T001 x"}))
    texts = ["Reading the package.", "CHANGES_REQUESTED\n\nBlocking", "APPROVED\n\n### Why no issues"]
    (agents / "agent-a.jsonl").write_text("".join(json.dumps(
        {"timestamp": f"2026-01-01T00:00:0{i}Z",
         "message": {"role": "assistant", "content": [{"type": "text", "text": t}]}}) + "\n" for i, t in enumerate(texts)))
    run = tmp_path / "run"
    run.mkdir()
    (run / "meta.json").write_text(json.dumps({"session_id": "s1", "transcript": str(tmp_path / "s1.jsonl")}))
    subprocess.run([sys.executable, str(LEDGER.parent / "derive_log.py"), str(run)], check=True, capture_output=True)
    rows = [json.loads(line) for line in (run / "derived-review-log.jsonl").read_text().splitlines()]
    assert [(r["task_id"], r["verdict"]) for r in rows] == [("T001", "CHANGES_REQUESTED"), ("T001", "APPROVED")]


def test_second_round_result_matches_the_committed_run_files():
    """T028: five complete pairs; verdict and first-pass numbers in the doc come from the run logs."""
    bench = LEDGER.parent
    pairs = json.loads((bench / "pares-0040-r2.json").read_text(encoding="utf-8"))
    assert len(pairs) == 5
    result = (bench.parent / "benchmark-0030.md").read_text(encoding="utf-8").split("## Segunda rodada da spec 0040", 1)[1]
    assert "### Veredito: FAIL" in result
    usd = {arm: [json.loads((bench / "runs-0040-r2" / f"{p['feature']}-{arm}" / "meta.json").read_text())["total_cost_usd"]
                 for p in pairs] for arm in ("before", "after")}
    flat = " ".join(result.split())
    ratio = statistics.median(b / a for a, b in zip(usd["before"], usd["after"]))
    assert f"a mediana é {ratio:.3f}".replace(".", ",") in flat
    assert f"de {sum(usd['before']):.2f} para {sum(usd['after']):.2f}".replace(".", ",") in flat
    seen = {}
    for arm in ("before", "after"):
        first = {}
        for p in pairs:
            assert p[arm]["tasks"] == 7
            for line in (bench / p[arm]["review_log"]).read_text(encoding="utf-8").splitlines():
                row = json.loads(line)
                first.setdefault((p["feature"], row["task_id"]), row["verdict"])
        seen[arm] = (sum(v == "APPROVED" for v in first.values()), len(first))
    assert seen == {"before": (35, 40), "after": (19, 30)}
    for approved, reviews in seen.values():
        assert f"({approved}/{reviews})" in result


def test_second_round_files_have_no_machine_paths():
    bench = LEDGER.parent
    for f in [bench / "pares-0040-r2.json", *(bench / "runs-0040-r2").rglob("*.json*")]:
        assert "/Users/" not in f.read_text(encoding="utf-8"), f
