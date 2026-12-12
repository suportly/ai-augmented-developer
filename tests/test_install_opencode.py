"""Tests for :mod:`aiadev.platforms.opencode`."""
from __future__ import annotations

import pathlib
import shutil

import pytest
from click.testing import CliRunner

from aiadev.commands.install import install_command
from aiadev.platforms import opencode

FIXTURES = pathlib.Path(__file__).parent / "fixtures" / "mini-preset"


class TestResolveTarget:
    def test_agent_file(self, tmp_path: pathlib.Path) -> None:
        assert opencode.resolve_target("agent_file", "", tmp_path) == tmp_path / "AGENTS.md"

    def test_constitution(self, tmp_path: pathlib.Path) -> None:
        assert opencode.resolve_target("constitution", "", tmp_path) == tmp_path / "constitution.md"

    def test_skill(self, tmp_path: pathlib.Path) -> None:
        assert opencode.resolve_target("skill", "hello", tmp_path) == (
            tmp_path / ".opencode" / "skills" / "hello" / "SKILL.md"
        )

    def test_skill_without_name_rejected(self, tmp_path: pathlib.Path) -> None:
        with pytest.raises(ValueError, match="non-empty name"):
            opencode.resolve_target("skill", "", tmp_path)

    def test_unknown_role_rejected(self, tmp_path: pathlib.Path) -> None:
        with pytest.raises(ValueError, match="unknown artifact role"):
            opencode.resolve_target("mystery", "x", tmp_path)  # type: ignore[arg-type]


class TestUserScope:
    def test_supports_only_skills(self) -> None:
        assert opencode.user_scope_supported("skill") is True
        assert opencode.user_scope_supported("agent_file") is False

    def test_user_scope_skill_path(self, tmp_path: pathlib.Path) -> None:
        target = opencode.resolve_target("skill", "hello", tmp_path, scope="user")
        assert target == tmp_path / ".opencode" / "skills" / "hello" / "SKILL.md"

    def test_user_scope_rejects_agent_file(self, tmp_path: pathlib.Path) -> None:
        with pytest.raises(ValueError, match="not installable at user scope"):
            opencode.resolve_target("agent_file", "", tmp_path, scope="user")


class TestIterPresetArtifacts:
    def test_fixture(self) -> None:
        artifacts = list(opencode.iter_preset_artifacts(FIXTURES))
        assert artifacts[0][0] == "agent_file"
        assert artifacts[1] == (
            "skill",
            "hello-world",
            FIXTURES / "skills" / "hello-world" / "SKILL.md",
        )

    def test_empty(self, tmp_path: pathlib.Path) -> None:
        assert list(opencode.iter_preset_artifacts(tmp_path)) == []

    def test_constitution_included(self, tmp_path: pathlib.Path) -> None:
        (tmp_path / "CLAUDE.md").write_text("agent", encoding="utf-8")
        (tmp_path / "constitution.md").write_text("const", encoding="utf-8")
        roles = [r for (r, _n, _p) in opencode.iter_preset_artifacts(tmp_path)]
        assert roles == ["agent_file", "constitution"]

    def test_skills_sorted(self, tmp_path: pathlib.Path) -> None:
        for name in ("charlie", "alpha", "bravo"):
            d = tmp_path / "skills" / name
            d.mkdir(parents=True)
            (d / "SKILL.md").write_text(f"---\nname: {name}\n---\n", encoding="utf-8")
        names = [n for (_r, n, _p) in opencode.iter_preset_artifacts(tmp_path)]
        assert names == ["alpha", "bravo", "charlie"]

    def test_skips_non_dir(self, tmp_path: pathlib.Path) -> None:
        (tmp_path / "skills").mkdir()
        (tmp_path / "skills" / "stray.md").write_text("nope", encoding="utf-8")
        assert list(opencode.iter_preset_artifacts(tmp_path)) == []

    def test_skips_dir_without_skill_md(self, tmp_path: pathlib.Path) -> None:
        d = tmp_path / "skills" / "nope"
        d.mkdir(parents=True)
        (d / "README.md").write_text("doc", encoding="utf-8")
        assert list(opencode.iter_preset_artifacts(tmp_path)) == []


@pytest.fixture
def lean_install(isolated_framework: pathlib.Path, tmp_path: pathlib.Path, monkeypatch):
    """Run ``aiadev install --preset lean`` for a platform; returns (result, project)."""
    monkeypatch.setenv("AIADEV_ROOT", str(isolated_framework))
    # The isolated framework copy carries no ``rules/``; bring the real one.
    shutil.copytree(
        pathlib.Path(__file__).resolve().parents[1] / "rules",
        isolated_framework / "rules",
    )

    def run(platform: str):
        project = tmp_path / f"project-{platform}"
        project.mkdir()
        result = CliRunner().invoke(
            install_command,
            [
                "--project-root", str(project),
                "--preset", "lean",
                "--platform", platform,
                "--non-interactive",
                "--vars", "PROJECT_NAME=Demo",
            ],
        )
        return result, project

    return run


class TestAgentRendering:
    """ADR-16: agents are written without ``tools`` (OpenCode rejects the string form)."""

    def test_tools_key_dropped_rest_kept(self) -> None:
        source = (
            "---\nname: rev\ndescription: Reviews code.\n"
            "tools: Read, Glob, Grep\nmodel: sonnet\n---\n\n# Rev\n\nBody.\n"
        )
        out = opencode.render_target("agent", "rev", source)
        assert "tools" not in out.split("---")[1]
        assert out == (
            "---\nname: rev\ndescription: Reviews code.\nmodel: sonnet\n---\n\n# Rev\n\nBody.\n"
        )

    def test_agent_without_tools_is_byte_identical(self) -> None:
        source = pathlib.Path(__file__).resolve().parents[1] / "agents" / "implementer.md"
        text = source.read_text(encoding="utf-8")
        assert opencode.render_target("agent", "implementer", text) == text

    def test_agent_without_frontmatter_passes_through(self) -> None:
        assert opencode.render_target("agent", "x", "# no frontmatter\n") == "# no frontmatter\n"

    def test_install_notes_mention_agents_without_tools(self) -> None:
        notes = opencode.install_notes()
        assert len(notes) == 3
        assert any("`tools`" in n and "read-only" in n for n in notes)


class TestInstalledAgents:
    def test_lean_agents_have_no_tools_key(self, lean_install) -> None:
        import yaml

        result, project = lean_install("opencode")
        assert result.exit_code == 0, result.output
        agents_dir = project / ".opencode" / "agents"
        framework_agents = pathlib.Path(__file__).resolve().parents[1] / "agents"
        installed = sorted(agents_dir.glob("*.md"))
        assert installed
        for path in installed:
            text = path.read_text(encoding="utf-8")
            front = yaml.safe_load(text.split("---")[1])
            assert "tools" not in front, path.name
            source = framework_agents / path.name
            if source.is_file():
                src_text = source.read_text(encoding="utf-8")
                src_front = yaml.safe_load(src_text.split("---")[1])
                assert front == {k: v for k, v in src_front.items() if k != "tools"}
                assert text.split("---", 2)[2] == src_text.split("---", 2)[2]


class TestInstallNotesCli:
    def test_install_warns_about_rules_and_commands(self, lean_install) -> None:
        result, project = lean_install("opencode")

        assert result.exit_code == 0, result.output
        output = " ".join(result.output.split())
        assert "warning:" in output
        assert ".opencode/rules/" in output and "not read automatically" in output
        assert "`instructions`" in output and "opencode.json" in output
        assert "/aia/<name>" in output

    def test_written_paths_are_unchanged(self, lean_install) -> None:
        _result, project = lean_install("opencode")

        assert (project / "AGENTS.md").is_file()
        assert (project / ".opencode" / "skills" / "specify" / "SKILL.md").is_file()
        assert (project / ".opencode" / "commands" / "aia" / "specify.md").is_file()
        assert (project / ".opencode" / "agents" / "code-reviewer.md").is_file()
        assert (project / ".opencode" / "rules" / "code-style.md").is_file()

    def test_claude_code_prints_no_new_warning(self, lean_install) -> None:
        result, _project = lean_install("claude-code")

        assert result.exit_code == 0, result.output
        assert "warning:" not in result.output
