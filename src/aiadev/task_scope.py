"""Compare a task's declared `Files` with what it delivers (spec 0041, ADR-3).

Pure: paths are repo-relative posix strings handed in by the caller.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from posixpath import normpath

from aiadev.tasks_graph import TaskNode, are_ordered


@dataclass(frozen=True)
class ScopeReport:
    extra: list[str]
    unchanged: list[str]
    forgotten: list[str]
    conflicts: list[tuple[str, str]]
    ownerless: list[str]


def _normalise(paths: Iterable[str]) -> set[str]:
    return {normpath(p) for p in paths if p}


def _covers(path: str, other: str) -> bool:
    """``path`` is ``other`` or a directory above it, segment by segment."""
    return path in (".", other) or other.startswith(path + "/")


def _covered(path: str, roots: set[str]) -> bool:
    return any(_covers(root, path) for root in roots)


def compare(
    task_id: str,
    tasks: list[TaskNode],
    done: set[str],
    delivered: list[str],
    changed: set[str],
    feature: str,
) -> ScopeReport:
    """Report deviations of ``task_id``. Unknown ids raise ``KeyError``."""
    task = {t.id: t for t in tasks}[task_id]
    own = f"specs/{feature}"
    declared = {
        p
        for p in _normalise(task.create + task.modify + task.test)
        if not _covers(own, p)
    }
    touched = {p for p in _normalise(changed) if not _covers(own, p)}
    # A delivered entry that did not change commits nothing, so it drops out here.
    roots = _normalise(delivered)
    sent = {p for p in touched if _covered(p, roots)}
    extra = sorted(p for p in sent if not _covered(p, declared))
    pending = [t for t in tasks if t.id != task_id and t.id not in done]
    rivals = [
        (t.id, _normalise(t.modify))
        for t in pending
        if not are_ordered(tasks, task_id, t.id)
    ]
    claimed = _normalise(p for t in pending for p in t.create + t.modify + t.test)
    return ScopeReport(
        extra=extra,
        unchanged=sorted(d for d in declared if not any(_covers(d, p) for p in touched)),
        forgotten=sorted(p for p in touched - sent if _covered(p, declared)),
        conflicts=[
            (p, other) for p in extra for other, roots in rivals if _covered(p, roots)
        ],
        ownerless=sorted(
            p for p in touched - sent if not _covered(p, declared | claimed)
        ),
    )
