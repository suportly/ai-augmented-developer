"""tasks.md reader: Depends on, Files and Batch per task."""

from __future__ import annotations

from pathlib import Path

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
    assert len(tasks) == 24
    by_id = {t.id: t for t in tasks}
    assert by_id["T001"].depends_on == []
    assert by_id["T024"].depends_on == ["T023", "T020", "T019"]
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
