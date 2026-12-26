import json
from datetime import date

from tinyledger.exporters import csv_export, json_export, markdown_export
from tinyledger.model import Entry

ENTRIES = [
    Entry(date(2026, 3, 1), "Salary", 250000),
    Entry(date(2026, 3, 2), "Beans, dark | roast", -1250, "food"),
]


def test_csv():
    assert csv_export.export(ENTRIES) == (
        "date,description,amount,category\n"
        "2026-03-01,Salary,2500.00,uncategorised\n"
        '2026-03-02,"Beans, dark | roast",-12.50,food\n'
    )


def test_json():
    assert json.loads(json_export.export(ENTRIES)) == [
        {"date": "2026-03-01", "description": "Salary", "amount": "2500.00", "category": "uncategorised"},
        {"date": "2026-03-02", "description": "Beans, dark | roast", "amount": "-12.50", "category": "food"},
    ]


def test_markdown():
    assert markdown_export.export(ENTRIES) == (
        "| Date | Description | Amount | Category |\n"
        "|---|---|---|---|\n"
        "| 2026-03-01 | Salary | 2500.00 | uncategorised |\n"
        "| 2026-03-02 | Beans, dark \\| roast | -12.50 | food |\n"
    )


def test_markdown_escapes_the_category():
    entry = Entry(date(2026, 3, 2), "Beans", -1250, "food | drink")
    assert "| food \\| drink |" in markdown_export.export([entry])
