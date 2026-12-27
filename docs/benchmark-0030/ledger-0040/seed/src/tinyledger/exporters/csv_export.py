"""Entries as CSV."""

import csv
import io
from collections.abc import Iterable

from tinyledger.model import Entry
from tinyledger.money import format_cents


def export(entries: Iterable[Entry]) -> str:
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(["date", "description", "amount"])
    for e in entries:
        writer.writerow([e.date.isoformat(), e.description, format_cents(e.cents)])
    return out.getvalue()
