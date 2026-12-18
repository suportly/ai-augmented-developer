# Design: Lista de tasks com ícone de status no plugin do Orca

**Branch:** `feature/0039-orca-task-list`
**Language:** pt-BR
**Date:** 2026-12-18

## Prototype

Sem protótipo: a ferramenta `Artifact` não está disponível nesta sessão, e a mudança é só um nível novo de linhas dentro do `Tree` que já existe (a 0037 desenhou as telas). Os wireframes em texto estão em *Wireframes*; a conferência visual real é o `orca plugin shot` do T015.

## Screen map

| Screen | Scenario | Task |
|---|---|---|
| 1 - Spec aberta com tasks | Story 1 scenario 1, scenario 4; Story 2 scenario 1 | T007, T011 |
| 2 - Task `unknown` | Story 1 scenario 2 | T007 |
| 3 - Spec sem tasks | Story 1 scenario 3 | T007, T010 |
| 4 - Tasks cortadas | Story 4 scenario 1 | T008, T009, T010 |
| 5 - Task atualizada ao vivo | Story 3 scenario 1, scenario 2, scenario 3 | T011 |
| 6 - Erro ao abrir `tasks.md` | Story 2 scenario 2 | T011 |

## Gaps

- A tabela de ícones (`more`, `play`, `error`, `check`, `info`) é uma escolha do plano (ADR-4) sem cor: se dois se confundirem no painel real, a tabela muda — motivado por Success criterion #1 (cinco ícones distintos); a conferência é o `shot` do T015.
- O texto `… N more tasks not shown` e o aviso `TASKS_CLIPPED_NOTICE` são escritos pelo plano, não pela spec (que só pede "uma linha de aviso" em português) — motivado por Story 4 scenario 1; T008 e T009 os fixam em teste.
- Não há tela para "tasks ainda não carregadas" (a spec aberta aparece primeiro só com os artefatos): nenhum cenário da spec a pede; é o efeito de ADR-1.
- A largura do painel (~258 px) corta a descrição na cauda: o estado em texto das tasks pode não aparecer inteiro; o ícone é o sinal principal — nenhum cenário motiva a medida; confirmar no `shot`.

## Wireframes

Convenção: `▾` aberta, `▸` fechada, e o nome entre colchetes é o ícone do Orca (`IconName`).

**Tela 1 — Spec aberta com tasks**

```text
▾ main · feature/0039
  ▾ 0039 — Lista de tasks…   implementing · 3/5 tasks · approved
      spec.md
      plan.md
      tasks.md
      [check] T001 — DTO de tasks            done
      [check] T002 — Estado do serviço       done
      [check] T003 — list(open)              done
      [play]  T004 — Orçamento de bytes      in progress
      [more]  T005 — Handler de specs.list   pending
  ▸ 0038 — Evolução pós-radar  complete · 12/12 tasks · merged
```

**Tela 2 — Task com status ilegível**

```text
      [check] T001 — Primeira               done
      [info]  T002 — Status inválido        unknown
```

**Tela 3 — Spec sem tasks**

```text
  ▾ 0040 — Só spec            spec · draft
      spec.md
```

**Tela 4 — Tasks cortadas (spec com 300 tasks, painel cheio)**

```text
  ▾ 0041 — Muito grande       implementing · 40/300 tasks · approved
      spec.md
      plan.md
      tasks.md
      [check] T001 — …                      done
      …
      [more]  T120 — …                      pending
      … 180 more tasks not shown
  ! Some tasks are not shown (aviso do painel, fixo)
```

**Tela 5 — Task atualizada ao vivo** (o agente salva `tasks.md`)

```text
antes:  [play]  T004 — Orçamento de bytes   in progress     3/5 tasks
depois: [check] T004 — Orçamento de bytes   done            4/5 tasks
```

A spec continua aberta e a seleção não se move.

**Tela 6 — Erro ao abrir**

```text
  ! That file no longer exists (mensagem fixa da 0037; a lista se atualiza)
```
