# Model tiers (read on demand)

Read at every dispatch. Single map from tier to Claude Code model; one line per tier.

| Tier | Claude Code model |
|---|---|
| `barato` | `haiku` |
| `intermediário` | `sonnet` |
| `capaz` | `opus` |

## Choice rule

- Task mecânica com código completo no plano e 1–2 arquivos: `barato`.
- Task com integração entre arquivos ou julgamento de design: `intermediário`.
  Esse nível é também o piso do revisor por task: nunca abaixo dele.
- Revisão da branch (`code-reviewer`): `capaz`.
- Rodada 4 ou 5 do laço de correção: sobe um nível acima do implementador
  anterior; se já estiver em `capaz`, permanece em `capaz`.

## Resolving the tier

- Claude Code: the orchestrator passes the model resolved from the table as the
  `model` of the `Agent` call.
- Antigravity, Codex, Gemini CLI and OpenCode do not resolve a tier: the tier
  is only a recomendação written in the dispatch text.

## Note

The cheapest model spends 2–3x more turns on multi-step work (superpowers), so `barato` applies only to a task with complete code in the plan; if the benchmark shows a higher cost, return it to `sonnet` in the table.
