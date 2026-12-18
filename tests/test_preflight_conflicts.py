"""preflight ``implement``: conflitos de arquivo entre tasks sem dependência (T014)."""

from __future__ import annotations

import json
from pathlib import Path

from click.testing import CliRunner

from aiadev import preflight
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
    for part in ("T002", "T004", "src/x.py", "sem `Depends on` entre elas"):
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
    assert "T002" in i.message and "line" in i.message


def test_unknown_dependency_is_warned(tmp_path):
    f = _feature(tmp_path, _t("T002", deps="T099"))
    (i,) = _check(tmp_path, f)
    assert not i.would_abort and "T002" in i.message and "T099" in i.message


def test_old_tasks_without_batch_pass(tmp_path):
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


# --- T017: regras de lote -------------------------------------------------


def _b(tid, batch, files=(("modify", "a.py"),), deps="—"):
    body = "".join(f"  - {r}: `{p}`\n" for r, p in files)
    return (
        f"### {tid} — Titulo {tid}\n\n- **Spec scenarios:** Story 1\n"
        f"- **Depends on:** {deps}\n- **Batch:** {batch}\n- **Files:**\n{body}\n"
    )


def _batch_msgs(tmp_path, *blocks, env=None):
    return [
        i for i in _check(tmp_path, _feature(tmp_path, *blocks), env=env) if "batch" in i.message.lower()
    ]


def test_clean_batch_of_three_passes(tmp_path):
    f = _feature(
        tmp_path,
        _b("T001", "B1", [("modify", "a.py")]),
        _b("T002", "B1", [("modify", "b.py")]),
        _b("T003", "B1", [("modify", "c.py")]),
    )
    assert _check(tmp_path, f) == []


def test_clean_batch_with_same_test_passes(tmp_path):
    f = _feature(
        tmp_path,
        _b("T001", "B1", [("modify", "a.py"), ("test", "tests/t.py")]),
        _b("T002", "B1", [("modify", "b.py"), ("test", "tests/t.py")]),
    )
    assert [i for i in _check(tmp_path, f) if i.would_abort] == []


def test_single_task_batch_blocks(tmp_path):
    (i,) = _batch_msgs(tmp_path, _b("T001", "B1"), _b("T002", "—", [("modify", "b.py")]))
    assert i.would_abort and "T001" in i.message and "B1" in i.message


def test_task_in_two_batches_blocks(tmp_path):
    msgs = _batch_msgs(
        tmp_path,
        _b("T001", "B1, B2", [("modify", "a.py")]),
        _b("T002", "B1", [("modify", "b.py")]),
        _b("T003", "B2", [("modify", "c.py")]),
    )
    assert any(i.would_abort and "T001" in i.message and "B1" in i.message for i in msgs)


def test_batch_with_create_blocks(tmp_path):
    msgs = _batch_msgs(
        tmp_path,
        _b("T001", "B1", [("modify", "a.py")]),
        _b("T002", "B1", [("create", "b.py")]),
    )
    assert any(i.would_abort and "T002" in i.message and "create" in i.message for i in msgs)


def test_batch_with_different_tests_blocks(tmp_path):
    msgs = _batch_msgs(
        tmp_path,
        _b("T001", "B1", [("modify", "a.py"), ("test", "tests/a.py")]),
        _b("T002", "B1", [("modify", "b.py"), ("test", "tests/b.py")]),
    )
    (i,) = msgs
    assert i.would_abort and "T001" in i.message and "T002" in i.message
    assert "desmarque o lote" in i.message


def test_batch_with_test_in_some_only_blocks(tmp_path):
    msgs = _batch_msgs(
        tmp_path,
        _b("T001", "B1", [("modify", "a.py"), ("test", "tests/a.py")]),
        _b("T002", "B1", [("modify", "b.py")]),
    )
    assert msgs and msgs[0].would_abort


def test_non_contiguous_batch_blocks(tmp_path):
    msgs = _batch_msgs(
        tmp_path,
        _b("T001", "B1", [("modify", "a.py")]),
        _b("T002", "—", [("modify", "x.py")]),
        _b("T003", "B1", [("modify", "c.py")]),
    )
    (i,) = msgs
    assert i.would_abort and "T001" in i.message and "T003" in i.message and "contígu" in i.message


def test_batch_violation_downgraded_by_env_warn(tmp_path):
    msgs = _batch_msgs(tmp_path, _b("T001", "B1"), env={"AIADEV_PREFLIGHT": "warn"})
    assert msgs and not any(i.would_abort for i in msgs)
