# Feature specification: Statement import, categories and monthly report

> Produced by `specify`. **What** and **why** only; planning and code belong in `plan.md` and `tasks.md`.

**Branch:** `feature/ledger`
**Created:** 2026-04-06
**Status:** Approved
**Spec ID:** 1
**Language:** en
**UI:** no

---

<!-- section: Problem -->
## Problem

Entries are typed one at a time with `add`, nothing assigns the category that every entry can already hold, and the only way to see where the money went is to export the ledger and add it up elsewhere. The bank offers a CSV statement every month; reading it, sorting it into categories and summing it up is an hour of manual work.

<!-- section: Reconnaissance -->
## Reconnaissance

- **command line** — entry: `src/tinyledger/cli.py` · auth: none · integration: `src/tinyledger/store.py`
- **exporters** — entry: `src/tinyledger/exporters/__init__.py` · auth: none · integration: `src/tinyledger/model.py`
- **amounts** — entry: `src/tinyledger/money.py` · auth: none · integration: `parse_amount`

<!-- section: Users and stakeholders -->
## Users and stakeholders

- One person keeping a household ledger on their own machine.

<!-- section: Success criteria -->
## Success criteria

- A bank statement becomes categorised entries and a monthly report with three commands.
- A command that fails leaves the ledger file as it was.
- The project keeps no dependency outside the Python standard library.

<!-- section: Non-goals -->
## Non-goals

- Several currencies, budgets, charts.
- Editing or removing entries.
- Fetching statements from a bank.

<!-- section: User stories -->
## User stories

### Story 1 — Import a bank statement (P1)

As the ledger's owner, I want to import the CSV statement of my bank so that I do not type entries by hand.

**Acceptance scenarios**:

1. Given a comma-separated statement whose header has `date`, `description` and `amount` in any order, when it is imported, then every row becomes one entry without a category, in file order; other columns and blank lines are ignored, and so are the spaces around a value. Dates are written `YYYY-MM-DD`; any other form is an invalid date, as in `add`.
2. Given a statement separated by semicolons, with a decimal comma and optional dots between thousands (`-1.234,56`), when it is imported, then the amounts are read as such (`-1234.56`). Dots stand only between groups of three digits: `-3.50` is an invalid amount in such a statement.
3. Given a statement with rows that have an invalid date, a blank description or an invalid amount, when it is imported, then the import is refused and every such row is reported as `line N: <reason>`, where N is the line in the file, counted from the header as line 1 with the blank lines included, and the reason is `invalid date '<text>'`, `blank description` or `invalid amount '<text>'`; a row with several problems reports the first of them in that order. `<text>` is what the file says, and a row that ends early has empty texts in the columns it lacks.
4. Given a statement without one of the three columns, when it is imported, then the import is refused with `missing column: <name>`, or `missing columns: <name>, <name>` in the order date, description, amount. An empty file lacks all three.
5. Given a statement that overlaps the ledger, when it is imported, then a row is skipped when the ledger already holds an entry with the same date, description and amount. Each entry in the ledger accounts for one row only: two equal rows against one equal entry add one entry.

### Story 2 — Categorise with rules (P1)

As the ledger's owner, I want rules that assign categories so that recurring entries sort themselves.

The rules file is a JSON list of objects. `category` and `contains` are required texts; `min` and `max` are optional amounts written as text (`"100.00"`).

**Acceptance scenarios**:

1. Given a rule whose `contains` appears in the description in any letter case, when the rules are applied, then the entry gets the rule's `category`; when several rules match, the first one in the file wins, and when none matches the entry stays as it is.
2. Given a rule with `min`, `max` or both, when the rules are applied, then it matches only entries whose amount, without its sign, lies between the limits; the limits themselves match.
3. Given an entry that already has a category, when the rules are applied, then it keeps that category, unless overwriting was asked for.
4. Given a rules file that is not a JSON list, or a rule that is not an object, lacks a required key or has it blank or not a text, has a key other than the four above, has a limit that is not a text or not a valid amount, or has `min` above `max`, when it is loaded, then it is refused; the message for a bad rule starts with `rule N:`, counting from 1.

### Story 3 — Categories in the exports (P2)

As the ledger's owner, I want the category in every export so that I can keep working with the data elsewhere.

**Acceptance scenarios**:

1. Given entries with categories, when they are exported as CSV, then the last column is `category`.
2. Given entries with categories, when they are exported as JSON, then every object has a `category` key.
3. Given entries with categories, when they are exported as Markdown, then the last column is `Category`, with any `|` in it escaped as in the description.
4. Given an entry without a category, when it is exported in any of the three formats, then its category is `uncategorised`.

### Story 4 — Monthly report (P1)

As the ledger's owner, I want a report for one month so that I see where the money went.

**Acceptance scenarios**:

1. Given a month written as `YYYY-MM`, when the report is built, then it covers the entries dated from the first to the last day of that month and gives the income (sum of the positive amounts), the spending (sum of the negative amounts, shown without the sign) and the net (income minus spending).
2. Given spending in several categories, when the report is built, then there is one line per category with its spending, largest first and by name when equal; entries without a category count as `uncategorised`. Income does not appear in the lines.
3. Given the lines of a report, when the share of each category in the month's spending is shown, then it is a whole percentage, rounded to the nearest one, with an exact half rounded up. The shares need not add up to 100.
4. Given spending in the previous calendar month, when the report is built, then every line shows the change from that month's spending in the same category; a category without spending in the previous month shows `new`. The month before January is December of the year before.
5. Given a month without entries, when the report is built, then the three totals are zero and the text report says `No spending.` in place of the lines, as it does for a month that has only income.
6. Given a month that is not a valid `YYYY-MM`, when the report is asked for, then it is refused with `invalid month '<text>'`.

### Story 5 — Commands (P1)

As the ledger's owner, I want the three features on the command line so that a month takes a minute.

**Acceptance scenarios**:

1. Given a statement file, when `import FILE` runs, then the new entries are appended to the ledger and it prints `imported N, skipped M`.
2. Given a rules file, when `categorise RULES` runs, with or without `--overwrite`, then the ledger is updated and it prints `categorised N`, where N is the number of entries whose category changed.
3. Given a ledger, when `report MONTH` runs, then it prints the text report below; `report MONTH --format json` prints an object with `month`, `income`, `spending`, `net` and `categories`, a list of objects with `name`, `cents`, `share` and `change`. Amounts are integer cents and `change` is `null` for a new category.
4. Given a statement or rules file that does not exist, or any refusal described in the stories above, when a command runs, then the message goes to the standard error after a single `error: `, the exit code is 2 and the ledger file is unchanged. When a statement has several bad rows, each is on its own line.

The text report:

```text
Report for 2026-03
Income:   2500.00
Spending: 1000.00
Net:      1500.00

housing        700.00   70%  +50.00
food           200.00   20%  -12.30
transport      100.00   10%  new
```

Column widths are free. The change always carries its sign, and no change is `+0.00`.

<!-- section: Clarifications -->
## Clarifications

- None open.

<!-- section: Data touched -->
## Data touched

- The ledger file. Its format does not change: `category` is already stored.

<!-- section: Out-of-band effects -->
## Out-of-band effects

- None.

<!-- section: Open risks -->
## Open risks

- Banks use other column names. Renaming the header by hand is acceptable for now.

## Assumptions

- Statements are UTF-8, with or without a byte order mark, and a row takes one line. [impact: low]
- A semicolon in the header means a statement separated by semicolons. [impact: low]

<!-- section: Traceability -->
## Traceability

- Originating issue: none
- Related specs: none
- Constitution articles invoked: I, II, III, IV
