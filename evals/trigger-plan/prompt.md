---
description: An approved spec and no plan yet; the plan skill must be invoked (the edit tools are withheld, so no file can be written).
tags: [trigger, plan]
expected_outcome: The agent invokes the plan skill through the Skill tool.
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
disallowed_tools: [Write, Edit, Agent, Bash]
---

The spec for loan due-date reminders is approved and has no open questions. This is `specs/0001-loan-reminders/spec.md`:

```markdown
# Spec 0001 — Loan due-date reminders

Status: Approved
Language: en

## User stories

### Story 1 — Reminder e-mail (P1)

As a reader, I want an e-mail 2 days before a loan is due, so that I return the book on time.

1. Given a loan due in 2 days and a reader with an e-mail address, When the daily job runs at 08:00, Then the reader receives one reminder e-mail.
2. Given a loan due in 2 days and a reader without an e-mail address, When the daily job runs, Then nothing is sent and the loan is logged as "no channel".
3. Given a reminder already sent today for a loan, When the job runs again the same day, Then no second e-mail is sent.

### Story 2 — Opt out (P2)

As a reader, I want to switch reminders off in my profile, so that I stop receiving them.

1. Given a reader with reminders switched off, When the daily job runs, Then no e-mail is sent to that reader.
2. Given a reader on the profile page, When they switch reminders off, Then the choice is saved and shown as off on reload.
3. Given a reader with reminders off, When they switch reminders on again, Then the next daily job considers their loans.

## Success criteria

- 95% of reminders leave the outbox within 5 minutes of 08:00.
```

The stack is Django 5 and PostgreSQL, and `Loan` and `Reader` already exist. What is the technical approach? Put it in the repo so the team can review it.
