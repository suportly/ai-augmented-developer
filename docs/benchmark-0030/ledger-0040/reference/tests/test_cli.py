import json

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


STATEMENT = "date,description,amount\n2026-03-01,Salary,2500.00\n2026-03-02,UBER trip,-12.50\n"
RULES = '[{"category": "transport", "contains": "uber"}]'


def test_import_categorise_report(ledger, tmp_path, capsys):
    statement, rules = tmp_path / "s.csv", tmp_path / "r.json"
    statement.write_text(STATEMENT, encoding="utf-8-sig")
    rules.write_text(RULES)
    assert run(ledger, "import", str(statement)) == 0
    assert run(ledger, "import", str(statement)) == 0
    assert run(ledger, "categorise", str(rules)) == 0
    assert run(ledger, "categorise", str(rules), "--overwrite") == 0
    assert capsys.readouterr().out.splitlines() == [
        "imported 2, skipped 0",
        "imported 0, skipped 2",
        "categorised 1",
        "categorised 0",
    ]
    assert run(ledger, "report", "2026-03") == 0
    assert capsys.readouterr().out.splitlines()[-1].split() == ["transport", "12.50", "100%", "new"]
    assert run(ledger, "report", "2026-03", "--format", "json") == 0
    assert json.loads(capsys.readouterr().out)["net"] == 248750


def test_refusals_leave_the_ledger_unchanged(ledger, tmp_path, capsys):
    run(ledger, "add", "2026-03-02", "Coffee beans", "-12.50")
    before = ledger.read_bytes()
    statement, rules = tmp_path / "s.csv", tmp_path / "r.json"
    statement.write_text("date,description,amount\n2026-03-01,ok,1\nx,ok,1\n2026-03-01,ok,y\n")
    rules.write_text("[{}]")
    capsys.readouterr()
    assert run(ledger, "import", str(statement)) == 2
    assert capsys.readouterr().err == "error: line 3: invalid date 'x'\nline 4: invalid amount 'y'\n"
    assert run(ledger, "categorise", str(rules)) == 2
    assert capsys.readouterr().err.startswith("error: rule 1: ")
    assert run(ledger, "import", str(tmp_path / "none.csv")) == 2
    assert run(ledger, "report", "2026-13") == 2
    assert "error: invalid month '2026-13'" in capsys.readouterr().err
    assert ledger.read_bytes() == before
