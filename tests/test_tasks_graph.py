"""tasks.md reader: Depends on, Files and Batch per task."""

from __future__ import annotations

from pathlib import Path

import pytest

from aiadev.tasks_graph import parse_tasks, read_tasks, unknown_dependencies

SAMPLE = """\
# Tasks

### T001 — Primeira

- **Status:** done
- **Depends on:** —
- **Files:**
  - create: `src/a.py`
  - test: `tests/test_a.py`
- **Notes:** nada

### T002 — Segunda

- **Status:** pending
- **Depends on:** T001
- **Batch:** B1
- **Files:**
  - modify: `src/a.py`
  - modify: src/b.py
  - test: `tests/test_a.py`

### T003 — Terceira

- **Status:** pending
- **Depends on:** T001, T002
- **Batch:** —
- **Files:**
  - modify: `src/c.py`
"""


def test_valid_tasks():
    tasks = parse_tasks(SAMPLE)
    assert [t.id for t in tasks] == ["T001", "T002", "T003"]
    t1, t2, _ = tasks
    assert t1.title == "Primeira"
    assert t1.depends_on == []
    assert t1.create == ["src/a.py"] and t1.test == ["tests/test_a.py"]
    assert t2.modify == ["src/a.py", "src/b.py"]  # with and without backticks
    assert t1.line == 3


def test_batch_absent_dash_and_mark():
    t1, t2, t3 = parse_tasks(SAMPLE)
    assert t1.batch is None and t1.batch_raw is None
    assert t2.batch == "B1" and t2.batch_raw == "B1"
    assert t3.batch is None


def test_batch_with_several_marks_keeps_raw():
    text = "### T001 — X\n\n- **Depends on:** —\n- **Batch:** B1, B2\n"
    (t,) = parse_tasks(text)
    assert t.batch_raw == "B1, B2"
    assert t.batch == "B1"


def test_depends_on_multiple_and_dashes():
    t1, t2, t3 = parse_tasks(SAMPLE)
    assert t3.depends_on == ["T001", "T002"]
    for dash in ("-", "–", ""):
        (t,) = parse_tasks(f"### T001 — X\n- **Depends on:** {dash}\n")
        assert t.depends_on == []
    (t,) = parse_tasks("### T005 — X\n- **Depends on:** T003 T004\n")
    assert t.depends_on == ["T003", "T004"]


def test_unreadable_files_line_reports_task_and_line():
    text = (
        "### T001 — X\n"          # 1
        "- **Files:**\n"          # 2
        "  - create: `a.py`\n"    # 3
        "  - mexer em b.py\n"     # 4
        "  - delete: `c.py`\n"    # 5
        "- **Notes:** fim\n"      # 6
    )
    (t,) = parse_tasks(text)
    assert t.create == ["a.py"]
    assert t.unreadable == [(4, "mexer em b.py"), (5, "delete: `c.py`")]


def test_unknown_dependencies():
    text = "### T001 — X\n- **Depends on:** T009\n### T002 — Y\n- **Depends on:** T001\n"
    assert unknown_dependencies(parse_tasks(text)) == [("T001", "T009")]


def test_real_tasks_md_of_spec_0040():
    path = Path(__file__).resolve().parents[1] / "specs/0040-implement-cheaper/tasks.md"
    tasks = read_tasks(path)
    assert len(tasks) == 28
    by_id = {t.id: t for t in tasks}
    assert by_id["T001"].depends_on == []
    assert by_id["T024"].depends_on == ["T025", "T023", "T020", "T019"]
    assert by_id["T001"].create == ["src/aiadev/review_package.py"]
    assert all(not t.unreadable for t in tasks)
    assert unknown_dependencies(tasks) == []


def test_html_comments_stripped_from_depends_and_batch():
    text = (
        "### T001 — X\n"
        "- **Depends on:** — <!-- ex.: T001 -->\n"
        "- **Batch:** — <!-- B1 -->\n"
        "### T002 — Y\n"
        "- **Depends on:** T001 <!-- nota -->\n"
        "- **Batch:** B1 <!-- nota -->\n"
    )
    t1, t2 = parse_tasks(text)
    assert t1.depends_on == [] and t1.batch is None and t1.batch_raw is None
    assert t2.depends_on == ["T001"] and t2.batch == "B1" and t2.batch_raw == "B1"


def test_unindented_files_bullets_are_not_dropped():
    text = (
        "### T001 — X\n"
        "- **Files:**\n"
        "- create: c.py\n"
        "- foo bar\n"
        "  - test: `t.py`\n"
        "- **Notes:** fim\n"
    )
    (t,) = parse_tasks(text)
    assert t.create == ["c.py"] and t.test == ["t.py"]
    assert t.unreadable == [(4, "foo bar")]


def test_top_level_heading_ends_task_scope():
    text = (
        "### T001 — X\n- **Depends on:** —\n\n"
        "## Parallelization hints\n\n"
        "- **Depends on:** T009\n- **Files:**\n  - create: `x.py`\n- **Batch:** B1\n"
    )
    (t,) = parse_tasks(text)
    assert t.depends_on == [] and t.create == [] and t.batch is None


# --- T013: shared-file pairs, transitive closure, `tasks scan` ---------------

import json  # noqa: E402

from click.testing import CliRunner  # noqa: E402

from aiadev.commands.tasks import tasks_command  # noqa: E402
from aiadev.tasks_graph import reaches, shared_file_pairs  # noqa: E402


def _t(tid, deps="—", files=()):
    body = "".join(f"  - {r}: `{p}`\n" for r, p in files)
    return f"### {tid} — Titulo {tid}\n- **Depends on:** {deps}\n- **Files:**\n{body}\n"


def _pairs(*blocks):
    return shared_file_pairs(parse_tasks("# T\n\n" + "".join(blocks)))


def test_same_modify_without_dependency_blocks():
    (p,) = _pairs(
        _t("T002", files=[("modify", "src/x.py")]),
        _t("T004", files=[("modify", "src/x.py")]),
    )
    assert (p.a, p.b, p.path) == ("T002", "T004", "src/x.py")
    assert p.roles_a == ("modify",) and p.roles_b == ("modify",)
    assert p.dependent is False and p.severity == "block"


def test_shared_only_in_test_or_create_x_test_warns():
    (p,) = _pairs(
        _t("T001", files=[("test", "tests/t.py")]),
        _t("T002", files=[("test", "tests/t.py")]),
    )
    assert p.severity == "warn"
    (q,) = _pairs(
        _t("T001", files=[("create", "src/n.py")]),
        _t("T002", files=[("test", "src/n.py")]),
    )
    assert q.severity == "warn" and q.roles_a == ("create",) and q.roles_b == ("test",)


def test_disjoint_files_yield_no_pair():
    assert _pairs(
        _t("T001", files=[("modify", "a.py")]), _t("T002", files=[("modify", "b.py")])
    ) == []


def test_direct_and_transitive_dependency_do_not_block():
    (d,) = _pairs(
        _t("T001", files=[("modify", "x.py")]),
        _t("T002", deps="T001", files=[("modify", "x.py")]),
    )
    assert d.dependent is True and d.severity == "ok"
    pairs = _pairs(
        _t("T001", files=[("modify", "x.py")]),
        _t("T002", deps="T001"),
        _t("T003", deps="T002", files=[("modify", "x.py")]),
    )
    (t,) = pairs
    assert (t.a, t.b) == ("T001", "T003") and t.dependent and t.severity == "ok"


def test_reaches_both_directions_and_cycle_terminates():
    tasks = parse_tasks(
        "### T001 — A\n- **Depends on:** T003\n### T002 — B\n- **Depends on:** T001\n"
        "### T003 — C\n- **Depends on:** T002\n### T004 — D\n- **Depends on:** —\n"
    )
    assert reaches(tasks, "T001", "T002") and reaches(tasks, "T002", "T001")
    assert reaches(tasks, "T001", "T003")
    assert not reaches(tasks, "T001", "T004")
    assert not reaches(tasks, "T001", "T099")


def test_cycle_with_shared_modify_does_not_hang_or_block():
    pairs = _pairs(
        _t("T001", deps="T002", files=[("modify", "x.py")]),
        _t("T002", deps="T001", files=[("modify", "x.py")]),
    )
    assert pairs[0].dependent and pairs[0].severity == "ok"


def _feature(tmp_path, body, slug="f"):
    d = tmp_path / "specs" / slug
    d.mkdir(parents=True)
    (d / "tasks.md").write_text("# T\n\n" + body, encoding="utf-8")


def _scan(tmp_path, *args, monkeypatch):
    monkeypatch.chdir(tmp_path)
    return CliRunner().invoke(tasks_command, ["scan", "--feature", "f", *args])


def test_scan_text_reports_block_and_tasks(tmp_path, monkeypatch):
    _feature(
        tmp_path,
        _t("T002", files=[("modify", "src/x.py")])
        + _t("T004", files=[("modify", "src/x.py")])
        + "### T005 — Ruim\n- **Depends on:** T077\n- **Files:**\n  - lixo aqui\n",
    )
    r = _scan(tmp_path, monkeypatch=monkeypatch)
    assert r.exit_code == 0, r.output
    assert "T002" in r.output and "T004" in r.output and "src/x.py" in r.output
    assert "block" in r.output
    assert "Titulo T002" in r.output and "ok" in r.output
    assert "T077" in r.output  # unknown dependency warned
    assert "lixo aqui" in r.output and "T005" in r.output


def test_scan_text_without_pairs_has_no_conflict_mention(tmp_path, monkeypatch):
    _feature(tmp_path, _t("T001", files=[("modify", "a.py")]) + _t("T002", files=[("modify", "b.py")]))
    r = _scan(tmp_path, monkeypatch=monkeypatch)
    assert r.exit_code == 0
    assert "T001" in r.output and "T002" in r.output
    for word in ("conflict", "block", "warn"):
        assert word not in r.output.lower()


def test_scan_json_is_stable(tmp_path, monkeypatch):
    _feature(
        tmp_path,
        _t("T001", files=[("test", "t.py")]) + _t("T002", files=[("test", "t.py")]),
    )
    r = _scan(tmp_path, "--format", "json", monkeypatch=monkeypatch)
    assert r.exit_code == 0, r.output
    data = json.loads(r.output)
    assert set(data) >= {"pairs", "tasks"}
    assert data["pairs"][0]["severity"] == "warn"
    assert data["pairs"][0]["path"] == "t.py"
    assert [t["id"] for t in data["tasks"]] == ["T001", "T002"]
    assert data["tasks"][0]["finding"] == "ok"


def test_scan_missing_feature_exits_1(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    r = CliRunner().invoke(tasks_command, ["scan", "--feature", "nope"])
    assert r.exit_code == 1


def test_paths_are_normalized_before_comparing():
    (p,) = _pairs(
        _t("T002", files=[("modify", "./src/x.py")]),
        _t("T004", files=[("modify", "src/./x.py")]),
    )
    assert p.path == "src/x.py" and p.severity == "block"


def test_template_example_tasks_carry_batch_field_without_batch():
    root = Path(__file__).resolve().parent.parent
    text = (root / "templates" / "tasks-template.md").read_text(encoding="utf-8")
    tasks = parse_tasks(text)
    assert len(tasks) >= 2
    for t in tasks:
        assert t.batch is None and t.batch_raw is None
    assert text.count("- **Batch:**") == len(tasks)


def test_tasks_skill_states_batch_marking_rule():
    root = Path(__file__).resolve().parent.parent
    text = (root / "skills" / "tasks" / "SKILL.md").read_text(encoding="utf-8")
    assert "Batch" in text and "B1" in text
    assert "create:" in text
    assert "behavior test" in text


# --- ranges in `Depends on` ---
def _range_deps(value: str, ids=("T001", "T002", "T003", "T007", "T008")):
    text = "".join(f"### {i} — X\n" for i in ids)
    text += f"### T009 — Y\n- **Depends on:** {value}\n"
    return parse_tasks(text)[-1].depends_on


@pytest.mark.parametrize(
    "value",
    ["T001–T003", "T001 — T003", "T001-T003", "T001 - T003", "T001..T003", "T001 .. T003"],
)
def test_depends_on_range_is_expanded(value):
    assert _range_deps(value) == ["T001", "T002", "T003"]


def test_depends_on_range_mixed_with_list():
    assert _range_deps("T001–T003, T007") == ["T001", "T002", "T003", "T007"]


def test_depends_on_list_is_not_a_range():
    assert _range_deps("T001, T003") == ["T001", "T003"]
    assert _range_deps("T001 e T003") == ["T001", "T003"]


def test_depends_on_range_keeps_unknown_endpoints_and_skips_missing_ids():
    assert _range_deps("T003–T007") == ["T003", "T007"]
    assert _range_deps("T007–T020") == ["T007", "T008", "T009", "T020"]
    text = "### T001 — X\n- **Depends on:** T050–T051\n"
    assert unknown_dependencies(parse_tasks(text)) == [("T001", "T050"), ("T001", "T051")]


def test_depends_on_reversed_range_does_not_crash():
    assert _range_deps("T003–T001") == ["T003", "T002", "T001"]


def test_depends_on_range_orders_the_tasks_in_between():
    (p,) = _pairs(
        _t("T001", files=[("modify", "a.py")]),
        _t("T002", files=[("modify", "x.py")]),
        _t("T003", files=[("modify", "b.py")]),
        _t("T004", deps="T001–T003", files=[("modify", "x.py")]),
    )
    assert p.severity == "ok"
