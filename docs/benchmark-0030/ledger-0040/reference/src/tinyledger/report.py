"""Monthly report: totals and spending by category."""

import json
import re
from collections import Counter
from dataclasses import asdict, dataclass

from tinyledger.model import UNCATEGORISED, Entry
from tinyledger.money import format_cents

_MONTH = re.compile(r"(\d{4})-(0[1-9]|1[0-2])", re.ASCII)


@dataclass(frozen=True)
class CategoryLine:
    name: str
    cents: int
    share: int
    change: int | None


@dataclass(frozen=True)
class Report:
    month: str
    income: int
    spending: int
    net: int
    categories: list[CategoryLine]


def previous_month(month: str) -> str:
    year, number = int(month[:4]), int(month[5:])
    return f"{year - 1:04d}-12" if number == 1 else f"{year:04d}-{number - 1:02d}"


def _in_month(entries: list[Entry], month: str) -> list[Entry]:
    return [e for e in entries if e.date.isoformat()[:7] == month]


def spending_by_category(entries: list[Entry], month: str) -> Counter[str]:
    spent: Counter[str] = Counter()
    for e in _in_month(entries, month):
        if e.cents < 0:
            spent[e.category or UNCATEGORISED] -= e.cents
    return spent


def percent(part: int, whole: int) -> int:
    """Nearest whole percentage, an exact half going up, in integers only."""
    return (200 * part + whole) // (2 * whole)


def build_report(entries: list[Entry], month: str) -> Report:
    if not _MONTH.fullmatch(month) or month.startswith("0000"):
        raise ValueError(f"invalid month '{month}'")
    spent = spending_by_category(entries, month)
    before = spending_by_category(entries, previous_month(month))
    total = sum(spent.values())
    lines = [
        CategoryLine(
            name=name,
            cents=cents,
            share=percent(cents, total),
            change=cents - before[name] if name in before else None,
        )
        for name, cents in sorted(spent.items(), key=lambda item: (-item[1], item[0]))
    ]
    income = sum(e.cents for e in _in_month(entries, month) if e.cents > 0)
    return Report(month, income, total, income - total, lines)


def _change(cents: int | None) -> str:
    if cents is None:
        return "new"
    return f"{'+' if cents >= 0 else ''}{format_cents(cents)}"


def render_text(report: Report) -> str:
    out = [
        f"Report for {report.month}",
        f"Income:   {format_cents(report.income)}",
        f"Spending: {format_cents(report.spending)}",
        f"Net:      {format_cents(report.net)}",
        "",
    ]
    if not report.categories:
        out.append("No spending.")
    width = max((len(line.name) for line in report.categories), default=0)
    for line in report.categories:
        amount = format_cents(line.cents)
        out.append(f"{line.name:<{width}}  {amount:>10}  {line.share:>3}%  {_change(line.change)}")
    return "\n".join(out) + "\n"


def render_json(report: Report) -> str:
    return json.dumps(asdict(report), indent=2, ensure_ascii=False) + "\n"
