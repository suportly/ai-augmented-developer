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


def _raw_section_bodies(text: str) -> dict[str, str]:
    """Map each ``<!-- section: X -->`` anchor to its raw body (first anchor wins).

    The body runs to the next anchor and keeps its comments, line breaks and
    indentation, which per-line rules (stories, scenarios) need.
    """
    anchors = [
        (m.group(1), start, end)
        for start, end, inner in _top_level_comments(text)
        if (m := _ANCHOR.match(inner)) and _starts_its_line(text, start)
    ]
    bodies: dict[str, str] = {}
    for index, (name, _, end) in enumerate(anchors):
        stop = anchors[index + 1][1] if index + 1 < len(anchors) else len(text)
        bodies.setdefault(name, text[end:stop])
    return bodies


def section_bodies(text: str) -> dict[str, str]:
    """Map each ``<!-- section: X -->`` anchor to its normalised body.

    The body runs to the next anchor. Normalisation (see ``_normalise``) is the
    same for spec and template, so the two can be compared directly.
    """
    return {name: _normalise(body) for name, body in _raw_section_bodies(text).items()}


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


_STORY_HEADING = re.compile(r"^#{1,3}[ \t]+Story[ \t]+(\d+)\b", re.M)
_ANY_HEADING_1_3 = re.compile(r"^#{1,3}[ \t]", re.M)
_ANY_HEADING = re.compile(r"^#{1,6}[ \t]")
_SCENARIOS_LABEL = re.compile(
    r"^[\s#*_]*(?:acceptance[ \t]+scenarios|cen[aá]rios[ \t]+de[ \t]+aceit(?:e|a[cç][aã]o))\b",
    re.I,
)
_NUMBERED_ITEM = re.compile(r"^([ \t]*)(\d+)[.)](?:[ \t]+(.*))?$")
_GIVEN = re.compile(r"\b(?:given|dado)\b", re.I)
_WHEN = re.compile(r"\b(?:when|quando)\b", re.I)
_THEN = re.compile(r"\b(?:then|ent[aã]o)\b", re.I)
MIN_SCENARIOS = 3


def _story_blocks(body: str) -> list[tuple[int, str]]:
    """``(story number, text after its heading line)`` for each ``### Story N``."""
    heads = list(_STORY_HEADING.finditer(body))
    blocks: list[tuple[int, str]] = []
    for index, head in enumerate(heads):
        line_end = body.find("\n", head.end())
        start = len(body) if line_end == -1 else line_end + 1
        stop = len(body)
        for nxt in _ANY_HEADING_1_3.finditer(body, start):
            stop = nxt.start()
            break
        blocks.append((int(head.group(1)), body[start:stop]))
    return blocks


def _scenarios_of(story_body: str) -> list[tuple[int, str]]:
    """Numbered top-level items under the story's "Acceptance scenarios" label.

    Deeper-indented lines and lines glued to an item continue it; the list ends
    at a heading or at an unindented, non-numbered paragraph after a blank line.
    """
    lines = story_body.splitlines()
    start = next((i + 1 for i, ln in enumerate(lines) if _SCENARIOS_LABEL.match(ln)), None)
    if start is None:
        return []
    scenarios: list[tuple[int, list[str]]] = []
    base: int | None = None
    blank_before = False
    for line in lines[start:]:
        if not line.strip():
            blank_before = True
            if scenarios:
                scenarios[-1][1].append("")
            continue
        if _ANY_HEADING.match(line.lstrip()) and not line[:1].isspace():
            break
        item = _NUMBERED_ITEM.match(line)
        indent = len(line) - len(line.lstrip())
        if item and (base is None or indent <= base):
            base = indent if base is None else base
            scenarios.append((int(item.group(2)), [item.group(3) or ""]))
        elif scenarios:
            if indent <= (base or 0) and blank_before:
                break
            scenarios[-1][1].append(line.strip())
        blank_before = False
    return [(number, " ".join(" ".join(parts).split())) for number, parts in scenarios]


def story_scenarios(spec_text: str) -> list[tuple[int, list[tuple[int, str]]]]:
    """``(story number, [(scenario number, text), ...])`` from the User stories section.

    Comments are dropped before parsing. Empty when the section is absent.
    """
    body = _raw_section_bodies(spec_text).get("User stories")
    if body is None:
        return []
    return [
        (number, _scenarios_of(story))
        for number, story in _story_blocks(_strip_comments(body))
    ]


def _scenario_problem(text: str) -> str | None:
    """Why ``text`` is not a Given/When/Then scenario, or ``None`` when it is."""
    missing = [
        name
        for name, word in (("Given", _GIVEN), ("When", _WHEN), ("Then", _THEN))
        if not word.search(text)
    ]
    if missing:
        return "is missing " + ", ".join(missing)
    given = _GIVEN.search(text)
    when = _WHEN.search(text, given.end()) if given else None
    then = _THEN.search(text, when.end()) if when else None
    if not then:
        return "has Given, When and Then out of order"
    return None


def check_stories_and_scenarios(spec_text: str) -> list[PreflightIssue]:
    """Abort items for stories with < 3 scenarios or malformed scenarios (ADR-9).

    Only the User stories section is read; a missing section is not reported
    here (``check_required_sections`` and ``preflight`` cover it).
    """
    issues: list[PreflightIssue] = []
    for story, scenarios in story_scenarios(spec_text):
        if len(scenarios) < MIN_SCENARIOS:
            issues.append(
                PreflightIssue(
                    f"pre-flight: spec.md Story {story} has {len(scenarios)} acceptance "
                    f"scenario(s), minimum is {MIN_SCENARIOS}"
                )
            )
        for number, text in scenarios:
            problem = _scenario_problem(text)
            if problem:
                issues.append(
                    PreflightIssue(
                        f"pre-flight: spec.md Story {story} scenario {number} {problem}"
                    )
                )
    return issues


def lint_spec(spec_text: str, template_text: str | None = None) -> list[PreflightIssue]:
    """All spec lint rules; a later task (T014) adds the qualifier warning here."""
    return [
        *check_required_sections(spec_text, template_text),
        *check_stories_and_scenarios(spec_text),
    ]
