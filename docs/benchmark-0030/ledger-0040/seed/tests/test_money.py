import pytest

from tinyledger.money import format_cents, parse_amount


@pytest.mark.parametrize(
    ("text", "cents"),
    [("12.34", 1234), ("-12.5", -1250), ("1200", 120000), ("+0.07", 7), (" 3.00 ", 300)],
)
def test_parse_amount(text, cents):
    assert parse_amount(text) == cents


@pytest.mark.parametrize("text", ["", "abc", "1,50", "1.234", "--1", "1."])
def test_parse_amount_rejects(text):
    with pytest.raises(ValueError, match="invalid amount"):
        parse_amount(text)


@pytest.mark.parametrize(("cents", "text"), [(1234, "12.34"), (-5, "-0.05"), (0, "0.00")])
def test_format_cents(cents, text):
    assert format_cents(cents) == text
