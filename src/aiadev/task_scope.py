"""Compare a task's declared `Files` with what it delivers (spec 0041, ADR-3).

Pure: paths are repo-relative posix strings handed in by the caller.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from posixpath import normpath

from aiadev.tasks_graph import TaskNode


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
    return ScopeReport(
        extra=sorted(p for p in sent if not _covered(p, declared)),
        unchanged=sorted(d for d in declared if not any(_covers(d, p) for p in touched)),
        forgotten=sorted(p for p in touched - sent if _covered(p, declared)),
        conflicts=[],
        ownerless=[],
    )
