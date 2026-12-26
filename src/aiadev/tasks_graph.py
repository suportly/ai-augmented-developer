"""Reader for tasks.md: Depends on, Files and Batch per task.

Pure parsing; the only I/O is ``read_tasks``. Status grammar lives in
``tasks_status.py`` and is not handled here.

Batch representation: ``batch_raw`` is the field text as written (None when
absent or a dash); ``batch`` is its first mark (``B1``...) or None. A value
with several marks keeps all of them in ``batch_raw`` so the preflight can
refuse it.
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
_MARK = re.compile(r"B\d+")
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
    batch: str | None = None
    batch_raw: str | None = None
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
            elif name == "batch":
                if value not in _DASHES:
                    current.batch_raw = value
                    marks = _MARK.findall(value)
                    current.batch = marks[0] if marks else None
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

    ``path``/``roles_*`` describe the most severe shared path; ``paths`` lists
    every shared path. ``severity``: ``block`` (same ``modify`` in both, no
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
    paths: list[str] = field(default_factory=list)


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


def reaches(tasks: list[TaskNode], a: str, b: str) -> bool:
    """True when ``a`` reaches ``b`` or ``b`` reaches ``a`` through Depends on."""
    by_id = {t.id: t for t in tasks}
    return b in _reach_from(by_id, a) or a in _reach_from(by_id, b)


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
                    paths=shared,
                )
            )
    return out


def batch_violations(tasks: list[TaskNode]) -> list[tuple[list[str], str, str]]:
    """Batch rules (spec 0040, ADR-4). Returns ``(task_ids, rule, message)``.

    Rules: ``single`` (a mark on one task), ``multi`` (a task in several
    batches), ``create`` (a batched task creates a file), ``test`` (tests not
    identical across the batch; none in all is fine), ``contiguity`` (tasks of
    a mark are not consecutive in file order). Contiguity is positional only:
    a task outside the batch between members would break it anyway, and
    dependencies of outside tasks on members are not inspected. No marks, no
    violations.
    """
    out: list[tuple[list[str], str, str]] = []
    groups: dict[str, list[int]] = {}
    for i, t in enumerate(tasks):
        marks = list(dict.fromkeys(_MARK.findall(t.batch_raw or "")))
        if len(marks) > 1:
            out.append(
                (
                    [t.id],
                    "multi",
                    f"{t.id} is in more than one batch ({', '.join(marks)}) — "
                    "a task belongs to at most one batch; keep a single mark",
                )
            )
        for m in marks:
            groups.setdefault(m, []).append(i)
    for mark, idxs in groups.items():
        members = [tasks[i] for i in idxs]
        ids = [t.id for t in members]
        if len(members) == 1:
            out.append(
                (
                    ids,
                    "single",
                    f"{ids[0]} is the only task in batch {mark} — a batch needs at least 2 "
                    "tasks; remove the mark",
                )
            )
            continue
        for t in members:
            if t.create:
                out.append(
                    (
                        [t.id],
                        "create",
                        f"{t.id} in batch {mark} has a `create:` entry (new behavior) — "
                        "a batch only holds small edits to existing files; unmark the batch",
                    )
                )
        if len({tuple(_norm(t.test)) for t in members}) > 1:
            out.append(
                (
                    ids,
                    "test",
                    f"batch {mark} ({', '.join(ids)}) tasks do not share the same `test:` path "
                    "(different tests mean new behavior) — desmarque o lote (unmark the batch)",
                )
            )
        if idxs != list(range(idxs[0], idxs[0] + len(idxs))):
            out.append(
                (
                    ids,
                    "contiguity",
                    f"batch {mark} ({', '.join(ids)}) is not contíguo in tasks.md — "
                    "tasks of one batch must be adjacent in file order; reorder or unmark",
                )
            )
    return out
