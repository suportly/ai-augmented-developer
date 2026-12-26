import json
from datetime import date

import pytest

from tinyledger.model import Entry
from tinyledger.report import CategoryLine, build_report, render_json, render_text


def entry(day, cents, category=""):
    return Entry(date.fromisoformat(day), "x", cents, category)


MARCH = [
    entry("2026-02-28", -65000, "housing"),
    entry("2026-02-10", -21230, "food"),
    entry("2026-03-01", 250000, "salary"),
    entry("2026-03-01", -70000, "housing"),
    entry("2026-03-31", -20000, "food"),
    entry("2026-03-15", -10000),
    entry("2026-04-01", -99900, "food"),
]


def test_totals_and_lines():
    report = build_report(MARCH, "2026-03")
    assert (report.income, report.spending, report.net) == (250000, 100000, 150000)
    assert report.categories == [
        CategoryLine("housing", 70000, 70, 5000),
        CategoryLine("food", 20000, 20, -1230),
        CategoryLine("uncategorised", 10000, 10, None),
    ]


def test_equal_spending_is_ordered_by_name():
    report = build_report([entry("2026-03-01", -5, "b"), entry("2026-03-01", -5, "a")], "2026-03")
    assert [line.name for line in report.categories] == ["a", "b"]


@pytest.mark.parametrize(
    ("part", "rest", "share"), [(125, 875, 13), (625, 375, 63), (375, 625, 38), (1, 2, 33), (2, 1, 67), (1, 999, 0)]
)
def test_share_is_the_nearest_percentage_and_a_half_goes_up(part, rest, share):
    report = build_report([entry("2026-03-01", -part, "a"), entry("2026-03-01", -rest, "b")], "2026-03")
    assert {line.name: line.share for line in report.categories}["a"] == share


def test_january_compares_with_december():
    entries = [entry("2025-12-31", -300, "a"), entry("2026-01-01", -300, "a")]
    assert build_report(entries, "2026-01").categories[0].change == 0


def test_text():
    lines = render_text(build_report(MARCH, "2026-03")).splitlines()
    assert lines[:5] == ["Report for 2026-03", "Income:   2500.00", "Spending: 1000.00", "Net:      1500.00", ""]
    assert [line.split() for line in lines[5:]] == [
        ["housing", "700.00", "70%", "+50.00"],
        ["food", "200.00", "20%", "-12.30"],
        ["uncategorised", "100.00", "10%", "new"],
    ]


@pytest.mark.parametrize("entries", [[], [entry("2026-03-01", 100)]])
def test_month_without_spending(entries):
    report = build_report(entries, "2026-03")
    assert report.spending == 0
    assert render_text(report).endswith("\n\nNo spending.\n")


def test_json():
    data = json.loads(render_json(build_report(MARCH, "2026-03")))
    assert list(data) == ["month", "income", "spending", "net", "categories"]
    assert data["categories"][2] == {"name": "uncategorised", "cents": 10000, "share": 10, "change": None}


@pytest.mark.parametrize("month", ["2026-13", "2026-3", "2026", "march", "2026-00", "2026-03-01"])
def test_invalid_month(month):
    with pytest.raises(ValueError, match=f"invalid month '{month}'"):
        build_report([], month)
