"""Spec 0041, Story 2: declared `Files` versus what a task delivers."""

import json
from pathlib import Path

import pytest

from aiadev.task_scope import ScopeReport, compare
from aiadev.tasks_graph import TaskNode, parse_tasks

FEATURE = "0001-x"


def _task(create=(), modify=(), test=()):
    return TaskNode(
        id="T001",
        title="t",
        line=1,
        create=list(create),
        modify=list(modify),
        test=list(test),
    )


def _compare(task, delivered, changed):
    return compare("T001", [task], set(), delivered, set(changed), FEATURE)


def test_delivered_file_outside_files_is_extra():
    report = _compare(
        _task(create=["a.py"], test=["t.py"]),
        ["a.py", "t.py", "z.py", "b.py"],
        ["a.py", "t.py", "z.py", "b.py"],
    )
    assert report == ScopeReport(["b.py", "z.py"], [], [], [], [])


def test_declared_without_change_is_unchanged_listed_or_not():
    report = _compare(
        _task(create=["a.py"], modify=["m.py", "n.py"], test=["n.py"]),
        ["a.py", "m.py"],
        ["a.py"],
    )
    assert report.unchanged == ["m.py", "n.py"]
    assert report.extra == []
    assert report.forgotten == []


def test_unchanged_undeclared_delivery_is_not_extra():
    report = _compare(_task(create=["a.py"]), ["a.py", "same.py"], ["a.py"])
    assert report == ScopeReport([], [], [], [], [])


def test_declared_and_changed_but_not_delivered_is_forgotten():
    report = _compare(
        _task(create=["a.py"], modify=["pkg"]),
        ["pkg/one.py"],
        ["a.py", "pkg/one.py", "pkg/two.py"],
    )
    assert report.forgotten == ["a.py", "pkg/two.py"]
    assert report.unchanged == []


def test_own_feature_directory_is_ignored():
    report = _compare(
        _task(create=["a.py"], modify=[f"specs/{FEATURE}/plan.md"]),
        ["a.py", f"specs/{FEATURE}/tasks.md", "specs/0002-y/spec.md"],
        ["a.py", f"specs/{FEATURE}/tasks.md", "specs/0002-y/spec.md"],
    )
    assert report == ScopeReport(["specs/0002-y/spec.md"], [], [], [], [])


def test_declared_directory_covers_by_segment():
    report = _compare(
        _task(create=["src/a/"]),
        ["./src/a/x.py", "src/ab.py"],
        ["src/a/x.py", "src/ab.py"],
    )
    assert report == ScopeReport(["src/ab.py"], [], [], [], [])


def test_delivered_directory_stands_for_changed_files_inside():
    report = _compare(
        _task(create=["src/a/x.py"]),
        ["src/"],
        ["src/a/x.py", "src/a/y.py", "other.py"],
    )
    assert report == ScopeReport(["src/a/y.py"], [], [], [], ["other.py"])


def test_rename_counts_both_paths_and_deletion_counts_as_delivered():
    task = _task(modify=["old.py", "new.py", "gone.py"])
    changed = ["old.py", "new.py", "gone.py"]
    assert _compare(task, changed, changed) == ScopeReport([], [], [], [], [])
    assert _compare(task, ["new.py", "gone.py"], changed).forgotten == ["old.py"]


def test_unknown_task_raises():
    with pytest.raises(KeyError):
        compare("T999", [_task()], set(), ["a.py"], {"a.py"}, FEATURE)


def _node(tid, depends_on=(), create=(), modify=(), test=()):
    return TaskNode(
        id=tid,
        title="t",
        line=1,
        depends_on=list(depends_on),
        create=list(create),
        modify=list(modify),
        test=list(test),
    )


def test_extra_file_in_modify_of_unordered_pending_tasks_is_a_conflict():
    tasks = [
        _node("T001", create=["a.py"]),
        _node("T002", modify=["pkg/", "z.py"]),
        _node("T003", modify=["z.py", "./z.py"]),
    ]
    files = ["z.py", "pkg/x.py"]
    report = compare("T001", tasks, set(), files, set(files), FEATURE)
    assert report.conflicts == [("pkg/x.py", "T002"), ("z.py", "T002"), ("z.py", "T003")]


def test_no_conflict_with_done_ordered_or_only_creating_tasks():
    tasks = [
        _node("T000", modify=["z.py"]),
        _node("T001", depends_on=["T005"]),
        _node("T002", depends_on=["T001"], modify=["z.py"]),
        _node("T003", depends_on=["T002"], modify=["z.py"]),
        _node("T004", create=["z.py"], test=["z.py"]),
        _node("T005", depends_on=["T006"]),
        _node("T006", modify=["z.py"]),
    ]
    report = compare("T001", tasks, {"T000"}, ["z.py"], {"z.py"}, FEATURE)
    assert report.extra == ["z.py"]
    assert report.conflicts == []


def test_changed_file_nobody_declares_is_ownerless():
    tasks = [
        _node("T001", create=["mine.py"]),
        _node("T002", create=["c/"], modify=["m.py"], test=["t.py"]),
        _node("T003", modify=["finished.py"]),
    ]
    changed = {
        "z.py",
        "finished.py",
        "c/new.py",
        "m.py",
        "t.py",
        "mine.py",
        "sent.py",
        f"specs/{FEATURE}/tasks.md",
    }
    report = compare("T001", tasks, {"T003"}, ["sent.py"], changed, FEATURE)
    assert report.ownerless == ["finished.py", "z.py"]
    assert report.forgotten == ["mine.py"]


def test_frozen_0040_data_reproduces_the_tasks_with_extra_files():
    fixture = Path(__file__).parent / "fixtures" / "scope_0040"
    tasks = parse_tasks((fixture / "tasks.md").read_text(encoding="utf-8"))
    delivered = json.loads((fixture / "delivered.json").read_text(encoding="utf-8"))
    ids = sorted(delivered)
    assert ids == [f"T{n:03d}" for n in range(1, 24)]

    with_extra = [
        tid
        for position, tid in enumerate(ids)
        if compare(
            tid,
            tasks,
            done=set(ids[:position]),
            delivered=delivered[tid],
            changed=set(delivered[tid]),
            feature="0040-implement-cheaper",
        ).extra
    ]

    assert with_extra == [
        "T004", "T005", "T007", "T008", "T009", "T010", "T011", "T014",
        "T015", "T016", "T018", "T020", "T021", "T022", "T023",
    ]
