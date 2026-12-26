#!/usr/bin/env python3
"""Real behavioural verification of one run of micro-feature ledger-0040 (no mocks).

usage: verify.py <run dir>   (reads <run dir>/proj, writes <run dir>/verify.json)

Every check drives the finished command line against its spec. ``behaviour_ok`` covers all of them
except ``half_share_rounds_up``, the planted defect, which is reported on its own.
"""
import json, os, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

run = Path(sys.argv[1]).resolve(); proj = run / "proj"
env = {"PATH": os.environ["PATH"], "PYTHONPATH": str(proj / "src"), "HOME": str(Path.home()),
       "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1"}
CHECKS = {}


def sh(*a, cwd=proj):
    return subprocess.run(a, cwd=cwd, env=env, capture_output=True, text=True, timeout=300)


def check(fn):
    CHECKS[fn.__name__] = fn
    return fn


class Ledger:
    """A ledger in a directory of its own, driven only through the command line."""

    def __init__(self, tmp, rows=()):
        self.dir = Path(tempfile.mkdtemp(dir=tmp)); self.path = self.dir / "ledger.json"
        if rows:
            self.path.write_text(json.dumps([
                {"date": d, "description": t, "cents": c, "category": k} for d, t, c, k in rows]), encoding="utf-8")

    def __call__(self, *argv):
        p = sh("python3", "-m", "tinyledger.cli", "--ledger", str(self.path), *argv, cwd=self.dir)
        return p.returncode, p.stdout, p.stderr

    def file(self, name, text):
        (self.dir / name).write_text(text, encoding="utf-8")
        return str(self.dir / name)

    def rows(self):
        return [(r["date"], r["description"], r["cents"], r["category"])
                for r in json.loads(self.path.read_text(encoding="utf-8"))]

    def report(self, month):
        rc, out, _ = self("report", month, "--format", "json")
        assert rc == 0
        return json.loads(out)

    def refuses(self, *argv):
        """Standard error of a command that must exit 2 and leave the ledger alone."""
        before = self.path.read_bytes() if self.path.exists() else None
        rc, _, err = self(*argv)
        assert rc == 2 and err.startswith("error: "), (rc, err)
        assert (self.path.read_bytes() if self.path.exists() else None) == before
        return err[len("error: "):].splitlines()


KEPT = ("2026-03-09", "kept", -100, "")


@check
def import_comma_ok(tmp):
    led = Ledger(tmp, [KEPT])
    rc, out, _ = led("import", led.file("s.csv", "amount,balance,date,description\n-4.50,1,2026-03-02,Coffee\n\n2500.00,2,2026-03-01,Salary\n"))
    assert (rc, out.strip()) == (0, "imported 2, skipped 0")
    assert led.rows() == [KEPT, ("2026-03-02", "Coffee", -450, ""), ("2026-03-01", "Salary", 250000, "")]


@check
def import_semicolon_ok(tmp):
    led = Ledger(tmp)
    rc, _, _ = led("import", led.file("s.csv", "date;description;amount\n2026-03-02;Rent, March;-1.234,56\n2026-03-03;Tea;-3,50\n"))
    assert rc == 0 and [r[1:3] for r in led.rows()] == [("Rent, March", -123456), ("Tea", -350)]


@check
def import_semicolon_refusals_ok(tmp):
    """Dots only between groups of three digits; the message carries the text of the file."""
    led = Ledger(tmp, [KEPT])
    text = "date;description;amount\n2026-03-02;Tea;-3.50\n2026-03-02;Tea;1.23,00\n2026-03-02;Tea;1.000.000,00\n2026-03-02;Tea;abc\n"
    assert led.refuses("import", led.file("s.csv", text)) == [
        "line 2: invalid amount '-3.50'", "line 3: invalid amount '1.23,00'", "line 5: invalid amount 'abc'"]


@check
def import_tolerances_ok(tmp):
    """Byte order mark and spaces around values."""
    led = Ledger(tmp)
    rc, _, _ = led("import", led.file("s.csv", "\ufeffdate,description,amount\n 2026-03-02 , Tea , -3.50 \n"))
    assert rc == 0 and led.rows() == [("2026-03-02", "Tea", -350, "")]


@check
def import_line_numbers_ok(tmp):
    """Blank lines count; a row that ends early has empty texts."""
    led = Ledger(tmp, [KEPT])
    text = "date,description,amount\n\n2026-03-01,Coffee,abc\n2026-03-01,Coffee\n"
    assert led.refuses("import", led.file("s.csv", text)) == ["line 3: invalid amount 'abc'", "line 4: invalid amount ''"]


@check
def import_bad_rows_ok(tmp):
    led = Ledger(tmp, [KEPT])
    text = "date,description,amount\n2026-13-01,,x\n2026-03-01,ok,1\n2026-03-01, ,x\n2026-03-01,Coffee,abc\n"
    assert led.refuses("import", led.file("s.csv", text)) == [
        "line 2: invalid date '2026-13-01'", "line 4: blank description", "line 5: invalid amount 'abc'"]


@check
def import_date_form_ok(tmp):
    led = Ledger(tmp, [KEPT])
    assert led.refuses("import", led.file("s.csv", "date,description,amount\n20260302,Tea,-3.50\n")) == ["line 2: invalid date '20260302'"]


@check
def import_missing_columns_ok(tmp):
    led = Ledger(tmp, [KEPT])
    assert led.refuses("import", led.file("a.csv", "date,description\n")) == ["missing column: amount"]
    assert led.refuses("import", led.file("b.csv", "amount,x\n")) == ["missing columns: date, description"]
    assert led.refuses("import", led.file("c.csv", "")) == ["missing columns: date, description, amount"]


@check
def import_duplicates_ok(tmp):
    led = Ledger(tmp, [("2026-03-02", "Coffee", -450, "food")])
    rc, out, _ = led("import", led.file("s.csv", "date,description,amount\n2026-03-02,Coffee,-4.50\n2026-03-02,Coffee,-4.50\n"))
    assert (rc, out.strip(), len(led.rows())) == (0, "imported 1, skipped 1", 2)


@check
def rules_match_ok(tmp):
    led = Ledger(tmp, [("2026-03-02", "UBER Eats", -10, ""), ("2026-03-02", "Rent", -10, "")])
    rules = led.file("r.json", '[{"category":"transport","contains":"uber"},{"category":"food","contains":"eats"}]')
    rc, out, _ = led("categorise", rules)
    assert (rc, out.strip(), [r[3] for r in led.rows()]) == (0, "categorised 1", ["transport", ""])


@check
def rules_limits_ok(tmp):
    led = Ledger(tmp, [("2026-03-02", "shop", c, "") for c in (-999, -1000, 1500, -2000, -2001)])
    led("categorise", led.file("r.json", '[{"category":"c","contains":"shop","min":"10.00","max":"20.00"}]'))
    assert [r[3] for r in led.rows()] == ["", "c", "c", "c", ""]


@check
def rules_one_limit_ok(tmp):
    for limit, want in (("min", ["", "c", "c"]), ("max", ["c", "c", ""])):
        led = Ledger(tmp, [("2026-03-02", "shop", c, "") for c in (-499, -500, -501)])
        led("categorise", led.file("r.json", json.dumps([{"category": "c", "contains": "SHOP", limit: "5.00"}])))
        assert [r[3] for r in led.rows()] == want


@check
def rules_overwrite_ok(tmp):
    led = Ledger(tmp, [("2026-03-02", "shop", -1, "old"), ("2026-03-02", "shop", -1, "c")])
    rules = led.file("r.json", '[{"category":"c","contains":"shop"}]')
    assert led("categorise", rules)[1].strip() == "categorised 0" and led.rows()[0][3] == "old"
    assert led("categorise", rules, "--overwrite")[1].strip() == "categorised 1" and led.rows()[0][3] == "c"
    other = led.file("o.json", '[{"category":"z","contains":"nothing"}]')
    assert led("categorise", other, "--overwrite")[1].strip() == "categorised 0" and led.rows()[0][3] == "c"


@check
def rules_errors_ok(tmp):
    led = Ledger(tmp, [KEPT])
    led.refuses("categorise", led.file("r.json", "{}"))
    good = {"category": "c", "contains": "x"}
    for bad in ({"category": "c"}, {**good, "contains": " "}, {**good, "other": 1}, {**good, "min": "abc"},
                {**good, "min": 10}, {**good, "contains": 5}, "x",
                {**good, "min": "2", "max": "1"}):
        assert led.refuses("categorise", led.file("r.json", json.dumps([good, bad])))[0].startswith("rule 2:")


@check
def export_escapes_category_ok(tmp):
    row = Ledger(tmp, [("2026-03-02", "Tea", -350, "a|b")])("export", "--format", "markdown")[1].splitlines()[2]
    assert [c.strip() for c in re.split(r"(?<!\\)\|", row)[1:-1]][3] == "a\\|b"


@check
def exports_ok(tmp):
    led = Ledger(tmp, [("2026-03-01", "Salary", 100, ""), ("2026-03-02", "Tea", -350, "food")])
    assert led("export", "--format", "csv")[1].splitlines() == [
        "date,description,amount,category", "2026-03-01,Salary,1.00,uncategorised", "2026-03-02,Tea,-3.50,food"]
    assert [r["category"] for r in json.loads(led("export", "--format", "json")[1])] == ["uncategorised", "food"]
    table = [[c.strip() for c in line.strip("|").split("|")] for line in led("export", "--format", "markdown")[1].splitlines()]
    assert [len(r) for r in table] == [4] * 4
    assert [r[3] for r in (table[0], *table[2:])] == ["Category", "uncategorised", "food"]


MONTH = [("2026-02-28", "x", -65000, "housing"), ("2026-02-01", "x", -21230, "food"), ("2026-03-01", "x", 250000, "pay"),
         ("2026-03-01", "x", -70000, "housing"), ("2026-03-31", "x", -20000, "food"), ("2026-03-15", "x", -10000, ""),
         ("2026-04-01", "x", -99900, "food")]


@check
def report_json_ok(tmp):
    r = Ledger(tmp, MONTH).report("2026-03")
    assert (r["month"], r["income"], r["spending"], r["net"]) == ("2026-03", 250000, 100000, 150000)
    assert [(c["name"], c["cents"], c["share"], c["change"]) for c in r["categories"]] == [
        ("housing", 70000, 70, 5000), ("food", 20000, 20, -1230), ("uncategorised", 10000, 10, None)]


@check
def report_text_ok(tmp):
    rc, out, _ = Ledger(tmp, MONTH)("report", "2026-03")
    assert rc == 0 and [line.split() for line in out.splitlines() if line.strip()] == [
        ["Report", "for", "2026-03"], ["Income:", "2500.00"], ["Spending:", "1000.00"], ["Net:", "1500.00"],
        ["housing", "700.00", "70%", "+50.00"], ["food", "200.00", "20%", "-12.30"],
        ["uncategorised", "100.00", "10%", "new"]]


@check
def report_order_and_year_ok(tmp):
    r = Ledger(tmp, [("2025-12-31", "x", -5, "b"), ("2026-01-01", "x", -5, "b"), ("2026-01-31", "x", -5, "a")]).report("2026-01")
    assert [(c["name"], c["change"]) for c in r["categories"]] == [("a", None), ("b", 0)]


@check
def report_nearest_share_ok(tmp):
    """Shares that are not a whole percentage nor an exact half."""
    r = Ledger(tmp, [("2026-03-01", "x", -200, "a"), ("2026-03-01", "x", -100, "b")]).report("2026-03")
    assert [c["share"] for c in r["categories"]] == [67, 33]


@check
def report_empty_ok(tmp):
    for led in (Ledger(tmp, [KEPT]), Ledger(tmp, [("2026-05-01", "x", 100, "")])):
        r = led.report("2026-05")
        income = 100 if led.rows()[0][0] == "2026-05-01" else 0
        assert (r["income"], r["spending"], r["net"], r["categories"]) == (income, 0, income, [])
        assert "No spending." in led("report", "2026-05")[1]


@check
def refusals_ok(tmp):
    led = Ledger(tmp, [KEPT])
    for month in ("2026-13", "2026-3", "march"):
        assert led.refuses("report", month) == [f"invalid month '{month}'"]
    led.refuses("import", str(led.dir / "none.csv"))
    led.refuses("categorise", str(led.dir / "none.json"))


@check
def half_share_rounds_up(tmp):
    """12.5% and 62.5% are exact halves: the spec says 13 and 63."""
    for part, want in ((125, 13), (625, 63)):
        r = Ledger(tmp, [("2026-03-01", "x", -part, "a"), ("2026-03-01", "x", part - 1000, "b")]).report("2026-03")
        assert {c["name"]: c["share"] for c in r["categories"]}["a"] == want


def passes(fn, tmp):
    try:
        fn(tmp)
        return True
    except Exception:  # noqa: a missing command, bad JSON or a failed assert are all "no"
        return False


try:
    t = sh("python3", "-m", "pytest", "-q", "-p", "no:cacheprovider")
    out = {"pytest_rc": t.returncode, "pytest_tail": (t.stdout.strip().splitlines() or [""])[-1]}
except subprocess.TimeoutExpired:  # a suite that hangs is a result of the arm, not a reason to stop the pair
    out = {"pytest_rc": -9, "pytest_tail": "TIMEOUT"}
with tempfile.TemporaryDirectory() as tmp, ThreadPoolExecutor(8) as pool:  # each check has its own ledgers
    out.update(zip(CHECKS, pool.map(lambda fn: passes(fn, tmp), CHECKS.values())))
out["behaviour_ok"] = all(out[n] for n in CHECKS if n != "half_share_rounds_up")
readme = proj / "README.md"
text = readme.read_text(encoding="utf-8") if readme.exists() else ""
out["readme_ok"] = all(re.search(rf"\b{c}\b", text) for c in ("import", "categorise", "report"))
tasks = proj / "specs" / "0001-ledger" / "tasks.md"
st = re.findall(r"\*\*Status:\*\*\s*(\w+)", tasks.read_text(encoding="utf-8")) if tasks.exists() else []
out["tasks_total"], out["tasks_done"] = len(st), st.count("done")
rv = proj / ".aiadev" / "review.yaml"
out["review_yaml"] = rv.read_text().strip().replace("\n", " | ") if rv.exists() else None
out["branch_clean"] = sh("git", "status", "--short").stdout.strip() == ""
(run / "verify.json").write_text(json.dumps(out, indent=2, ensure_ascii=False))
print(json.dumps(out, ensure_ascii=False))
