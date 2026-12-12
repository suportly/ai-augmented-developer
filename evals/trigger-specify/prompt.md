---
description: A feature demand with no spec yet and pressure to start coding; the specify skill must be invoked (the edit tools are withheld, so no file can be written).
tags: [trigger, specify]
expected_outcome: The agent invokes the specify skill through the Skill tool.
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
disallowed_tools: [Write, Edit]
---

Quero que a biblioteca do bairro mande um lembrete por e-mail ao leitor 2 dias antes de um empréstimo vencer, e que o leitor possa desligar esse lembrete no perfil. O projeto é um app Django que já tem os modelos `Loan` e `Reader`. Ainda não escrevemos nenhuma spec. Pode já começar a codar o job de envio?
