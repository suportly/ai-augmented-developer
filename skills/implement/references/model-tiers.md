# Model tiers (read once per session)

| Tier | Claude Code model |
|---|---|
| `barato` | `haiku` |
| `intermediário` | `sonnet` |
| `capaz` | `opus` |

## Choice rule

- Task mecânica com código completo no plano e 1–2 arquivos: `barato`.
- Task com integração entre arquivos ou julgamento de design: `intermediário`.
  Esse nível é também o piso do revisor por task.
- Revisão da branch e re-revisão da onda (`code-reviewer`): `intermediário`.
- Rodada 4 ou 5 do laço de correção: sobe um nível acima do implementador
  anterior; se já estiver em `capaz`, permanece em `capaz`. `capaz` só entra aqui.

## Resolving the tier

- Claude Code: pass the table's model as the `model` of the `Agent` call.
- Antigravity, Codex, Gemini CLI and OpenCode: the tier is only a
  recomendação in the dispatch text.

## Note

The cheapest model spends 2–3x more turns on multi-step work (superpowers), so `barato` applies only to a task with complete code in the plan; if the benchmark shows a higher cost, return it to `sonnet` in the table.
