"""Spec 0041, Story 2: declared `Files` versus what a task delivers."""

import pytest

from aiadev.task_scope import ScopeReport, compare
from aiadev.tasks_graph import TaskNode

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
    assert report == ScopeReport(["src/a/y.py"], [], [], [], [])


def test_rename_counts_both_paths_and_deletion_counts_as_delivered():
    task = _task(modify=["old.py", "new.py", "gone.py"])
    changed = ["old.py", "new.py", "gone.py"]
    assert _compare(task, changed, changed) == ScopeReport([], [], [], [], [])
    assert _compare(task, ["new.py", "gone.py"], changed).forgotten == ["old.py"]


def test_unknown_task_raises():
    with pytest.raises(KeyError):
        compare("T999", [_task()], set(), ["a.py"], {"a.py"}, FEATURE)
