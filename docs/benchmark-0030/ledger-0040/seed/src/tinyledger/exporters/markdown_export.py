"""Entries as a Markdown table."""

from collections.abc import Iterable

from tinyledger.model import Entry
from tinyledger.money import format_cents


def export(entries: Iterable[Entry]) -> str:
    lines = ["| Date | Description | Amount |", "|---|---|---|"]
    for e in entries:
        description = e.description.replace("|", "\\|")
        lines.append(f"| {e.date.isoformat()} | {description} | {format_cents(e.cents)} |")
    return "\n".join(lines) + "\n"
