import pytest

from tinyledger.cli import main


@pytest.fixture
def ledger(tmp_path):
    return tmp_path / "ledger.json"


def run(ledger, *argv):
    return main(["--ledger", str(ledger), *argv])


def test_add_then_list(ledger, capsys):
    assert run(ledger, "add", "2026-03-02", "Coffee beans", "-12.50") == 0
    assert run(ledger, "list") == 0
    out = capsys.readouterr().out.splitlines()
    assert out[0] == "added 1"
    assert out[1].split() == ["2026-03-02", "-12.50", "uncategorised", "Coffee", "beans"]


def test_export_defaults_to_csv(ledger, capsys):
    run(ledger, "add", "2026-03-02", "Coffee beans", "-12.50")
    capsys.readouterr()
    assert run(ledger, "export") == 0
    assert "2026-03-02,Coffee beans,-12.50" in capsys.readouterr().out


@pytest.mark.parametrize("argv", [("2026-13-02", "x", "1"), ("20260302", "x", "1"), ("2026-03-02", "x", "abc")])
def test_add_rejects_bad_values(ledger, capsys, argv):
    assert run(ledger, "add", *argv) == 2
    assert capsys.readouterr().err.startswith("error: ")
    assert not ledger.exists()
