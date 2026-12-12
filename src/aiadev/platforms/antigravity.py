"""Antigravity platform handler.

Antigravity reads the root ``AGENTS.md`` natively (no wrapper file) and
looks for project artifacts under ``.agents/``: skills in
``.agents/skills/<name>/SKILL.md``, subagents in ``.agents/agents/<name>.md``,
rules in ``.agents/rules/<name>.md`` and MCP servers in
``.agents/mcp_config.json``. At user scope the same four kinds live under
``~/.gemini/config/``. ``constitution.md`` at the root is shared across
every platform.

Antigravity has no commands directory (each skill already becomes a
``/<name>`` entry), so :func:`role_supported` refuses the ``command``
role and the install engine skips it (spec 0038, ADR-1 and ADR-2).

:func:`render_target` adapts the Claude-flavoured sources to what the
Antigravity CLI loads (ADR-3): agents lose ``tools`` and ``model`` (their
values are Claude names; an unknown tool may hang the subagent), rules
gain the mandatory ``trigger`` frontmatter, and MCP servers become
``.agents/mcp_config.json``.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Iterator, Literal, Tuple

from ..mcp import MCP_ARTIFACT_NAME, MCP_SOURCE_FILENAME, load_servers_from_text
from .gemini import (
    _gemini_mcp_entry,
    _join_rule_frontmatter,
    _split_rule_frontmatter,
)

ArtifactRole = Literal[
    "agent_file", "constitution", "skill", "command", "agent", "rule", "mcp"
]
ArtifactTuple = Tuple[ArtifactRole, str, Path]

_USER_SCOPE_ROLES = ("skill", "agent", "rule", "mcp")


def role_supported(role: ArtifactRole) -> bool:
    """Antigravity has no place for commands; every other role installs."""
    return role != "command"


def install_notes() -> Tuple[str, ...]:
    """Limitations of this target, printed by ``aiadev install`` (ADR-4)."""
    return (
        "Antigravity has no commands directory, so commands are not installed; "
        "each skill is invoked as `/<skill-name>` (there is no `/aia:<name>`).",
        ".agents/skills/ is also read by other agents (OpenCode, Cursor/Grok "
        "Build): installing two targets in one project shows the skills twice.",
        "Agents are written without `tools` and `model`: Antigravity uses its "
        "own tool and model names.",
    )


def user_scope_supported(role: ArtifactRole) -> bool:
    return role in _USER_SCOPE_ROLES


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
    if role == "command":
        raise ValueError("role 'command' is not supported by the antigravity platform")
    if role in _USER_SCOPE_ROLES:
        if not name:
            raise ValueError(f"{role} artifact requires a non-empty name")
        base = (
            install_root / ".gemini" / "config"
            if scope == "user"
            else install_root / ".agents"
        )
        if role == "skill":
            return base / "skills" / name / "SKILL.md"
        if role == "agent":
            return base / "agents" / f"{name}.md"
        if role == "rule":
            return base / "rules" / f"{name}.md"
        return base / "mcp_config.json"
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

    # No commands: Antigravity has no commands directory (ADR-2).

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


# Frontmatter keys of an agent source that carry Claude-only values.
_AGENT_DROPPED_KEYS = ("tools", "model")


def render_target(role: ArtifactRole, name: str, source_text: str) -> str:
    """Hook called by the engine after variable substitution.

    ``agent`` -> frontmatter without ``tools`` and ``model``.
    ``rule``  -> frontmatter with ``trigger`` (``glob`` + ``globs`` when the
                 source has ``paths``, ``always_on`` otherwise).
    ``mcp``   -> JSON with the ``mcpServers`` key.
    Other roles pass through unchanged.
    """
    if role == "agent":
        return _render_agent(source_text)
    if role == "rule":
        return _render_rule(source_text)
    if role == "mcp":
        return _render_mcp(name, source_text)
    return source_text


def _render_agent(source_text: str) -> str:
    frontmatter, body, trailing = _split_rule_frontmatter(source_text)
    if frontmatter is None:
        return source_text
    kept = {k: v for k, v in frontmatter.items() if k not in _AGENT_DROPPED_KEYS}
    return _join_rule_frontmatter(kept, body, trailing)


def _render_rule(source_text: str) -> str:
    # Antigravity silently discards a rule file that has no frontmatter.
    frontmatter, body, trailing = _split_rule_frontmatter(source_text)
    if frontmatter is None:
        frontmatter, body, trailing = {}, source_text, source_text.endswith("\n")
    paths = frontmatter.get("paths")
    if isinstance(paths, str):
        paths = [paths]
    rest = {k: v for k, v in frontmatter.items() if k not in ("paths", "trigger")}
    if paths:
        head = {"trigger": "glob", "globs": ",".join(str(p) for p in paths)}
    else:
        head = {"trigger": "always_on"}
    return _join_rule_frontmatter({**head, **rest}, body, trailing)


def _render_mcp(name: str, source_text: str) -> str:
    servers = load_servers_from_text(source_text, label=f".agents/mcp_config.json[{name}]")
    payload = {"mcpServers": {s.name: _gemini_mcp_entry(s) for s in servers}}
    return json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
