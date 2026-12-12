"""Tests for the optional handler function ``install_notes`` (spec 0038, ADR-4).

``install()`` copies what ``install_notes()`` returns into
``InstallReport.notes``, in order, in every mode; a handler without the
function yields no notes.
"""
from __future__ import annotations

import pathlib
import shutil

import pytest
from click.testing import CliRunner

from aiadev import install_engine
from aiadev.commands.install import install_command
from aiadev.install_engine import InstallMode, install

FIXTURES = pathlib.Path(__file__).parent / "fixtures" / "mini-preset"
VARIABLES = {"PROJECT_NAME": "Demo App", "GREETING": "Howdy"}
_NOW = "2026-04-14T12:00:00Z"
_NOTES = ("first limitation", "second limitation")


class _NotesHandler:
    """Delegates to the claude_code handler; ``notes=None`` omits the function."""

    def __init__(self, notes: tuple[str, ...] | None) -> None:
        from aiadev.platforms import claude_code

        self._inner = claude_code
        if notes is not None:
            self.install_notes = lambda: notes

    def __getattr__(self, attr):
        return getattr(self._inner, attr)


def _install(tmp_path: pathlib.Path, monkeypatch, notes, **kwargs):
    monkeypatch.setitem(install_engine._PLATFORMS, "claude_code", _NotesHandler(notes))
    return install(FIXTURES, tmp_path / "project", VARIABLES, now=_NOW, **kwargs)


class TestInstallNotes:
    def test_notes_are_copied_in_order(self, tmp_path, monkeypatch) -> None:
        report = _install(tmp_path, monkeypatch, _NOTES)

        assert report.notes == ["first limitation", "second limitation"]

    def test_handler_without_the_function_has_no_notes(
        self, tmp_path, monkeypatch
    ) -> None:
        report = _install(tmp_path, monkeypatch, None)

        assert report.notes == []

    def test_dry_run_also_fills_the_notes(self, tmp_path, monkeypatch) -> None:
        report = _install(tmp_path, monkeypatch, _NOTES, mode=InstallMode.DRY_RUN)

        assert report.notes == ["first limitation", "second limitation"]
        assert not (tmp_path / "project").exists()

    def test_notes_default_is_a_fresh_empty_list(self) -> None:
        from aiadev.install_engine import InstallReport

        a = InstallReport(preset_name="a", mode=InstallMode.INSTALL)
        b = InstallReport(preset_name="b", mode=InstallMode.INSTALL)
        a.notes.append("x")

        assert b.notes == []


class TestRealHandlerNotes:
    """What the shipped handlers report (ADR-4, ADR-5, ADR-6)."""

    def test_opencode_notes_cover_rules_and_commands(self) -> None:
        from aiadev.platforms import opencode

        notes = opencode.install_notes()

        assert len(notes) == 3
        rules, commands, agents = notes
        assert ".opencode/rules/" in rules
        assert "not read automatically" in rules
        assert "`instructions`" in rules and "opencode.json" in rules
        assert "/aia/<name>" in commands
        assert "`tools`" in agents and "read-only" in agents

    def test_cursor_note_flags_legacy_commands(self) -> None:
        from aiadev.platforms import cursor

        notes = cursor.install_notes()

        assert len(notes) == 1
        assert ".cursor/commands" in notes[0]
        assert "legacy" in notes[0] and "Grok Build" in notes[0]
        assert "skills" in notes[0] and "rules" in notes[0] and "agents" in notes[0]

    def test_gemini_note_flags_agents_with_tools(self) -> None:
        from aiadev.platforms import gemini

        notes = gemini.install_notes()

        assert len(notes) == 1
        assert "Gemini CLI" in notes[0]
        assert "`tools`" in notes[0] and "not loaded" in notes[0]
        assert "list" in notes[0]
        assert "Skills" in notes[0] and "commands" in notes[0]

    def test_antigravity_shared_skills_note_is_about_a_project_install(self) -> None:
        # The hook gets no scope, so the note must be true at user scope too:
        # `.agents/skills/` sharing only exists for an install in a project.
        from aiadev.platforms import antigravity

        shared = [n for n in antigravity.install_notes() if ".agents/skills/" in n]

        assert len(shared) == 1
        assert "in a project" in shared[0].lower()
        assert "other agents" in shared[0] and "twice" in shared[0]

    @pytest.mark.parametrize("module", ["claude_code", "codex"])
    def test_other_targets_have_no_notes(self, module: str) -> None:
        import importlib

        handler = importlib.import_module(f"aiadev.platforms.{module}")
        install_notes = getattr(handler, "install_notes", None)

        assert install_notes is None or install_notes() == ()


class TestGeminiNoteCli:
    """``aiadev install --platform gemini`` prints the agents note (spec 0038 ADR-16)."""

    def _install(self, isolated_framework, tmp_path, monkeypatch):
        monkeypatch.setenv("AIADEV_ROOT", str(isolated_framework))
        shutil.copytree(
            pathlib.Path(__file__).resolve().parents[1] / "rules",
            isolated_framework / "rules",
        )
        project = tmp_path / "project-gemini"
        project.mkdir()
        result = CliRunner().invoke(
            install_command,
            [
                "--project-root", str(project),
                "--preset", "lean",
                "--platform", "gemini",
                "--non-interactive",
                "--vars", "PROJECT_NAME=Demo",
            ],
        )
        return result, project

    def test_install_warns_that_agents_with_tools_are_not_loaded(
        self, isolated_framework, tmp_path, monkeypatch
    ) -> None:
        result, _project = self._install(isolated_framework, tmp_path, monkeypatch)

        assert result.exit_code == 0, result.output
        output = " ".join(result.output.split())
        assert "warning:" in output
        assert "Gemini CLI" in output and "`tools`" in output
        assert "not loaded" in output
