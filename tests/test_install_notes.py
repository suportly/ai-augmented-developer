"""Tests for the optional handler function ``install_notes`` (spec 0038, ADR-4).

``install()`` copies what ``install_notes()`` returns into
``InstallReport.notes``, in order, in every mode; a handler without the
function yields no notes.
"""
from __future__ import annotations

import pathlib

import pytest

from aiadev import install_engine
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

    @pytest.mark.parametrize("module", ["claude_code", "codex", "gemini"])
    def test_other_targets_have_no_notes(self, module: str) -> None:
        import importlib

        handler = importlib.import_module(f"aiadev.platforms.{module}")
        install_notes = getattr(handler, "install_notes", None)

        assert install_notes is None or install_notes() == ()
