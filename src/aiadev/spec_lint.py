"""Deterministic spec lint (spec 0038, ADR-8).

Pure functions: the text of the spec (and, optionally, of the spec template,
and the vague-qualifier lists) come in as arguments; the rules read neither
the environment nor the filesystem. The one function that does is
:func:`load_vague_qualifiers`, kept apart and named for it.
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
from bisect import bisect_right
from pathlib import Path
from typing import Callable, Mapping, Sequence

from . import customization, paths
from .preflight import PreflightIssue, _language_of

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


def _section_spans(text: str) -> dict[str, tuple[int, int]]:
    """Map each ``<!-- section: X -->`` anchor to its body ``(start, end)`` offsets.

    The first anchor of a name wins; a body runs to the next anchor.
    """
    anchors = [
        (m.group(1), start, end)
        for start, end, inner in _top_level_comments(text)
        if (m := _ANCHOR.match(inner)) and _starts_its_line(text, start)
    ]
    spans: dict[str, tuple[int, int]] = {}
    for index, (name, _, end) in enumerate(anchors):
        stop = anchors[index + 1][1] if index + 1 < len(anchors) else len(text)
        spans.setdefault(name, (end, stop))
    return spans


def _raw_section_bodies(text: str) -> dict[str, str]:
    """Map each ``<!-- section: X -->`` anchor to its raw body (first anchor wins).

    The body keeps its comments, line breaks and indentation, which per-line
    rules (stories, scenarios) need.
    """
    return {name: text[a:b] for name, (a, b) in _section_spans(text).items()}


def _mask_comments(text: str) -> str:
    """``text`` with each top-level comment blanked, newlines kept.

    Same length and same line numbering as the input, so offsets and line
    counts computed on the result are valid for the original.
    """
    out: list[str] = []
    last = 0
    for start, end, _ in _top_level_comments(text):
        out.append(text[last:start])
        out.append(re.sub(r"[^\n]", " ", text[start:end]))
        last = end
    out.append(text[last:])
    return "".join(out)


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


def _story_blocks(body: str) -> list[tuple[int, str, int]]:
    """``(story number, text after its heading line, its first line index)``.

    One block per ``### Story N``; the line index is relative to ``body``.
    """
    heads = list(_STORY_HEADING.finditer(body))
    blocks: list[tuple[int, str, int]] = []
    for index, head in enumerate(heads):
        line_end = body.find("\n", head.end())
        start = len(body) if line_end == -1 else line_end + 1
        stop = len(body)
        for nxt in _ANY_HEADING_1_3.finditer(body, start):
            stop = nxt.start()
            break
        blocks.append((int(head.group(1)), body[start:stop], body.count("\n", 0, start)))
    return blocks


Located = list[tuple[int, str]]  # (line index, text) pieces of one passage


def _scenarios_of(story_body: str) -> list[tuple[int, Located]]:
    """Numbered top-level items under the story's "Acceptance scenarios" label.

    Deeper-indented lines and lines glued to an item continue it; the list ends
    at a heading or at an unindented, non-numbered paragraph after a blank line.
    Each scenario is its number plus its pieces tagged with their line index in
    ``story_body``.
    """
    lines = story_body.splitlines()
    start = next((i + 1 for i, ln in enumerate(lines) if _SCENARIOS_LABEL.match(ln)), None)
    if start is None:
        return []
    scenarios: list[tuple[int, Located]] = []
    base: int | None = None
    blank_before = False
    for offset, line in enumerate(lines[start:], start):
        if not line.strip():
            blank_before = True
            continue
        if _ANY_HEADING.match(line.lstrip()) and not line[:1].isspace():
            break
        item = _NUMBERED_ITEM.match(line)
        indent = len(line) - len(line.lstrip())
        if item and (base is None or indent <= base):
            base = indent if base is None else base
            scenarios.append((int(item.group(2)), [(offset, item.group(3) or "")]))
        elif scenarios:
            if indent <= (base or 0) and blank_before:
                break
            scenarios[-1][1].append((offset, line.strip()))
        blank_before = False
    return scenarios


def _located_scenarios(spec_text: str) -> list[tuple[int, list[tuple[int, Located]]]]:
    """Like :func:`story_scenarios`, with each scenario as 1-based spec-line pieces."""
    span = _section_spans(spec_text).get("User stories")
    if span is None:
        return []
    body = _mask_comments(spec_text[span[0] : span[1]])
    first_line = spec_text.count("\n", 0, span[0]) + 1
    return [
        (
            number,
            [
                (n, [(first_line + offset + at, piece) for at, piece in pieces])
                for n, pieces in _scenarios_of(story)
            ],
        )
        for number, story, offset in _story_blocks(body)
    ]


def story_scenarios(spec_text: str) -> list[tuple[int, list[tuple[int, str]]]]:
    """``(story number, [(scenario number, text), ...])`` from the User stories section.

    Comments are ignored. Empty when the section is absent.
    """
    return [
        (
            story,
            [
                (n, " ".join(" ".join(piece for _, piece in pieces).split()))
                for n, pieces in scenarios
            ],
        )
        for story, scenarios in _located_scenarios(spec_text)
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


# --- vague qualifiers (ADR-10) ---------------------------------------------

VagueQualifiers = Mapping[str, Sequence[str]]

_VAGUE_BASE_REL = Path("lint") / "vague-qualifiers.toml"
_VAGUE_TABLE = ("lint", "vague_qualifiers")
_SENTENCE_END = re.compile(
    r"(?<=[.!?;])\s+"  # end of a sentence
    r"|\n(?=[ \t]*(?:[-*+]|\d+[.)])[ \t])"  # next list item
    r"|\n[ \t]*\n"  # blank line
)
_LEADING_MARKER = re.compile(r"(?:[-*+]|\d+[.)])[ \t]+")
_HEADING_LINE = re.compile(r"^[ \t]*#{1,6}[ \t]")


def load_vague_qualifiers(
    project_dir: Path | None = None, *, framework_root: Path | None = None
) -> dict[str, list[str]] | None:
    """Resolve the vague-qualifier lists for a project (ADR-10). Reads files.

    Layers, by :func:`aiadev.customization.resolve`: the framework's
    ``templates/lint/vague-qualifiers.toml`` < ``<project_dir>/_aiadev/team.toml``
    < ``<project_dir>/_aiadev/user.toml``, all under the table
    ``[lint.vague_qualifiers]``. A list in an upper layer replaces the lower one
    for that language whole.

    Returns ``{language: [terms]}``, or ``None`` when the base file cannot be
    found (framework not located, or file absent) so the caller can skip the
    check with a note. A malformed TOML layer raises ``ValueError`` annotated
    with ``file:line`` (the ``customization`` contract).
    """
    try:
        base = paths.templates_dir(framework_root) / _VAGUE_BASE_REL
    except paths.FrameworkNotFound:
        return None
    if not base.is_file():
        return None
    config = (project_dir or Path.cwd()) / "_aiadev"
    merged = customization.resolve(base, config / "team.toml", config / "user.toml")
    for key in _VAGUE_TABLE:
        merged = merged.get(key, {}) if isinstance(merged, dict) else {}
    if not isinstance(merged, dict):  # a scalar where the table should be
        return None
    return {
        str(language): [term for term in terms if isinstance(term, str)]
        for language, terms in merged.items()
        if isinstance(terms, list)
    }


def _passages(spec_text: str) -> list[Located]:
    """Success-criteria lines and each acceptance scenario, as 1-based spec lines."""
    passages: list[Located] = []
    span = _section_spans(spec_text).get("Success criteria")
    if span is not None:
        body = _mask_comments(spec_text[span[0] : span[1]])
        first_line = spec_text.count("\n", 0, span[0]) + 1
        passages.append(
            [
                (first_line + offset, line)
                for offset, line in enumerate(body.split("\n"))
                if not _HEADING_LINE.match(line)
            ]
        )
    for _, scenarios in _located_scenarios(spec_text):
        passages.extend(pieces for _, pieces in scenarios)
    return passages


def _sentences(passage: Located) -> tuple[list[tuple[int, str]], Callable[[int], int]]:
    """Sentences of ``passage`` as ``(offset, text)``, plus offset -> spec line.

    Offsets index the passage's lines joined with newlines.
    """
    joined = "\n".join(text for _, text in passage)
    starts = [0]
    for _, text in passage[:-1]:
        starts.append(starts[-1] + len(text) + 1)

    def line_at(offset: int) -> int:
        return passage[bisect_right(starts, offset) - 1][0]

    out: list[tuple[int, str]] = []
    cursor = 0
    for boundary in [*_SENTENCE_END.finditer(joined), None]:
        end = len(joined) if boundary is None else boundary.start()
        chunk = joined[cursor:end]
        at = cursor + len(chunk) - len(chunk.lstrip())
        marker = _LEADING_MARKER.match(joined, at, end)
        at = marker.end() if marker else at
        if joined[at:end].strip():
            out.append((at, joined[at:end]))
        if boundary is not None:
            cursor = boundary.end()
    return out, line_at


def check_vague_qualifiers(
    spec_text: str, vague_qualifiers: VagueQualifiers | None
) -> list[PreflightIssue]:
    """Warnings (never aborts) for vague qualifiers with no number (ADR-10).

    Scope: the Success criteria section and the acceptance scenarios. A listed
    term, as a whole word and ignoring case, in a sentence with no digit gives
    one item naming the line. ``vague_qualifiers`` maps a language tag to its
    terms (see :func:`load_vague_qualifiers`); ``None`` (no base list), a spec
    with no ``Language`` header, or a language with no entry gives one note
    saying the check was skipped. An entry with an empty list turns the check
    off for that language without a note.
    """
    if vague_qualifiers is None:
        return [_skipped("no vague-qualifier list is available")]
    language = _language_of(spec_text)
    if not language:
        return [_skipped("the spec declares no Language header")]
    lowered = {key.lower(): terms for key, terms in vague_qualifiers.items()}
    if language.lower() not in lowered:
        return [
            _skipped(
                f"no list for language {language!r}; add one under "
                "[lint.vague_qualifiers] in _aiadev/team.toml"
            )
        ]
    terms = sorted({t for t in lowered[language.lower()] if t}, key=len, reverse=True)
    if not terms:
        return []
    pattern = re.compile(
        r"(?<!\w)(?:" + "|".join(re.escape(t) for t in terms) + r")(?!\w)", re.IGNORECASE
    )
    issues: list[PreflightIssue] = []
    for passage in _passages(spec_text):
        sentences, line_at = _sentences(passage)
        for offset, sentence in sentences:
            if re.search(r"\d", sentence):
                continue
            hits = list(pattern.finditer(sentence))
            if hits:
                line = line_at(offset + hits[0].start())
                found = dict.fromkeys(m.group(0).lower() for m in hits)
                quoted = ", ".join(repr(t) for t in found)
                issues.append(
                    PreflightIssue(
                        f"pre-flight: spec.md line {line}: vague qualifier {quoted} "
                        "in a sentence with no number; quantify it or drop it",
                        would_abort=False,
                    )
                )
    return issues


def _skipped(reason: str) -> PreflightIssue:
    return PreflightIssue(
        f"pre-flight: spec.md vague-qualifier check skipped: {reason}", would_abort=False
    )


def lint_spec(
    spec_text: str,
    template_text: str | None = None,
    vague_qualifiers: VagueQualifiers | None = None,
) -> list[PreflightIssue]:
    """All spec lint rules.

    ``vague_qualifiers`` is the output of :func:`load_vague_qualifiers`; left as
    ``None`` the qualifier check is skipped with a note.
    """
    return [
        *check_required_sections(spec_text, template_text),
        *check_stories_and_scenarios(spec_text),
        *check_vague_qualifiers(spec_text, vague_qualifiers),
    ]
