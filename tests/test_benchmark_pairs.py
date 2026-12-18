"""T057 — benchmark harness: before/after pairs, median cost ratio, first-pass rule (spec 0030, SC #8)."""
from __future__ import annotations

import importlib.util
import json
import pathlib

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "benchmark_pairs.py"


@pytest.fixture(scope="module")
def bench():
    assert SCRIPT.is_file(), f"expected {SCRIPT} to exist"
    spec = importlib.util.spec_from_file_location("benchmark_pairs", SCRIPT)
    module = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
    spec.loader.exec_module(module)  # type: ignore[union-attr]
    return module


def _session(path: pathlib.Path, sid: str, input_tokens: int) -> str:
    """One assistant message: cost = input_tokens * 1.0 (WEIGHT_INPUT)."""
    lines = [
        {"type": "user", "timestamp": "2026-09-15T10:00:00.000Z", "sessionId": sid,
         "message": {"role": "user", "content": "go"}},
        {"type": "assistant", "timestamp": "2026-09-15T10:00:01.000Z", "sessionId": sid,
         "message": {"id": f"m-{sid}", "model": "claude-opus-5",
                     "usage": {"input_tokens": input_tokens, "output_tokens": 0},
                     "content": [{"type": "text", "text": "ok"}]}},
    ]
    path.write_text("\n".join(json.dumps(x) for x in lines) + "\n", encoding="utf-8")
    return path.name


def _review_log(path: pathlib.Path, verdicts: list[str]) -> str:
    rows = [
        {"task_id": f"T{i:03d}", "reviewer": "code-reviewer", "verdict": v,
         "timestamp": f"2026-09-15T11:00:{i:02d}Z"}
        for i, v in enumerate(verdicts)
    ]
    path.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
    return path.name


def _pairs(tmp_path, costs, before_ok=10, after_ok=10, total=10):
    """costs: list of (before_cost, after_cost); the first pair's arms get two sessions."""
    pairs = []
    for i, (b, a) in enumerate(costs):
        arms = {}
        for arm, cost, ok in (("before", b, before_ok), ("after", a, after_ok)):
            if i == 0:  # split in two sessions: the sum must be per feature
                s1 = _session(tmp_path / f"{arm}{i}a.jsonl", f"{arm}{i}a", cost // 2)
                s2 = _session(tmp_path / f"{arm}{i}b.jsonl", f"{arm}{i}b", cost - cost // 2)
                sessions = [s1, s2]
            else:
                sessions = [_session(tmp_path / f"{arm}{i}.jsonl", f"{arm}{i}", cost)]
            log = ""
            if i == 0:  # reviews live in the first pair only
                log = _review_log(
                    tmp_path / f"{arm}.review.jsonl",
                    ["APPROVED"] * ok + ["CHANGES_REQUESTED"] * (total - ok),
                )
            arms[arm] = {"sessions": sessions, **({"review_log": log} if log else {})}
        pairs.append({"feature": f"f{i}", **arms})
    f = tmp_path / "pairs.json"
    f.write_text(json.dumps(pairs), encoding="utf-8")
    return f


def test_sums_cost_per_feature_over_all_sessions(bench, tmp_path):
    f = _pairs(tmp_path, [(1000, 500)] * 5)
    result = bench.evaluate(bench.load_pairs(f))
    first = result["pairs"][0]
    assert first["before_cost"] == 1000 and first["after_cost"] == 500
    assert first["ratio"] == 0.5


def test_median_odd_and_even(bench):
    assert bench.median([0.9, 0.5, 1.2]) == 0.9
    assert bench.median([0.5, 0.7, 0.9, 1.5]) == 0.8


def test_rule_passes(bench, tmp_path):
    f = _pairs(tmp_path, [(1000, 800)] * 5, before_ok=9, after_ok=9)
    result = bench.evaluate(bench.load_pairs(f))
    assert result["verdict"] == "PASS"
    assert result["median_ratio"] == 0.8
    assert result["first_pass"]["delta_pp"] == 0.0
    assert bench.main([str(f)]) == 0


def test_fails_on_ratio_at_or_above_one(bench, tmp_path):
    f = _pairs(tmp_path, [(1000, 1000)] * 5)
    assert bench.evaluate(bench.load_pairs(f))["verdict"] == "FAIL"
    assert bench.main([str(f)]) == 1


def test_fails_on_first_pass_drop_over_five_points(bench, tmp_path):
    f = _pairs(tmp_path, [(1000, 500)] * 5, before_ok=10, after_ok=9)  # -10 pp
    result = bench.evaluate(bench.load_pairs(f))
    assert result["first_pass"]["delta_pp"] == -10.0
    assert result["verdict"] == "FAIL"


def test_five_points_drop_exactly_passes(bench, tmp_path):
    f = _pairs(tmp_path, [(1000, 500)] * 5, before_ok=20, after_ok=19, total=20)  # -5 pp
    assert bench.evaluate(bench.load_pairs(f))["verdict"] == "PASS"


def test_insufficient_pairs(bench, tmp_path, capsys):
    f = _pairs(tmp_path, [(1000, 500)] * 4)
    assert bench.main([str(f)]) == 2
    assert "insufficient pairs" in capsys.readouterr().err
    assert bench.main([str(f), "--allow-fewer"]) == 0


def test_json_format(bench, tmp_path, capsys):
    f = _pairs(tmp_path, [(1000, 500)] * 5)
    assert bench.main([str(f), "--format", "json"]) == 0
    data = json.loads(capsys.readouterr().out)
    assert data["verdict"] == "PASS" and len(data["pairs"]) == 5


def test_missing_session_file_is_an_error(bench, tmp_path, capsys):
    f = _pairs(tmp_path, [(1000, 500)] * 5)
    (tmp_path / "before1.jsonl").unlink()
    assert bench.main([str(f)]) == 2
    assert "before1.jsonl" in capsys.readouterr().err


# --- T019: third rule, orchestrator turns per completed task (spec 0040, SC #1) ---

def _turn_session(path: pathlib.Path, sid: str, turns: int, sub_turns: int = 0, tokens: int = 10) -> str:
    """``turns`` main-thread assistant messages (cost 10 each) and an optional subagent transcript."""
    lines = [{"type": "user", "timestamp": "2026-09-15T10:00:00.000Z", "sessionId": sid,
              "message": {"role": "user", "content": "go"}}]
    for n in range(turns):
        lines.append({"type": "assistant", "timestamp": "2026-09-15T10:00:01.000Z", "sessionId": sid,
                      "message": {"id": f"m-{sid}-{n}", "model": "claude-opus-5",
                                  "usage": {"input_tokens": tokens, "output_tokens": 0},
                                  "content": [{"type": "text", "text": "ok"}]}})
    path.write_text("\n".join(json.dumps(x) for x in lines) + "\n", encoding="utf-8")
    if sub_turns:
        sub_dir = path.parent / sid / "subagents"
        sub_dir.mkdir(parents=True)
        sub = [{"type": "assistant", "timestamp": "2026-09-15T10:00:02.000Z", "sessionId": sid,
                "isSidechain": True, "agentId": "a1",
                "message": {"id": f"s-{sid}-{n}", "model": "claude-sonnet-5",
                            "usage": {"input_tokens": 1, "output_tokens": 0},
                            "content": [{"type": "text", "text": "ok"}]}} for n in range(sub_turns)]
        (sub_dir / "agent-a1.jsonl").write_text("\n".join(json.dumps(x) for x in sub) + "\n", encoding="utf-8")
    return path.name


def _turn_pairs(tmp_path, specs, explicit_tasks=None, tokens=(10, 10)):
    """specs: list of (before_turns, after_turns, before_tasks, after_tasks); tasks via review_log."""
    pairs = []
    for i, (bt, at, bk, ak) in enumerate(specs):
        item = {"feature": f"f{i}"}
        for arm, turns, tasks, tok in (("before", bt, bk, tokens[0]), ("after", at, ak, tokens[1])):
            body = {"sessions": [_turn_session(tmp_path / f"{arm}{i}.jsonl", f"{arm}{i}", turns, sub_turns=3, tokens=tok)]}
            if tasks:
                body["review_log"] = _review_log(tmp_path / f"{arm}{i}.rl.jsonl", ["APPROVED"] * tasks)
            if explicit_tasks is not None:
                body["tasks"] = explicit_tasks
            item[arm] = body
        pairs.append(item)
    f = tmp_path / "pairs.json"
    f.write_text(json.dumps(pairs), encoding="utf-8")
    return f


def test_turns_per_task_fall_passes(bench, tmp_path):
    f = _turn_pairs(tmp_path, [(10, 8, 5, 5)] * 5)  # 2.0 -> 1.6 turns/task, cost 100 -> 80
    result = bench.evaluate(bench.load_pairs(f))
    row = result["pairs"][0]
    assert row["before_turns"] == 10 and row["after_turns"] == 8  # subagent turns excluded
    assert row["turns_per_task_ratio"] == 0.8
    assert result["turns"]["median_ratio"] == 0.8 and result["turns"]["evaluated"] is True
    assert result["verdict"] == "PASS"


def test_turns_per_task_rise_fails_only_third_rule(bench, tmp_path):
    # cost falls (10 -> 5 per turn) and first-pass is equal, but turns/task rise 2.0 -> 2.4
    f = _turn_pairs(tmp_path, [(10, 12, 5, 5)] * 5, tokens=(10, 5))
    result = bench.evaluate(bench.load_pairs(f))
    assert result["median_ratio"] < 1.0 and result["first_pass"]["delta_pp"] == 0.0
    assert result["turns"]["median_ratio"] == 1.2
    assert result["verdict"] == "FAIL"
    assert bench.main([str(f)]) == 1


def test_arm_without_tasks_is_na(bench, tmp_path):
    f = _turn_pairs(tmp_path, [(10, 8, 5, 5)] + [(10, 8, 0, 0)] * 4)
    result = bench.evaluate(bench.load_pairs(f))
    assert result["pairs"][1]["turns_per_task_ratio"] is None
    assert result["turns"]["pairs_evaluated"] == 1 and result["turns"]["evaluated"] is True
    assert "n/a" in bench.format_text(result)
    assert result["verdict"] == "PASS"


def test_no_tasks_known_third_rule_not_evaluated_blocks_pass(bench, tmp_path):
    f = _turn_pairs(tmp_path, [(10, 8, 0, 0)] * 5)
    pairs = bench.load_pairs(f)
    log = tmp_path / "branch.rl.jsonl"  # a log with reviews but no task id: first-pass defined, tasks = 0
    log.write_text(json.dumps({"task_id": "branch-review", "reviewer": "r", "verdict": "APPROVED",
                               "timestamp": "2026-09-15T11:00:00Z"}) + "\n", encoding="utf-8")
    pairs[0]["before"]["review_log"] = pairs[0]["after"]["review_log"] = log
    result = bench.evaluate(pairs)
    assert result["turns"]["evaluated"] is False
    assert result["verdict"] == "FAIL"
    text = bench.format_text(result)
    assert "not evaluated" in text and "cannot PASS" in text


def test_explicit_tasks_override_review_log(bench, tmp_path):
    f = _turn_pairs(tmp_path, [(10, 8, 5, 5)] * 5, explicit_tasks=2)
    result = bench.evaluate(bench.load_pairs(f))
    assert result["pairs"][0]["before_tasks"] == 2
    assert result["pairs"][0]["turns_per_task_ratio"] == 0.8


def test_output_never_claims_tokens_saved(bench, tmp_path):
    f = _turn_pairs(tmp_path, [(10, 8, 5, 5)] * 5)
    text = bench.format_text(bench.evaluate(bench.load_pairs(f))).lower()
    assert "saved" not in text and "economiz" not in text
    assert "turns" in text


def test_batch_review_ids_expand_and_dedupe(bench, tmp_path):
    log = tmp_path / "batch.jsonl"
    ids = ["T001+T002+T003", "T004", " T003 + T004 ", "branch-review", "T005+branch-review+"]
    log.write_text("\n".join(json.dumps({"task_id": i, "reviewer": "r", "verdict": "APPROVED",
                                         "timestamp": f"2026-09-15T11:00:0{n}Z"})
                             for n, i in enumerate(ids)) + "\n", encoding="utf-8")
    assert bench._arm_tasks({"review_log": log, "tasks": None}) == 5  # T001..T005, no double count


def test_exact_limit_turns_ratio_one_passes(bench, tmp_path):
    f = _turn_pairs(tmp_path, [(10, 10, 5, 5)] * 5, tokens=(10, 5))
    result = bench.evaluate(bench.load_pairs(f))
    assert result["turns"]["median_ratio"] == 1.0
    assert result["verdict"] == "PASS"


def test_sidechain_turn_inside_main_transcript_is_not_orchestrator(bench, tmp_path):
    name = _turn_session(tmp_path / "s.jsonl", "s", 4)
    path = tmp_path / name
    extra = {"type": "assistant", "timestamp": "2026-09-15T10:00:03.000Z", "sessionId": "s",
             "isSidechain": True,
             "message": {"id": "m-side", "model": "claude-opus-5",
                         "usage": {"input_tokens": 1, "output_tokens": 0},
                         "content": [{"type": "text", "text": "ok"}]}}
    with path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(extra) + "\n")
    assert bench._arm_turns([path]) == 4


def test_text_shows_pairs_evaluated_over_total(bench, tmp_path):
    f = _turn_pairs(tmp_path, [(10, 8, 5, 5)] + [(10, 8, 0, 0)] * 4)
    assert "1/5 pairs" in bench.format_text(bench.evaluate(bench.load_pairs(f)))
