"""Tests for :mod:`aiadev.platforms.antigravity` (paths and role support)."""
from __future__ import annotations

import pathlib

import pytest

from aiadev.platforms import antigravity

FIXTURES = pathlib.Path(__file__).parent / "fixtures" / "mini-preset"


class TestResolveTargetProject:
    def test_agent_file_is_root_agents_md(self, tmp_path: pathlib.Path) -> None:
        assert antigravity.resolve_target("agent_file", "", tmp_path) == tmp_path / "AGENTS.md"

    def test_constitution(self, tmp_path: pathlib.Path) -> None:
        assert antigravity.resolve_target("constitution", "", tmp_path) == (
            tmp_path / "constitution.md"
        )

    def test_skill(self, tmp_path: pathlib.Path) -> None:
        assert antigravity.resolve_target("skill", "hello", tmp_path) == (
            tmp_path / ".agents" / "skills" / "hello" / "SKILL.md"
        )

    def test_agent(self, tmp_path: pathlib.Path) -> None:
        assert antigravity.resolve_target("agent", "reviewer", tmp_path) == (
            tmp_path / ".agents" / "agents" / "reviewer.md"
        )

    def test_rule(self, tmp_path: pathlib.Path) -> None:
        assert antigravity.resolve_target("rule", "style", tmp_path) == (
            tmp_path / ".agents" / "rules" / "style.md"
        )

    def test_mcp(self, tmp_path: pathlib.Path) -> None:
        assert antigravity.resolve_target("mcp", "mcps", tmp_path) == (
            tmp_path / ".agents" / "mcp_config.json"
        )

    @pytest.mark.parametrize("role", ["skill", "agent", "rule", "mcp"])
    def test_empty_name_rejected(self, tmp_path: pathlib.Path, role: str) -> None:
        with pytest.raises(ValueError, match="non-empty name"):
            antigravity.resolve_target(role, "", tmp_path)  # type: ignore[arg-type]

    def test_unknown_role_rejected(self, tmp_path: pathlib.Path) -> None:
        with pytest.raises(ValueError, match="unknown artifact role"):
            antigravity.resolve_target("mystery", "x", tmp_path)  # type: ignore[arg-type]

    def test_command_has_no_target(self, tmp_path: pathlib.Path) -> None:
        with pytest.raises(ValueError, match="command"):
            antigravity.resolve_target("command", "plan", tmp_path)


class TestResolveTargetUser:
    def test_skill(self, tmp_path: pathlib.Path) -> None:
        assert antigravity.resolve_target("skill", "hello", tmp_path, scope="user") == (
            tmp_path / ".gemini" / "config" / "skills" / "hello" / "SKILL.md"
        )

    def test_agent(self, tmp_path: pathlib.Path) -> None:
        assert antigravity.resolve_target("agent", "reviewer", tmp_path, scope="user") == (
            tmp_path / ".gemini" / "config" / "agents" / "reviewer.md"
        )

    def test_rule(self, tmp_path: pathlib.Path) -> None:
        assert antigravity.resolve_target("rule", "style", tmp_path, scope="user") == (
            tmp_path / ".gemini" / "config" / "rules" / "style.md"
        )

    def test_mcp(self, tmp_path: pathlib.Path) -> None:
        assert antigravity.resolve_target("mcp", "mcps", tmp_path, scope="user") == (
            tmp_path / ".gemini" / "config" / "mcp_config.json"
        )

    @pytest.mark.parametrize("role", ["agent_file", "constitution"])
    def test_rejects_project_only_roles(self, tmp_path: pathlib.Path, role: str) -> None:
        with pytest.raises(ValueError, match="not installable at user scope"):
            antigravity.resolve_target(role, "", tmp_path, scope="user")  # type: ignore[arg-type]


class TestRoleSupport:
    def test_command_not_supported(self) -> None:
        assert antigravity.role_supported("command") is False

    @pytest.mark.parametrize(
        "role", ["agent_file", "constitution", "skill", "agent", "rule", "mcp"]
    )
    def test_other_roles_supported(self, role: str) -> None:
        assert antigravity.role_supported(role) is True  # type: ignore[arg-type]

    @pytest.mark.parametrize("role", ["skill", "agent", "rule", "mcp"])
    def test_user_scope_roles(self, role: str) -> None:
        assert antigravity.user_scope_supported(role) is True  # type: ignore[arg-type]

    @pytest.mark.parametrize("role", ["agent_file", "constitution", "command"])
    def test_user_scope_excluded_roles(self, role: str) -> None:
        assert antigravity.user_scope_supported(role) is False  # type: ignore[arg-type]


class TestIterPresetArtifacts:
    def test_fixture(self) -> None:
        artifacts = list(antigravity.iter_preset_artifacts(FIXTURES))
        assert artifacts[0][0] == "agent_file"
        assert artifacts[1] == (
            "skill",
            "hello-world",
            FIXTURES / "skills" / "hello-world" / "SKILL.md",
        )

    def test_empty(self, tmp_path: pathlib.Path) -> None:
        assert list(antigravity.iter_preset_artifacts(tmp_path)) == []

    def test_never_yields_commands(self, tmp_path: pathlib.Path) -> None:
        (tmp_path / "commands").mkdir()
        (tmp_path / "commands" / "plan.md").write_text("cmd", encoding="utf-8")
        (tmp_path / "rules").mkdir()
        (tmp_path / "rules" / "style.md").write_text("rule", encoding="utf-8")
        (tmp_path / "agents").mkdir()
        (tmp_path / "agents" / "reviewer.md").write_text("agent", encoding="utf-8")
        roles = [r for (r, _n, _p) in antigravity.iter_preset_artifacts(tmp_path)]
        assert roles == ["rule", "agent"]

    def test_skills_sorted(self, tmp_path: pathlib.Path) -> None:
        for name in ("charlie", "alpha", "bravo"):
            d = tmp_path / "skills" / name
            d.mkdir(parents=True)
            (d / "SKILL.md").write_text(f"---\nname: {name}\n---\n", encoding="utf-8")
        names = [n for (_r, n, _p) in antigravity.iter_preset_artifacts(tmp_path)]
        assert names == ["alpha", "bravo", "charlie"]

    def test_mcp_source_yielded(self, tmp_path: pathlib.Path) -> None:
        from aiadev.mcp import MCP_ARTIFACT_NAME, MCP_SOURCE_FILENAME

        (tmp_path / MCP_SOURCE_FILENAME).write_text("servers: []\n", encoding="utf-8")
        assert list(antigravity.iter_preset_artifacts(tmp_path)) == [
            ("mcp", MCP_ARTIFACT_NAME, tmp_path / MCP_SOURCE_FILENAME)
        ]


def _frontmatter(text: str) -> dict:
    import yaml

    assert text.startswith("---\n"), text
    block = text.split("---\n", 2)[1]
    return yaml.safe_load(block)


class TestRenderAgent:
    SOURCE = (
        "---\n"
        "name: reviewer\n"
        "description: Reviews a diff.\n"
        "tools: Read, Glob, Grep\n"
        "model: sonnet\n"
        "color: blue\n"
        "---\n"
        "You review code.\n"
    )

    def test_drops_tools_and_model(self) -> None:
        out = antigravity.render_target("agent", "reviewer", self.SOURCE)
        fm = _frontmatter(out)
        assert "tools" not in fm
        assert "model" not in fm

    def test_keeps_name_description_other_keys_and_body(self) -> None:
        out = antigravity.render_target("agent", "reviewer", self.SOURCE)
        fm = _frontmatter(out)
        assert fm == {"name": "reviewer", "description": "Reviews a diff.", "color": "blue"}
        assert out.endswith("---\nYou review code.\n")

    def test_without_frontmatter_passes_through(self) -> None:
        assert antigravity.render_target("agent", "x", "just a body\n") == "just a body\n"


class TestRenderRule:
    def test_paths_become_glob_trigger(self) -> None:
        source = "---\npaths:\n  - src/**/*.py\n  - tests/**\n---\nBody.\n"
        out = antigravity.render_target("rule", "style", source)
        fm = _frontmatter(out)
        assert fm["trigger"] == "glob"
        assert fm["globs"] == "src/**/*.py,tests/**"
        assert "paths" not in fm
        assert out.endswith("---\nBody.\n")

    def test_frontmatter_without_paths_is_always_on(self) -> None:
        out = antigravity.render_target("rule", "style", "---\ndescription: d\n---\nBody.\n")
        fm = _frontmatter(out)
        assert fm["trigger"] == "always_on"
        assert fm["description"] == "d"
        assert "globs" not in fm
        assert out.endswith("---\nBody.\n")

    def test_no_frontmatter_gets_always_on(self) -> None:
        out = antigravity.render_target("rule", "style", "Plain rule body.\n")
        assert out == "---\ntrigger: always_on\n---\nPlain rule body.\n"

    def test_empty_paths_is_always_on(self) -> None:
        out = antigravity.render_target("rule", "style", "---\npaths: []\n---\nBody.\n")
        fm = _frontmatter(out)
        assert fm["trigger"] == "always_on"
        assert "paths" not in fm and "globs" not in fm


class TestRenderMcp:
    def test_local_server(self) -> None:
        import json

        source = (
            "servers:\n"
            "  ctx:\n"
            "    command: npx\n"
            "    args: [-y, ctx-server]\n"
            "    env:\n"
            "      KEY: value\n"
        )
        payload = json.loads(antigravity.render_target("mcp", "servers", source))
        assert payload == {
            "mcpServers": {
                "ctx": {"command": "npx", "args": ["-y", "ctx-server"], "env": {"KEY": "value"}}
            }
        }

    def test_output_is_newline_terminated_json(self) -> None:
        out = antigravity.render_target("mcp", "servers", "servers: {}\n")
        assert out.endswith("\n")
        assert out == '{\n  "mcpServers": {}\n}\n'


class TestRenderPassThrough:
    @pytest.mark.parametrize("role", ["skill", "agent_file", "constitution"])
    def test_unchanged(self, role: str) -> None:
        text = "---\ntools: Read\nmodel: sonnet\npaths: [a]\n---\nbody\n"
        assert antigravity.render_target(role, "x", text) == text  # type: ignore[arg-type]


# ---------------------------------------------------------------------------
# aiadev sync --platform antigravity (spec 0038 T006, ADR-7 / ADR-4)
# ---------------------------------------------------------------------------

import shutil  # noqa: E402

from click.testing import CliRunner  # noqa: E402
from rich.console import Console  # noqa: E402

from aiadev.commands.install import install_command  # noqa: E402
from aiadev.commands.sync import (  # noqa: E402
    _PLATFORM_AGENT_FILE,
    _PLATFORM_DIRS,
    _detect_platform,
    sync_command,
)

_REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]


@pytest.fixture
def agy_framework(isolated_framework: pathlib.Path, monkeypatch) -> pathlib.Path:
    """Isolated framework tree, with the real ``rules/`` brought along."""
    monkeypatch.setenv("AIADEV_ROOT", str(isolated_framework))
    shutil.copytree(_REPO_ROOT / "rules", isolated_framework / "rules")
    return isolated_framework


def _install_agy(project: pathlib.Path, *presets: str) -> None:
    """Install each preset; later ones share the framework artifacts, so they force."""
    runner = CliRunner()
    for index, preset in enumerate(presets):
        result = runner.invoke(
            install_command,
            [
                "--project-root", str(project),
                "--preset", preset,
                "--platform", "antigravity",
                "--non-interactive",
                "--vars", "PROJECT_NAME=AgySync",
                *(["--force"] if index else []),
            ],
        )
        assert result.exit_code == 0, result.output


def _sync(project: pathlib.Path, *args: str):
    return CliRunner().invoke(sync_command, ["--project-root", str(project), *args])


class TestSyncAntigravity:
    def test_updates_changed_source_and_leaves_foreign_file_alone(
        self, agy_framework: pathlib.Path, tmp_path: pathlib.Path
    ) -> None:
        project = tmp_path / "proj"
        project.mkdir()
        handmade = project / ".agents" / "skills" / "mine" / "SKILL.md"
        handmade.parent.mkdir(parents=True)
        handmade.write_text("---\nname: mine\n---\nhand made\n", encoding="utf-8")
        _install_agy(project, "lean")

        installed = project / ".agents" / "skills" / "specify" / "SKILL.md"
        source = agy_framework / "skills" / "specify" / "SKILL.md"
        source.write_text(
            source.read_text(encoding="utf-8") + "\nSENTINEL-LINE-FROM-NEW-SOURCE\n",
            encoding="utf-8",
        )
        assert "SENTINEL-LINE-FROM-NEW-SOURCE" not in installed.read_text(encoding="utf-8")

        result = _sync(project, "--platform", "antigravity")
        assert result.exit_code == 0, result.output
        assert "SENTINEL-LINE-FROM-NEW-SOURCE" in installed.read_text(encoding="utf-8")
        assert handmade.read_text(encoding="utf-8") == "---\nname: mine\n---\nhand made\n"
        for other in (".claude", ".gemini", ".cursor", ".opencode", ".codex"):
            assert not (project / other).exists(), other

    def test_stack_block_goes_to_agents_md(
        self, agy_framework: pathlib.Path, tmp_path: pathlib.Path
    ) -> None:
        project = tmp_path / "proj"
        project.mkdir()
        _install_agy(project, "lean")
        (project / "package.json").write_text(
            '{"name": "demo", "dependencies": {"react": "^18.0.0"}}\n', encoding="utf-8"
        )
        result = _sync(project, "--platform", "antigravity")
        assert result.exit_code == 0, result.output
        text = (project / "AGENTS.md").read_text(encoding="utf-8")
        assert "aiadev:auto-stack:start" in text
        assert "React" in text
        assert _PLATFORM_AGENT_FILE["antigravity"] == "AGENTS.md"

    def test_detected_without_platform_flag(
        self, agy_framework: pathlib.Path, tmp_path: pathlib.Path
    ) -> None:
        project = tmp_path / "proj"
        project.mkdir()
        _install_agy(project, "lean")
        result = _sync(project)
        assert result.exit_code == 0, result.output
        assert "cannot auto-detect" not in result.output

    def test_each_distinct_note_printed_once_with_two_presets(
        self, agy_framework: pathlib.Path, tmp_path: pathlib.Path
    ) -> None:
        project = tmp_path / "proj"
        project.mkdir()
        _install_agy(project, "lean", "token-economy")
        notes = antigravity.install_notes()
        assert len(notes) >= 2

        result = _sync(project, "--platform", "antigravity")
        assert result.exit_code == 0, result.output
        output = " ".join(result.output.split())
        assert output.count("no commands directory") == 1
        assert output.count("installing two targets in one project") == 1
        assert output.count("without `tools` and `model`") == 1
        assert output.count("warning:") == len(notes)

    def test_dry_run_changes_nothing_and_accepts_the_platform(
        self, agy_framework: pathlib.Path, tmp_path: pathlib.Path
    ) -> None:
        project = tmp_path / "proj"
        project.mkdir()
        _install_agy(project, "lean")
        before = sorted(p.relative_to(project) for p in project.rglob("*") if p.is_file())
        result = _sync(project, "--platform", "antigravity", "--dry-run")
        assert result.exit_code == 0, result.output
        after = sorted(p.relative_to(project) for p in project.rglob("*") if p.is_file())
        assert before == after


class TestDetectAntigravity:
    def _detect(self, project: pathlib.Path) -> tuple[str | None, str]:
        console = Console(record=True, width=300)
        detected = _detect_platform(project, console)
        return detected, " ".join(console.export_text().split())

    def test_agents_dir_is_not_a_platform_dir(self) -> None:
        assert ".agents" not in _PLATFORM_DIRS

    def test_detected_when_only_agents_skills_exists(self, tmp_path: pathlib.Path) -> None:
        (tmp_path / ".agents" / "skills").mkdir(parents=True)
        detected, _ = self._detect(tmp_path)
        assert detected == "antigravity"

    def test_agents_dir_without_skills_is_not_enough(self, tmp_path: pathlib.Path) -> None:
        (tmp_path / ".agents" / "rules").mkdir(parents=True)
        detected, message = self._detect(tmp_path)
        assert detected is None
        assert "cannot auto-detect" in message

    def test_opencode_wins_over_shared_agents_skills(self, tmp_path: pathlib.Path) -> None:
        (tmp_path / ".opencode").mkdir()
        (tmp_path / ".agents" / "skills").mkdir(parents=True)
        detected, _ = self._detect(tmp_path)
        assert detected == "opencode"

    @pytest.mark.parametrize("marker", sorted(_PLATFORM_DIRS))
    def test_every_platform_dir_wins(self, tmp_path: pathlib.Path, marker: str) -> None:
        (tmp_path / marker).mkdir()
        (tmp_path / ".agents" / "skills").mkdir(parents=True)
        detected, _ = self._detect(tmp_path)
        assert detected == _PLATFORM_DIRS[marker]

    def test_error_text_mentions_agents_skills(self, tmp_path: pathlib.Path) -> None:
        detected, message = self._detect(tmp_path)
        assert detected is None
        assert ".agents/skills" in message
        assert "--platform" in message
