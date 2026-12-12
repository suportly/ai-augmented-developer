"""Deterministic spec lint (spec 0038, ADR-8).

Pure functions: the text of the spec (and, optionally, of the spec template)
come in as arguments; nothing here reads the environment or the filesystem.
Callers (``preflight``, T016) locate the template with
``paths.templates_dir()`` and pass its text, or pass ``None`` when the
framework is not found, in which case only the empty-body check runs.

Items are :class:`aiadev.preflight.PreflightIssue`, so ``preflight`` can
extend its own list with the result. ``preflight`` must therefore import this
module lazily (inside ``check``), as it already does for ``pipeline_state``;
a top-level import there would be circular.
"""
from __future__ import annotations

import re

from .preflight import PreflightIssue

# Sections whose body must carry real content (ADR-8). The rest of the spec
# anchors (Clarifications, Data touched, Out-of-band effects, Open risks,
# Traceability) may legitimately stay empty.
REQUIRED_SECTIONS: tuple[str, ...] = (
    "Problem",
    "Users and stakeholders",
    "Success criteria",
    "Non-goals",
    "User stories",
)

_OPEN = "<!--"
_CLOSE = "-->"
_ANCHOR = re.compile(r"^\s*section:\s*(.+?)\s*$", re.S)
_HEADING = re.compile(r"^#{1,6}[ \t].*(?:\n|\Z)", re.M)
_LIST_MARKER_ONLY = re.compile(r"^[ \t]*(?:[-*+]|\d+[.)])[ \t\r]*$", re.M)


def _top_level_comments(text: str) -> list[tuple[int, int, str]]:
    """Return ``(start, end, inner)`` for each top-level HTML comment.

    Nesting-aware: a comment whose text contains ``<!-- ... -->`` (as the spec
    template's own explanatory comment does) ends at the matching ``-->``, not
    the first one. An opener with no matching closer is left as literal text.
    """
    found: list[tuple[int, int, str]] = []
    pos = 0
    while True:
        start = text.find(_OPEN, pos)
        if start == -1:
            return found
        depth = 1
        cursor = start + len(_OPEN)
        end = -1
        while depth:
            nxt_open = text.find(_OPEN, cursor)
            nxt_close = text.find(_CLOSE, cursor)
            if nxt_close == -1:
                break
            if nxt_open != -1 and nxt_open < nxt_close:
                depth += 1
                cursor = nxt_open + len(_OPEN)
            else:
                depth -= 1
                cursor = nxt_close + len(_CLOSE)
                if depth == 0:
                    end = cursor
        if end == -1:
            pos = start + len(_OPEN)
            continue
        found.append((start, end, text[start + len(_OPEN) : end - len(_CLOSE)]))
        pos = end


def _strip_comments(text: str) -> str:
    out: list[str] = []
    last = 0
    for start, end, _ in _top_level_comments(text):
        out.append(text[last:start])
        last = end
    out.append(text[last:])
    return "".join(out)


def _normalise(body: str) -> str:
    """Comments, the heading line, empty list markers and whitespace removed."""
    body = _strip_comments(body)
    body = _HEADING.sub("", body, count=1) if body.lstrip().startswith("#") else body
    body = _LIST_MARKER_ONLY.sub("", body)
    return " ".join(body.split())


def _starts_its_line(text: str, start: int) -> bool:
    """True when only whitespace precedes ``start`` on its line.

    An anchor quoted in the middle of a sentence is prose, not a section start.
    """
    return not text[text.rfind("\n", 0, start) + 1 : start].strip()


def section_bodies(text: str) -> dict[str, str]:
    """Map each ``<!-- section: X -->`` anchor to its normalised body.

    The body runs to the next anchor. Normalisation (see ``_normalise``) is the
    same for spec and template, so the two can be compared directly.
    """
    anchors = [
        (m.group(1), start, end)
        for start, end, inner in _top_level_comments(text)
        if (m := _ANCHOR.match(inner)) and _starts_its_line(text, start)
    ]
    bodies: dict[str, str] = {}
    for index, (name, _, end) in enumerate(anchors):
        stop = anchors[index + 1][1] if index + 1 < len(anchors) else len(text)
        bodies.setdefault(name, _normalise(text[end:stop]))
    return bodies


def check_required_sections(
    spec_text: str, template_text: str | None = None
) -> list[PreflightIssue]:
    """Abort items for required sections that are empty or still template text.

    A missing anchor is not reported here (``preflight`` already does). Without
    ``template_text`` only the empty-body check runs.
    """
    spec_bodies = section_bodies(spec_text)
    template_bodies = section_bodies(template_text) if template_text is not None else {}
    issues: list[PreflightIssue] = []
    for name in REQUIRED_SECTIONS:
        if name not in spec_bodies:
            continue
        body = spec_bodies[name]
        if not body:
            reason = "is empty"
        elif name in template_bodies and body == template_bodies[name]:
            reason = "is still the template text"
        else:
            continue
        issues.append(
            PreflightIssue(f"pre-flight: spec.md section {name!r} {reason}")
        )
    return issues


def lint_spec(spec_text: str, template_text: str | None = None) -> list[PreflightIssue]:
    """All spec lint rules; later tasks (T013, T014) add theirs here."""
    return check_required_sections(spec_text, template_text)
