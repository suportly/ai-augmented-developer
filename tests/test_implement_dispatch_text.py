"""Spec 0040 Story 1 scenario 3 / SC #6: implementer writes report to a file, replies short."""
from __future__ import annotations

import pathlib

import pytest

AGENT = pathlib.Path(__file__).resolve().parent.parent / "agents" / "implementer.md"


def _body() -> str:
    return AGENT.read_text(encoding="utf-8")


def test_agent_writes_full_report_to_file() -> None:
    body = _body()
    assert ".aiadev/implement/<slug>/task-<id>-report.md" in body
    assert "test output" in body


def test_agent_reply_limited_to_15_lines() -> None:
    body = _body()
    assert "at most 15 lines" in body
    assert "status on the first line" in body


def test_orchestrator_does_not_read_the_file() -> None:
    assert "does not read the file" in _body()


# --- T005: per-task reviewer receives paths only (Story 1 scenario 4, SC #4) ---
SKILL = pathlib.Path(__file__).resolve().parent.parent / "skills" / "implement" / "SKILL.md"
REVIEWER = pathlib.Path(__file__).resolve().parent.parent / "agents" / "code-reviewer.md"
REQ_REVIEW = (
    pathlib.Path(__file__).resolve().parent.parent
    / "skills" / "requesting-code-review" / "SKILL.md"
)


def _reviewer_prompt() -> str:
    text = SKILL.read_text(encoding="utf-8")
    start = text.index("## Reviewer prompt")
    return text[start: text.index("\n## ", start + 5)]


def test_reviewer_prompt_passes_only_paths() -> None:
    section = _reviewer_prompt()
    assert "embedded" not in section
    assert "the diff, the test output" not in section
    assert "task-<id>-report.md" in section
    assert "review-<base7>..<head7>.diff" in section
    assert "tasks.md" in section
    assert "file:line" in section


def test_orchestrator_builds_package() -> None:
    text = SKILL.read_text(encoding="utf-8")
    assert "aiadev review-package --feature <slug> <base> <head>" in text


def test_implement_does_not_clean_before_branch_review() -> None:
    # --clean removes minors.md, which the branch reviewer still has to triage.
    text = SKILL.read_text(encoding="utf-8")
    assert "aiadev review-package --feature <slug> --clean" not in text
    assert "Do not run `--clean` here" in text


def test_code_reviewer_agent_takes_paths_not_embedded() -> None:
    body = REVIEWER.read_text(encoding="utf-8")
    assert "embedded" not in body
    assert "file:line" in body


def test_requesting_code_review_does_not_embed_diff() -> None:
    body = REQ_REVIEW.read_text(encoding="utf-8")
    assert "the reviewer reads the diff" in body
    assert "embedded" not in body


# --- T005 round 1: implementer commits the code; `tasks done` commits only the status ---
def test_implementer_commits_code_with_task_id_subject() -> None:
    body = _body()
    assert "commit" in body.lower()
    assert "T<NNN> <title>" in body
    assert "tasks.md" in body


def test_tasks_done_commits_only_the_status_flip() -> None:
    text = SKILL.read_text(encoding="utf-8")
    line = next(ln for ln in text.splitlines() if "aiadev tasks done <TID>" in ln)
    assert "FILES" not in line
    assert '"<TID> status"' in line
    assert "one commit with code, tests and the status flip" not in text
    assert "One commit per task" not in text


def test_package_base_is_head_before_dispatch_and_head_after() -> None:
    text = SKILL.read_text(encoding="utf-8")
    assert "HEAD before" in text and "HEAD after" in text


# --- T006: model-tier table and choice rule (Story 3 scenarios 1, 2, 3, 6) ---
TIERS = (
    pathlib.Path(__file__).resolve().parent.parent
    / "skills" / "implement" / "references" / "model-tiers.md"
)


def _tier_table() -> dict[str, str]:
    rows: dict[str, str] = {}
    for line in TIERS.read_text(encoding="utf-8").splitlines():
        cells = [c.strip().strip("`") for c in line.strip().strip("|").split("|")]
        if line.startswith("|") and len(cells) >= 2:
            rows[cells[0]] = cells[1]
    return rows


def test_tier_table_maps_each_level_to_a_model() -> None:
    table = _tier_table()
    assert table["barato"] == "haiku"
    assert table["intermediário"] == "sonnet"
    assert table["capaz"] == "opus"


def _rule() -> str:
    return TIERS.read_text(encoding="utf-8").lower()


def test_rule_mechanical_task_is_cheap() -> None:
    rule = _rule()
    assert "código completo" in rule and "1–2 arquivos" in rule


def test_rule_integration_task_is_intermediate_and_reviewer_floor() -> None:
    rule = _rule()
    assert "integração entre arquivos" in rule
    assert "piso do revisor por task" in rule


def test_rule_branch_review_is_intermediate_and_capaz_is_for_late_rounds() -> None:
    tiers = " ".join(TIERS.read_text(encoding="utf-8").split())
    assert "Revisão da branch e re-revisão da onda (`code-reviewer`): `intermediário`." in tiers
    assert "`capaz` só entra aqui" in tiers


def test_rule_late_fix_rounds_escalate() -> None:
    rule = _rule()
    assert "rodada 4 ou 5" in rule and "um nível acima" in rule


def test_rule_non_resolving_targets_and_agent_model_param() -> None:
    rule = _rule()
    for target in ("antigravity", "codex", "gemini cli", "opencode"):
        assert target in rule
    assert "recomendação" in rule
    assert "`model`" in rule


# --- T007: every dispatch names a tier (Story 3 scenario 5, SC #9) ---
def _dispatch_blocks() -> list[str]:
    import re

    text = SKILL.read_text(encoding="utf-8")
    out = []
    for heading in ("## Implementer prompt", "## Reviewer prompt"):
        start = text.index(heading)
        section = text[start: text.index("\n## ", start + 5)]
        out += re.findall(r"```markdown\n(.*?)```", section, re.S)
    return out


TASK_CONTEXT = SKILL.parent / "references" / "task-context.md"


def _task_context_prompt() -> str:
    import re

    (block,) = re.findall(r"```markdown\n(.*?)```", TASK_CONTEXT.read_text(encoding="utf-8"), re.S)
    return block


def test_every_dispatch_prompt_names_a_tier() -> None:
    blocks = _dispatch_blocks()
    assert len(blocks) == 2
    for block in [*blocks, _task_context_prompt()]:
        assert "Level: <barato|intermediário|capaz>" in block
    # branch review and both dispatches of the single fix wave
    rcr = _rcr()
    assert "Level: intermediário Minors:" in rcr
    assert "Send ONE implementer (`Level: intermediário`) the whole list" in rcr
    assert "Dispatch ONE re-review (`Level: intermediário`) of only the wave diff" in rcr


def test_skill_points_to_model_tiers_and_names_levels() -> None:
    text = SKILL.read_text(encoding="utf-8")
    assert "references/model-tiers.md" in text
    for level in ("barato", "intermediário", "capaz"):
        assert level in text


# --- T009: correction loop in rounds (Story 2 scenarios 1-3, SC #7) ---
REPO = pathlib.Path(__file__).resolve().parent.parent
FIX_LOOP = (
    pathlib.Path(__file__).resolve().parent.parent
    / "skills" / "implement" / "references" / "fix-loop.md"
)


def _fix_loop() -> str:
    return " ".join(FIX_LOOP.read_text(encoding="utf-8").split())


def test_fix_loop_rounds_1_to_3_resume_same_implementer() -> None:
    body = _fix_loop()
    assert "Rounds 1-3" in body
    assert "same implementer" in body
    assert "open findings" in body


def test_fix_loop_rounds_4_5_new_implementer_one_tier_up_with_report_path() -> None:
    body = _fix_loop()
    assert "Rounds 4-5" in body
    assert "new implementer" in body
    assert "one tier above" in body
    assert "model-tiers.md" in body
    assert "report path" in body


def test_fix_loop_re_review_gets_only_the_fix_diff() -> None:
    body = _fix_loop()
    assert "aiadev review-package" in body
    assert "only the diff of the fix commit" in body
    assert "aiadev review-package --feature <slug> <base> <head>" in body
    assert "base = HEAD before the fix round" in body
    assert "head = the fix commit" in body


def test_fix_loop_stays_at_capaz_and_fallback_is_rounds_1_to_3() -> None:
    body = _fix_loop()
    assert "already `capaz`, stay at `capaz`" in body
    assert "In rounds 1-3, if the target cannot resume" in body
    assert "In rounds 4-5 the tier still goes up" in body
    tiers = (REPO / "skills/implement/references/model-tiers.md").read_text(encoding="utf-8")
    assert "já estiver em `capaz`, permanece em `capaz`" in " ".join(tiers.split())


def test_fix_loop_caps_at_5_and_escalates_without_round_6() -> None:
    body = _fix_loop()
    assert "After round 5" in body
    assert "escalate to the user" in body
    assert "no round 6" in body.lower()


def test_fix_loop_fallback_and_reread() -> None:
    body = _fix_loop()
    assert "cannot resume a subagent" in body
    assert "report file as memory" in body
    assert "Re-read this file before each round" in body


def test_skill_points_to_fix_loop_and_drops_old_paragraph() -> None:
    text = SKILL.read_text(encoding="utf-8")
    assert "references/fix-loop.md" in text
    assert "Correction loop: after 5 fix" not in text
    assert "5 fix rounds" in text and "escalate to the user" in text


def _reviewer() -> str:
    return (REPO / "agents/code-reviewer.md").read_text(encoding="utf-8")


def _gate() -> str:
    path = REPO / "skills/requesting-code-review/references/review-gate.md"
    return " ".join(path.read_text(encoding="utf-8").split())


def test_code_reviewer_has_short_rereview_mode() -> None:
    body = " ".join(_reviewer().split())
    assert "Re-review" in body
    assert "`resolved` or `not resolved`" in body
    assert "per open finding" in body
    assert "only the fix diff" in body
    assert "new breakage only inside" in body
    assert "do not redo the full passes" in body
    assert "Read the whole fix diff" in body
    assert "each `resolved` cites the `file:line` of the changed code" in body
    assert "still MUST carry `### Why no issues`" in body


def test_review_gate_covers_rereview() -> None:
    body = _gate()
    assert "re-review" in body
    assert "fix diff" in body
    assert "same `task_id`" in body


# --- T011: minors out of the loop, single final wave (Story 2 sc. 4-5, SC #8) ---
RCR = pathlib.Path(__file__).resolve().parent.parent / "skills/requesting-code-review/SKILL.md"


def _rcr() -> str:
    return " ".join(RCR.read_text(encoding="utf-8").split())


def test_fix_loop_minors_go_to_minors_md_without_a_round() -> None:
    body = " ".join(_fix_loop().split())
    assert ".aiadev/implement/<slug>/minors.md" in body
    assert "Non-blocking" in body
    assert "does not open a round" in body
    assert "`Tn: arquivo:linha — achado`" in body
    assert "branch reviewer" in body and "required" in body


def test_branch_reviewer_receives_minors_and_triages() -> None:
    body = _rcr()
    assert ".aiadev/implement/<slug>/minors.md" in body
    assert "`required` or `defer`" in body
    assert "makes the verdict CHANGES_REQUESTED" in body
    assert "ZERO `required`" in body


def test_branch_review_uses_intermediario_level() -> None:
    assert "Level: intermediário" in _rcr()
    assert "capaz" not in _rcr()


def test_single_fix_wave_one_implementer_one_rereview() -> None:
    body = _rcr()
    assert "ONE implementer" in body
    assert "whole list" in body
    assert "ONE re-review" in body
    assert "only the wave diff" in body
    assert "no second wave" in body


def test_clean_review_runs_review_package_clean() -> None:
    assert "aiadev review-package --feature <slug> --clean" in _rcr()


# --- T015: conflict scan before the first task (Story 4 scenario 3) ---
def _skill_text() -> str:
    return SKILL.read_text(encoding="utf-8")


def test_skill_runs_tasks_scan_before_first_task() -> None:
    body = _skill_text()
    assert "aiadev tasks scan --feature <slug>" in body
    assert "Before the first task run `aiadev tasks scan --feature <slug>`" in body


def test_skill_blocker_resolved_in_artifacts_before_t001() -> None:
    body = _skill_text()
    assert "before T001" in body
    assert "`Depends on`" in body
    assert "or ask the user if it is scope" in body


def test_skill_warning_is_decided_and_recorded() -> None:
    body = _skill_text()
    assert "Warning: decide, one line in the task's Notes" in body


# --- T018: batch execution, per-file check, log entry (Story 5 scenarios 1-3) ---
ROOT = pathlib.Path(__file__).resolve().parent.parent
BATCHING = ROOT / "skills" / "implement" / "references" / "batching.md"
GATE = ROOT / "skills" / "requesting-code-review" / "references" / "review-gate.md"
METRICS_DOC = ROOT / "docs" / "metrics.md"


def _batching() -> str:
    return BATCHING.read_text(encoding="utf-8")


def test_batching_one_implementer_one_reviewer() -> None:
    body = _batching()
    assert "Batch: B<n>" in body
    assert "ONE implementer" in body and "ONE reviewer" in body
    assert "barato" in body and "intermediário" in body
    assert "one commit per task" in body
    assert "BASE..HEAD" in body


def test_batching_per_file_check_missing_finding() -> None:
    body = _batching()
    assert "file by file" in body
    assert "faltando" in body
    assert "NOT closed" in body
    assert "CHANGES_REQUESTED" in body
    assert "no `tasks done` for any task of the batch" in body
    assert "re-review of the fix" in body
    assert "same implementer in rounds 1-3" in body
    assert "one unit" in body


def test_batching_is_one_task_scoped_review() -> None:
    body = _batching()
    assert "ONE task-scoped review" in body
    assert "conformance before quality" in body
    assert "### Why no issues" in body
    assert "non-trivial" in body and "BASE..HEAD of the batch" in body


def test_batching_tasks_done_per_task_and_log_plus() -> None:
    body = _batching()
    assert "aiadev tasks done <TID>" in body
    assert "T004+T005+T006" in body
    assert "without a mark" in body


def test_skill_points_to_batching() -> None:
    body = _skill_text()
    assert "references/batching.md" in body


def test_review_gate_mentions_plus_joined_task_id() -> None:
    assert "`+`" in GATE.read_text(encoding="utf-8")


def test_metrics_doc_mentions_composite_task_id() -> None:
    assert "T004+T005" in METRICS_DOC.read_text(encoding="utf-8")


def test_metrics_reads_composite_task_id_log(tmp_path) -> None:
    import json
    from aiadev import metrics

    log = tmp_path / ".review-log.jsonl"
    rows = [
        {"timestamp": "2026-12-18T10:00:00Z", "reviewer": "code-reviewer",
         "verdict": "CHANGES_REQUESTED", "has_why_no_issues_block": True,
         "task_id": "T004+T005+T006"},
        {"timestamp": "2026-12-18T11:00:00Z", "reviewer": "code-reviewer",
         "verdict": "APPROVED", "has_why_no_issues_block": True,
         "task_id": "T004+T005+T006"},
    ]
    log.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
    entries = metrics.read_review_log(log)
    assert metrics.task_rework_counts(entries) == [("T004+T005+T006", 2, 1)]
    assert metrics.tasks_reached_review(entries) == 1


ROOT = pathlib.Path(__file__).resolve().parent.parent


def _unreleased() -> str:
    text = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    start = text.index("## [Unreleased]")
    return text[start : text.index("\n## [0.", start)]


def test_credits_names_superpowers_commit_and_five_mechanisms() -> None:
    text = (ROOT / "CREDITS.md").read_text(encoding="utf-8")
    assert text.count("### [obra/superpowers]") == 1
    assert "522986d" in text
    for term in ("review-package", "fix-loop", "preflight", "batching", "model tier"):
        assert term in text


def test_changelog_unreleased_records_0040_changes() -> None:
    body = _unreleased()
    for term in ("review-package", "tasks scan", "Batch", "522986d", "13906", "+1266", "11 of the existing specs"):
        assert term in body
    assert "`aiadev tasks done` now commits only the status" in body
    assert "No cost reduction is claimed" in body
    assert "paid round" in body
    flat = " ".join(body.replace("*", "").split())
    assert "failed too: median cost ratio 1.05, turns per task ratio 1.15, first-pass approval 87.5% -> 63.3%" in flat
    assert "`barato` maps to `haiku`" in body
    assert "only a\n  textual recommendation" in body or "textual recommendation" in body
    assert "2-3x more turns" in body


# --- T025: analyze gaps (workspace before the first report, complete prompts) ---
def test_skill_inits_workspace_before_first_task() -> None:
    body = " ".join(_skill_text().split())
    step0 = body[body.index("0. **First call**") : body.index("1. **Read the row**")]
    assert (
        "run `aiadev review-package --feature <slug> --init && git rev-parse HEAD`: "
        "it git-ignores reports before the first is written and prints the first `Base`."
    ) in step0


def test_implementer_prompt_carries_task_id_and_slug() -> None:
    lines = _dispatch_blocks()[0].splitlines()
    assert lines[0] == "Task: <TID> <title from tasks.md>"
    assert lines[1] == "Feature: <slug>"


def test_task_context_prompt_carries_slug_and_level() -> None:
    lines = _task_context_prompt().splitlines()
    assert "Feature: <slug>" in lines
    assert "Level: <barato|intermediário|capaz>" in lines


def test_implementer_commits_per_task_and_per_fix_round_without_amend() -> None:
    body = " ".join(_body().split())
    assert (
        "one commit per task (in a batch, one for each) with the `Commit` message exactly "
        "as given (else `T<NNN> <title>`), plus one NEW commit per fix round; never amend, "
        "never touch `tasks.md`."
    ) in body
    assert "one commit per task of the batch" in _flat(BATCHING)


# --- branch review fix wave ---
def _flat(path: pathlib.Path) -> str:
    return " ".join(path.read_text(encoding="utf-8").split())


def test_pass_1_rejection_still_gets_pass_2_over_the_whole_task() -> None:
    body = _fix_loop()
    assert (
        "Once those findings are resolved, and before `aiadev tasks done`, the reviewer "
        "must run pass 2 over the WHOLE task package (task base..current HEAD; batch: "
        "the whole batch package)."
    ) in body
    assert (
        "Its findings open further rounds under the same 5-round cap; its Non-blocking "
        "ones go to `minors.md`."
    ) in body
    assert "If unsure whether pass 2 ran, run it." in body
    assert "pass 2 over the whole batch package" in _flat(BATCHING)
    assert "do not redo the full passes unless asked." in _flat(REVIEWER)


def test_preflight_conflict_and_batch_failures_are_reachable() -> None:
    body = _flat(SKILL)
    assert (
        "`ok: false` aborts (`AIADEV_PREFLIGHT=warn` downgrades), except file-conflict "
        "and batch issues: resolve those as a Block below and re-run preflight until `ok`."
    ) in body
    assert (
        "Block: fix in the artifacts before T001 (declare `Depends on` or adjust the "
        "task), or ask the user if it is scope."
    ) in body
    assert "Pre-flight non-zero exit aborts" not in body


def test_package_base_survives_a_resume() -> None:
    body = _flat(SKILL)
    assert (
        "base = HEAD before the task's FIRST dispatch; on resume, the parent of the "
        "first hash of `git log --reverse --format=%h -E --grep='<TID>([^0-9]|$)' "
        "$(git merge-base HEAD main)..HEAD`"
    ) in body
    assert "head = HEAD after the implementer returns, reviewed even with no new commit" in body
    assert "base = HEAD before dispatch" not in body
    batching = _flat(BATCHING)
    assert "base = HEAD before the batch's first dispatch" in batching
    assert "one `--grep` per task id" in batching
    assert "base = HEAD before the fix round" in _fix_loop()


@pytest.mark.parametrize(
    "subject",
    ["T001 add code", "feat(area): T001 add code", "T001: add code", "chore: add code for T001"],
)
def test_resumed_range_contains_the_original_code(tmp_path: pathlib.Path, subject: str) -> None:
    import os
    import re
    import subprocess

    from aiadev.review_package import ReviewPackageError, write_review_package

    env = {
        **os.environ,
        "GIT_AUTHOR_NAME": "t",
        "GIT_AUTHOR_EMAIL": "t@example.com",
        "GIT_COMMITTER_NAME": "t",
        "GIT_COMMITTER_EMAIL": "t@example.com",
    }

    def sh(cmd: str) -> str:
        return subprocess.run(
            cmd, shell=True, cwd=tmp_path, env=env, check=True, capture_output=True, text=True
        ).stdout.strip()

    def commit(name: str, subject: str) -> None:
        (tmp_path / name).write_text(f"content of {name}\n")
        sh(f"git add {name} && git commit -q -m '{subject}'")

    sh("git init -q -b main")
    commit("old.py", "T001 same id in an older feature")
    sh("git checkout -q -b feature/x")
    commit("other.py", "feat(area): T0010 another task")
    commit("original.py", subject)
    commit("extra.py", "fix(area): T001 partial follow-up")
    redispatch_head = sh("git rev-parse HEAD")
    with pytest.raises(ReviewPackageError, match="empty"):
        write_review_package(tmp_path, "x", redispatch_head, "HEAD")

    (cmd,) = re.findall(r"`(git log --reverse [^`]+)`", _flat(SKILL))
    first = sh(cmd.replace("<TID>", "T001")).splitlines()[0]
    path, _ = write_review_package(tmp_path, "x", f"{first}^", "HEAD")
    package = path.read_text(encoding="utf-8")
    assert "+content of original.py" in package and "+content of extra.py" in package
    assert "old.py" not in package and "other.py" not in package


def test_branch_review_resolves_level_to_a_model() -> None:
    body = _rcr()
    assert (
        "Every `Level` resolves through `skills/implement/references/model-tiers.md` "
        "(read it unless already read in this session); Claude Code: pass that model as "
        "`model` of `Agent`."
    ) in body
    assert "If the wave re-review is APPROVED, follow the whole APPROVED path." in body
    tiers = _flat(TIERS)
    assert "Revisão da branch e re-revisão da onda (`code-reviewer`): `intermediário`." in tiers


def test_conditional_tier_read_is_declared_in_path_and_changelog() -> None:
    comment = " ".join(
        line.lstrip("# ")
        for line in (REPO / "docs/pipeline-path.yaml").read_text(encoding="utf-8").splitlines()
        if line.startswith("#")
    )
    assert (
        "requesting-code-review re-reads model-tiers.md only when run in a fresh session" in comment
    )
    assert "re-read by the branch review only in a fresh session, not counted there" in " ".join(
        _unreleased().split()
    )


# --- T026: fewer turns (ADR-7) ---
def test_implementer_prompts_carry_base_and_commit_message() -> None:
    for prompt in (_dispatch_blocks()[0], _task_context_prompt()):
        lines = prompt.splitlines()
        assert any(ln.startswith("Base: <hash") for ln in lines)
        assert any(ln.startswith("Commit: <") for ln in lines)


def test_implementer_adds_no_trailer_the_project_does_not_ask_for() -> None:
    assert "no trailer (`Co-Authored-By`) unless the project's rules ask for it" in _flat(AGENT)


def test_implementer_closes_in_one_command_and_returns_the_package_path() -> None:
    body = _flat(AGENT)
    close = body[body.index("in ONE command") :]
    order = [
        close.index("commit"),
        close.index("report"),
        close.index("aiadev review-package --feature <slug> <Base> HEAD"),
    ]
    assert order == sorted(order)
    assert "at most 30 lines" in body
    assert "never pick another" in body
    assert "package path" in body[body.index("at most 15 lines") :]


def test_orchestrator_checks_only_the_package_prefix_then_dispatches() -> None:
    body = _flat(SKILL)
    assert "starts with `review-<Base7>..`" in body
    assert "no command in between" in body
    assert "Missing or another name: build it" in body
    assert "empty range is refused" in body


def test_reviewer_reads_in_one_parallel_call_and_checks_the_commits() -> None:
    assert "in one parallel call" in " ".join(_reviewer_prompt().split())
    agent = _flat(REVIEWER)
    assert "in one parallel call" in agent
    assert "a commit in the package that is not of the task is a finding" in agent


def test_close_logs_flips_and_prints_the_next_base_in_one_command() -> None:
    line = next(ln for ln in _skill_text().splitlines() if "aiadev tasks done <TID>" in ln)
    assert (
        line.index(">> specs/<slug>/.review-log.jsonl")
        < line.index("&& aiadev tasks done")
        < line.index("&& git rev-parse HEAD")
    )
    batch = _flat(BATCHING)
    assert "in ONE command" in batch[batch.index("## Close") :]


def test_model_tiers_is_read_once_per_session() -> None:
    assert TIERS.read_text(encoding="utf-8").startswith("# Model tiers (read once per session)")
    assert "read once per session" in _flat(SKILL)
    for path in (SKILL, TIERS, ROOT / "CHANGELOG.md"):
        assert "read at every dispatch" not in _flat(path)


def test_fix_rounds_and_wave_pass_base_and_reuse_the_returned_package() -> None:
    loop = _fix_loop()
    assert "`Base` = HEAD before the round" in loop
    assert "package path it returns" in loop
    assert "`Base` = HEAD before the wave" in _rcr()
    assert "ONE package for the whole batch" in _flat(BATCHING)


def test_gate_log_is_a_plain_append_to_the_feature_log() -> None:
    gate = _gate()
    assert "Append one JSON line to this feature's `specs/<branch>/.review-log.jsonl`" in gate
    assert "regardless of verdict" in gate
    assert "append_review_entry" not in gate


def test_reviewer_prompt_forbids_pasted_diff_and_test_output() -> None:
    assert "paths only (no diff or test output)" in _reviewer_prompt()


def test_budget_reasons_match_the_current_tier_rules() -> None:
    text = (ROOT / "docs" / "instruction-budget.json").read_text(encoding="utf-8")
    assert "lido em todo despacho" not in text and "every dispatch" not in text
    assert "0040 T026" in text


# --- T026 round 1: no unreviewed commit, one log line per answer ---
def _section(path: pathlib.Path, start: str, end: str) -> str:
    text = path.read_text(encoding="utf-8")
    at = text.index(start)
    return " ".join(text[at : text.index(end, at + len(start))].split())


def test_reviewer_compares_head_with_the_package_in_both_modes() -> None:
    prompt = " ".join(_reviewer_prompt().split())
    assert "Read them and run `git rev-parse HEAD` in one parallel call" in prompt
    assert "With a package, `HEAD` other than `<head7>` is a finding" in prompt
    agent = _flat(REVIEWER)
    assert (
        "Per task and re-review: run `git rev-parse HEAD` in that same call; when there "
        "is a package, `HEAD` other than its `<head7>` is a finding."
    ) in agent


def test_orchestrator_checks_head7_against_the_reply_in_task_fix_round_and_wave() -> None:
    step6 = _section(SKILL, "6. **Prose tier", "7. **Close")
    assert "starts with `review-<Base7>..` and its `<head7>` is the last commit hash of the reply" in step6
    rounds = _section(FIX_LOOP, "## Rounds", "## Rejection")
    assert "its `<head7>` is the last commit hash of the reply" in rounds
    assert "A `HEAD` finding" in rounds and "counts as a round" in rounds
    wave = _section(RCR, "### CHANGES_REQUESTED", "### Escalate")
    assert "`Base` and `<head7>` checked as in `implement`" in wave


def test_each_answer_is_logged_once() -> None:
    log = _section(GATE, "2. **Log.**", "3. **Non-trivial")
    assert "right after each answer (chained to the next command, if any)" in log
    assert "only the `APPROVED` that closes a task waits for step 7 of `implement`" in log
    step7 = _section(SKILL, "7. **Close", "8. Not green")
    assert "log entry of the closing `APPROVED` (the gate logs other answers)" in step7
    assert "retry without the `echo`" in step7
    close = _section(BATCHING, "## Close", "- Fix rounds follow")
    assert "ONE entry per answer" in close
    assert "retry without the log entry" in close
    assert "right after the answer" in _section(BATCHING, "- `faltando` (or", "## Close")


def test_prose_tier_appends_the_lint_result_and_logs_no_review() -> None:
    step6 = _section(SKILL, "6. **Prose tier", "Otherwise, after `DONE`")
    assert "append the result to the `--commit` text of step 7 (without the `echo`)" in step6


def test_commit_message_is_defined_for_batch_fix_round_and_wave() -> None:
    dispatch = _section(BATCHING, "## Dispatch", "## Review")
    assert "one `Commit:` line per task" in dispatch
    rounds = _section(FIX_LOOP, "## Rounds", "## Rejection")
    assert "`Commit` = the task id (batch: ids joined by `+`) + a short description of the fix" in rounds
    wave = _section(RCR, "### CHANGES_REQUESTED", "### Escalate")
    assert "`Commit` = `fix: <slug> branch review`" in wave


def test_first_base_is_read_in_step_0_after_artifact_fixes() -> None:
    step0 = _section(SKILL, "0. **First call**", "1. **Read the row**")
    assert step0.index("Block: fix in the artifacts") < step0.index("With artifact fixes committed, run")
    assert step0.endswith("prints the first `Base`. Re-read it if you commit between tasks.")


# --- T026: rules that could be deleted with no test failing ---
def test_close_never_skips_hooks() -> None:
    assert "Never `--no-verify`." in _section(SKILL, "7. **Close", "8. Not green")


def test_gate_runs_after_each_reviewer_answer() -> None:
    gate = _section(SKILL, "## Reviewer re-dispatch gate", "If the loop itself fails")
    assert "After each reviewer answer, run the gate in" in gate


def test_batch_close_command_starts_with_the_log_entry() -> None:
    close = _section(BATCHING, "## Close", "- Fix rounds follow")
    assert "in ONE command, as in step 7 of `SKILL.md`: the log entry, then `aiadev tasks done" in close


def test_fix_round_without_a_commit_sends_findings_and_report_only() -> None:
    rounds = _section(FIX_LOOP, "## Rounds", "## Rejection")
    assert "No fix commit: send only the findings and the report." in rounds


def test_late_rounds_keep_the_base_and_commit_rules() -> None:
    late = _section(FIX_LOOP, "- Rounds 4-5:", "- After round 5")
    assert "with the same `Base` and `Commit` rules" in late


def test_foreign_commit_goes_to_the_user() -> None:
    rounds = _section(FIX_LOOP, "## Rounds", "## Rejection")
    assert "A commit that is not of the task: ask the user." in rounds


def test_reviewer_lists_three_verifications_or_does_not_approve() -> None:
    rule = _section(REVIEWER, "## Output rule for APPROVED", "## What NOT to Do")
    assert "listing **at least 3** verifications you actually performed" in rule
    assert "If you cannot list 3, re-read, or report `CHANGES_REQUESTED`" in rule


def test_implementer_reports_a_refused_empty_range() -> None:
    assert "Empty range refused: say so." in _flat(AGENT)
