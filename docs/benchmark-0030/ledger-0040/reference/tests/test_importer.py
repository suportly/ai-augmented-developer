from datetime import date

import pytest

from tinyledger.importer import StatementError, merge, parse_statement
from tinyledger.model import Entry

COFFEE = Entry(date(2026, 3, 2), "Coffee", -450)
SALARY = Entry(date(2026, 3, 1), "Salary", 250000)


def test_columns_in_any_order_with_extras_and_blank_lines():
    text = "amount,balance,date,description\n-4.50,10,2026-03-02,Coffee\n\n2500.00,11,2026-03-01,Salary\n"
    assert parse_statement(text) == [COFFEE, SALARY]


@pytest.mark.parametrize(
    ("raw", "cents"), [("-1.234,56", -123456), ("1234,5", 123450), ("12", 1200), ("1.000.000,00", 100000000)]
)
def test_semicolon_statement_uses_decimal_comma(raw, cents):
    [entry] = parse_statement(f"date;description;amount\n2026-03-02;Rent, March;{raw}\n")
    assert (entry.description, entry.cents) == ("Rent, March", cents)


def test_every_bad_row_is_reported_with_its_line():
    text = (
        "date,description,amount\n"
        "2026-13-01,,x\n"
        "2026-03-01,ok,1\n"
        "\n"
        "2026-03-01, ,x\n"
        "2026-03-01,Coffee,1.2.3\n"
        "2026-03-01,Coffee\n"
        ",,\n"
    )
    with pytest.raises(StatementError) as caught:
        parse_statement(text)
    assert str(caught.value).splitlines() == [
        "line 2: invalid date '2026-13-01'",
        "line 5: blank description",
        "line 6: invalid amount '1.2.3'",
        "line 7: invalid amount ''",
        "line 8: invalid date ''",
    ]


@pytest.mark.parametrize("raw", ["1.23,00", "1,2.3", "-3.50", "1234.567,00", "3,", "1,234", "abc"])
def test_semicolon_statement_rejects_malformed_amounts(raw):
    with pytest.raises(StatementError, match=f"line 2: invalid amount '{raw}'"):
        parse_statement(f"date;description;amount\n2026-03-02;Rent;{raw}\n")


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("date,description\n", "missing column: amount"),
        ("amount;x\n", "missing columns: date, description"),
        ("", "missing columns: date, description, amount"),
    ],
)
def test_missing_columns(text, message):
    with pytest.raises(StatementError) as caught:
        parse_statement(text)
    assert str(caught.value) == message


def test_merge_skips_one_row_per_ledger_entry():
    assert merge([COFFEE], [COFFEE, COFFEE, SALARY]) == ([COFFEE, SALARY], 1)


def test_merge_ignores_the_category_of_the_ledger_entry():
    held = Entry(COFFEE.date, COFFEE.description, COFFEE.cents, "food")
    assert merge([held], [COFFEE]) == ([], 1)
