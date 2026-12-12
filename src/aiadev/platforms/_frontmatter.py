"""Frontmatter helpers shared by the OpenCode, Gemini and Antigravity handlers.

The three handlers drop or rewrite keys of a markdown file's YAML frontmatter
(``paths`` of a rule, ``tools`` and ``model`` of an agent). They share the
split, the join and :func:`drop_frontmatter_keys`, so the bytes they write
change in one place only (spec 0038, ADR-3 and ADR-16).
"""
from __future__ import annotations

from typing import Iterable

import yaml


def split_rule_frontmatter(text: str) -> tuple[dict | None, str, bool]:
    """Split ``text`` into (frontmatter, body, had_trailing_newline).

    Returns ``(None, text, False)`` when there is no well-formed YAML
    frontmatter block, so callers can fall back to a pass-through.
    """
    lines = text.splitlines(keepends=True)
    if not lines or lines[0].strip() != "---":
        return None, text, False
    end_idx: int | None = None
    for idx in range(1, len(lines)):
        if lines[idx].strip() == "---":
            end_idx = idx
            break
    if end_idx is None:
        return None, text, False
    fm_text = "".join(lines[1:end_idx])
    try:
        parsed = yaml.safe_load(fm_text) or {}
    except yaml.YAMLError:
        return None, text, False
    if not isinstance(parsed, dict):
        return None, text, False
    body = "".join(lines[end_idx + 1 :])
    return parsed, body, text.endswith("\n")


def join_rule_frontmatter(frontmatter: dict, body: str, has_trailing_newline: bool) -> str:
    dumped = yaml.safe_dump(frontmatter, sort_keys=False, default_flow_style=False)
    rendered = f"---\n{dumped}---\n{body}"
    if has_trailing_newline and not rendered.endswith("\n"):
        rendered += "\n"
    return rendered


def drop_frontmatter_keys(
    text: str, keys: Iterable[str], *, rewrite_always: bool = False
) -> str:
    """Remove ``keys`` from the frontmatter of ``text``, if any is present.

    Text with no well-formed frontmatter, or whose frontmatter has none of the
    keys, is returned unchanged (byte-identical). ``rewrite_always`` re-dumps
    the frontmatter even when no key was dropped: the Antigravity agent handler
    has always done so, and its output must not change.
    """
    dropped = frozenset(keys)
    frontmatter, body, trailing = split_rule_frontmatter(text)
    if frontmatter is None or (not rewrite_always and dropped.isdisjoint(frontmatter)):
        return text
    kept = {k: v for k, v in frontmatter.items() if k not in dropped}
    return join_rule_frontmatter(kept, body, trailing)
