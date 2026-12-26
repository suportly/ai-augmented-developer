"""The one record the ledger holds."""

import re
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


def parse_date(text: str) -> date:
    """The date of a text in the form ``YYYY-MM-DD``, the only one accepted."""
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text, re.ASCII):
        try:
            return date.fromisoformat(text)
        except ValueError:
            pass
    raise ValueError(f"invalid date '{text}'")
