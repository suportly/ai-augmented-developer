"""Shape checks for the platform compatibility record.

Spec: ``specs/0038-post-radar-evolution/spec.md`` (Story 1, scenarios 1 to 4,
clarifications cl-3 and cl-5).

``docs/platform-compat.md`` holds one row per target with the agent version,
the date, what was exercised, the result and the evidence. These tests assert
the shape of that table and the facts the spec requires on specific rows.
They do not assert that the Antigravity row is verified: it stays pending
until the maintainer runs the real agent (task T022).
"""

from __future__ import annotations

import pathlib
import re
from typing import Dict, List

import pytest

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
DOC = REPO_ROOT / "docs" / "platform-compat.md"

TARGETS = ("Claude Code", "Codex", "Cursor", "OpenCode", "Gemini CLI", "Antigravity")
COLUMNS = ("versão", "data", "exercitado", "resultado", "evidência")
NOT_CHECKED = "não conferido no agente real"
URL = re.compile(r"https?://\S+")
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")


def _split_row(line: str) -> List[str]:
    return [cell.strip() for cell in line.strip().strip("|").split("|")]


def _read_table() -> tuple[List[str], Dict[str, List[str]]]:
    """Return the header cells and the rows keyed by the first cell."""
    assert DOC.is_file(), f"{DOC} does not exist"
    lines = DOC.read_text(encoding="utf-8").splitlines()
    for index, line in enumerate(lines):
        if not line.lstrip().startswith("|"):
            continue
        header = _split_row(line)
        lowered = " ".join(header).lower()
        if not all(column in lowered for column in COLUMNS):
            continue
        rows: Dict[str, List[str]] = {}
        for body in lines[index + 2 :]:  # skip the |---| separator
            if not body.lstrip().startswith("|"):
                break
            cells = _split_row(body)
            rows[cells[0].replace("*", "").strip()] = cells
        return header, rows
    pytest.fail("no table with the columns " + ", ".join(COLUMNS))


def test_table_has_the_required_columns() -> None:
    header, _ = _read_table()
    lowered = [cell.lower() for cell in header]
    for column in COLUMNS:
        assert any(column in cell for cell in lowered), f"missing column {column!r}"


def test_one_row_per_target() -> None:
    _, rows = _read_table()
    assert set(rows) == set(TARGETS), sorted(rows)


def test_no_empty_cell_and_every_row_has_a_date() -> None:
    header, rows = _read_table()
    for target, cells in rows.items():
        assert len(cells) == len(header), f"{target}: {len(cells)} cells, {len(header)} columns"
        for column, cell in zip(header, cells):
            assert cell, f"{target}: empty cell in column {column!r}"
        date_column = next(i for i, c in enumerate(header) if "data" in c.lower())
        assert ISO_DATE.search(cells[date_column]), f"{target}: no ISO date"


@pytest.mark.parametrize("target", ["Codex", "Cursor"])
def test_unchecked_rows_say_so_and_cite_an_official_url(target: str) -> None:
    _, rows = _read_table()
    row = " ".join(rows[target])
    assert NOT_CHECKED in row
    assert URL.search(row), f"{target}: no official URL"


def test_codex_row_cites_the_openai_docs() -> None:
    _, rows = _read_table()
    assert "developers.openai.com" in " ".join(rows["Codex"])


def test_gemini_row_states_the_product_status_and_cites_the_source() -> None:
    _, rows = _read_table()
    row = " ".join(rows["Gemini CLI"])
    assert "Antigravity" in row
    assert "github.com/google-gemini/gemini-cli" in row


def test_cursor_row_cites_the_rename_to_grok_build_and_the_source() -> None:
    _, rows = _read_table()
    row = " ".join(rows["Cursor"])
    assert "Grok Build" in row
    assert "docs.grok.com" in row


def test_antigravity_row_cites_the_official_docs() -> None:
    # Deliberately no assertion that the row is verified: that is T022.
    _, rows = _read_table()
    assert "antigravity.google/docs" in " ".join(rows["Antigravity"])


def test_known_limitations_section_exists() -> None:
    text = DOC.read_text(encoding="utf-8")
    assert re.search(r"^##\s+Limitações conhecidas\s*$", text, re.MULTILINE)


@pytest.mark.parametrize("target", ["Gemini CLI", "Claude Code"])
def test_partial_checks_are_written_as_partial(target: str) -> None:
    # cl-8: the Gemini CLI and Claude Code checks are partial, with the reason.
    _, rows = _read_table()
    assert "conferência parcial" in " ".join(rows[target])


def test_opencode_row_shows_the_corrected_result_not_a_failure() -> None:
    # cl-6: the handler writes the agents without `tools`; the row says so.
    _, rows = _read_table()
    row = " ".join(rows["OpenCode"])
    assert "Falha" not in row
    assert "sem `tools`" in row


def test_known_limitations_has_no_pending_decision() -> None:
    text = DOC.read_text(encoding="utf-8")
    assert "decisão pendente" not in text.lower()
