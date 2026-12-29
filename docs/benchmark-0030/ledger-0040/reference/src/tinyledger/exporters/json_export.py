"""Entries as a JSON list."""

import json
from collections.abc import Iterable

from tinyledger.model import UNCATEGORISED, Entry
from tinyledger.money import format_cents


def export(entries: Iterable[Entry]) -> str:
    rows = [
        {
            "date": e.date.isoformat(),
            "description": e.description,
            "amount": format_cents(e.cents),
            "category": e.category or UNCATEGORISED,
        }
        for e in entries
    ]
    return json.dumps(rows, indent=2, ensure_ascii=False) + "\n"
