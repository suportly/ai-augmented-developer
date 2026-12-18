"""Reader for tasks.md: Depends on, Files and Batch per task.

Pure parsing; the only I/O is ``read_tasks``. Status grammar lives in
``tasks_status.py`` and is not handled here.

Batch representation: ``batch_raw`` is the field text as written (None when
absent or a dash); ``batch`` is its first mark (``B1``...) or None. A value
with several marks keeps all of them in ``batch_raw`` so the preflight can
refuse it.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

_HEADING = re.compile(r"^###\s+(T\d+)\s*[—–-]\s*(.*?)\s*$")
_FIELD = re.compile(r"^- \*\*([^*]+?):\*\*\s*(.*?)\s*$")
_FILE_ITEM = re.compile(r"^\s*-\s+(create|modify|test):\s*`?([^`\s]+)`?\s*$")
_ID = re.compile(r"T\d+")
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
                current.depends_on = [] if value in _DASHES else _ID.findall(value)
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
    return tasks


def read_tasks(path: str | Path) -> list[TaskNode]:
    return parse_tasks(Path(path).read_text(encoding="utf-8"))


def unknown_dependencies(tasks: list[TaskNode]) -> list[tuple[str, str]]:
    known = {t.id for t in tasks}
    return [(t.id, d) for t in tasks for d in t.depends_on if d not in known]
