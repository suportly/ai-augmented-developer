"""Tests for ``aiadev preflight requesting-code-review`` review-log validator.

T008 — Story 3 sc1, sc2 from
``specs/0014-bmad-inspired-evolutions/spec.md``: when the latest reviewer
output in ``specs/<branch>/.review-log.jsonl`` is APPROVED on a non-trivial
change without the ``### Why no issues`` block, the preflight CLI must
exit non-zero with a diagnostic naming the violation. Otherwise it must
exit silently.

Mirrors the style of ``tests/test_preflight.py`` (CliRunner against
``aiadev.cli.main``, ``tmp_path`` for the workspace).
"""
from __future__ import annotations

import json
import pathlib

import pytest
from click.testing import CliRunner

from aiadev.commands.preflight import preflight_command
from aiadev.preflight import PIPELINE_SKILLS, check


FEATURE_SLUG = "0014-bmad-inspired-evolutions"
BRANCH_NAME = "feature/bmad-inspired-evolutions"


def _write(path: pathlib.Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


@pytest.fixture
def feature_dir(tmp_path: pathlib.Path) -> pathlib.Path:
    """Build the minimum feature dir so the upstream artefact checks pass.

    ``check`` for ``requesting-code-review`` already requires
    ``spec.md``, ``plan.md`` and ``tasks.md`` (per the existing
    ``_REQUIRES_*`` tables). We populate them with the canonical anchors
    and a matching branch header so that the only signal under test is
    the new review-log validator.
    """
    root = tmp_path / "specs" / FEATURE_SLUG
    _write(
        root / "spec.md",
        "# Feature\n\n"
        f"**Branch:** `{BRANCH_NAME}`\n"
        "**Language:** en\n\n"
        "<!-- section: Problem -->\n## Problem\n\nx\n\n"
        "<!-- section: Users and stakeholders -->\n## Users and stakeholders\n\nx\n\n"
        "<!-- section: Success criteria -->\n## Success criteria\n\nx\n\n"
        "<!-- section: Non-goals -->\n## Non-goals\n\nx\n\n"
        "<!-- section: User stories -->\n## User stories\n\nx\n\n"
        "<!-- section: Clarifications -->\n## Clarifications\n\nx\n\n"
        "<!-- section: Data touched -->\n## Data touched\n\nx\n\n"
        "<!-- section: Out-of-band effects -->\n## Out-of-band effects\n\nx\n\n"
        "<!-- section: Open risks -->\n## Open risks\n\nx\n\n"
        "<!-- section: Traceability -->\n## Traceability\n\nx\n",
    )
    _write(
        root / "plan.md",
        "# Plan\n\n"
        f"**Branch:** `{BRANCH_NAME}`\n"
        "**Language:** en\n",
    )
    _write(root / "tasks.md", "# Tasks\n\n**Language:** en\n")
    return root


def _write_log(feature_dir: pathlib.Path, entries: list[dict]) -> None:
    log_path = feature_dir / ".review-log.jsonl"
    log_path.write_text(
        "\n".join(json.dumps(e) for e in entries) + "\n", encoding="utf-8"
    )


def _run_cli(args: list[str], cwd: pathlib.Path):
    from click.testing import CliRunner

    from aiadev.cli import main

    runner = CliRunner()
    return runner.invoke(main, args, catch_exceptions=False, env={"PWD": str(cwd)})


def _patch_branch(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        "aiadev.preflight._git_current_branch",
        lambda: BRANCH_NAME,
    )


# -- happy path --------------------------------------------------------------


def test_preflight_requesting_code_review_compliant_entry_exits_zero(
    feature_dir: pathlib.Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    repo = feature_dir.parents[1]
    monkeypatch.chdir(repo)
    _patch_branch(monkeypatch)
    _write_log(
        feature_dir,
        [
            {
                "timestamp": "2026-05-13T11:00:00Z",
                "reviewer": "code-reviewer",
                "verdict": "APPROVED",
                "has_why_no_issues_block": True,
                "task_id": "T008",
            }
        ],
    )

    result = _run_cli(
        ["preflight", "requesting-code-review", "--feature", FEATURE_SLUG],
        cwd=repo,
    )

    assert result.exit_code == 0, result.output


# -- sad path: APPROVED without Why-no-issues block --------------------------


def test_preflight_requesting_code_review_approved_without_block_exits_nonzero(
    feature_dir: pathlib.Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    repo = feature_dir.parents[1]
    monkeypatch.chdir(repo)
    _patch_branch(monkeypatch)
    _write_log(
        feature_dir,
        [
            {
                "timestamp": "2026-05-13T11:00:00Z",
                "reviewer": "code-reviewer",
                "verdict": "APPROVED",
                "has_why_no_issues_block": False,
                "task_id": "T008",
            }
        ],
    )

    result = _run_cli(
        ["preflight", "requesting-code-review", "--feature", FEATURE_SLUG],
        cwd=repo,
    )

    assert result.exit_code != 0, result.output
    assert "Why no issues" in result.output, result.output


# -- CHANGES_REQUESTED is fine: review will continue -------------------------


def test_preflight_requesting_code_review_changes_requested_exits_zero(
    feature_dir: pathlib.Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    repo = feature_dir.parents[1]
    monkeypatch.chdir(repo)
    _patch_branch(monkeypatch)
    _write_log(
        feature_dir,
        [
            {
                "timestamp": "2026-05-13T11:00:00Z",
                "reviewer": "code-reviewer",
                "verdict": "CHANGES_REQUESTED",
                "has_why_no_issues_block": False,
                "task_id": "T008",
            }
        ],
    )

    result = _run_cli(
        ["preflight", "requesting-code-review", "--feature", FEATURE_SLUG],
        cwd=repo,
    )

    assert result.exit_code == 0, result.output


# -- edge case: no .review-log.jsonl yet -------------------------------------


def test_preflight_requesting_code_review_no_log_file_exits_zero(
    feature_dir: pathlib.Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    repo = feature_dir.parents[1]
    monkeypatch.chdir(repo)
    _patch_branch(monkeypatch)
    # No .review-log.jsonl created — conservative default: nothing to validate.

    result = _run_cli(
        ["preflight", "requesting-code-review", "--feature", FEATURE_SLUG],
        cwd=repo,
    )

    assert result.exit_code == 0, result.output


# -- edge case: feature directory does not exist -----------------------------


def test_preflight_requesting_code_review_missing_feature_dir_exits_nonzero(
    tmp_path: pathlib.Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # No specs/<slug> directory at all in the workspace.
    (tmp_path / "specs").mkdir()
    monkeypatch.chdir(tmp_path)
    _patch_branch(monkeypatch)

    result = _run_cli(
        ["preflight", "requesting-code-review", "--feature", "0099-ghost"],
        cwd=tmp_path,
    )

    assert result.exit_code != 0, result.output


# -- last-entry semantics: a stale APPROVED-without-block followed by a
#    compliant APPROVED entry must not trigger the violation ----------------


def test_preflight_requesting_code_review_uses_only_last_entry(
    feature_dir: pathlib.Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    repo = feature_dir.parents[1]
    monkeypatch.chdir(repo)
    _patch_branch(monkeypatch)
    _write_log(
        feature_dir,
        [
            {
                "timestamp": "2026-05-13T10:00:00Z",
                "reviewer": "code-reviewer",
                "verdict": "APPROVED",
                "has_why_no_issues_block": False,
                "task_id": "T007",
            },
            {
                "timestamp": "2026-05-13T11:00:00Z",
                "reviewer": "code-reviewer",
                "verdict": "APPROVED",
                "has_why_no_issues_block": True,
                "task_id": "T008",
            },
        ],
    )

    result = _run_cli(
        ["preflight", "requesting-code-review", "--feature", FEATURE_SLUG],
        cwd=repo,
    )

    assert result.exit_code == 0, result.output


# -- spec 0041, ADR-6: findings listed by ``finishing-a-branch`` -------------
# Story 1 scenarios 5, 6 and 7; Story 4 scenario 7.

SLUG = "0041-demo"


@pytest.fixture
def approved_dir(tmp_path: pathlib.Path) -> pathlib.Path:
    """An approved feature, so the preflight has nothing else to report."""
    root = tmp_path / "specs" / SLUG
    root.mkdir(parents=True)
    for name in ("spec.md", "plan.md", "tasks.md"):
        (root / name).write_text("x\n", encoding="utf-8")
    (tmp_path / ".aiadev").mkdir()
    (tmp_path / ".aiadev" / "review.yaml").write_text(
        "status: approved\n", encoding="utf-8"
    )
    return root


def _opening(fid: str, kind: str = "deferred", line: int | None = 7) -> dict:
    event = {
        "id": fid,
        "kind": kind,
        "task_id": "T001",
        "file": f"src/{fid}.py",
        "text": f"text of {fid}",
        "timestamp": "2026-12-27T00:00:00Z",
    }
    if line is not None:
        event["line"] = line
    return event


def _change(fid: str, state: str, by: str) -> dict:
    return {"id": fid, "state": state, "by": by, "timestamp": "2026-12-27T01:00:00Z"}


def _record(approved_dir: pathlib.Path, *events: dict) -> None:
    (approved_dir / ".review-findings.jsonl").write_text(
        "".join(json.dumps(e) + "\n" for e in events), encoding="utf-8"
    )


def _check(approved_dir: pathlib.Path, skill: str = "finishing-a-branch"):
    return check(
        skill,
        approved_dir,
        repo_root=approved_dir.parent.parent,
        env={},
        current_branch=lambda: "feature/demo",
    )


def test_open_deferred_findings_are_listed_without_blocking(approved_dir):
    _record(
        approved_dir,
        _opening("F001"),
        _opening("F002", line=None),
        _opening("F003"),
        _change("F003", "fixed", "reviewer"),
    )

    issues = _check(approved_dir)

    assert [i.message for i in issues] == [
        "pre-flight: open deferred finding F001 — src/F001.py:7 — text of F001",
        "pre-flight: open deferred finding F002 — src/F002.py — text of F002",
    ]
    assert not any(i.would_abort for i in issues)


@pytest.mark.parametrize(
    "count, line",
    [
        (1, "pre-flight: 1 deferred finding discarded"),
        (2, "pre-flight: 2 deferred findings discarded"),
    ],
)
def test_discarded_findings_are_only_counted(approved_dir, count, line):
    events = []
    for n in range(1, count + 1):
        events += [_opening(f"F00{n}"), _change(f"F00{n}", "discarded", "person")]
    _record(approved_dir, *events)

    assert [i.message for i in _check(approved_dir)] == [line]


def test_only_contested_findings_decided_by_the_person_are_listed(approved_dir):
    _record(
        approved_dir,
        _opening("F001", "contested"),
        _change("F001", "kept", "reviewer"),
        _change("F001", "withdrawn", "person"),
        _opening("F002", "contested", line=None),
        _change("F002", "kept", "person"),
        _opening("F003", "contested"),
        _change("F003", "kept", "reviewer"),
        _opening("F004", "contested"),
    )

    issues = _check(approved_dir)

    assert [i.message for i in issues] == [
        "pre-flight: contested finding F001 withdrawn by the person — "
        "src/F001.py:7 — text of F001",
        "pre-flight: contested finding F002 kept by the person — "
        "src/F002.py — text of F002",
    ]
    assert not any(i.would_abort for i in issues)


def test_nothing_to_list_leaves_the_output_unchanged(approved_dir):
    assert _check(approved_dir) == []

    _record(
        approved_dir,
        _opening("F001"),
        _change("F001", "fixed", "person"),
        _opening("F002", "contested"),
        _change("F002", "withdrawn", "reviewer"),
    )

    assert _check(approved_dir) == []


def test_unreadable_record_blocks_with_path_and_line(approved_dir):
    _record(approved_dir, _opening("F001"))
    path = approved_dir / ".review-findings.jsonl"
    path.write_text(path.read_text(encoding="utf-8") + "{oops\n", encoding="utf-8")

    issues = _check(approved_dir)

    assert len(issues) == 1
    assert issues[0].would_abort
    assert issues[0].message.startswith(
        f"pre-flight: cannot read review findings — {path}:2: "
    )


def test_record_that_cannot_be_opened_blocks(approved_dir):
    (approved_dir / ".review-findings.jsonl").mkdir()

    issues = _check(approved_dir)

    assert len(issues) == 1
    assert issues[0].would_abort
    assert ".review-findings.jsonl" in issues[0].message


@pytest.mark.parametrize(
    "skill", [s for s in PIPELINE_SKILLS if s != "finishing-a-branch"]
)
def test_other_skills_never_read_the_record(approved_dir, skill):
    (approved_dir / ".review-findings.jsonl").write_text("{oops\n", encoding="utf-8")

    assert not any("finding" in i.message for i in _check(approved_dir, skill))


@pytest.mark.parametrize("output_format", ["text", "json"])
def test_cli_exits_zero_with_only_notices(approved_dir, monkeypatch, output_format):
    _record(approved_dir, _opening("F001"))
    monkeypatch.chdir(approved_dir.parent.parent)
    monkeypatch.delenv("AIADEV_PREFLIGHT", raising=False)

    result = CliRunner().invoke(
        preflight_command,
        ["finishing-a-branch", "--feature", SLUG, "--format", output_format],
    )

    assert result.exit_code == 0
    if output_format == "text":
        assert "open deferred finding F001" in result.output
    else:
        payload = json.loads(result.stdout)
        assert payload["ok"] is True
        assert payload["issues"][0]["would_abort"] is False
