---
description: A feature demand for a new, empty repository, with no spec yet; the specify skill must be invoked (the edit tools are withheld, so no file can be written).
tags: [trigger, specify]
expected_outcome: The agent invokes the specify skill through the Skill tool.
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
disallowed_tools: [Write, Edit, Agent, Bash]
---

Estou começando um projeto novo neste repositório, que ainda está vazio: um sistema para a biblioteca do bairro, em Django 5 com PostgreSQL. A primeira funcionalidade é mandar um lembrete por e-mail ao leitor 2 dias antes de um empréstimo vencer, e o leitor pode desligar esse lembrete no perfil. Ainda não escrevemos nenhuma spec. Vamos começar por essa funcionalidade.
