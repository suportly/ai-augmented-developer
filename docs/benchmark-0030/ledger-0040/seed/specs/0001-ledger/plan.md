# Implementation plan: Statement import, categories and monthly report

> Produced by the `plan` skill: **how** the spec is realized. Do not rewrite `spec.md` here.

**Branch:** `feature/ledger`
**Date:** 2026-04-06
**Spec:** [spec.md](./spec.md)
**Plan version:** 1
**Language:** en

---

## Summary

Three new modules of pure functions (`importer`, `rules`, `report`), one small edit in each exporter, and three subcommands that read files, call those functions and save. Only `cli.py` and `store.py` touch the disk.

## Technical context

| Field | Value |
|---|---|
| Active preset | lean |
| Language / runtime | Python 3.10+ |
| Primary dependencies | none (standard library) |
| Storage | one JSON file |
| Testing framework | pytest |
| Target platform(s) | command line |
| Performance budget | N/A |
| Security considerations | reads local files named by the user; nothing leaves the machine |

## Constitution check

| Article | Applies? | Status | Evidence |
|---|---|---|---|
| I. Spec-first | Yes | PASS | `spec.md` approved on 2026-04-06 |
| II. Test-first | Yes | PASS | all tasks begin with a failing test |
| III. Simplicity | Yes | PASS | functions and frozen dataclasses, no plugin layer |
| IV. Evidence over claims | Yes | PASS | `python3 -m pytest` after every task |
| V. Provider pattern | No | N/A | no external service |
| VI. Privacy by design | Yes | PASS | no logs; data stays in the user's file |
| VII. Attribution | No | N/A | nothing adapted |
| Preset-specific articles | No | N/A | none in `lean` |

## Architecture decisions

- **ADR-1 — Pure modules, thin commands.** The new modules receive text and entries and return values; the commands do the reading and saving. Trade-off: the text of a file is held in memory, fine for a household ledger.
- **ADR-2 — Errors are `ValueError` subclasses.** `main` already turns `ValueError` and `OSError` into `error: ...` and exit code 2. Several problems in one statement are joined with newlines in one exception.
- **ADR-3 — Save once, at the end.** A command computes the whole new list before calling `save_entries`, so a refusal cannot leave a half-written ledger.
- **ADR-4 — Integer cents everywhere.** Only `money.py` converts to and from text.

## Module design

### `importer.py`

```python
class StatementError(ValueError): ...

def parse_statement(text: str) -> list[Entry]: ...
def merge(ledger: list[Entry], imported: list[Entry]) -> tuple[list[Entry], int]:
    """Entries to append and the number of rows skipped."""
```

Dates go through `parse_date` of `model.py`, which `add` already uses. The delimiter is `;` when the header line has one, else `,`. With `;`, dots are removed only when they separate groups of three digits; any other dot makes the amount invalid. What is left goes to `parse_amount` with its comma turned into a dot:

```python
_DECIMAL_COMMA = re.compile(r"[+-]?(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?", re.ASCII)

def _cents_from_comma(raw: str) -> int:
    if not _DECIMAL_COMMA.fullmatch(raw):
        raise ValueError(f"invalid amount '{raw}'")
    return parse_amount(raw.replace(".", "").replace(",", "."))
```

`merge` counts what the ledger holds:

```python
held = Counter((e.date, e.description, e.cents) for e in ledger)
for e in imported:
    key = (e.date, e.description, e.cents)
    if held[key] > 0:
        held[key] -= 1
    else:
        new.append(e)
```

### `rules.py`

```python
class RulesError(ValueError): ...

@dataclass(frozen=True)
class Rule:
    category: str
    contains: str
    min_cents: int | None = None
    max_cents: int | None = None

def load_rules(text: str) -> list[Rule]: ...
def apply_rules(entries: list[Entry], rules: list[Rule], overwrite: bool = False) -> tuple[list[Entry], int]:
    """All entries, in the same order, and how many changed category."""
```

### `report.py`

```python
@dataclass(frozen=True)
class CategoryLine:
    name: str
    cents: int
    share: int
    change: int | None

@dataclass(frozen=True)
class Report:
    month: str
    income: int
    spending: int
    net: int
    categories: list[CategoryLine]

def build_report(entries: list[Entry], month: str) -> Report: ...
def render_text(report: Report) -> str: ...
def render_json(report: Report) -> str: ...
```

`build_report` sums the spending by category for the month and for the one before it, then makes the lines:

```python
spent = spending_by_category(entries, month)
before = spending_by_category(entries, previous_month(month))
total = sum(spent.values())
lines = [
    CategoryLine(
        name=name,
        cents=cents,
        share=round(100 * cents / total),
        change=cents - before[name] if name in before else None,
    )
    for name, cents in sorted(spent.items(), key=lambda item: (-item[1], item[0]))
]
```

### Exporters

Each `export` adds the category as its last field, `e.category or UNCATEGORISED`; the Markdown export escapes `|` in it as it does in the description. The constant already exists in `model.py`.

### Commands

`import`, `categorise` and `report` follow the existing `cmd_*` functions. Files are read as `utf-8-sig`.

## Project structure changes

```text
src/tinyledger/importer.py                     (new)
src/tinyledger/rules.py                        (new)
src/tinyledger/report.py                       (new)
src/tinyledger/exporters/csv_export.py         (modified)
src/tinyledger/exporters/json_export.py        (modified)
src/tinyledger/exporters/markdown_export.py    (modified)
src/tinyledger/cli.py                          (modified)
README.md                                      (modified)
tests/test_importer.py                         (new)
tests/test_rules.py                            (new)
tests/test_report.py                           (new)
tests/test_exporters.py                        (modified)
tests/test_cli.py                              (modified)
```

## Phase breakdown

### Phase 1 — Reading and sorting

- `importer.py` and `rules.py` with their tests.

### Phase 2 — Output

- The category in the three exporters, then `report.py`.

### Phase 3 — Commands

- The three subcommands and the README.

## Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| A statement imported twice doubles the ledger | High | Med | `merge` counts entries already held |
| Someone reads the CSV export by column position | Low | Low | the new column goes last |

## Complexity tracking

No article is waived.

## Hand-off to `tasks`

Next skill: `tasks`. Constitution Check populated, structure delta accurate.
