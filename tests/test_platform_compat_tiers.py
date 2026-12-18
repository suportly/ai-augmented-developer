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
    return " ".join(doc[start : doc.find("\n\n", at)].split())


def test_doc_note_cites_targets_levels_and_table() -> None:
    note = _tier_note()
    for target in ("Antigravity", "Codex", "Gemini CLI", "OpenCode"):
        assert target in note
    for level in ("barato", "intermediário", "capaz"):
        assert level in note
    assert "Claude Code" in note
    assert "recomendação textual" in note
    assert "skills/implement/references/model-tiers.md" in note
    assert "nível não altera o agent instalado" in note
    assert "model: sonnet" in note
    assert "não foi conferido" in note
    assert "o agent instalado não muda" not in note


def test_antigravity_still_drops_model_and_tools() -> None:
    source = (ROOT / "agents" / "implementer.md").read_text(encoding="utf-8")
    fm = _frontmatter(antigravity.render_target("agent", "implementer", source))
    assert "model" not in fm
    assert "tools" not in fm


def test_code_reviewer_keeps_model_sonnet() -> None:
    # implementer já é coberto por test_implementer_agent.py; o code-reviewer não.
    text = (ROOT / "agents" / "code-reviewer.md").read_text(encoding="utf-8")
    assert _frontmatter(text)["model"] == "sonnet"
