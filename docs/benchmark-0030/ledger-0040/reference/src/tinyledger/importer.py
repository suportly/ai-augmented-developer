"""Bank statement (CSV text) to ledger entries. No file access here."""

import csv
import io
import re
from collections import Counter
from datetime import date

from tinyledger.model import Entry
from tinyledger.money import parse_amount

COLUMNS = ("date", "description", "amount")
_DECIMAL_COMMA = re.compile(r"[+-]?(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?", re.ASCII)


class StatementError(ValueError):
    """The statement was refused; the message has one line per problem."""


def _delimiter(text: str) -> str:
    header = next((line for line in text.splitlines() if line.strip()), "")
    return ";" if ";" in header else ","


def _is_blank(row: list[str]) -> bool:
    """A blank line, not a row of empty values."""
    return not row or (len(row) == 1 and not row[0].strip())


def _cents_from_comma(raw: str) -> int:
    if not _DECIMAL_COMMA.fullmatch(raw):
        raise ValueError(f"invalid amount '{raw}'")
    return parse_amount(raw.replace(".", "").replace(",", "."))


def _entry(row: dict[str, str], delimiter: str) -> Entry:
    raw_date, description, raw_amount = ((row.get(c) or "").strip() for c in COLUMNS)
    try:
        day = date.fromisoformat(raw_date)
    except ValueError:
        raise ValueError(f"invalid date '{raw_date}'") from None
    if not description:
        raise ValueError("blank description")
    cents = parse_amount(raw_amount) if delimiter == "," else _cents_from_comma(raw_amount)
    return Entry(day, description, cents)


def parse_statement(text: str) -> list[Entry]:
    """Entries in file order, or ``StatementError`` naming every bad row."""
    delimiter = _delimiter(text)
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    header = [name.strip() for name in next((row for row in reader if not _is_blank(row)), [])]
    missing = [c for c in COLUMNS if c not in header]
    if missing:
        noun = "column" if len(missing) == 1 else "columns"
        raise StatementError(f"missing {noun}: {', '.join(missing)}")

    entries: list[Entry] = []
    problems: list[str] = []
    first_line = reader.line_num
    for row in reader:
        if _is_blank(row):
            continue
        try:
            entries.append(_entry(dict(zip(header, row)), delimiter))
        except ValueError as exc:
            problems.append(f"line {reader.line_num - first_line + 1}: {exc}")
    if problems:
        raise StatementError("\n".join(problems))
    return entries


def merge(ledger: list[Entry], imported: list[Entry]) -> tuple[list[Entry], int]:
    """Entries to append and the number of rows skipped.

    Each ledger entry accounts for one imported row only.
    """
    held = Counter((e.date, e.description, e.cents) for e in ledger)
    new: list[Entry] = []
    for e in imported:
        key = (e.date, e.description, e.cents)
        if held[key] > 0:
            held[key] -= 1
        else:
            new.append(e)
    return new, len(imported) - len(new)
