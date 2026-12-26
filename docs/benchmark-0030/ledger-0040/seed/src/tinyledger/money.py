"""Money as an integer number of cents. No floats anywhere."""

import re

_AMOUNT = re.compile(r"([+-]?)(\d+)(?:\.(\d{1,2}))?", re.ASCII)


def parse_amount(text: str) -> int:
    """Cents for a plain amount such as ``-12.5`` or ``1200``."""
    match = _AMOUNT.fullmatch(text.strip())
    if match is None:
        raise ValueError(f"invalid amount '{text}'")
    sign, units, fraction = match.groups()
    cents = int(units) * 100 + int((fraction or "").ljust(2, "0"))
    return -cents if sign == "-" else cents


def format_cents(cents: int) -> str:
    """``-1250`` becomes ``-12.50``."""
    sign = "-" if cents < 0 else ""
    units, fraction = divmod(abs(cents), 100)
    return f"{sign}{units}.{fraction:02d}"
