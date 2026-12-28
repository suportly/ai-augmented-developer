"""preflight ``implement``: conflitos de arquivo entre tasks sem dependência (T014)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from click.testing import CliRunner

from aiadev import preflight, tasks_graph
from aiadev.cli import main

SLUG = "0099-demo"


def _t(tid, deps="—", files=(), raw_files=""):
    body = "".join(f"  - {r}: `{p}`\n" for r, p in files)
    return (
        f"### {tid} — Titulo {tid}\n\n- **Spec scenarios:** Story 1\n"
        f"- **Depends on:** {deps}\n- **Files:**\n{body}{raw_files}\n"
    )


def _feature(tmp_path: Path, *blocks: str) -> Path:
    feature = tmp_path / "specs" / SLUG
    feature.mkdir(parents=True)
    (feature / "spec.md").write_text(
        "# Spec\n\n## User stories\n\n### Story 1 — A\n\n1. dado x\n", encoding="utf-8"
    )
    (feature / "plan.md").write_text("# Plan\n", encoding="utf-8")
    (feature / "tasks.md").write_text("# Tasks\n\n" + "".join(blocks), encoding="utf-8")
    return feature


def _check(tmp_path, feature, env=None):
    return preflight.check(
        "implement", feature, env=env or {}, current_branch=lambda: "", repo_root=tmp_path
    )


def _conflicts(issues):
    return [i for i in issues if "Depends on" in i.message or "Files" in i.message]


BLOCK = (
    _t("T002", files=[("modify", "src/x.py")]),
    _t("T004", files=[("modify", "src/x.py")]),
)


def test_shared_modify_without_dependency_blocks(tmp_path):
    issues = _check(tmp_path, _feature(tmp_path, *BLOCK))
    (i,) = issues
    assert i.would_abort
    for part in ("T002", "T004", "src/x.py", "no `Depends on` between them"):
        assert part in i.message
    assert "declare" in i.message


def test_shared_only_in_test_is_warning(tmp_path):
    f = _feature(
        tmp_path,
        _t("T002", files=[("test", "tests/t.py")]),
        _t("T004", files=[("test", "tests/t.py")]),
    )
    (i,) = _check(tmp_path, f)
    assert not i.would_abort and "tests/t.py" in i.message


def test_clean_pair_has_no_issue(tmp_path):
    f = _feature(
        tmp_path, _t("T002", files=[("modify", "a.py")]), _t("T004", files=[("modify", "b.py")])
    )
    assert _check(tmp_path, f) == []


def test_direct_and_transitive_dependency_do_not_block(tmp_path):
    f = _feature(
        tmp_path,
        _t("T001", files=[("modify", "src/x.py")]),
        _t("T002", deps="T001"),
        _t("T003", deps="T002", files=[("modify", "src/x.py")]),
    )
    assert _check(tmp_path, f) == []


def test_unreadable_files_line_is_warned_with_task_and_line(tmp_path):
    f = _feature(tmp_path, _t("T002", raw_files="  - mexer: algo\n"))
    (i,) = _check(tmp_path, f)
    assert not i.would_abort
    assert "T002" in i.message and "unreadable Files line (line 8" in i.message
    assert "what could not be read was not checked for conflicts" in i.message


def test_unknown_dependency_is_warned(tmp_path):
    f = _feature(tmp_path, _t("T002", deps="T099"))
    (i,) = _check(tmp_path, f)
    assert not i.would_abort and "T002" in i.message and "T099" in i.message


def test_tasks_without_conflict_pass(tmp_path):
    f = _feature(tmp_path, _t("T001", files=[("create", "a.py")]), _t("T002", deps="T001"))
    assert _check(tmp_path, f) == []


def test_env_warn_downgrades_block(tmp_path):
    issues = _check(tmp_path, _feature(tmp_path, *BLOCK), env={"AIADEV_PREFLIGHT": "warn"})
    assert issues and not any(i.would_abort for i in issues)


def _run(tmp_path, monkeypatch, *args):
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("AIADEV_PREFLIGHT", raising=False)
    return CliRunner().invoke(
        main, ["preflight", "implement", "--feature", SLUG, "--format", "json", *args]
    )


def test_cli_exits_nonzero_only_on_block(tmp_path, monkeypatch):
    _feature(tmp_path, *BLOCK)
    r = _run(tmp_path, monkeypatch)
    assert r.exit_code != 0
    assert json.loads(r.stdout)["ok"] is False


def test_cli_warning_exits_zero(tmp_path, monkeypatch):
    _feature(tmp_path, _t("T002", deps="T099"))
    r = _run(tmp_path, monkeypatch)
    assert r.exit_code == 0
    assert json.loads(r.stdout)["ok"] is True


def test_cli_env_warn_keeps_exit_zero(tmp_path, monkeypatch):
    _feature(tmp_path, *BLOCK)
    monkeypatch.setenv("AIADEV_PREFLIGHT", "warn")
    monkeypatch.chdir(tmp_path)
    r = CliRunner().invoke(
        main, ["preflight", "implement", "--feature", SLUG, "--format", "json"]
    )
    assert r.exit_code == 0 and json.loads(r.stdout)["ok"] is True


def test_second_path_of_a_files_line_blocks(tmp_path):
    f = _feature(
        tmp_path,
        _t("T002", raw_files="  - modify: `src/a.py`, `src/x.py` (note)\n"),
        _t("T004", files=[("modify", "src/x.py")]),
    )
    (i,) = _check(tmp_path, f)
    assert i.would_abort and "src/x.py" in i.message


@pytest.mark.parametrize(
    "line",
    [
        "",  # old tasks.md without the field (Story 5 scenario 5)
        "- **Interfaces:** —\n",  # no interface with other tasks (scenario 3)
        "- **Interfaces:** consumes `src/x.py` `load(p)` from T001; produces `src/y.py`, T099\n",
    ],
    ids=["absent", "dash", "filled"],
)
def test_interfaces_field_gives_no_issue_and_is_not_read(tmp_path, line):
    def block(tid, deps, path):
        return _t(tid, deps=deps, files=[("modify", path)]).rstrip("\n") + f"\n{line}\n"

    f = _feature(tmp_path, block("T001", "—", "a.py"), block("T002", "—", "b.py"))
    assert _check(tmp_path, f) == []
    tasks = tasks_graph.read_tasks(f / "tasks.md")
    assert [(t.depends_on, t.create, t.modify, t.test, t.unreadable) for t in tasks] == [
        ([], [], ["a.py"], [], []),
        ([], [], ["b.py"], [], []),
    ]
