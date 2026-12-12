"""Shape checks for the platform compatibility record.

Spec: ``specs/0038-post-radar-evolution/spec.md`` (Story 1, scenarios 1 to 4,
clarifications cl-3 and cl-5).

``docs/platform-compat.md`` holds one row per target with the agent version,
the date, what was exercised, the result and the evidence. These tests assert
the shape of that table and the facts the spec requires on specific rows.
The Antigravity row says "não conferido no agente real": the check on the real
agent was waived by the maintainer (spec 0038, cl-10).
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
    _, rows = _read_table()
    assert "antigravity.google/docs" in " ".join(rows["Antigravity"])


def test_antigravity_is_recorded_as_not_checked_on_the_real_agent() -> None:
    # Spec 0038, cl-10: the check on the real agent was waived.
    _, rows = _read_table()
    row = " ".join(rows["Antigravity"])
    assert "não conferido no agente real" in row
    assert "pendente" not in row
    text = DOC.read_text(encoding="utf-8")
    assert "T022" not in text and "cl-10" in text


def test_readme_and_changelog_do_not_call_the_antigravity_check_pending() -> None:
    readme = (REPO_ROOT / "README.md").read_text(encoding="utf-8")
    assert "still pending" not in readme
    assert "not checked on the real agent" in readme
    entries = _changelog_entries()
    assert "is pending" not in entries
    flat = " ".join(entries.split())
    assert "not checked on the real agent" in flat
    assert "Antigravity" in flat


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


# --- README and OpenCode guide (task T010) ---------------------------------

README = REPO_ROOT / "README.md"
OPENCODE_GUIDE = REPO_ROOT / "docs" / "README.opencode.md"


def test_readme_lists_antigravity_among_the_platform_values() -> None:
    text = README.read_text(encoding="utf-8")
    assert re.search(r"--platform antigravity", text)
    assert re.search(r"#\s+.*\bopencode, gemini, antigravity\b", text)


def test_readme_no_longer_says_five_platforms() -> None:
    text = README.read_text(encoding="utf-8")
    assert "All five" not in text
    assert "five\nplatforms" not in text and "five platforms" not in text
    assert "All six" in text
    assert re.search(r"\bsix\s+platforms\b", text)


def test_readme_describes_gemini_cli_as_kept_for_those_who_still_use_it() -> None:
    text = README.read_text(encoding="utf-8")
    section = text.split("### Gemini CLI", 1)[1].split("\n### ", 1)[0]
    assert "still use" in section
    assert "Antigravity CLI" in section
    assert "not migrated" in section


def test_readme_cites_grok_build_next_to_cursor() -> None:
    text = README.read_text(encoding="utf-8")
    assert re.search(r"Cursor[^\n]{0,80}Grok Build", text)


def test_readme_links_to_the_compatibility_registry() -> None:
    text = README.read_text(encoding="utf-8")
    assert "docs/platform-compat.md" in text


def test_opencode_guide_cites_the_checked_version_and_command_form() -> None:
    text = OPENCODE_GUIDE.read_text(encoding="utf-8")
    assert "1.18.30" in text
    assert "/aia/<name>" in text
    assert "/aia:<name>" not in text.replace("not `/aia:<name>`", "")


def test_opencode_guide_states_the_rules_limitation_and_agents_without_tools() -> None:
    text = OPENCODE_GUIDE.read_text(encoding="utf-8")
    assert ".opencode/rules/" in text
    assert "instructions" in text and "opencode.json" in text
    assert "without the `tools`" in text


# --- CHANGELOG, CONTRIBUTING and customization (task T021) ------------------

CHANGELOG = REPO_ROOT / "CHANGELOG.md"
CONTRIBUTING = REPO_ROOT / "CONTRIBUTING.md"
CUSTOMIZATION = REPO_ROOT / "docs" / "customization.md"


def _changelog_entries() -> str:
    """The CHANGELOG sections that carry the 0038 entries, whatever their heading.

    Under ``## [Unreleased]`` while the work is in flight; under
    ``## [X.Y.Z]`` once a release moved them. The tests find them by content,
    so that move does not break them.
    """
    sections = CHANGELOG.read_text(encoding="utf-8").split("\n## [")[1:]
    found = [section for section in sections if "0038" in section]
    assert found, "no CHANGELOG section mentions spec 0038"
    return "\n".join(found)



def test_changelog_cites_0038_with_keep_a_changelog_sections() -> None:
    section = _changelog_entries()
    assert "0038" in section
    for heading in ("### Added", "### Changed", "### Fixed"):
        assert heading in section, heading


def test_changelog_records_the_antigravity_target() -> None:
    section = _changelog_entries()
    assert "antigravity" in section
    assert ".agents/" in section
    assert "AGENTS.md" in section


def test_changelog_records_the_new_preflight_aborts_as_a_behaviour_change() -> None:
    section = _changelog_entries()
    assert "preflight plan" in section and "preflight tasks" in section
    assert "AIADEV_PREFLIGHT=warn" in section
    assert "behaviour change" in section.lower()
    assert "[lint.vague_qualifiers]" in section


def test_changelog_records_the_evals_suite_and_the_opencode_fix() -> None:
    section = _changelog_entries()
    assert "evals" in section.lower()
    assert "evals_check.py --check" in section
    assert "evals-record-check" in section
    assert "OpenCode" in section and "tools" in section


def test_contributing_says_when_the_evals_record_is_re_recorded_and_by_whom() -> None:
    text = CONTRIBUTING.read_text(encoding="utf-8")
    assert "evals_check.py --check" in text
    section = text.split("evals", 1)[1]
    lower = section.lower()
    assert "coverage.yaml" in text
    assert "evals_record.py" in text
    assert "maintainer" in lower
    assert "paid" in lower
    assert "ask in the pr" in lower


def test_customization_documents_the_vague_qualifiers_override() -> None:
    text = CUSTOMIZATION.read_text(encoding="utf-8")
    assert "[lint.vague_qualifiers]" in text
    assert "_aiadev/team.toml" in text
    assert "templates/lint/vague-qualifiers.toml" in text
    lower = text.lower()
    assert "replaced whole" in lower or "replaces the language's list" in lower
    assert "empty list" in lower


# --- plugin manifest fix and validator evidence (task T029) -----------------


def _claude_code_section() -> str:
    text = DOC.read_text(encoding="utf-8")
    return text.split("### Claude Code", 1)[1].split("\n### ", 1)[0]


def test_claude_code_section_records_the_plugin_manifest_fix() -> None:
    # cl-9: 2.1.346 rejected `"agents": "./agents/"`; the manifest lists the files.
    section = _claude_code_section()
    assert '"agents": "./agents/"' in section
    assert "must end with .md" in section
    assert "cl-9" in section
    assert "./agents/implementer.md" in section


def test_claude_code_section_shows_the_validator_command_and_its_output() -> None:
    section = _claude_code_section()
    assert "claude plugin validate ." in section
    assert "Validation passed with warnings" in section
    assert "agents: ai-augmented-developer:implementer" in section
    assert "<repo>" in section


def test_compat_doc_has_no_local_path_or_personal_data() -> None:
    text = DOC.read_text(encoding="utf-8")
    for needle in ("/Users/", "/home/", "alairjt", "@gmail.com"):
        assert needle not in text, needle


def test_known_limitations_say_antigravity_installs_no_commands() -> None:
    # Story 1, scenario 8.
    text = DOC.read_text(encoding="utf-8")
    section = " ".join(text.split("## Limitações conhecidas", 1)[1].split("\n## ", 1)[0].split())
    assert "Antigravity: não há diretório de comandos" in section
    assert "comandos não são instalados" in section
