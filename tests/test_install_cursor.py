"""Tests for :mod:`aiadev.platforms.cursor`."""
from __future__ import annotations

import pathlib
import shutil

import pytest
from click.testing import CliRunner

from aiadev.commands.install import install_command
from aiadev.platforms import cursor

FIXTURES = pathlib.Path(__file__).parent / "fixtures" / "mini-preset"


class TestResolveTarget:
    def test_agent_file_at_project_root_as_agents_md(
        self, tmp_path: pathlib.Path
    ) -> None:
        assert cursor.resolve_target("agent_file", "", tmp_path) == tmp_path / "AGENTS.md"

    def test_constitution_shared_with_claude_code_at_root(
        self, tmp_path: pathlib.Path
    ) -> None:
        assert (
            cursor.resolve_target("constitution", "", tmp_path)
            == tmp_path / "constitution.md"
        )

    def test_skill_lands_under_dot_cursor(self, tmp_path: pathlib.Path) -> None:
        assert cursor.resolve_target("skill", "hello-world", tmp_path) == (
            tmp_path / ".cursor" / "skills" / "hello-world" / "SKILL.md"
        )

    def test_skill_without_name_rejected(self, tmp_path: pathlib.Path) -> None:
        with pytest.raises(ValueError, match="non-empty name"):
            cursor.resolve_target("skill", "", tmp_path)

    def test_unknown_role_rejected(self, tmp_path: pathlib.Path) -> None:
        with pytest.raises(ValueError, match="unknown artifact role"):
            cursor.resolve_target("mystery", "x", tmp_path)  # type: ignore[arg-type]


class TestUserScope:
    def test_supports_only_skills(self) -> None:
        assert cursor.user_scope_supported("skill") is True
        assert cursor.user_scope_supported("agent_file") is False

    def test_user_scope_skill_path(self, tmp_path: pathlib.Path) -> None:
        target = cursor.resolve_target("skill", "hello", tmp_path, scope="user")
        assert target == tmp_path / ".cursor" / "skills" / "hello" / "SKILL.md"

    def test_user_scope_rejects_agent_file(self, tmp_path: pathlib.Path) -> None:
        with pytest.raises(ValueError, match="not installable at user scope"):
            cursor.resolve_target("agent_file", "", tmp_path, scope="user")


class TestIterPresetArtifacts:
    def test_yields_agent_and_skill_from_fixture(self) -> None:
        artifacts = list(cursor.iter_preset_artifacts(FIXTURES))
        assert artifacts[0][0] == "agent_file"
        assert artifacts[1] == (
            "skill",
            "hello-world",
            FIXTURES / "skills" / "hello-world" / "SKILL.md",
        )

    def test_empty_preset_root(self, tmp_path: pathlib.Path) -> None:
        assert list(cursor.iter_preset_artifacts(tmp_path)) == []

    def test_skills_sorted(self, tmp_path: pathlib.Path) -> None:
        for name in ("charlie", "alpha", "bravo"):
            skill_dir = tmp_path / "skills" / name
            skill_dir.mkdir(parents=True)
            (skill_dir / "SKILL.md").write_text(
                f"---\nname: {name}\n---\n", encoding="utf-8"
            )
        names = [n for (_r, n, _p) in cursor.iter_preset_artifacts(tmp_path)]
        assert names == ["alpha", "bravo", "charlie"]

    def test_skips_non_dir_in_skills(self, tmp_path: pathlib.Path) -> None:
        skills_dir = tmp_path / "skills"
        skills_dir.mkdir()
        (skills_dir / "stray.md").write_text("nope", encoding="utf-8")
        assert list(cursor.iter_preset_artifacts(tmp_path)) == []

    def test_skips_dir_without_skill_md(self, tmp_path: pathlib.Path) -> None:
        skill_dir = tmp_path / "skills" / "nope"
        skill_dir.mkdir(parents=True)
        (skill_dir / "README.md").write_text("not a skill", encoding="utf-8")
        assert list(cursor.iter_preset_artifacts(tmp_path)) == []

    def test_includes_constitution_when_present(self, tmp_path: pathlib.Path) -> None:
        (tmp_path / "CLAUDE.md").write_text("agent", encoding="utf-8")
        (tmp_path / "constitution.md").write_text("const", encoding="utf-8")
        roles = [r for (r, _n, _p) in cursor.iter_preset_artifacts(tmp_path)]
        assert roles == ["agent_file", "constitution"]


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


class TestInstallNotesCli:
    def test_install_warns_that_commands_are_legacy(self, lean_install) -> None:
        result, _project = lean_install("cursor")

        assert result.exit_code == 0, result.output
        output = " ".join(result.output.split())
        assert "warning:" in output
        assert ".cursor/commands" in output
        assert "legacy" in output and "Grok Build" in output

    def test_written_paths_are_unchanged(self, lean_install) -> None:
        _result, project = lean_install("cursor")

        assert (project / "AGENTS.md").is_file()
        assert (project / ".cursor" / "skills" / "specify" / "SKILL.md").is_file()
        assert (project / ".cursor" / "commands" / "aia" / "specify.md").is_file()
        assert (project / ".cursor" / "agents" / "code-reviewer.md").is_file()
        assert (project / ".cursor" / "rules" / "code-style.mdc").is_file()

    def test_claude_code_prints_no_new_warning(self, lean_install) -> None:
        result, _project = lean_install("claude-code")

        assert result.exit_code == 0, result.output
        assert "warning:" not in result.output
