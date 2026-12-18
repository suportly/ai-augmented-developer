"""T008 (spec 0040, cl-1): nível como recomendação textual nos alvos sem resolução."""

from __future__ import annotations

import pathlib

import yaml

from aiadev.platforms import antigravity

ROOT = pathlib.Path(__file__).resolve().parent.parent


def _frontmatter(text: str) -> dict:
    return yaml.safe_load(text.split("---\n", 2)[1])


def _tier_note() -> str:
    doc = (ROOT / "docs" / "platform-compat.md").read_text(encoding="utf-8")
    at = doc.find("model-tiers.md")
    assert at != -1, "nota de níveis ausente em docs/platform-compat.md"
    start = doc.rfind("\n- ", 0, at)
    return doc[start : doc.find("\n\n", at)]


def test_doc_note_cites_targets_levels_and_table() -> None:
    note = _tier_note()
    for target in ("Antigravity", "Codex", "Gemini CLI", "OpenCode"):
        assert target in note
    for level in ("barato", "intermediário", "capaz"):
        assert level in note
    assert "Claude Code" in note
    assert "recomendação textual" in note
    assert "skills/implement/references/model-tiers.md" in note


def test_antigravity_still_drops_model_and_tools() -> None:
    source = (ROOT / "agents" / "implementer.md").read_text(encoding="utf-8")
    fm = _frontmatter(antigravity.render_target("agent", "implementer", source))
    assert "model" not in fm
    assert "tools" not in fm


def test_source_agents_keep_model_sonnet() -> None:
    for name in ("implementer", "code-reviewer"):
        text = (ROOT / "agents" / f"{name}.md").read_text(encoding="utf-8")
        assert _frontmatter(text)["model"] == "sonnet"
