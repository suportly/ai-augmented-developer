# tinyledger

A personal ledger on the command line. Python standard library only; the
ledger is one JSON file and money is always an integer number of cents.

## Usage

```bash
tinyledger --ledger ledger.json add 2026-03-02 "Coffee beans" -12.50
tinyledger --ledger ledger.json list
tinyledger --ledger ledger.json export --format markdown
```

Negative amounts are spending, positive amounts are income. `export` writes
`csv`, `json` or `markdown` to the standard output.

Errors go to the standard error as `error: <message>` and exit with code 2.

## Development

Run the tests with `python3 -m pytest`.
