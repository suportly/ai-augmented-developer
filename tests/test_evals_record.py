"""``scripts/evals_record.py`` (spec 0038, Story 3 scenarios 1 and 5, ADR-14).

No test here runs a real agent: the agent command is replaced by a fake
executable written into ``tmp_path`` that logs its argv and plays back a
canned ``claude plugin eval`` result. Running the real command is paid usage
reserved for the maintainer (task T023).
"""
from __future__ import annotations

import importlib.util
import json
import os
import stat
import sys
import textwrap
from datetime import date
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "evals_record.py"
CHECK_SCRIPT = ROOT / "scripts" / "evals_check.py"
FIXTURE_DIR = ROOT / "tests" / "fixtures" / "evals"
SAMPLE = FIXTURE_DIR / "plugin-eval-output.sample.json"

TODAY = date(2026, 12, 12)
FAKE_VERSION = "2.1.999 (Claude Code)"
HELP_OK = "Usage: claude plugin eval [target]\n  --runs <n>\n  --max-cost-usd <usd>\n  --json [path]"


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def rec():
    assert SCRIPT.is_file(), "scripts/evals_record.py is missing"
    return _load("evals_record", SCRIPT)


@pytest.fixture(scope="module")
def chk():
    return _load("evals_check_for_record_tests", CHECK_SCRIPT)


# --------------------------------------------------------------------- tree

CASES = {"trigger-a": 3, "defect-b": 4}  # case name -> min_k


def make_tree(root: Path) -> Path:
    """A small repository: two cases, each covering one file."""
    for name, min_k in CASES.items():
        (root / "evals" / name / "graders").mkdir(parents=True)
        (root / "evals" / name / "prompt.md").write_text(f"prompt of {name}\n", encoding="utf-8")
        (root / "evals" / name / "graders" / "g.md").write_text("grader\n", encoding="utf-8")
        covered = root / "skills" / name / "SKILL.md"
        covered.parent.mkdir(parents=True)
        covered.write_text(f"skill {name}\n", encoding="utf-8")
    coverage = {
        "cases": {
            name: {"covers": [f"skills/{name}/SKILL.md"], "min_k": min_k}
            for name, min_k in CASES.items()
        }
    }
    (root / "evals" / "coverage.yaml").write_text(yaml.safe_dump(coverage), encoding="utf-8")
    return root


@pytest.fixture
def tree(tmp_path):
    return make_tree(tmp_path / "repo")


def snapshot(root: Path) -> dict[str, bytes]:
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in sorted(root.rglob("*")) if p.is_file()}


# --------------------------------------------------------------- fake agent


def make_agent(
    tmp_path: Path,
    *,
    scores: dict[str, list[float]] | None = None,
    version_exit: int = 0,
    version: str = FAKE_VERSION,
    has_eval: bool = True,
    eval_exit: int = 0,
    write_json: bool = True,
    raw_json: str | None = None,
    partial: bool = False,
    help_text: str = HELP_OK,
    errors: dict[str, list] | None = None,
    mutate: Path | None = None,
    suite_plugins: list[dict] | None = None,
) -> tuple[Path, Path]:
    """A fake ``claude``. Returns (executable, argv log)."""
    scores = scores if scores is not None else {name: [1.0] * 5 for name in CASES}
    config = {
        "scores": scores,
        "version_exit": version_exit,
        "version": version,
        "has_eval": has_eval,
        "eval_exit": eval_exit,
        "write_json": write_json,
        "raw_json": raw_json,
        "partial": partial,
        "help_text": help_text,
        "errors": errors or {},
        "mutate": str(mutate) if mutate else None,
        "suite_plugins": suite_plugins,
    }
    bindir = tmp_path / "bin"
    bindir.mkdir(parents=True, exist_ok=True)
    log = bindir / "argv.log"
    cfg = bindir / "config.json"
    cfg.write_text(json.dumps(config), encoding="utf-8")
    exe = bindir / "fake-claude"
    exe.write_text(
        f"#!{sys.executable}\n"
        + textwrap.dedent(
            f"""
            import json, os, sys
            argv = sys.argv[1:]
            cfg = json.load(open({str(cfg)!r}))
            with open({str(log)!r}, "a") as fh:
                fh.write(json.dumps({{"argv": argv, "cwd": os.getcwd()}}) + "\\n")
            if argv == ["--version"]:
                print(cfg["version"])
                sys.exit(cfg["version_exit"])
            if argv[:2] == ["plugin", "eval"] and "--help" in argv:
                if cfg["has_eval"]:
                    print(cfg["help_text"])
                sys.exit(0 if cfg["has_eval"] else 1)
            if argv[:2] == ["plugin", "eval"]:
                if cfg["mutate"]:
                    open(cfg["mutate"], "a").write("changed while the agent ran\\n")
                if cfg["write_json"]:
                    path = argv[argv.index("--json") + 1]
                    if cfg["raw_json"] is not None:
                        open(path, "w").write(cfg["raw_json"])
                    else:
                        cases = [
                            {{
                                "name": name,
                                "aggregates": {{"score": sum(s) / len(s)}},
                                "arms": {{"with": [
                                    {{"score": v, "error": (cfg["errors"].get(name) or [None] * len(s))[i]}}
                                    for i, v in enumerate(s)
                                ]}},
                            }}
                            for name, s in cfg["scores"].items()
                        ]
                        doc = {{"schemaVersion": 1, "partial": cfg["partial"], "cases": cases}}
                        if cfg["suite_plugins"] is not None:
                            doc["suite"] = {{"threshold": 0, "plugins": cfg["suite_plugins"]}}
                        open(path, "w").write(json.dumps(doc))
                sys.exit(cfg["eval_exit"])
            sys.exit(64)
            """
        ),
        encoding="utf-8",
    )
    exe.chmod(exe.stat().st_mode | stat.S_IXUSR)
    return exe, log


def calls(log: Path) -> list[dict]:
    if not log.exists():
        return []
    return [json.loads(line) for line in log.read_text(encoding="utf-8").splitlines()]


def eval_call(log: Path) -> dict:
    runs = [c for c in calls(log) if c["argv"][:2] == ["plugin", "eval"] and "--help" not in c["argv"]]
    assert len(runs) == 1, runs
    return runs[0]


def run(rec, tree: Path, agent: Path | None, *extra: str, capsys=None):
    argv = ["--root", str(tree)]
    if agent is not None:
        argv += ["--agent-cmd", str(agent)]
    argv += list(extra)
    return rec.main(argv, today=TODAY)


def write_old_record(tree: Path) -> bytes:
    path = tree / "evals" / "record.json"
    path.write_text('{"old": "record"}\n', encoding="utf-8")
    return path.read_bytes()


# -------------------------------------------------------------------- tests


def test_full_output_writes_complete_record_and_check_passes(rec, chk, tree, tmp_path, capsys):
    scores = {"trigger-a": [1, 1, 1, 0, 1], "defect-b": [1, 1, 1, 1, 1]}
    agent, log = make_agent(tmp_path, scores=scores)

    code = run(rec, tree, agent)

    assert code == 0
    raw = (tree / "evals" / "record.json").read_text(encoding="utf-8")
    assert raw.endswith("}\n") and not raw.endswith("\n\n")
    record = json.loads(raw)
    assert raw == json.dumps(record, indent=2, sort_keys=True) + "\n"
    assert record["version"] == 1
    assert set(record["cases"]) == set(CASES)
    hashes = chk.compute_hashes(chk.load_coverage(tree), tree)
    assert record["cases"]["trigger-a"] == {
        "k": 4, "n": 5, "min_k": 3, "date": "2026-12-12",
        "agent_version": "2.1.999", "hash": hashes["trigger-a"],
    }
    assert record["cases"]["defect-b"]["k"] == 5
    assert record["cases"]["defect-b"]["min_k"] == 4
    assert chk.check(tree) == []

    out = capsys.readouterr().out
    assert "trigger-a" in out and "4/5" in out and "min_k 3" in out
    assert "evals_check" in out and "pass" in out.lower()


def test_command_line_contains_the_adr14_flags(rec, tree, tmp_path, capsys):
    agent, log = make_agent(tmp_path)

    assert run(rec, tree, agent) == 0

    call = eval_call(log)
    argv = call["argv"]
    assert argv[:3] == ["plugin", "eval", "."]
    assert argv[argv.index("--runs") + 1] == "5"
    assert argv[argv.index("--ablation") + 1] == "none"
    assert "--trust-plugin" in argv
    assert "--allow-tools" in argv
    assert "--max-cost-usd" in argv
    assert argv[argv.index("--json") + 1].endswith(".json")
    # exit 1 must mean a real failure, not k < n
    assert argv[argv.index("--threshold") + 1] == "0"
    # privacy: without it the report (prompts, verdicts) is published to claude.ai
    assert "--no-publish" in argv
    assert "--scaffold" in argv  # cases start in an empty directory without it
    assert Path(call["cwd"]).resolve() == tree.resolve()
    # the cap is announced before anything runs
    out = capsys.readouterr().out
    cap = argv[argv.index("--max-cost-usd") + 1]
    assert f"--max-cost-usd {cap}" in out or f"cost cap: {cap}" in out.lower() or cap in out


def test_allow_tools_is_fixed_and_holds_no_write_tool(rec, tree, tmp_path):
    agent, log = make_agent(tmp_path)
    assert run(rec, tree, agent) == 0
    argv = eval_call(log)["argv"]
    start = argv.index("--allow-tools") + 1
    granted = []
    for item in argv[start:]:
        if item.startswith("--"):
            break
        granted.append(item)
    assert granted == list(rec.ALLOW_TOOLS)
    # Bash is for the worktree case only; test_evals_check keeps it out of the others.
    assert "Bash" in granted
    assert not {"Write", "Edit", "WebFetch", "WebSearch"} & set(granted)


def test_allow_tools_matches_the_real_cases(rec):
    """The grant is exactly the union of what the real cases list."""
    union: set[str] = set()
    for prompt in sorted((ROOT / "evals").glob("*/prompt.md")):
        text = prompt.read_text(encoding="utf-8")
        front = yaml.safe_load(text.split("---", 2)[1])
        union |= set(front.get("allowed_tools", []))
    assert set(rec.ALLOW_TOOLS) == union


def test_cost_cap_default_and_option(rec, tree, tmp_path):
    agent, log = make_agent(tmp_path)
    assert run(rec, tree, agent) == 0
    argv = eval_call(log)["argv"]
    assert float(argv[argv.index("--max-cost-usd") + 1]) == rec.DEFAULT_MAX_COST_USD

    agent2, log2 = make_agent(tmp_path / "second", scores={name: [1.0] * 6 for name in CASES})
    assert run(rec, tree, agent2, "--max-cost-usd", "3.5", "--runs", "6") == 0
    argv2 = eval_call(log2)["argv"]
    assert float(argv2[argv2.index("--max-cost-usd") + 1]) == 3.5
    assert argv2[argv2.index("--runs") + 1] == "6"


def test_runs_below_five_is_refused_before_anything_runs(rec, tree, tmp_path, capsys):
    agent, log = make_agent(tmp_path)
    before = snapshot(tree)

    code = run(rec, tree, agent, "--runs", "4")

    assert code != 0
    assert calls(log) == []
    assert "5" in capsys.readouterr().err
    assert snapshot(tree) == before


def test_agent_command_from_environment(rec, tree, tmp_path, monkeypatch):
    agent, log = make_agent(tmp_path)
    monkeypatch.setenv("AIADEV_EVALS_AGENT_CMD", str(agent))
    assert run(rec, tree, None) == 0
    assert calls(log)


def test_relative_agent_command_is_resolved_before_running_in_the_root(
    rec, tree, tmp_path, monkeypatch
):
    # The agent runs with cwd=root: a path relative to where the script was
    # started must be made absolute first, or it points at the wrong place.
    agent, log = make_agent(tmp_path)
    monkeypatch.chdir(tmp_path)
    relative = agent.relative_to(tmp_path)
    assert not relative.is_absolute()

    assert run(rec, tree, relative) == 0

    assert calls(log)
    assert rec._find_agent(str(relative)) == str(agent)


FAILURES = {
    "command-absent": ({"missing": True}, "not found"),
    "no-plugin-eval": ({"has_eval": False}, "no usable `plugin eval`"),
    "help-lacks-runs-flag": ({"help_text": "Usage: claude plugin eval\n  --max-cost-usd <usd>"}, "no usable `plugin eval`"),
    "help-lacks-cost-flag": ({"help_text": "Usage: claude plugin eval\n  --runs <n>"}, "no usable `plugin eval`"),
    "help-is-unrelated": ({"help_text": "Usage: claude plugin [command]"}, "no usable `plugin eval`"),
    "exit-1": ({"eval_exit": 1}, "exit"),
    "exit-2-cost-cap": ({"eval_exit": 2}, "--max-cost-usd"),
    "json-missing": ({"write_json": False}, "--json"),
    "json-malformed": ({"raw_json": "{not json"}, "not valid JSON"),
    "json-partial-flag": ({"partial": True}, "partial"),
    "plugin-manifest-invalid": (
        {"suite_plugins": [{"name": "ai-augmented-developer", "path": ".", "problem": "manifest_invalid"}]},
        "manifest_invalid",
    ),
    "case-missing": ({"scores": {"trigger-a": [1] * 5}}, "defect-b"),
    "fewer-runs-than-n": ({"scores": {"trigger-a": [1] * 5, "defect-b": [1] * 4}}, "defect-b"),
}


@pytest.mark.parametrize("has_previous", [True, False], ids=["previous-record", "no-record"])
@pytest.mark.parametrize("kind", sorted(FAILURES))
def test_precondition_failures_leave_the_record_untouched(rec, tree, tmp_path, capsys, kind, has_previous):
    options, expected = FAILURES[kind]
    previous = write_old_record(tree) if has_previous else None
    if options.get("missing"):
        agent, log = tmp_path / "bin" / "no-such-claude", tmp_path / "none.log"
    else:
        agent, log = make_agent(tmp_path, **options)
    before = snapshot(tree)

    code = run(rec, tree, agent)

    assert code not in (0, None)
    err = capsys.readouterr().err
    assert expected in err, err
    assert snapshot(tree) == before  # byte-identical, nothing new anywhere (no temp file)
    record = tree / "evals" / "record.json"
    if has_previous:
        assert record.read_bytes() == previous
    else:
        assert not record.exists()


def test_plugin_problem_is_refused_naming_plugin_and_problem(rec, tree, tmp_path, capsys):
    """T027 / cl-9: a refused probe run exits 0 with score-0 runs and a
    ``suite.plugins[].problem``; recording it would write k = 0 as the truth."""
    previous = write_old_record(tree)
    problems = [
        {"name": "ai-augmented-developer", "path": str(tree), "problem": "manifest_invalid"},
    ]
    # score 0 on every run, as the real refused run reported
    agent, _ = make_agent(
        tmp_path, scores={name: [0.0] * 5 for name in CASES}, suite_plugins=problems
    )
    before = snapshot(tree)

    code = run(rec, tree, agent)

    assert code == 1
    err = capsys.readouterr().err
    assert "ai-augmented-developer" in err and "manifest_invalid" in err, err
    assert snapshot(tree) == before
    assert (tree / "evals" / "record.json").read_bytes() == previous
    assert not [p for p in (tree / "evals").iterdir() if p.name.endswith(".tmp")]


def test_plugins_without_problem_do_not_block_recording(rec, tree, tmp_path):
    agent, _ = make_agent(
        tmp_path, suite_plugins=[{"name": "ai-augmented-developer", "path": str(tree)}]
    )
    assert run(rec, tree, agent) == 0


def test_exit_2_does_not_use_partial_json(rec, tree, tmp_path, capsys):
    """Exit 2 leaves a complete-looking file behind; it must still be refused."""
    agent, _ = make_agent(tmp_path, eval_exit=2)
    assert run(rec, tree, agent) != 0
    assert not (tree / "evals" / "record.json").exists()


def test_below_min_k_is_recorded_truthfully_and_exits_nonzero(rec, chk, tree, tmp_path, capsys):
    scores = {"trigger-a": [1, 0, 0, 0, 0], "defect-b": [1] * 5}
    agent, _ = make_agent(tmp_path, scores=scores)

    code = run(rec, tree, agent)

    assert code != 0
    record = json.loads((tree / "evals" / "record.json").read_text(encoding="utf-8"))
    assert record["cases"]["trigger-a"]["k"] == 1
    out = capsys.readouterr()
    assert "trigger-a" in out.out + out.err and "below" in (out.out + out.err).lower()
    assert any("trigger-a" in p for p in chk.check(tree))


def test_runs_with_errors_or_skipped_graders_do_not_count_as_passed(rec):
    doc = {
        "schemaVersion": 1,
        "partial": False,
        "cases": [
            {
                "name": "c",
                "arms": {
                    "with": [
                        {"score": 1.0, "error": None},
                        {"score": 1.0, "error": "timed out after 300s"},
                        {"score": 0.5, "error": None},
                        {"score": 1.0, "error": None, "skippedPaidGraders": True},
                        {"score": 0.0, "error": None, "aborted": {"server": "s"}},
                    ]
                },
            }
        ],
    }
    parsed = rec.parse_agent_output(doc)
    runs = parsed.cases["c"]
    assert [r.passed for r in runs] == [True, False, False, False, False]
    assert [r.completed for r in runs] == [True, True, True, False, False]


def test_atomic_write_keeps_the_old_record_when_the_write_fails(rec, tree, tmp_path, monkeypatch, capsys):
    previous = write_old_record(tree)
    agent, _ = make_agent(tmp_path)
    before = snapshot(tree)

    def boom(src, dst):
        raise OSError("disk full")

    monkeypatch.setattr(rec.os, "replace", boom)

    code = run(rec, tree, agent)

    assert code not in (0, None)
    assert "disk full" in capsys.readouterr().err
    assert (tree / "evals" / "record.json").read_bytes() == previous
    assert snapshot(tree) == before  # the temp file was removed


def test_record_is_written_through_a_temp_file_in_the_same_directory(rec, tree, tmp_path, monkeypatch):
    agent, _ = make_agent(tmp_path)
    seen = []
    real_replace = os.replace

    def spy(src, dst):
        seen.append((Path(src), Path(dst)))
        return real_replace(src, dst)

    monkeypatch.setattr(rec.os, "replace", spy)
    assert run(rec, tree, agent) == 0
    (src, dst), = seen
    assert src.parent == dst.parent == tree / "evals"
    assert src != dst


@pytest.mark.parametrize(
    "mutated", ["skills/trigger-a/SKILL.md", "evals/trigger-a/prompt.md", "evals/defect-b/graders/g.md"],
    ids=["covered-file", "case-prompt", "case-grader"],
)
@pytest.mark.parametrize("has_previous", [True, False], ids=["previous-record", "no-record"])
def test_a_file_changed_while_the_agent_ran_is_refused(rec, tree, tmp_path, capsys, mutated, has_previous):
    previous = write_old_record(tree) if has_previous else None
    agent, _ = make_agent(tmp_path, mutate=tree / mutated)
    before = snapshot(tree)

    code = run(rec, tree, agent)

    assert code not in (0, None)
    assert "changed while the agent ran" in capsys.readouterr().err
    after = snapshot(tree)
    assert after.pop(mutated) != before.pop(mutated)  # the only difference is the file the agent touched
    assert after == before  # no record, no temp file
    record = tree / "evals" / "record.json"
    if has_previous:
        assert record.read_bytes() == previous
    else:
        assert not record.exists()


def _doc(case: dict) -> dict:
    return {"schemaVersion": 1, "partial": False, "cases": [case]}


PARSE_ERRORS = {
    "top-level-not-an-object": (["a", "b"], ["list"]),
    "top-level-no-cases": ({"schemaVersion": 1, "results": [], "extra": 1}, ["results", "extra"]),
    "top-level-wrong-version": ({"schemaVersion": 2, "cases": []}, ["cases", "schemaVersion"]),
    "case-without-arms": (_doc({"name": "c", "runs": []}), ["name", "runs"]),
    "case-without-name": (_doc({"id": "c", "arms": {"with": []}}), ["id", "arms"]),
    "case-with-arm-but-not-with": (_doc({"name": "c", "arms": {"baseline": []}}), ["arms", "baseline"]),
    "case-not-an-object": (_doc("oops"), ["str"]),
    "run-without-score": (
        _doc({"name": "c", "arms": {"with": [{"passRate": 1.0, "error": None}]}}), ["passRate", "error"],
    ),
    "run-with-string-score": (
        _doc({"name": "c", "arms": {"with": [{"score": "1.0", "verdict": "ok"}]}}), ["score", "verdict"],
    ),
}


@pytest.mark.parametrize("kind", sorted(PARSE_ERRORS))
def test_parser_errors_list_the_keys_found(rec, kind):
    data, found = PARSE_ERRORS[kind]
    with pytest.raises(rec.RecordError) as exc:
        rec.parse_agent_output(data)
    message = str(exc.value)
    assert "keys found" in message or "found" in message, message
    for key in found:
        assert key in message, message


def test_parser_error_message_names_the_missing_field_and_the_keys(rec):
    data = _doc({"name": "c", "arms": {"with": [{"passRate": 1.0}]}})
    with pytest.raises(rec.RecordError) as exc:
        rec.parse_agent_output(data)
    assert 'lacks a numeric "score"' in str(exc.value)
    assert "keys found: ['passRate']" in str(exc.value)


def test_runs_with_an_error_are_reported_per_case_in_the_summary(rec, chk, tree, tmp_path, capsys):
    scores = {"trigger-a": [1, 1, 1, 1, 1], "defect-b": [1, 1, 1, 1, 1]}
    errors = {"trigger-a": [None, "timed out after 300s", None, "API error", None]}
    agent, _ = make_agent(tmp_path, scores=scores, errors=errors)

    code = run(rec, tree, agent)

    # an errored run is completed-and-failed: k drops to 3, exactly trigger-a's min_k
    record = json.loads((tree / "evals" / "record.json").read_text(encoding="utf-8"))
    assert record["cases"]["trigger-a"]["k"] == 3 and record["cases"]["trigger-a"]["n"] == 5
    assert code == 0
    lines = {line.split()[0]: line for line in capsys.readouterr().out.splitlines() if line.strip()}
    assert "errors 2" in lines["trigger-a"]
    assert "errors 0" in lines["defect-b"]


def test_error_count_is_parsed_per_run(rec):
    doc = _doc({"name": "c", "arms": {"with": [
        {"score": 1.0, "error": None},
        {"score": 1.0, "error": "boom"},
        {"score": 0.0, "error": None},
    ]}})
    runs = rec.parse_agent_output(doc).cases["c"]
    assert [r.errored for r in runs] == [False, True, False]


@pytest.mark.parametrize("value", ["nan", "inf", "-inf", "0", "-1", "-0.5", "abc", ""])
def test_max_cost_usd_must_be_a_finite_number_above_zero(rec, tree, tmp_path, capsys, value):
    agent, log = make_agent(tmp_path)
    before = snapshot(tree)

    with pytest.raises(SystemExit) as exc:
        run(rec, tree, agent, "--max-cost-usd", value)

    assert exc.value.code == 2
    assert "--max-cost-usd" in capsys.readouterr().err
    assert calls(log) == []
    assert snapshot(tree) == before


@pytest.mark.skipif(hasattr(os, "geteuid") and os.geteuid() == 0, reason="root ignores directory permissions")
def test_unwritable_evals_directory_is_refused_before_the_agent_runs(rec, tree, tmp_path, capsys):
    agent, log = make_agent(tmp_path)
    evals = tree / "evals"
    evals.chmod(0o555)
    try:
        code = run(rec, tree, agent)
    finally:
        evals.chmod(0o755)

    assert code not in (0, None)
    assert "writable" in capsys.readouterr().err
    assert calls(log) == []  # nothing paid for
    assert not (evals / "record.json").exists()


def test_ctrl_c_stops_cleanly_without_a_record_or_temp_file(rec, tree, tmp_path, monkeypatch, capsys):
    agent, log = make_agent(tmp_path)
    previous = write_old_record(tree)
    before = snapshot(tree)
    seen: list[Path] = []
    real_run = rec._run

    def interrupt(cmd, root, *, capture):
        if "--json" in cmd:
            seen.append(Path(cmd[cmd.index("--json") + 1]))
            raise KeyboardInterrupt
        return real_run(cmd, root, capture=capture)

    monkeypatch.setattr(rec, "_run", interrupt)

    code = run(rec, tree, agent)

    assert code == 130
    err = capsys.readouterr().err
    assert len([line for line in err.splitlines() if line.strip()]) == 1
    assert "interrupted" in err.lower()
    assert snapshot(tree) == before
    assert (tree / "evals" / "record.json").read_bytes() == previous
    assert seen and not seen[0].parent.exists()  # the temp directory is gone


def test_module_docstring_does_not_overclaim_allow_tools(rec):
    doc = rec.__doc__
    assert "union" in doc and "T023" in doc
    assert "never grants" not in doc
    assert "six cases" not in doc  # the number of cases lives in coverage.yaml


# ------------------------------------------------- minimum agent version


def test_minimum_agent_version(rec):
    assert rec.MIN_AGENT_VERSION == (2, 1, 299)


@pytest.mark.parametrize(
    "line",
    [
        "2.1.298 (Claude Code)",
        "2.1.99 (Claude Code)",  # sorts after 2.1.299 as text
        "1.9.999",
        "2.1",
        "3",
        "2.1.x",
        "v2.1.346",
        "Claude Code",
        "2.1.299.1",
        # a suffix may mark a build older than the release it names
        "2.1.299-beta.1 (Claude Code)",
        "2.1.346-rc1",
        "2.1.346+local",
    ],
)
def test_old_or_unreadable_agent_version_is_refused_before_any_case_runs(
    rec, tree, tmp_path, capsys, line
):
    previous = write_old_record(tree)
    agent, log = make_agent(tmp_path, version=line)
    before = snapshot(tree)

    code = run(rec, tree, agent)

    assert code == 1
    err = capsys.readouterr().err
    assert line.split()[0] in err and "2.1.299" in err and "disallowed_tools" in err, err
    assert [c["argv"] for c in calls(log)] == [["--version"]]
    assert snapshot(tree) == before
    assert (tree / "evals" / "record.json").read_bytes() == previous


@pytest.mark.parametrize("number", ["2.1.299", "2.1.346", "2.2.0", "3.0.0", "10.0.0"])
def test_agent_version_at_or_above_the_minimum_records(rec, tree, tmp_path, number):
    agent, _ = make_agent(tmp_path, version=f"{number} (Claude Code)")

    assert run(rec, tree, agent) == 0

    record = json.loads((tree / "evals" / "record.json").read_text(encoding="utf-8"))
    assert record["cases"]["trigger-a"]["agent_version"] == number


# ------------------------------------------------------------ the fixture


def test_fixture_sample_parses_with_the_scripts_parser(rec):
    data = json.loads(SAMPLE.read_text(encoding="utf-8"))
    parsed = rec.parse_agent_output(data)
    assert parsed.partial is False
    real_cases = set(rec.evals_check.list_case_dirs(ROOT))  # skips evals/results/
    # A capture of the cases of its day; cases added since are not in it.
    assert parsed.cases and set(parsed.cases) <= real_cases
    for runs in parsed.cases.values():
        assert len(runs) >= 5
        assert all(r.completed for r in runs)


def test_fixture_carries_every_documented_field_the_parser_reads(rec):
    data = json.loads(SAMPLE.read_text(encoding="utf-8"))
    assert data[rec.F_SCHEMA_VERSION] == 1
    assert rec.F_PARTIAL in data
    case = data[rec.F_CASES][0]
    assert rec.F_CASE_NAME in case
    run_ = case[rec.F_ARMS][rec.F_ARM_WITH][0]
    for field in (rec.F_RUN_SCORE, rec.F_RUN_ERROR):
        assert field in run_


def test_fixture_is_a_real_capture_without_local_paths():
    readme = (FIXTURE_DIR / "README.md").read_text(encoding="utf-8")
    assert "2026-12-12" in readme and "T023" in readme
    assert "real" in readme.lower()
    raw = SAMPLE.read_text(encoding="utf-8")
    assert "/Users/" not in raw and "/home/" not in raw
    assert json.loads(raw)["claudeVersion"]


def test_plugin_problem_field_names_are_in_the_constants_block(rec):
    # Observed in a refused probe run on 2026-12-12 (Claude Code 2.1.346).
    assert (rec.F_SUITE, rec.F_SUITE_PLUGINS, rec.F_PLUGIN_NAME, rec.F_PLUGIN_PROBLEM) == (
        "suite", "plugins", "name", "problem",
    )
    out = rec.parse_agent_output(
        {
            "schemaVersion": 1,
            "partial": False,
            "suite": {"plugins": [{"name": "p", "path": "/x", "problem": "manifest_invalid"}]},
            "cases": [],
        }
    )
    assert out.plugin_problems == (("p", "manifest_invalid"),)
