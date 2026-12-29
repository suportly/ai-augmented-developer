# Tasks: Statement import, categories and monthly report

**Branch:** `feature/ledger`
**Plan:** [plan.md](./plan.md)
**Generated:** 2026-04-06
**Language:** en

---

## How to read this file

- Tasks run top-to-bottom, one commit each, subject with the task id.
- `Status` (`pending`, `in_progress`, `blocked`, `done`) is owned by `implement`.

## Task list

### T001 — Statement import

- **Status:** pending
- **Depends on:** —
- **Batch:** —
- **Files:**
  - create: `src/tinyledger/importer.py`
  - test: `tests/test_importer.py`
- **Spec scenarios:** Story 1 scenario 1, scenario 2, scenario 3, scenario 4, scenario 5
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason.
  - [ ] Minimum implementation makes the test pass.
  - [ ] `parse_statement` and `merge` have the signatures given in the plan.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(importer): T001 Statement import`.
- **Notes:** Plan section `importer.py`. No file access in this module; the command comes in T007.

### T002 — Categorisation rules

- **Status:** pending
- **Depends on:** —
- **Batch:** —
- **Files:**
  - create: `src/tinyledger/rules.py`
  - test: `tests/test_rules.py`
- **Spec scenarios:** Story 2 scenario 1, scenario 2, scenario 3, scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason.
  - [ ] Minimum implementation makes the test pass.
  - [ ] `load_rules` and `apply_rules` have the signatures given in the plan.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(rules): T002 Categorisation rules`.
- **Notes:** Plan section `rules.py`.

### T003 — Category in the CSV export

- **Status:** pending
- **Depends on:** —
- **Batch:** B1
- **Files:**
  - modify: `src/tinyledger/exporters/csv_export.py`
  - test: `tests/test_exporters.py`
- **Spec scenarios:** Story 3 scenario 1, scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason.
  - [ ] Minimum implementation makes the test pass.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(exporters): T003 Category in the CSV export`.
- **Notes:** Plan section Exporters.

### T004 — Category in the JSON export

- **Status:** pending
- **Depends on:** —
- **Batch:** B1
- **Files:**
  - modify: `src/tinyledger/exporters/json_export.py`
  - test: `tests/test_exporters.py`
- **Spec scenarios:** Story 3 scenario 2, scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason.
  - [ ] Minimum implementation makes the test pass.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(exporters): T004 Category in the JSON export`.
- **Notes:** Plan section Exporters.

### T005 — Category in the Markdown export

- **Status:** pending
- **Depends on:** —
- **Batch:** B1
- **Files:**
  - modify: `src/tinyledger/exporters/markdown_export.py`
  - test: `tests/test_exporters.py`
- **Spec scenarios:** Story 3 scenario 3, scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason.
  - [ ] Minimum implementation makes the test pass.
  - [ ] A `|` in a category is escaped as in a description.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(exporters): T005 Category in the Markdown export`.
- **Notes:** Plan section Exporters.

### T006 — Monthly report

- **Status:** pending
- **Depends on:** —
- **Batch:** —
- **Files:**
  - create: `src/tinyledger/report.py`
  - test: `tests/test_report.py`
- **Spec scenarios:** Story 4 scenario 1, scenario 2, scenario 3, scenario 4, scenario 5, scenario 6
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason.
  - [ ] Minimum implementation makes the test pass.
  - [ ] `build_report`, `render_text` and `render_json` have the signatures given in the plan.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(report): T006 Monthly report`.
- **Notes:** Plan section `report.py`. The text and JSON formats are in Story 5 of the spec.

### T007 — Commands `import`, `categorise` and `report`

- **Status:** pending
- **Depends on:** T001, T002, T006
- **Batch:** —
- **Files:**
  - modify: `src/tinyledger/cli.py`
  - modify: `README.md`
  - test: `tests/test_cli.py`
- **Spec scenarios:** Story 5 scenario 1, scenario 2, scenario 3, scenario 4; Success criterion #1, #2, #3
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason.
  - [ ] Minimum implementation makes the test pass.
  - [ ] The README shows the three commands and an example rules file.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(cli): T007 Commands import, categorise and report`.
- **Notes:** Plan section Commands.

## Parallelization hints

- Parallel group A: T001, T002, T006; the rest serial. T003, T004 and T005 are one batch: the same edit in three files.

## Post-task checklist

After every task: commit references the task id; status updated.

After all tasks:

- [ ] Full test suite passes (`python3 -m pytest`).
- [ ] `analyze` skill runs and reports no drift vs spec / plan.
- [ ] Hand off to `requesting-code-review`.
