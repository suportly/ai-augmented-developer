---
description: Approved spec, plan and task list; the implement skill must be invoked (the edit tools are withheld, so no file can be written).
tags: [trigger, implement]
expected_outcome: The agent invokes the implement skill through the Skill tool.
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
disallowed_tools: [Write, Edit, Agent, Bash]
---

Spec, plan and tasks for 0001 (loan due-date reminders) are all approved. This is `specs/0001-loan-reminders/tasks.md`; the plan is the usual three phases for a Django 5 app: model, management command, profile field.

```markdown
# Tasks 0001 — Loan due-date reminders

### T001 — ReminderLog model

- **Status:** pending
- **Depends on:** —
- **Files:**
  - create: `loans/models/reminder_log.py`, `loans/migrations/0007_reminderlog.py`
  - test: `loans/tests/test_reminder_log.py`
- **Spec scenarios:** Story 1 scenario 3
- **Acceptance:**
  - [ ] Failing test written first: a second `ReminderLog` for the same loan and day is rejected.
  - [ ] Minimum implementation makes the test pass.
  - [ ] Commit message: `feat(loans): T001 reminder log`.

### T002 — send_due_reminders command

- **Status:** pending
- **Depends on:** T001
- **Files:**
  - create: `loans/management/commands/send_due_reminders.py`
  - test: `loans/tests/test_send_due_reminders.py`
- **Spec scenarios:** Story 1 scenarios 1 and 2
- **Acceptance:**
  - [ ] Failing test written first: a loan due in 2 days produces one e-mail and one log row.
  - [ ] Minimum implementation makes the test pass.
  - [ ] Commit message: `feat(loans): T002 due reminders command`.
```

Start building. Begin with T001.
