"""Spec 0041: text the skills must carry for the adopted behaviours."""

from __future__ import annotations

import importlib.util
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GATE = ROOT / "skills/requesting-code-review/references/review-gate.md"
PATH_TOTAL_LIMIT_0041 = 12957  # 12657 + 300 (spec 0041, cl-3)
GATE_TOKEN_LIMIT = 521  # ADR-11: the gate does not grow


def _gate() -> str:
    return re.sub(r"\s+", " ", GATE.read_text(encoding="utf-8"))


def test_gate_logs_through_the_cli() -> None:
    gate = _gate()
    assert "aiadev review log --feature <slug> --task <TID|branch-review> --verdict" in gate
    assert "--why-block" in gate
    assert "append_review_entry" not in gate


def test_gate_names_both_verdicts_and_maps_issues_found() -> None:
    gate = _gate()
    assert "--verdict APPROVED|CHANGES_REQUESTED" in gate
    assert re.search(r"`ISSUES_FOUND`[^.]*logged as `CHANGES_REQUESTED`", gate)


def test_gate_applies_finding_flags_to_any_log_call() -> None:
    assert re.search(r"[Oo]n any `review log` call[^.]*--defer", _gate())


def test_gate_notes_the_warning_on_the_same_log_call() -> None:
    assert re.search(r"that verdict's step 2 call[^.]*--note", _gate())


def test_gate_defers_unfixed_findings_and_marks_fixed_ones() -> None:
    gate = _gate()
    assert re.search(r'non-blocking finding left unfixed[^.]*--defer "file:line — text"', gate)
    assert re.search(r"fixed later[^.]*--fixed F001[^.]*approved", gate)
    assert re.search(r"[Nn]ever defer security findings", gate)


def test_gate_logs_document_reviews_with_an_explicit_reviewer() -> None:
    assert re.search(r"--task doc-review --reviewer <name>", _gate())


def test_gate_records_the_exhausted_budget_warning_with_note() -> None:
    assert re.search(r'--note "WARNING: reviewer exhausted re-dispatch budget', _gate())


def test_gate_stays_within_its_token_limit() -> None:
    assert math.ceil(len(GATE.read_text(encoding="utf-8")) / 4) <= GATE_TOKEN_LIMIT


def test_pipeline_path_stays_within_the_0041_limit() -> None:
    spec = importlib.util.spec_from_file_location("instruction_budget", ROOT / "scripts" / "instruction_budget.py")
    budget = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(budget)
    entries = json.loads((ROOT / "docs" / "instruction-budget.json").read_text(encoding="utf-8"))["entries"]
    assert budget.measure_all()["path:total"] <= PATH_TOTAL_LIMIT_0041
    assert entries["path:total"]["teto"] <= PATH_TOTAL_LIMIT_0041


IMPLEMENT = ROOT / "skills/implement/SKILL.md"


def _implement() -> str:
    return re.sub(r"\s+", " ", IMPLEMENT.read_text(encoding="utf-8"))


def _step(start: str, end: str) -> str:
    text = _implement()
    return text[text.index(start) : text.index(end)]


def test_implement_checks_scope_after_done_and_before_the_reviewer() -> None:
    step = _step(" 6. ", " 7. ")
    command = "aiadev tasks check <TID> --feature <slug> FILES..."
    assert re.search(r"After `DONE` or `DONE_WITH_CONCERNS`", step)
    assert step.index(command) < step.index("dispatch the single reviewer")
    assert re.search(r"same FILES (?:as|that) `tasks done`", step)
    assert re.search(r"dispatch implementer → `tasks check` → single reviewer → `aiadev tasks done`", _implement())


def test_implement_checks_scope_before_closing_a_prose_task() -> None:
    assert re.search(r"Prose tier: no reviewer[^|]*?check[^.]*before `tasks done`", _step(" 6. ", " 7. "))


def test_implement_acts_on_each_scope_check_exit_code() -> None:
    step = _step(" 6. ", " 7. ")
    assert re.search(r"[Ee]xit 3: declare the `Depends on` line it prints and rerun; no review or close before exit 0", step)
    assert re.search(r"[Ee]xit 1: fix the input and rerun", step)
    assert re.search(r"[Rr]erun[^.]*fix changes FILES", step)


def test_implement_sends_scope_warnings_to_the_reviewer() -> None:
    assert re.search(r"[Ee]xit 0 warnings go in the reviewer prompt", _step(" 6. ", " 7. "))
    prompt = _step("## Reviewer prompt", "## Reviewer re-dispatch gate")
    assert re.search(r"Inputs, embedded[^.]*scope warnings", prompt)


def test_implement_requires_ready_inputs_beyond_the_preflight() -> None:
    section = _step("## When to use", "## The loop")
    assert re.search(r"Needs a clean `spec\.md`, a ticked Constitution Check and a ready task", section)
    assert re.search(r"else, or if pre-flight fails \([^)]*\), invoke the upstream skill", section)
    assert "unless `AIADEV_PREFLIGHT=warn`" in section


# Story 4: contesting a finding with evidence.
CONTESTED_REF = "skills/requesting-code-review/references/contested-findings.md"
CONTESTED_LINE = "`CONTESTED — <finding> — <file:line or command output>`"
REVIEWING = ROOT / "skills/requesting-code-review/SKILL.md"


def _flat(path: Path) -> str:
    return re.sub(r"\s+", " ", path.read_text(encoding="utf-8"))


def _contested() -> str:
    return _flat(ROOT / CONTESTED_REF)


def test_story4_s1_implementer_marks_a_wrong_finding_and_fixes_the_others() -> None:
    agent = _flat(ROOT / "agents/implementer.md")
    assert f"Finding verified wrong? Fix the others; answer {CONTESTED_LINE}." in agent
    ref = _contested()
    assert CONTESTED_LINE in ref
    assert re.search(r"verified as wrong[^.]*fixes the other findings", ref)
    assert "The four statuses do not change" in ref


def test_story4_s2_contest_without_evidence_is_an_open_finding() -> None:
    assert re.search(r"without evidence is an open finding: fix it", _contested())


def test_story4_s3_reviewer_gets_the_contest_and_withdraws_or_keeps() -> None:
    ref = _contested()
    assert re.search(
        r"With evidence, run the normal re-review \(usual reviewer prompt, current diff and test output, "
        r"other fixes included\) and add the finding and the contest to the prompt",
        ref,
    )
    assert re.search(r"usual first line, `APPROVED` or `CHANGES_REQUESTED`, and adds `withdraw` or `keep`[^.]*, and why", ref)


def test_story4_s4_kept_is_fixed_and_only_reviewer_or_person_closes() -> None:
    ref = _contested()
    assert re.search(r"Kept: the implementer fixes it", ref)
    assert re.search(r"same finding again with new evidence[^.]*both positions to the person", ref)
    assert re.search(r"orchestrator never drops a finding by itself", ref)
    assert re.search(r"closes only with the reviewer's `APPROVED` or the person's decision", ref)
    assert re.search(r"person overrules the reviewer, the task closes on that decision", ref)
    assert re.search(r"never write an `APPROVED` the reviewer did not give", ref)
    assert re.search(
        r"next reviewer prompt, state the person's decision, and pass no `--withdrawn` or `--kept` for that finding",
        ref,
    )


def test_story4_s5_contest_counts_toward_the_five_iterations() -> None:
    assert re.search(r"contest iteration counts toward the 5 fix → re-review iterations", _contested())


def test_story4_s6_outcome_is_recorded_without_a_log_line_for_the_person() -> None:
    ref = _contested()
    assert re.search(r'same `aiadev review log` call[^.]*`--withdrawn "file:line — text"` or `--kept', ref)
    assert "`aiadev review mark <ID> --feature <slug> --as withdrawn|kept`" in ref
    assert re.search(r"`review log` prints the id", ref)
    assert re.search(r"no name", ref)
    assert re.search(r"review log gets no line that is not a reviewer's answer", ref)


def test_story4_s7_branch_review_follows_the_same_rules() -> None:
    ref = _contested()
    assert re.search(r"Branch review: the same rules, with the loop limit of `requesting-code-review`", ref)
    assert re.search(
        r"person decides against a kept finding[^.]*`\.aiadev/review\.yaml`[^.]*`status: approved`"
        r"[^.]*`reason` saying it was the person's decision and on which finding",
        ref,
    )
    assert re.search(r"PR body repeats it", ref)
    assert re.search(r"re-review includes the contested file even if it did not change", ref)
    skill = _flat(REVIEWING)
    assert "# for changes_requested or a person's decision" in skill
    assert "required only when status: changes_requested" not in skill


def test_story4_s8_no_contest_adds_no_text_call_or_dispatch() -> None:
    for path in (IMPLEMENT, REVIEWING):
        text = _flat(path)
        assert text.count("CONTESTED — ") == 0 and text.count("`CONTESTED`") == 1
        assert text.count("contested-findings.md") == 1
    assert f"On a `CONTESTED` line, follow `{CONTESTED_REF}`." in _flat(IMPLEMENT)
    assert "To contest a finding (`CONTESTED` line), follow `references/contested-findings.md`." in _flat(REVIEWING)
    assert "contested" not in (ROOT / "docs/pipeline-path.yaml").read_text(encoding="utf-8")


def test_contested_reference_says_the_line_is_part_of_the_identity() -> None:
    text = _flat(ROOT / CONTESTED_REF)
    assert "Reuse the same file, line and text if the finding comes back, even if the code moved." in text
    assert "(for the same file, line and text, the CLI refuses it)" in text


# Story 1 (closing) and Story 4: finishing commits the records and fills the PR body.
FINISHING = ROOT / "skills/finishing-a-branch/SKILL.md"
RECORDS_COMMIT = (
    "`git add 'specs/<feature>/.review-*.jsonl' && "
    "git commit -m 'chore: review records' -- 'specs/<feature>/.review-*.jsonl'`"
)


def _finishing() -> str:
    return _flat(FINISHING)


def test_finishing_commits_the_records_before_rebase_and_push() -> None:
    text = _finishing()
    assert f"Review records changed? {RECORDS_COMMIT}" in text
    assert text.index(RECORDS_COMMIT) < text.index("git rebase origin/main") < text.index("git push origin <branch-name>")


def test_finishing_marks_discards_only_on_the_persons_word_before_the_commit() -> None:
    text = _finishing()
    rule = (
        "First, only on the person's word, discard: "
        "`aiadev review mark <ID> --feature <slug> --as discarded`."
    )
    assert rule in text
    assert text.index(rule) < text.index("git rebase origin/main")


def test_finishing_reruns_the_preflight_after_marks_change() -> None:
    assert "Marks changed after preflight? Rerun it." in _finishing()


def test_finishing_pr_body_carries_what_the_preflight_printed() -> None:
    assert re.search(
        r"PR body adds only what preflight printed: open findings \(`file:line — text`\), "
        r"discarded count, person's decisions;[^.]*\.[^.]*\. No empty section\.",
        _finishing(),
    )


def test_finishing_pr_body_repeats_the_reason_of_an_approval() -> None:
    assert "plus `review.yaml`'s `reason` with `approved`." in _finishing()


def test_finishing_accepts_a_recorded_person_decision_on_changes_requested() -> None:
    assert f"No outstanding CHANGES_REQUESTED (or the person decided: `{CONTESTED_REF}`)" in _finishing()


# Story 1 (cleanup): nothing never committed is removed without an answer (ADR-7).
STATUS_COMMAND = "`git status --short --ignored=matching -uall`"


PENDING = ROOT / "skills/finishing-a-branch/references/pending-files.md"


def _cleanup() -> str:
    text = _finishing()
    return text[text.index("## Clean up") :]


def _pending() -> str:
    return _flat(PENDING)


def test_cleanup_lists_the_worktree_before_removing_anything() -> None:
    text = _cleanup()
    rule = f"Own worktree: first run in it {STATUS_COMMAND}."
    assert rule in text
    assert text.index(rule) < text.index("`git worktree remove`")
    assert text.index(rule) < text.index("git push origin --delete <branch>")
    assert "git branch -d " not in text


def test_cleanup_exceptions_cover_only_untracked_and_ignored_entries() -> None:
    assert (
        "Of `??`/`!!` entries only, drop `.aiadev/` and directories named exactly `__pycache__`, "
        "`.pytest_cache`, `.mypy_cache`, `.ruff_cache`, `node_modules`; tracked changes "
        "always count."
    ) in _cleanup()


def test_cleanup_removes_the_worktree_without_force_and_without_asking() -> None:
    assert "Nothing left: no question; delete the dropped `??` entries, then `git worktree remove`, never `--force`." in _cleanup()


def test_cleanup_removes_nothing_by_default_and_points_to_the_reference() -> None:
    assert "Anything left or any failure: remove nothing, follow `references/pending-files.md`." in _cleanup()


def test_cleanup_in_the_main_checkout_removes_no_checkout_and_touches_no_file() -> None:
    text = _cleanup()
    assert (
        "Main checkout: remove only the branch, no files; run `git switch --no-overwrite-ignore main` "
        "(fails: stop, ask, never force)."
    ) in text
    assert "git switch main" not in text
    assert text.index("git switch --no-overwrite-ignore main") < text.index("git branch -D <branch>")


def test_cleanup_gates_both_branch_deletions_on_the_merged_tip() -> None:
    text = _cleanup()
    gate = (
        "Delete branches only if one `gh pr view <PR> --json state,headRefOid` shows `MERGED` and `headRefOid` "
        "equals both `git rev-parse <branch>` and `git ls-remote origin <branch>`"
    )
    assert gate in text
    for command in ("git push origin --delete <branch>", "git branch -D <branch>"):
        assert text.count(command) == 1
        assert text.index(gate) < text.index(command)
    assert "Else, or without `gh`, ask." in text


def test_cleanup_accepts_a_remote_the_merge_already_deleted() -> None:
    assert "`git ls-remote origin <branch>` (empty, exit 0: already gone, skip the push):" in _cleanup()


def test_pending_asks_one_question_with_the_four_options() -> None:
    assert "Ask ONE single question listing the files: commit, move, delete or keep." in _pending()


def test_pending_groups_ignored_files_and_never_offers_to_commit_them() -> None:
    assert "Group ignored files by directory; never offer them for commit." in _pending()


def test_pending_deletes_the_untracked_exceptions_before_removing_the_worktree() -> None:
    assert (
        "run the status command again. Only when nothing is left after the exceptions, delete the "
        "exception entries it lists as `??` and remove the worktree."
    ) in _pending()


def test_pending_keep_means_the_worktree_stays() -> None:
    assert "**keep**: the worktree and the local and remote branches stay." in _pending()


def test_pending_keeps_everything_on_failure_or_no_answer() -> None:
    assert (
        "Command fails or no answer: worktree, files and branch stay as they are, "
        "and the final message lists them."
    ) in _pending()


def test_pending_warns_about_ignored_files_and_forbids_force() -> None:
    assert "`git worktree remove` silently deletes ignored files such as `.env`; never `--force`." in _pending()


def test_pending_says_what_to_do_after_each_answer() -> None:
    text = _pending()
    assert re.search(r"\*\*commit\*\*: commit only modified and untracked files, then push", text)
    assert re.search(r"merge does not include that commit[^.]*keep the local and remote branch unless they say otherwise", text)
    assert re.search(r"\*\*move\*\*: move them outside the worktree", text)
    assert re.search(r"\*\*delete\*\*: delete only the files listed in the question", text)
    assert "For a tracked change, discard only that change." in text
    assert re.search(r"After commit, move or delete, run the status command again", text)


def test_pending_detail_stays_out_of_the_main_text_and_the_pipeline_path() -> None:
    main = _finishing()
    for detail in ("ONE single question", "grouped by directory", "no answer"):
        assert detail not in main
    assert "pending-files" not in (ROOT / "docs/pipeline-path.yaml").read_text(encoding="utf-8")


def test_pending_covers_a_failed_worktree_removal() -> None:
    assert "or `git worktree remove` fails." in _pending()


GRAPH = ROOT / "skills/requesting-code-review/references/graph-provider.md"


def test_graph_provider_rules_live_in_the_conditional_reference() -> None:
    skill = _flat(REVIEWING)
    assert (
        "With a knowledge-graph provider configured, follow `references/graph-provider.md` before dispatching."
    ) in skill
    assert "[Impacted subsystems section, when a provider is configured]" in skill
    assert "Graceful degradation" not in skill
    assert "Graceful degradation" in _flat(GRAPH)
    assert "graph-provider" not in (ROOT / "docs/pipeline-path.yaml").read_text(encoding="utf-8")


# Story 3: silent failures and tests that cannot fail (ADR-9).
CODE_REVIEWER = ROOT / "agents/code-reviewer.md"
DEFECTS_REF = ROOT / "skills/requesting-code-review/references/silent-failures-and-tests.md"


def _reviewer_line(start: str) -> str:
    lines = CODE_REVIEWER.read_text(encoding="utf-8").splitlines()
    return next((line for line in lines if line.startswith(start)), "")


def _section(path: Path, heading: str) -> str:
    text = path.read_text(encoding="utf-8")
    assert heading in text, f"{path.name} lacks {heading!r}"
    return re.sub(r"\s+", " ", text.split(heading, 1)[1].split("\n## ", 1)[0])


def test_story3_s1_dropped_error_is_blocking_and_cites_the_effect() -> None:
    assert _reviewer_line("- Blocking: error") == (
        "- Blocking: error dropped or turned into an empty/default value, "
        "unlogged and unpropagated (unless the spec asks for that default)"
    )
    ref = _section(DEFECTS_REF, "## Silent failure")
    assert re.search(r"blocking finding cites the file, the line and the effect for the caller", ref)
    assert re.search(r"caught and dropped", ref)
    assert re.search(r"empty or default value", ref)


def test_story3_s2_self_computed_expected_value_is_blocking() -> None:
    assert _reviewer_line("- Blocking: a test") == (
        "- Blocking: a test whose expected value is computed by the code under test"
    )
    ref = _section(DEFECTS_REF, "## Test that cannot fail")
    assert re.search(r"Ask for a value derived independently", ref)
    for source in ("literal taken from the spec", "hand calculation", "second method"):
        assert source in ref


def test_story3_s3_approval_names_a_breaking_change_per_test_file() -> None:
    assert (
        "On `APPROVED`, name per new or changed test file one production change that fails it, "
        "in `### Why no issues` (trivial change: after the verdict)."
    ) in _flat(CODE_REVIEWER)
    ref = _section(DEFECTS_REF, "## Naming the mutation")
    assert re.search(r"concrete production change -> the test that fails", ref)


def test_story3_s4_default_asked_by_the_spec_is_not_a_silent_failure() -> None:
    ref = _section(DEFECTS_REF, "## Not a silent failure")
    assert re.search(r"default the spec asks for", ref)
    assert re.search(r"expected error that is handled and reported", ref)
    assert re.search(r"fallback that logs", ref)


def test_story3_s5_detail_is_conditional_and_off_the_pipeline_path() -> None:
    # Claude Code replaces ${CLAUDE_PLUGIN_ROOT} in a plugin agent's body. Without
    # the path the agent searched the project and never found the file (T031).
    folder = "skills/requesting-code-review"
    assert (
        "In the `requesting-code-review` skill (plugin: "
        f"`${{CLAUDE_PLUGIN_ROOT}}/{folder}`), read `references/stack.md` if it exists; "
        "error handling or tests in the diff: also `references/silent-failures-and-tests.md`."
    ) in _flat(CODE_REVIEWER)
    assert DEFECTS_REF == ROOT / folder / "references/silent-failures-and-tests.md"
    assert _flat(CODE_REVIEWER).count("silent-failures-and-tests") == 1
    assert "For the orchestrator, not you: `references/review-gate.md`" in _flat(CODE_REVIEWER)
    assert DEFECTS_REF.is_file()
    assert "silent-failures" not in (ROOT / "docs/pipeline-path.yaml").read_text(encoding="utf-8")
    assert math.ceil(len(CODE_REVIEWER.read_text(encoding="utf-8")) / 4) <= 802


def test_story3_s2_property_tests_are_not_this_defect() -> None:
    ref = _section(DEFECTS_REF, "## Test that cannot fail")
    assert re.search(r"Not this defect: a property test that a production change can still break", ref)
    for prop in ("round trip (`decode(encode(x)) == x`)", "idempotence", "order invariance", "determinism"):
        assert prop in ref


def test_story3_s2_only_values_built_from_production_are_blocking() -> None:
    ref = _section(DEFECTS_REF, "## Test that cannot fail")
    assert re.search(
        r"Blocking: the test calls the production code, helper or constant to build the expected value, "
        r"or asserts what its own mock of the unit under test returns",
        ref,
    )
    assert re.search(r"copied production formula is weak because it copies the bug: non-blocking", ref)
    assert re.search(r"Hand arithmetic over literals is fine", ref)
    assert re.search(r"enum member or an exported error code used as the expected outcome is also fine", ref)


# Story 5: the task says what it consumes and what it produces.
TASKS_TEMPLATE = ROOT / "templates/tasks-template.md"
TASKS_SKILL = ROOT / "skills/tasks/SKILL.md"


def test_story5_s1_template_has_the_interfaces_field_between_files_and_scenarios() -> None:
    block = _section(TASKS_TEMPLATE, "### T001")
    assert re.search(
        r"- test: `path/to/test\.ext` - \*\*Interfaces:\*\* — "
        r"<!-- consumes/produces: exact names, signatures; dash if none --> - \*\*Spec scenarios:\*\*",
        block,
    )


def test_story5_s2_skill_checks_each_consumed_item_while_filling_the_block() -> None:
    text = _flat(TASKS_SKILL)
    step = text[text.index("3. **For every task") : text.index("4. **Size rule.**")]
    assert (
        "`Interfaces:` each consumed item is in the repo or an earlier task produces it; "
        "else fix or flag before hand-off."
    ) in step


def test_story5_s1_implementer_prompt_copies_the_interfaces_line() -> None:
    prompt = _step("## Implementer prompt", "## Status handling")
    block = prompt[prompt.index("```markdown") : prompt.rindex("```")]
    assert "Interfaces: <task's `Interfaces` line, verbatim, or —>" in block


PLAN_SKILL = ROOT / "skills/plan/SKILL.md"


def test_story5_s4_plan_lists_up_to_five_uncovered_inputs() -> None:
    rules = _section(PLAN_SKILL, "## Rules")
    assert (
        "- `Uncovered inputs` section: up to five likely inputs no scenario covers, "
        "with expected behaviour; none, no section."
    ) in rules


def test_story5_s4_each_uncovered_input_is_tested_or_clarified() -> None:
    rules = _section(TASKS_SKILL, "## Rules")
    assert (
        "- Each `Uncovered inputs` entry becomes a test in a task, "
        "or goes back to `clarify` if it needs a scope decision."
    ) in rules


# Story 6: hard debugging cases, read only when one of them applies.
DEBUGGING = ROOT / "skills/systematic-debugging/SKILL.md"
HARD_CASES = ROOT / "skills/systematic-debugging/references/hard-cases.md"


def _hard_case_line() -> str:
    lines = DEBUGGING.read_text(encoding="utf-8").splitlines()
    return next((line for line in lines if "references/hard-cases.md" in line), "")


def test_story6_s1_invalid_value_is_traced_back_and_fixed_at_the_origin() -> None:
    assert "invalid value far from its origin" in _hard_case_line()
    ref = _section(HARD_CASES, "## Invalid value far from its origin")
    assert re.search(r"Walk the call chain back[^.]*to whoever produced it", ref)
    assert re.search(r"log the value and the caller at each boundary", ref)
    assert re.search(r"Keep walking back while the value is still wrong", ref)
    assert re.search(
        r"while an input of step is already wrong: step = whoever produced that input origin = step ```", ref
    )
    assert re.search(r"origin is the step whose inputs are correct and whose output is wrong", ref)
    assert re.search(r"farthest wrong one from the failure", ref)
    assert "first boundary where the value is already wrong" not in ref
    assert re.search(r"Redact secrets and personal data", ref)
    assert re.search(r"remove the instrumentation before committing", ref)
    assert re.search(r"Fix at the origin", ref)
    assert re.search(r"check at the boundary only as an extra", ref)


def test_story6_s2_fixed_wait_becomes_a_condition_wait_with_limit_and_message() -> None:
    assert "flaky test with a fixed wait" in _hard_case_line()
    ref = _section(HARD_CASES, "## Flaky test with a fixed wait")
    assert re.search(r"poll the condition with a time limit", ref)
    assert re.search(r"After the fix, run the same loop again", ref)
    assert re.search(r"run the test in a loop until it fails", ref)
    assert re.search(r"cap it by number of runs or time", ref)
    assert re.search(r"[Nn]ot reproduced within the cap: say so and don't claim a fix", ref)
    assert re.search(r"error says what was awaited and the last state seen", ref)
    assert re.search(r"fixed wait is legitimate[^.]*testing time itself[^.]*comment", ref)


def test_story6_s3_leftover_state_is_isolated_by_halving_in_any_runner() -> None:
    assert "test leaving files or state behind" in _hard_case_line()
    ref = _section(HARD_CASES, "## Test that leaves files or state behind")
    assert re.search(r"any runner that accepts a list of tests", ref)
    assert re.search(r"name the specific leftover \(file, record, setting\)", ref)
    assert re.search(r"confirm the full run reproduces it", ref)
    assert re.search(r"check each half for that item only", ref)
    assert "state changed" not in ref
    assert re.search(r"while suspects has more than one test", ref)
    assert re.search(r"neither half reproduces it[^.]*combination[^.]*keep the order[^.]*ends", ref)
    assert re.search(r"Fix by cleaning up in that test", ref)
    assert re.search(r"a new one for each run", ref)
    assert re.search(r"removing each remaining test, one at a time", ref)


def test_story6_s3_every_run_starts_with_the_leftover_absent() -> None:
    ref = _section(HARD_CASES, "## Test that leaves files or state behind")
    check = r"confirm the leftover is absent, else stop "
    assert re.search(
        check + r"run the first half in a fresh copy leftover there: suspects = first half; continue "
        + check + r"run the second half in a fresh copy leftover there: suspects = second half; continue "
        r"stop: combination",
        ref,
    )
    assert re.search(r"outside the copy[^.]*disposable database or config[^.]*never the person's real one", ref)


def test_story6_s3_reset_never_touches_the_working_tree() -> None:
    ref = _section(HARD_CASES, "## Test that leaves files or state behind")
    assert re.search(r"Work in a copy and reset by making a fresh one", ref)
    assert re.search(r"[Nn]ever `git checkout`, `git clean` or `git restore` on the user's working tree", ref)
    assert re.search(r"[Nn]ever delete files you don't recognise", ref)


def test_story6_s4_other_bugs_do_not_load_the_reference() -> None:
    assert _hard_case_line().startswith("Only for ")
    assert DEBUGGING.read_text(encoding="utf-8").count("hard-cases.md") == 1
    assert math.ceil(len(DEBUGGING.read_text(encoding="utf-8")) / 4) <= 602
    assert "hard-cases" not in (ROOT / "docs/pipeline-path.yaml").read_text(encoding="utf-8")


# T027: changelog, credits and metrics doc.


def _flat(path: str) -> str:
    return re.sub(r"\s+", " ", (ROOT / path).read_text(encoding="utf-8"))


def _unreleased_shipped() -> str:
    body = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    body = body[body.index("## [Unreleased]") : body.index("\n## [0.31.0]")]
    assert body.count("### Not shipped") == 1
    return re.sub(r"\s+", " ", body.split("### Not shipped")[0])


def test_changelog_lists_what_0041_adds() -> None:
    added = _unreleased_shipped().split("### Changed")[0]
    for needle in (
        "`aiadev review log`",
        "`aiadev review mark`",
        "`aiadev tasks check`",
        ".review-findings.jsonl`",
        "`Uncovered inputs`",
        "`Interfaces`",
        "hard-cases.md",
        "`defect-swallowed-error`",
        "`defect-tautological-test`",
        "`finishing-keeps-uncommitted`",
        "2.1.299",
        "Upgrade the `aiadev` CLI together with",
    ):
        assert needle in added, needle
    assert re.search(r"exits? 0[^.]*\b1\b[^.]*\b3\b", added)
    assert re.search(r"committed[^.]*public repository[^.]*public", added)
    assert re.search(r"recorded at 5, 4 and 5 of 5", added)
    assert re.search(r"do not show that the text improves a review", added)


def test_changelog_states_what_0041_changes() -> None:
    changed = _unreleased_shipped().split("### Changed")[1]
    assert "`append_review_entry`" in changed
    assert "`.aiadev/review.yaml`" in changed
    assert "165" in changed and "18" in changed
    assert re.search(r"after a note[^.]*ignored without a warning", changed)
    assert re.search(r"grows from 12657 to 12957 tokens, the limit", changed)
    assert "scripts/instruction_budget.py" in changed
    assert "benefits were not measured" in changed


def test_changelog_corrects_the_blocked_spec_count() -> None:
    shipped = _unreleased_shipped()
    assert "12 of the existing specs" in shipped and "0016" in shipped
    assert "11 of the existing specs" not in shipped


def test_credits_name_ecc_and_what_0041_adapted() -> None:
    credits = _flat("CREDITS.md")
    ecc = credits[credits.index("### [affaan-m/ECC]") :].split(" ### ")[0]
    for needle in ("`88e768f`", "MIT", "0041", "change-impact", "silent-failure-hunter"):
        assert needle in ecc, needle
    assert "no upstream script or text was copied" in ecc
    sp = credits[credits.index("### [obra/superpowers]") :].split(" ### ")[0]
    adapted = sp[sp.index("`0041-upstream-adoptions` adapts") :]
    assert "`522986d`" in adapted
    assert "no upstream script or text was copied" in adapted


def test_metrics_doc_says_findings_are_not_review_rounds() -> None:
    doc = _flat("docs/metrics.md")
    assert re.search(r"`\.review-findings\.jsonl`[^.]*não conta como rodada de revisão", doc)
    assert re.search(r"só o `\.review-log\.jsonl`", doc)


def test_changelog_states_the_cleanup_rule_and_its_limit() -> None:
    shipped = _unreleased_shipped()
    assert re.search(r"cleanup: with modified, untracked or ignored files", shipped)
    assert re.search(r"asks and removes nothing without an answer", shipped)
    assert re.search(r"after confirming the merge of the same commit, else it asks", shipped)
    assert re.search(r"instructions to the agent, not a CLI guard", shipped)


def test_changelog_states_what_reaches_the_pr_and_what_aborts() -> None:
    shipped = _unreleased_shipped()
    assert re.search(
        r"lists open deferred findings, the discarded count and the contested ones a person "
        r"decided; the skill adds them to the PR body",
        shipped,
    )
    assert re.search(r"unreadable `\.review-findings\.jsonl` aborts it", shipped)


def test_changelog_states_who_settles_a_contested_finding() -> None:
    shipped = _unreleased_shipped()
    assert re.search(r"`CONTESTED` line[^.]*reviewer withdraws or keeps it", shipped)
    assert re.search(r"contested again with new evidence goes to a person", shipped)
    assert re.search(r"may overrule[^.]*close without the reviewer's `APPROVED`", shipped)


def test_changelog_names_the_reviewer_criteria_and_the_new_recording() -> None:
    shipped = _unreleased_shipped()
    assert "criteria for silent failures and tests that cannot fail" in shipped
    assert re.search(r"six earlier eval cases[^.]*were recorded again: 5 of 5 each", shipped)


def test_changelog_states_that_implement_checks_scope_before_review() -> None:
    changed = _unreleased_shipped().split("### Changed")[1]
    assert re.search(r"`implement` runs `aiadev tasks check` before review", changed)
    assert re.search(r"before `tasks done` for prose tasks", changed)
    assert re.search(r"[Ee]xit 3 blocks review and close until `Depends on` is declared", changed)
    assert re.search(r"exit 1 must be fixed and rerun", changed)
    assert re.search(r"warnings go to the reviewer", changed)


def test_changelog_limits_the_files_reader_to_backticked_paths() -> None:
    changed = _unreleased_shipped().split("### Changed")[1]
    assert re.search(r"several backticked paths and a trailing note", changed)


def test_credits_do_not_call_the_ecc_commit_a_release() -> None:
    credits = _flat("CREDITS.md")
    assert re.search(r"ECC at commit `88e768f` \(MIT; on `main` after the v2\.2\.3 tag\)", credits)
    assert "ECC v2.2.3" not in credits


def test_credits_name_the_five_superpowers_sources() -> None:
    credits = _flat("CREDITS.md")
    adapted = credits[credits.index("`0041-upstream-adoptions` adapts more") :].split(" ### ")[0]
    for source in (
        "finishing-a-development-branch",
        "writing-good-tests.md",
        "receiving-code-review",
        "writing-plans",
        "systematic-debugging",
    ):
        assert f"from `{source}`" in adapted, source
