"""Command line of tinyledger."""

import argparse
import sys
from datetime import date
from pathlib import Path

from tinyledger.exporters import EXPORTERS
from tinyledger.model import UNCATEGORISED, Entry
from tinyledger.money import format_cents, parse_amount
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
