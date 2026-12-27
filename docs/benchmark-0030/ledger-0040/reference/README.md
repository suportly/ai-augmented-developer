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

### From a bank statement to a report

```bash
tinyledger --ledger ledger.json import statement.csv
tinyledger --ledger ledger.json categorise rules.json
tinyledger --ledger ledger.json report 2026-03
```

`import` reads a CSV file with the columns `date`, `description` and `amount`,
separated by commas or by semicolons (then with a decimal comma). Rows the
ledger already holds are skipped.

`categorise` reads a JSON list of rules; the first one that matches wins, and
`min` and `max` are optional. Entries that already have a category keep it
unless `--overwrite` is given.

```json
[
  {"category": "transport", "contains": "uber"},
  {"category": "housing", "contains": "rent", "min": "500.00"}
]
```

`report` prints the totals of the month and its spending by category;
`--format json` prints the same data with integer cents.

Errors go to the standard error as `error: <message>` and exit with code 2.

## Development

Run the tests with `python3 -m pytest`.
