"""Reader for tasks.md: Depends on and Files per task, and the tasks that share a file.

Pure parsing; the only I/O is ``read_tasks``. Status grammar lives in
``tasks_status.py`` and is not handled here.
"""

from __future__ import annotations

import posixpath
import re
from dataclasses import dataclass, field
from pathlib import Path

_HEADING = re.compile(r"^###\s+(T\d+)\s*[—–-]\s*(.*?)\s*$")
_FIELD = re.compile(r"^- \*\*([^*]+?):\*\*\s*(.*?)\s*$")
_FILE_ITEM = re.compile(r"^\s*-\s+(create|modify|test):\s*`?([^`\s]+)`?\s*$")
_ID = re.compile(r"T\d+")
_RANGE_SEP = re.compile(r"\s*(?:[—–-]|\.\.\.?)\s*")
_COMMENT = re.compile(r"<!--.*?-->")
_TOP_HEADING = re.compile(r"^#{1,2}\s")
_DASHES = {"", "—", "–", "-"}


@dataclass
class TaskNode:
    id: str
    title: str
    line: int
    depends_on: list[str] = field(default_factory=list)
    create: list[str] = field(default_factory=list)
    modify: list[str] = field(default_factory=list)
    test: list[str] = field(default_factory=list)
    unreadable: list[tuple[int, str]] = field(default_factory=list)


def parse_tasks(text: str) -> list[TaskNode]:
    tasks: list[TaskNode] = []
    current: TaskNode | None = None
    in_files = False
    raw_deps: dict[int, str] = {}  # index in ``tasks``; expanded once all ids are known
    for n, line in enumerate(text.splitlines(), start=1):
        m = _HEADING.match(line)
        if m:
            current = TaskNode(id=m.group(1), title=m.group(2), line=n)
            tasks.append(current)
            in_files = False
            continue
        if _TOP_HEADING.match(line):
            current = None
            in_files = False
            continue
        if current is None:
            continue
        f = _FIELD.match(line)
        if f:
            name = f.group(1).strip().lower()
            value = _COMMENT.sub("", f.group(2)).strip()
            in_files = name == "files"
            if name == "depends on":
                raw_deps[len(tasks) - 1] = "" if value in _DASHES else value
            continue
        if in_files and line.strip():
            it = _FILE_ITEM.match(line)
            if it:
                getattr(current, it.group(1)).append(it.group(2))
            elif line.startswith((" ", "\t", "- ")):
                current.unreadable.append((n, line.strip().lstrip("- ").strip()))
            else:
                in_files = False
    known = [t.id for t in tasks]
    for i, value in raw_deps.items():
        tasks[i].depends_on = _dependency_ids(value, known)
    return tasks


def _dependency_ids(value: str, known: list[str]) -> list[str]:
    """Ids of a ``Depends on`` value, expanding ranges such as ``T001–T003``.

    Both endpoints are always kept (so an unknown one is still reported); the ids
    between them are added when they exist. A reversed range keeps its order.
    """
    out: list[str] = []
    prev: re.Match[str] | None = None
    for m in _ID.finditer(value):
        if prev and _RANGE_SEP.fullmatch(value, prev.end(), m.start()):
            a, b = int(prev.group()[1:]), int(m.group()[1:])
            inner = sorted(
                (k for k in known if min(a, b) < int(k[1:]) < max(a, b)),
                key=lambda k: int(k[1:]),
                reverse=a > b,
            )
            out.extend(inner)
        out.append(m.group())
        prev = m
    return list(dict.fromkeys(out))


def read_tasks(path: str | Path) -> list[TaskNode]:
    return parse_tasks(Path(path).read_text(encoding="utf-8"))


def unknown_dependencies(tasks: list[TaskNode]) -> list[tuple[str, str]]:
    known = {t.id for t in tasks}
    return [(t.id, d) for t in tasks for d in t.depends_on if d not in known]


@dataclass
class Pair:
    """Two tasks (a before b in the file) sharing at least one exact path.

    ``path``/``roles_*`` describe the most severe shared path. ``severity``: ``block`` (same ``modify`` in both, no
    dependency), ``warn`` (shared otherwise, no dependency) or ``ok`` (a
    declared dependency, direct or transitive, orders them).
    """

    a: str
    b: str
    path: str
    roles_a: tuple[str, ...]
    roles_b: tuple[str, ...]
    dependent: bool
    severity: str


def _reach_from(by_id: dict[str, TaskNode], start: str) -> set[str]:
    seen: set[str] = set()
    stack = [start]
    while stack:
        node = by_id.get(stack.pop())
        if node is None:
            continue
        for dep in node.depends_on:
            if dep not in seen:
                seen.add(dep)
                stack.append(dep)
    return seen


def _norm(paths: list[str]) -> list[str]:
    return [posixpath.normpath(p) for p in paths]


def _roles(t: TaskNode, path: str) -> tuple[str, ...]:
    return tuple(r for r in ("create", "modify", "test") if path in _norm(getattr(t, r)))


def shared_file_pairs(tasks: list[TaskNode]) -> list[Pair]:
    by_id = {t.id: t for t in tasks}
    reach = {t.id: _reach_from(by_id, t.id) for t in tasks}
    rank = {"ok": 0, "warn": 1, "block": 2}
    out: list[Pair] = []
    for i, ta in enumerate(tasks):
        ma = set(_norm(ta.modify))
        pa = _norm([*ta.create, *ta.modify, *ta.test])
        for tb in tasks[i + 1 :]:
            mb = set(_norm(tb.modify))
            pb = set(_norm([*tb.create, *tb.modify, *tb.test]))
            shared = list(dict.fromkeys(p for p in pa if p in pb))
            if not shared:
                continue
            dependent = tb.id in reach[ta.id] or ta.id in reach[tb.id]
            best: tuple[str, str] | None = None
            for p in shared:
                if dependent:
                    sev = "ok"
                elif p in ma and p in mb:
                    sev = "block"
                else:
                    sev = "warn"
                if best is None or rank[sev] > rank[best[1]]:
                    best = (p, sev)
            assert best is not None
            out.append(
                Pair(
                    a=ta.id,
                    b=tb.id,
                    path=best[0],
                    roles_a=_roles(ta, best[0]),
                    roles_b=_roles(tb, best[0]),
                    dependent=dependent,
                    severity=best[1],
                )
            )
    return out
