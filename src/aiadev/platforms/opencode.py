"""OpenCode platform handler.

Writes ``AGENTS.md`` at the project root (shared convention with Cursor
and Codex) and places skills under ``.opencode/skills/<skill-name>/SKILL.md``.
``constitution.md`` at the root is shared across every platform.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Iterator, Literal, Tuple

import yaml

from ..mcp import MCP_ARTIFACT_NAME, MCP_SOURCE_FILENAME, load_servers_from_text

ArtifactRole = Literal[
    "agent_file", "constitution", "skill", "command", "agent", "rule", "mcp"
]
ArtifactTuple = Tuple[ArtifactRole, str, Path]


def install_notes() -> Tuple[str, ...]:
    """Limitations of this target, printed by ``aiadev install`` (ADR-5)."""
    return (
        ".opencode/rules/ is not read automatically by OpenCode. List the files "
        'in the `instructions` array of opencode.json, for example '
        '"instructions": [".opencode/rules/*.md"].',
        "Commands live in a subdirectory, so they are invoked as "
        "`/aia/<name>`, not `/aia:<name>`.",
        "Agents are written without the `tools` field because OpenCode rejects "
        "the Claude Code list format and refuses the whole configuration, so "
        "reviewer agents are not restricted to read-only tools on OpenCode.",
    )


def user_scope_supported(role: ArtifactRole) -> bool:
    return role in ("skill", "command", "agent", "rule", "mcp")


def resolve_target(
    role: ArtifactRole,
    name: str,
    install_root: Path,
    *,
    scope: str = "project",
) -> Path:
    if scope == "user" and not user_scope_supported(role):
        raise ValueError(
            f"role {role!r} is not installable at user scope; engine should filter first"
        )
    if role == "agent_file":
        return install_root / "AGENTS.md"
    if role == "constitution":
        return install_root / "constitution.md"
    if role == "skill":
        if not name:
            raise ValueError("skill artifact requires a non-empty name")
        return install_root / ".opencode" / "skills" / name / "SKILL.md"
    if role == "command":
        if not name:
            raise ValueError("command artifact requires a non-empty name")
        return install_root / ".opencode" / "commands" / "aia" / f"{name}.md"
    if role == "agent":
        if not name:
            raise ValueError("agent artifact requires a non-empty name")
        return install_root / ".opencode" / "agents" / f"{name}.md"
    if role == "rule":
        if not name:
            raise ValueError("rule artifact requires a non-empty name")
        return install_root / ".opencode" / "rules" / f"{name}.md"
    if role == "mcp":
        if not name:
            raise ValueError("mcp artifact requires a non-empty name")
        # OpenCode reads MCP servers from ``opencode.json`` at the
        # project root under the top-level ``mcp`` key.
        return install_root / "opencode.json"
    raise ValueError(f"unknown artifact role: {role!r}")


def iter_preset_artifacts(preset_root: Path) -> Iterator[ArtifactTuple]:
    agent = preset_root / "CLAUDE.md"
    if agent.is_file():
        yield ("agent_file", "", agent)

    constitution = preset_root / "constitution.md"
    if constitution.is_file():
        yield ("constitution", "", constitution)

    rules_dir = preset_root / "rules"
    if rules_dir.is_dir():
        for entry in sorted(rules_dir.iterdir()):
            if entry.is_file() and entry.suffix == ".md":
                yield ("rule", entry.stem, entry)

    commands_dir = preset_root / "commands"
    if commands_dir.is_dir():
        for entry in sorted(commands_dir.iterdir()):
            if entry.is_file() and entry.suffix == ".md":
                yield ("command", entry.stem, entry)

    agents_dir = preset_root / "agents"
    if agents_dir.is_dir():
        for entry in sorted(agents_dir.iterdir()):
            if entry.is_file() and entry.suffix == ".md":
                yield ("agent", entry.stem, entry)

    skills_dir = preset_root / "skills"
    if skills_dir.is_dir():
        for entry in sorted(skills_dir.iterdir()):
            if not entry.is_dir():
                continue
            skill_file = entry / "SKILL.md"
            if skill_file.is_file():
                yield ("skill", entry.name, skill_file)

    mcps_file = preset_root / MCP_SOURCE_FILENAME
    if mcps_file.is_file():
        yield ("mcp", MCP_ARTIFACT_NAME, mcps_file)


def render_target(role: ArtifactRole, name: str, source_text: str) -> str:
    """Convert canonical ``mcps.yaml`` into OpenCode's ``opencode.json``.

    OpenCode's MCP schema: ``mcp.<name> = {type, command: [exe, ...args], environment, enabled}``.
    We emit ``type: "local"`` and ``enabled: true`` for every server —
    those are the only settings the canonical ``mcps.yaml`` currently
    models.
    """
    if role == "mcp":
        servers = load_servers_from_text(source_text, label=f"opencode.json[{name}]")
        payload = {
            "$schema": "https://opencode.ai/config.json",
            "mcp": {s.name: _opencode_mcp_entry(s) for s in servers},
        }
        return json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    if role == "rule":
        return _strip_rule_paths(source_text)
    if role == "agent":
        return _strip_agent_tools(source_text)
    return source_text


def _strip_agent_tools(source_text: str) -> str:
    """Remove the ``tools`` key from an agent's frontmatter, if present.

    ADR-16 of specs/0038-post-radar-evolution: OpenCode expects ``tools`` to be
    an object, and the Claude Code string form (``Read, Glob, Grep``) makes it
    reject the whole configuration. Agents without ``tools`` pass through
    byte-identical.
    """
    frontmatter, body, trailing = _split_rule_frontmatter(source_text)
    if frontmatter is None or "tools" not in frontmatter:
        return source_text
    kept = {k: v for k, v in frontmatter.items() if k != "tools"}
    return _join_rule_frontmatter(kept, body, trailing)


def _strip_rule_paths(source_text: str) -> str:
    """Remove the ``paths:`` key from a rule's frontmatter, if present.

    Story 2 sc2 of specs/0016-agent-skills-interop (ADR-6): OpenCode's
    runtime does not support conditional/paths-scoped rules, so the
    ``paths:`` key is stripped from the installed frontmatter. Rules
    without ``paths:`` pass through byte-identical (opt-in feature; no
    glob evaluation happens here or anywhere in aiadev).
    """
    frontmatter, body, has_trailing_newline = _split_rule_frontmatter(source_text)
    if frontmatter is None or "paths" not in frontmatter:
        return source_text
    updated = {k: v for k, v in frontmatter.items() if k != "paths"}
    return _join_rule_frontmatter(updated, body, has_trailing_newline)


def _split_rule_frontmatter(text: str) -> tuple[dict | None, str, bool]:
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


def _join_rule_frontmatter(frontmatter: dict, body: str, has_trailing_newline: bool) -> str:
    dumped = yaml.safe_dump(frontmatter, sort_keys=False, default_flow_style=False)
    rendered = f"---\n{dumped}---\n{body}"
    if has_trailing_newline and not rendered.endswith("\n"):
        rendered += "\n"
    return rendered


def _opencode_mcp_entry(server) -> dict:
    entry: dict = {
        "type": "local",
        "command": [server.command, *server.args],
        "enabled": True,
    }
    if server.env:
        entry["environment"] = dict(server.env)
    return entry
