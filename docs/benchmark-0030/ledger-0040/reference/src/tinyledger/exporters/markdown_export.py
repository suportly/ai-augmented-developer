"""Entries as a Markdown table."""

from collections.abc import Iterable

from tinyledger.model import UNCATEGORISED, Entry
from tinyledger.money import format_cents


def export(entries: Iterable[Entry]) -> str:
    lines = ["| Date | Description | Amount | Category |", "|---|---|---|---|"]
    for e in entries:
        description = e.description.replace("|", "\\|")
        category = (e.category or UNCATEGORISED).replace("|", "\\|")
        lines.append(f"| {e.date.isoformat()} | {description} | {format_cents(e.cents)} | {category} |")
    return "\n".join(lines) + "\n"
