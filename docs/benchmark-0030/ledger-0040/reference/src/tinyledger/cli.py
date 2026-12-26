"""Command line of tinyledger."""

import argparse
import sys
from datetime import date
from pathlib import Path

from tinyledger.exporters import EXPORTERS
from tinyledger.importer import merge, parse_statement
from tinyledger.model import UNCATEGORISED, Entry
from tinyledger.money import format_cents, parse_amount
from tinyledger.report import build_report, render_json, render_text
from tinyledger.rules import apply_rules, load_rules
from tinyledger.store import load_entries, save_entries


def cmd_add(args: argparse.Namespace) -> None:
    entry = Entry(date.fromisoformat(args.date), args.description, parse_amount(args.amount))
    save_entries(args.ledger, [*load_entries(args.ledger), entry])
    print("added 1")


def cmd_list(args: argparse.Namespace) -> None:
    for e in load_entries(args.ledger):
        print(f"{e.date.isoformat()}  {format_cents(e.cents):>10}  {e.category or UNCATEGORISED}  {e.description}")


def cmd_export(args: argparse.Namespace) -> None:
    sys.stdout.write(EXPORTERS[args.format](load_entries(args.ledger)))


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8-sig")


def cmd_import(args: argparse.Namespace) -> None:
    ledger = load_entries(args.ledger)
    new, skipped = merge(ledger, parse_statement(_read(args.file)))
    save_entries(args.ledger, [*ledger, *new])
    print(f"imported {len(new)}, skipped {skipped}")


def cmd_categorise(args: argparse.Namespace) -> None:
    rules = load_rules(_read(args.rules))
    entries, changed = apply_rules(load_entries(args.ledger), rules, args.overwrite)
    save_entries(args.ledger, entries)
    print(f"categorised {changed}")


def cmd_report(args: argparse.Namespace) -> None:
    report = build_report(load_entries(args.ledger), args.month)
    sys.stdout.write(render_json(report) if args.format == "json" else render_text(report))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="tinyledger", description="Personal ledger.")
    parser.add_argument("--ledger", type=Path, default=Path("ledger.json"), help="ledger file")
    commands = parser.add_subparsers(dest="command", required=True)

    add = commands.add_parser("add", help="add one entry")
    add.add_argument("date", help="YYYY-MM-DD")
    add.add_argument("description")
    add.add_argument("amount", help="for example -12.50")
    add.set_defaults(run=cmd_add)

    show = commands.add_parser("list", help="list the entries")
    show.set_defaults(run=cmd_list)

    export = commands.add_parser("export", help="write the entries to the standard output")
    export.add_argument("--format", choices=sorted(EXPORTERS), default="csv")
    export.set_defaults(run=cmd_export)

    statement = commands.add_parser("import", help="import a bank statement (CSV)")
    statement.add_argument("file", type=Path)
    statement.set_defaults(run=cmd_import)

    categorise = commands.add_parser("categorise", help="assign categories with a rules file")
    categorise.add_argument("rules", type=Path, help="JSON list of rules")
    categorise.add_argument("--overwrite", action="store_true", help="replace existing categories")
    categorise.set_defaults(run=cmd_categorise)

    report = commands.add_parser("report", help="totals and spending by category for one month")
    report.add_argument("month", help="YYYY-MM")
    report.add_argument("--format", choices=["json", "text"], default="text")
    report.set_defaults(run=cmd_report)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        args.run(args)
    except (OSError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
