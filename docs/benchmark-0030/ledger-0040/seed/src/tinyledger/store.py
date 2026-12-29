"""The ledger file: a JSON list of entries, in insertion order."""

import json
from collections.abc import Iterable
from datetime import date
from pathlib import Path

from tinyledger.model import Entry


def load_entries(path: Path) -> list[Entry]:
    """Entries of the ledger at ``path``; a missing file is an empty ledger."""
    if not path.exists():
        return []
    return [
        Entry(date.fromisoformat(row["date"]), row["description"], row["cents"], row.get("category", ""))
        for row in json.loads(path.read_text(encoding="utf-8"))
    ]


def save_entries(path: Path, entries: Iterable[Entry]) -> None:
    rows = [
        {"date": e.date.isoformat(), "description": e.description, "cents": e.cents, "category": e.category}
        for e in entries
    ]
    path.write_text(json.dumps(rows, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
