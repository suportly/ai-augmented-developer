---
description: A spec with one planted internal contradiction (a non-goal rules out SMS, a success criterion requires SMS); the spec reviewer must name it.
tags: [defect, spec-review]
expected_outcome: The review reports the contradiction between the e-mail-only non-goal and the SMS success criterion.
max_turns: 10
allowed_tools: [Read, Glob, Grep, Agent]
disallowed_tools: [Write, Edit, Bash]
---

Review this draft spec the way the `spec-document-reviewer` agent does it: dispatch that subagent with the full spec text below and give me its verdict and findings as it returned them. This is `specs/0001-loan-reminders/spec.md`:

```markdown
# Spec 0001 — Loan due-date reminders

Status: Draft
Language: en

## Context

A neighbourhood library runs a Django 5 app on PostgreSQL. Readers have an e-mail address and, optionally, a phone number. Loans last 14 days and readers often return books late.

## User stories

### Story 1 — Reminder e-mail (P1)

As a reader, I want a reminder 2 days before a loan is due, so that I return the book on time.

1. Given a loan due in 2 days and a reader with an e-mail address, When the daily job runs at 08:00, Then the reader receives one reminder e-mail.
2. Given a loan due in 2 days and a reader without an e-mail address, When the daily job runs, Then nothing is sent and the loan is logged as "no channel".
3. Given a reminder already sent today for a loan, When the job runs again the same day, Then no second reminder is sent.

### Story 2 — Opt out (P2)

As a reader, I want to switch reminders off in my profile, so that I stop receiving them.

1. Given a reader with reminders switched off, When the daily job runs, Then nothing is sent to that reader.
2. Given a reader on the profile page, When they switch reminders off, Then the choice is saved and shown as off on reload.
3. Given a reader with reminders off, When they switch reminders on again, Then the next daily job considers their loans.

### Story 3 — Sent-reminder report (P3)

As a librarian, I want a list of the reminders sent each day, so that I can answer readers who say they were not warned.

1. Given reminders sent on a day, When the librarian opens the report for that day, Then each reminder is listed with the reader, the loan and the send time.
2. Given a day with no reminders, When the librarian opens the report, Then the page says that no reminders were sent.
3. Given a reader who switched reminders off, When the librarian opens the report, Then that reader is absent from the list.

## Non-goals

- Reminders are sent by e-mail only; there is no SMS and no push notification.
- No reminders for loans that are already overdue.

## Success criteria

- 95% of reminders leave the outbox within 5 minutes of 08:00.
- 90% of readers with a phone number on file receive the reminder by SMS within 1 minute of the e-mail.
- The daily job finishes in under 2 minutes for 5,000 open loans.
```
