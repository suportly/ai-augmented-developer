from datetime import date

import pytest

from tinyledger.model import parse_date


def test_parse_date():
    assert parse_date("2026-03-02") == date(2026, 3, 2)


@pytest.mark.parametrize("text", ["2026-13-01", "2026-02-30", "20260302", "2026-3-2", "02/03/2026", ""])
def test_parse_date_rejects(text):
    with pytest.raises(ValueError, match=f"invalid date '{text}'"):
        parse_date(text)
