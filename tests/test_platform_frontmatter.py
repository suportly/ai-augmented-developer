"""``drop_frontmatter_keys``: the one place the OpenCode, Gemini and Antigravity
handlers drop keys from a markdown file's frontmatter (spec 0038, T031)."""
from __future__ import annotations

import pytest

from aiadev.platforms._frontmatter import drop_frontmatter_keys

SOURCE = "---\nname: a\ntools: Read, Grep\nmodel: sonnet\n---\nBody.\n"


def test_drops_only_the_named_keys_and_keeps_the_body() -> None:
    out = drop_frontmatter_keys(SOURCE, ("tools", "model"))
    assert out == "---\nname: a\n---\nBody.\n"


@pytest.mark.parametrize(
    "text",
    [
        "no frontmatter\n",
        "---\nname: a\n---\nBody.\n",  # none of the keys present
        "---\nname: a\ntools: x\nbody, never closed\n",
        "---\n: : [\n---\nbody\n",  # malformed YAML
        "---\n- a\n---\nbody\n",  # frontmatter is not a mapping
    ],
)
def test_text_without_the_keys_is_returned_byte_identical(text: str) -> None:
    assert drop_frontmatter_keys(text, ("tools", "model")) == text


def test_trailing_newline_state_is_kept() -> None:
    assert drop_frontmatter_keys("---\ntools: x\n---\nBody", ("tools",)).endswith("Body")


def test_rewrite_always_normalises_even_when_no_key_is_dropped() -> None:
    assert drop_frontmatter_keys("---\n---\nbody\n", ("tools",)) == "---\n---\nbody\n"
    assert (
        drop_frontmatter_keys("---\n---\nbody\n", ("tools",), rewrite_always=True)
        == "---\n{}\n---\nbody\n"
    )
