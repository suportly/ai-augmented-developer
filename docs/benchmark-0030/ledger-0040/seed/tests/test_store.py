from datetime import date

from tinyledger.model import Entry
from tinyledger.store import load_entries, save_entries


def test_missing_file_is_an_empty_ledger(tmp_path):
    assert load_entries(tmp_path / "none.json") == []


def test_round_trip(tmp_path):
    path = tmp_path / "ledger.json"
    entries = [
        Entry(date(2026, 3, 2), "Café", -450, "food"),
        Entry(date(2026, 3, 1), "Salary", 250000),
    ]
    save_entries(path, entries)
    assert load_entries(path) == entries
