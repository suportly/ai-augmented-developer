"""The one record the ledger holds."""

from dataclasses import dataclass
from datetime import date

UNCATEGORISED = "uncategorised"


@dataclass(frozen=True)
class Entry:
    """One movement. ``cents`` is negative for spending; ``category`` may be empty."""

    date: date
    description: str
    cents: int
    category: str = ""
