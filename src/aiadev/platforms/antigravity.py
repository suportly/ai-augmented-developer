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
"""
from __future__ import annotations

from pathlib import Path
from typing import Iterator, Literal, Tuple

from ..mcp import MCP_ARTIFACT_NAME, MCP_SOURCE_FILENAME

ArtifactRole = Literal[
    "agent_file", "constitution", "skill", "command", "agent", "rule", "mcp"
]
ArtifactTuple = Tuple[ArtifactRole, str, Path]

_USER_SCOPE_ROLES = ("skill", "agent", "rule", "mcp")


def role_supported(role: ArtifactRole) -> bool:
    """Antigravity has no place for commands; every other role installs."""
    return role != "command"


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
