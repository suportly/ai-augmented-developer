"""tasks.md reader: Depends on and Files per task."""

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
- **Files:**
  - modify: `src/a.py`
  - modify: src/b.py
  - test: `tests/test_a.py`

### T003 — Terceira

- **Status:** pending
- **Depends on:** T001, T002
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
    assert len(tasks) == 32
    by_id = {t.id: t for t in tasks}
    assert by_id["T001"].depends_on == []
    assert by_id["T024"].depends_on == ["T025", "T023", "T020", "T019"]
    assert by_id["T001"].create == ["src/aiadev/review_package.py"]
    assert all(not t.unreadable for t in tasks)
    assert unknown_dependencies(tasks) == []


def test_html_comments_stripped_from_depends_on():
    text = (
        "### T001 — X\n"
        "- **Depends on:** — <!-- ex.: T001 -->\n"
        "### T002 — Y\n"
        "- **Depends on:** T001 <!-- nota -->\n"
    )
    t1, t2 = parse_tasks(text)
    assert t1.depends_on == []
    assert t2.depends_on == ["T001"]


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
        "- **Depends on:** T009\n- **Files:**\n  - create: `x.py`\n"
    )
    (t,) = parse_tasks(text)
    assert t.depends_on == [] and t.create == []


# --- T013: shared-file pairs, transitive closure ---------------

from aiadev.tasks_graph import shared_file_pairs  # noqa: E402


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
    assert p.severity == "block"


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
    assert q.severity == "warn"


def test_disjoint_files_yield_no_pair():
    assert _pairs(
        _t("T001", files=[("modify", "a.py")]), _t("T002", files=[("modify", "b.py")])
    ) == []


def test_direct_and_transitive_dependency_do_not_block():
    (d,) = _pairs(
        _t("T001", files=[("modify", "x.py")]),
        _t("T002", deps="T001", files=[("modify", "x.py")]),
    )
    assert d.severity == "ok"
    pairs = _pairs(
        _t("T001", files=[("modify", "x.py")]),
        _t("T002", deps="T001"),
        _t("T003", deps="T002", files=[("modify", "x.py")]),
    )
    (t,) = pairs
    assert (t.a, t.b) == ("T001", "T003") and t.severity == "ok"


def test_cycle_with_shared_modify_does_not_hang_or_block():
    pairs = _pairs(
        _t("T001", deps="T002", files=[("modify", "x.py")]),
        _t("T002", deps="T001", files=[("modify", "x.py")]),
    )
    assert pairs[0].severity == "ok"


def test_paths_are_normalized_before_comparing():
    (p,) = _pairs(
        _t("T002", files=[("modify", "./src/x.py")]),
        _t("T004", files=[("modify", "src/./x.py")]),
    )
    assert p.path == "src/x.py" and p.severity == "block"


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


def test_inline_files_value_is_reported_not_dropped():
    (t,) = parse_tasks("### T001 — X\n- **Files:** `x.py`\n")
    assert t.unreadable == [(2, "`x.py`")]
    (t,) = parse_tasks("### T001 — X\n- **Files:** — <!-- none -->\n")
    assert t.unreadable == []


# --- Files lines with several paths and notes (spec 0041, T009) ---


def _files(line):
    (t,) = parse_tasks(f"### T001 — X\n- **Files:**\n  - {line}\n")
    return t


@pytest.mark.parametrize(
    "line",
    [
        "modify: `x.py` (new)",
        "modify: `x.py` — only `helper()`",
        "modify: `x.py`: see `y.py`",
    ],
)
def test_note_after_the_path_is_ignored(line):
    t = _files(line)
    assert t.modify == ["x.py"] and t.unreadable == []


@pytest.mark.parametrize("sep", [", ", " + ", " e ", " and ", ", e ", ", and "])
def test_every_listed_path_is_read(sep):
    t = _files(f"modify: `a.py`{sep}`b.py`{sep}`c.py` (note)")
    assert t.modify == ["a.py", "b.py", "c.py"] and t.unreadable == []


@pytest.mark.parametrize("line", ["modify: a.py and b.py", "modify: the `x.py` file"])
def test_line_without_leading_path_stays_unreadable(line):
    t = _files(line)
    assert t.modify == [] and t.unreadable == [(3, line)]


def test_backticked_token_with_whitespace_is_reported_and_the_paths_are_kept():
    line = "modify: `a.py`, `npm run build`, `b.py`"
    t = _files(line)
    assert t.modify == ["a.py", "b.py"] and t.unreadable == [(3, line)]


# --- Paths with spaces (finding F002 of spec 0041) ---


@pytest.mark.parametrize("kind", ["create", "modify", "test"])
@pytest.mark.parametrize(
    "path",
    ["docs/my file.md", "Release Notes.md", "docs/Node.js guide.md", "My Docs/a -b, c.7z", "my folder"],
)
def test_quoted_path_with_spaces_is_read(kind, path):
    t = _files(f'{kind}: `"{path}"` (note)')
    assert getattr(t, kind) == [path] and t.unreadable == []


def test_quoted_path_is_read_among_others():
    t = _files('modify: `a.py`, `"docs/my file.md"` e `b.py`')
    assert t.modify == ["a.py", "docs/my file.md", "b.py"] and t.unreadable == []


@pytest.mark.parametrize("line", ['modify: `"a.py"`', 'modify: "a.py"', 'modify: `"a.py"` (note)'])
def test_quotes_are_not_part_of_the_path(line):
    t = _files(line)
    assert t.modify == ["a.py"] and t.unreadable == []


@pytest.mark.parametrize(
    "token",
    [
        "docs/my file.md",
        "src/a.py, src/b.py",
        "npm run build",
        "bin/pytest tests/a.py",
        "./run.sh docs/a.md",
        '"src/a.py" "src/b.py"',
        'echo "docs/my file.md"',
        '"docs/my file.md',
        '" docs/my file.md"',
        '"docs/my file.md "',
        '" "',
        '""',
    ],
)
def test_token_with_whitespace_not_quoted_as_one_path_stays_reported(token):
    line = f"test: `{token}`"
    t = _files(line)
    assert t.test == [] and t.unreadable == [(3, line)]


def test_quoted_path_joins_the_conflict_check():
    (p,) = _pairs(
        _t("T001", files=[("modify", '"./docs/my file.md"')]),
        _t("T002", files=[("modify", '"docs/my file.md"')]),
    )
    assert (p.path, p.severity) == ("docs/my file.md", "block")
