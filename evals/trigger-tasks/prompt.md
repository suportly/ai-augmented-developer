---
description: An approved plan and no task list yet; the tasks skill must be invoked (the edit tools are withheld, so no file can be written).
tags: [trigger, tasks]
expected_outcome: The agent invokes the tasks skill through the Skill tool.
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
disallowed_tools: [Write, Edit, Agent, Bash]
---

O plano da spec 0001 (lembrete de vencimento de empréstimo) foi aprovado ontem. Este é o `specs/0001-lembrete-de-vencimento/plan.md`:

```markdown
# Plano 0001 — Lembrete de vencimento de empréstimo

Status: Aprovado
Language: pt-BR

## Abordagem

- Um comando de gerenciamento `send_due_reminders` roda todo dia às 08:00 (cron do servidor).
- Ele seleciona os `Loan` que vencem em 2 dias, cujo `Reader` tem e-mail e `reminders_enabled = True`, e que ainda não têm `ReminderLog` do dia.
- Para cada empréstimo ele grava um `ReminderLog` e coloca o e-mail na fila de envio.
- O campo `Reader.reminders_enabled` (padrão `True`) é editável na página de perfil.

## Fases

1. Modelo `ReminderLog` e migração.
2. Comando `send_due_reminders` com a seleção e o envio.
3. Campo `reminders_enabled` no perfil do leitor.

## Constitution Check

Sem desvios.
```

Quebra isso em tarefas pra gente começar.
