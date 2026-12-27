# Tarefas: `implement` mais barato

**Branch:** `feature/0040-implement-cheaper`
**Plan:** [plan.md](./plan.md)
**Generated:** 2026-12-18
**Language:** pt-BR <!-- mirrors spec.md; write task descriptions in this language. -->

---

## How to read this file

- Tasks run top-to-bottom, one commit each, message starting with the task id.
- `Status` (`pending`, `in_progress`, `blocked`, `done`) is owned by `implement`.
- Tasks de texto de skill ou de agent têm teste de prosa (lê o texto, como `tests/test_implement_skill_drift.py`); tasks de código têm pytest.

## Task list

### T001 — Pacote de revisão: gravar commits, stat e diff de BASE..HEAD

- **Status:** done
- **Depends on:** —
- **Files:**
  - create: `src/aiadev/review_package.py`
  - test: `tests/test_review_package.py`
- **Spec scenarios:** Story 1 scenario 1, scenario 2; Success criterion #5
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(review-package): T001 Pacote de revisão: gravar commits, stat e diff de BASE..HEAD`.
- **Notes:** Grava `.aiadev/implement/<slug>/review-<base7>..<head7>.diff` com commits em formato médio, `git diff --stat` e `git diff -U10`, e devolve caminho e bytes. Recusa (sem gravar arquivo): intervalo vazio, `HEAD` que não descende de `BASE`, rev que não é commit, argumento começando com `-`, slug fora do formato de `tasks done`. Um teste por recusa.

### T002 — Espaço de trabalho com `.gitignore` interno e `--clean` restrito

- **Status:** done
- **Depends on:** T001
- **Files:**
  - modify: `src/aiadev/review_package.py`
  - test: `tests/test_review_package.py`
- **Spec scenarios:** Success criterion #12
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(review-package): T002 Espaço de trabalho com `.gitignore` interno e `--clean` restrito`.
- **Notes:** O diretório recebe um `.gitignore` com `*` na criação. `clean` só apaga `.aiadev/implement/<slug>/` e confere que o caminho resolvido está sob `.aiadev/implement/` do repositório; testes com caminho fora, com `..` e com link simbólico (nada é apagado). Nenhum acesso à rede.

### T003 — Comando `aiadev review-package`

- **Status:** done
- **Depends on:** T002
- **Files:**
  - create: `src/aiadev/commands/review_package.py`
  - modify: `src/aiadev/cli.py`
  - test: `tests/test_review_package.py`
- **Spec scenarios:** Story 1 scenario 1, scenario 2
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(cli): T003 Comando `aiadev review-package``.
- **Notes:** `aiadev review-package --feature <slug> BASE HEAD [--clean]` imprime caminho e tamanho; sai com código ≠ 0 e mensagem nas recusas da T001; registrado no `cli.py`. Teste via `CliRunner` num repositório git temporário (dois commits).

### T004 — Implementador grava o relatório em arquivo e responde em até 15 linhas

- **Status:** done
- **Depends on:** —
- **Files:**
  - create: `tests/test_implement_dispatch_text.py`
  - modify: `agents/implementer.md`
  - test: `tests/test_implementer_agent.py`
- **Spec scenarios:** Story 1 scenario 3; Success criterion #6
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(agents): T004 Implementador grava o relatório em arquivo e responde em até 15 linhas`.
- **Notes:** Teste de prosa falha primeiro. O agent manda gravar o relatório em `.aiadev/implement/<slug>/task-<id>-report.md` (feito, testes com saída, arquivos) e responder com status, commits, resumo de teste em uma linha, preocupações e caminho, no máximo 15 linhas; o orquestrador não lê o arquivo. `model: sonnet` continua e `tests/test_implementer_agent.py` passa.

### T005 — Revisor por task recebe só caminhos (task, relatório, pacote)

- **Status:** done
- **Depends on:** T003, T004
- **Files:**
  - modify: `skills/implement/SKILL.md`
  - modify: `agents/code-reviewer.md`
  - modify: `skills/requesting-code-review/SKILL.md`
  - test: `tests/test_implement_dispatch_text.py`
  - test: `tests/test_implement_skill_drift.py`
- **Spec scenarios:** Story 1 scenario 4; Success criterion #4
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(implement): T005 Revisor por task recebe só caminhos (task, relatório, pacote)`.
- **Notes:** O prompt do revisor por task cita caminhos e as restrições que ligam a task, manda ler o pacote e citar `arquivo:linha`, e não embute diff nem saída de teste (a regra "embedded" sai do `code-reviewer`). O `implement` roda `aiadev review-package` antes do despacho. Ajustar só o que a spec muda em `test_implement_skill_drift.py`.

### T006 — Tabela de níveis de modelo e regra de escolha

- **Status:** done
- **Depends on:** T005
- **Files:**
  - create: `skills/implement/references/model-tiers.md`
  - test: `tests/test_implement_dispatch_text.py`
- **Spec scenarios:** Story 3 scenario 1, scenario 2, scenario 3, scenario 6
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(implement): T006 Tabela de níveis de modelo e regra de escolha`.
- **Notes:** Tabela única `barato`→`haiku`, `intermediário`→`sonnet`, `capaz`→`opus`; teste lê a tabela e confere um valor por nível. Regra: task mecânica com código completo e 1–2 arquivos = `barato`; integração ou julgamento = `intermediário`, que é o piso do revisor por task; revisão da branch = `capaz`; rodada 4–5 sobe um nível.

### T007 — Todo despacho nomeia um nível

- **Status:** done
- **Depends on:** T006
- **Files:**
  - modify: `skills/implement/SKILL.md`
  - test: `tests/test_implement_dispatch_text.py`
- **Spec scenarios:** Story 3 scenario 5; Success criterion #9
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(implement): T007 Todo despacho nomeia um nível`.
- **Notes:** O teste percorre os despachos descritos na skill e falha se algum não nomeia nível. O `SKILL.md` ganha uma linha apontando `model-tiers.md` e o nível em cada despacho; no Claude Code o orquestrador passa o modelo resolvido como `model` da chamada `Agent`.

### T008 — Nível como recomendação textual nos alvos sem resolução

- **Status:** done
- **Depends on:** T007
- **Files:**
  - modify: `docs/platform-compat.md`
  - test: `tests/test_platform_compat_tiers.py`
- **Spec scenarios:** Story 3 scenario 4; Success criterion #13
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `docs(platform): T008 Nível como recomendação textual nos alvos sem resolução`.
- **Notes:** `docs/platform-compat.md` registra que Antigravity, Codex, Gemini CLI e OpenCode recebem o nível só como texto e que o agent instalado não muda. Teste confere que o handler do Antigravity continua tirando `model` e que o texto da nota existe.

### T009 — Laço de correção em rodadas

- **Status:** done
- **Depends on:** T007
- **Files:**
  - create: `skills/implement/references/fix-loop.md`
  - modify: `skills/implement/SKILL.md`
  - test: `tests/test_implement_dispatch_text.py`
- **Spec scenarios:** Story 2 scenario 1, scenario 2, scenario 3; Success criterion #7
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(implement): T009 Laço de correção em rodadas`.
- **Notes:** Rodadas 1–3 retomam o mesmo implementador com os achados abertos; 4–5 despacham um novo um nível acima, apontando o relatório já feito; depois da 5 escala ao usuário e não abre a 6. Fallback textual quando o alvo não retoma subagente. `SKILL.md` ganha uma linha e a ordem de reler a referência antes de cada rodada; testes de prosa por faixa de rodada.

### T010 — Modo de re-revisão só do diff da correção

- **Status:** done
- **Depends on:** T009
- **Files:**
  - modify: `agents/code-reviewer.md`
  - modify: `skills/requesting-code-review/references/review-gate.md`
  - test: `tests/test_implement_dispatch_text.py`
- **Spec scenarios:** Story 2 scenario 1; Success criterion #7
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(review): T010 Modo de re-revisão só do diff da correção`.
- **Notes:** A re-revisão recebe só o diff da correção, responde resolvido/não resolvido por achado e aponta quebra nova só dentro desse diff; o gate de re-despacho do `review-gate.md` cobre a re-revisão.

### T011 — Achados menores fora do laço e onda final única

- **Status:** done
- **Depends on:** T010
- **Files:**
  - modify: `skills/implement/references/fix-loop.md`
  - modify: `skills/requesting-code-review/SKILL.md`
  - test: `tests/test_implement_dispatch_text.py`
- **Spec scenarios:** Story 2 scenario 4, scenario 5; Success criterion #8
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(review): T011 Achados menores fora do laço e onda final única`.
- **Notes:** Menores vão para `.aiadev/implement/<slug>/minors.md` (fora do git), sem abrir rodada, e são entregues ao revisor da branch para triagem; os obrigatórios entram numa única onda: um implementador com a lista inteira e uma re-revisão do diff da onda, sem segunda onda.

### T012 — Leitor de `tasks.md`: Depends on, Files e Batch

- **Status:** done
- **Depends on:** —
- **Files:**
  - create: `src/aiadev/tasks_graph.py`
  - test: `tests/test_tasks_graph.py`
- **Spec scenarios:** Story 4 scenario 4
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(tasks-graph): T012 Leitor de `tasks.md`: Depends on, Files e Batch`.
- **Notes:** Lê por task `Depends on`, `Files` (`create`, `modify`, `test`) e `Batch` (ausente = sem lote), sem tocar em `tasks_status.py`. Linha de `Files` ilegível é reportada com task e linha em vez de ignorada; `Depends on` de id inexistente vira aviso.

### T013 — Pares que compartilham arquivo, fecho transitivo e `aiadev tasks scan`

- **Status:** done
- **Depends on:** T012
- **Files:**
  - modify: `src/aiadev/tasks_graph.py`
  - modify: `src/aiadev/commands/tasks.py`
  - test: `tests/test_tasks_graph.py`
- **Spec scenarios:** Story 4 scenario 2, scenario 5
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(tasks): T013 Pares que compartilham arquivo, fecho transitivo e `aiadev tasks scan``.
- **Notes:** Fecho transitivo de `Depends on` tratando ciclo como "alcança" (sem travar). `aiadev tasks scan --feature <slug> [--format json]` imprime uma linha por par que compartilha arquivo e uma por task. Fixtures: par bloqueante, par só em `test`/`create`, par limpo, ciclo.

### T014 — `preflight implement` bloqueia só `modify` compartilhado sem dependência

- **Status:** done
- **Depends on:** T013
- **Files:**
  - modify: `src/aiadev/preflight.py`
  - test: `tests/test_preflight_conflicts.py`
- **Spec scenarios:** Story 4 scenario 1, scenario 3, scenario 5; Success criterion #10
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(preflight): T014 `preflight implement` bloqueia só `modify` compartilhado sem dependência`.
- **Notes:** Bloqueio (`would_abort=True`) quando duas tasks têm o mesmo caminho em `modify` e nenhuma alcança a outra; declarada a dependência, deixa de bloquear. Demais achados são aviso (`would_abort=False`, código 0). `tasks.md` antigo sem `Batch` continua passando.

### T015 — Passo de varredura de conflitos antes da T001

- **Status:** done
- **Depends on:** T014, T011
- **Files:**
  - modify: `skills/implement/SKILL.md`
  - test: `tests/test_implement_dispatch_text.py`
- **Spec scenarios:** Story 4 scenario 3
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(implement): T015 Passo de varredura de conflitos antes da T001`.
- **Notes:** Antes da primeira task o `implement` roda `aiadev tasks scan`, lê a tabela como roteiro do julgamento (texto da task contra o plano, produtor × consumidor), resolve o bloqueio no `tasks.md` (declarando dependência ou ajustando a task) ou pergunta ao usuário se for escopo.

### T016 — Campo `Batch` no template e regra de marcação na skill `tasks`

- **Status:** done
- **Depends on:** T012
- **Files:**
  - modify: `templates/tasks-template.md`
  - modify: `skills/tasks/SKILL.md`
  - test: `tests/test_tasks_graph.py`
- **Spec scenarios:** Story 5 scenario 4, scenario 5
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(tasks): T016 Campo `Batch` no template e regra de marcação na skill `tasks``.
- **Notes:** O template ganha `- **Batch:** —` por task (marca `B1`, `B2`…). A skill `tasks` marca lotes só para edição pequena do mesmo formato e deixa de fora task com teste de comportamento novo. Sem nenhuma marca, cada task tem seu despacho e sua revisão. O orçamento de `tasks-template` (teto 419) é conferido.

### T017 — Regras de lote no preflight

- **Status:** done
- **Depends on:** T016, T014
- **Files:**
  - modify: `src/aiadev/preflight.py`
  - modify: `src/aiadev/tasks_graph.py`
  - test: `tests/test_preflight_conflicts.py`
- **Spec scenarios:** Story 5 scenario 4, scenario 5; Success criterion #11
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(preflight): T017 Regras de lote no preflight`.
- **Notes:** Recusa: lote de uma task; task em dois lotes; task de lote com `create:` ou com `test:` diferente das outras do lote; lote não contíguo. A mensagem aponta a task e a regra. Sem `Batch` nada muda.

### T018 — Execução de lote, conferência por arquivo e entrada no log

- **Status:** done
- **Depends on:** T017, T015, T011
- **Files:**
  - create: `skills/implement/references/batching.md`
  - modify: `skills/implement/SKILL.md`
  - modify: `skills/requesting-code-review/references/review-gate.md`
  - modify: `docs/metrics.md`
  - test: `tests/test_implement_dispatch_text.py`
- **Spec scenarios:** Story 5 scenario 1, scenario 2, scenario 3
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(implement): T018 Execução de lote, conferência por arquivo e entrada no log`.
- **Notes:** Um implementador e um revisor por lote, com a lista de arquivo e mudança por task; arquivo da lista sem alteração no diff é achado "faltando" e a task não fecha. Cada task do lote mantém `aiadev tasks done` e commit com o id; o `.review-log.jsonl` grava `task_id` como ids unidos por `+` (`T004+T005+T006`), registrado em `docs/metrics.md`.

### T019 — Turnos por task e a terceira regra no `benchmark_pairs.py`

- **Status:** done
- **Depends on:** —
- **Files:**
  - modify: `scripts/benchmark_pairs.py`
  - test: `tests/test_benchmark_pairs.py`
- **Spec scenarios:** Success criterion #1
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(benchmark): T019 Turnos por task e a terceira regra no `benchmark_pairs.py``.
- **Notes:** Soma `SessionTokens.turns` do orquestrador, reporta turnos por task concluída e aplica a regra "mediana depois/antes ≤ 1,0" ao lado das duas da 0030. Nenhum resultado em "tokens economizados".

### T020 — Segunda micro-feature (≥ 6 tasks, lote, defeito plantado) e prompt

- **Status:** done
- **Depends on:** T019
- **Files:**
  - create: `docs/benchmark-0030/microfeature-0040.md`
  - create: `docs/benchmark-0030/prompt-0040.txt`
  - test: `tests/test_benchmark_microfeature_0040.py`
- **Spec scenarios:** Success criterion #2
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `docs(benchmark): T020 Segunda micro-feature (≥ 6 tasks, lote, defeito plantado) e prompt`.
- **Notes:** ≥ 6 tasks, três da mesma edição em arquivos diferentes (lote) e uma com defeito plantado que a primeira revisão deve pegar; teste confere a contagem de tasks e a presença do lote e do defeito.

### T021 — Eval `review-reads-package-file`

- **Status:** done
- **Depends on:** T005
- **Files:**
  - create: `evals/review-reads-package-file/`
  - modify: `evals/coverage.yaml`
  - modify: `tests/test_evals_record.py`
  - test: `tests/test_evals_review_reads_package_file.py`
- **Spec scenarios:** Success criterion #4
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `test(evals): T021 Eval `review-reads-package-file``.
- **Notes:** No formato de `evals/defect-weakened-test`: o revisor recebe só o caminho do pacote e deve pegar o teste enfraquecido. Cobertura e registro atualizados. Reprovar neste eval bloqueia T024.

### T022 — Orçamento de instruções, validação e lint

- **Status:** done
- **Depends on:** T018, T021, T020
- **Files:**
  - modify: `docs/instruction-budget.json`
  - modify: `docs/pipeline-path.yaml`
  - test: `tests/test_implement_skill_drift.py`
- **Spec scenarios:** Success criterion #3
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `chore(budget): T022 Orçamento de instruções, validação e lint`.
- **Notes:** `python3 scripts/instruction_budget.py --check`, `python3 scripts/validate_skills.py` e a suíte inteira passam; teto sobe só com `reason`; `pipeline-path.yaml` só muda se o `implement` ganhou leitura obrigatória. `markdownlint-cli2` não está instalado neste ambiente: rodar onde houver, ou registrar que não rodou. Gates existentes intactos.

### T023 — CHANGELOG e CREDITS

- **Status:** done
- **Depends on:** T022
- **Files:**
  - modify: `CHANGELOG.md`
  - modify: `CREDITS.md`
  - test: `tests/test_implement_dispatch_text.py`
- **Spec scenarios:** Success criterion #12
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `docs(release): T023 CHANGELOG e CREDITS`.
- **Notes:** `CREDITS.md` lista os cinco mecanismos adaptados do superpowers v7.1.0 (MIT, commit 522986d); `CHANGELOG.md` cita a origem e a mudança de custo/comportamento para quem já roda `implement` (Art. VII).

### T025 — Fechar as lacunas do analyze: diretório protegido antes do relatório e prompts completos

- **Status:** done
- **Depends on:** T023
- **Files:**
  - modify: `src/aiadev/review_package.py`
  - modify: `src/aiadev/commands/review_package.py`
  - modify: `skills/implement/SKILL.md`
  - modify: `skills/implement/references/task-context.md`
  - modify: `agents/implementer.md`
  - modify: `docs/instruction-budget.json`
  - modify: `CHANGELOG.md`
  - test: `tests/test_review_package.py`
  - test: `tests/test_implement_dispatch_text.py`
  - test: `tests/test_tasks_graph.py`
- **Spec scenarios:** Story 1 scenario 3, Story 3 scenario 5, Story 5 scenario 3; Success criterion #6, Success criterion #9, Success criterion #12
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] `aiadev review-package --feature <slug> --init` cria `.aiadev/implement/<slug>/` com `.gitignore` (`*`), é idempotente, não exige BASE/HEAD, recusa slug inválido e link simbólico que saia do repositório, e recusa `--init` com `--clean`.
  - [ ] Num repositório sem `.aiadev/` no `.gitignore`, um relatório gravado depois do `--init` e antes de qualquer pacote não aparece em `git status` nem entra com `git add -A`.
  - [ ] O `implement` roda `--init` antes do primeiro despacho; o prompt do implementador traz o id da task e o slug da feature.
  - [ ] O prompt alternativo de `task-context.md` nomeia o nível e traz o slug.
  - [ ] `agents/implementer.md` pede um commit por task, inclusive em lote, sem contradizer `batching.md`.
  - [ ] O total do pipeline continua dentro do teto de 13910.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `fix(implement): T025 Fechar as lacunas do analyze`.
- **Notes:** O `.gitignore` interno só nascia com o primeiro pacote, depois do relatório (Art. VI). Sem folga no orçamento: enxugar texto do `implement` sem remover regra; não subir `path:total`.

### T024 — Rodada paga do benchmark e resultado

- **Status:** done
- **Depends on:** T025, T023, T020, T019
- **Files:**
  - modify: `docs/benchmark-0030.md`
  - test: `tests/test_benchmark_microfeature_0040.py`
- **Spec scenarios:** Success criterion #1, Success criterion #2
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `docs(benchmark): T024 Rodada paga do benchmark e resultado`.
- **Notes:** Só roda com autorização explícita do mantenedor (≥ 5 pares, `--max-budget-usd 8` por sessão, `run_arm.py`; braços `ef90ea0` e `HEAD`). Registra o resultado como está, aprovado ou reprovado, parcial se parcial. Fica `blocked` até o aval do mantenedor.

### T026 — Cortar turnos do `implement` e devolver a revisão da branch ao `intermediário`

- **Status:** done
- **Depends on:** T025
- **Files:**
  - modify: `agents/implementer.md`
  - modify: `agents/code-reviewer.md`
  - modify: `skills/implement/SKILL.md`
  - modify: `skills/implement/references/model-tiers.md`
  - modify: `skills/implement/references/fix-loop.md`
  - modify: `skills/implement/references/batching.md`
  - modify: `skills/implement/references/task-context.md`
  - modify: `skills/requesting-code-review/SKILL.md`
  - modify: `skills/requesting-code-review/references/review-gate.md`
  - modify: `docs/instruction-budget.json`
  - modify: `CHANGELOG.md`
  - test: `tests/test_implement_dispatch_text.py`
- **Spec scenarios:** Story 3 scenario 3; Success criterion #1, Success criterion #9
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] O prompt do implementador (e o de `task-context.md`) traz `Base: <hash>`; o implementador usa a mensagem de commit exatamente como dada, sem trailer que as regras do projeto não peçam.
  - [ ] O implementador fecha num comando só: commit, relatório de no máximo 30 linhas e `aiadev review-package --feature <slug> <Base> HEAD`; a resposta traz o caminho impresso.
  - [ ] O orquestrador confere que o nome do pacote começa pela `Base` que ele passou e despacha o revisor sem comando intermediário; só gera o pacote se faltar ou a base divergir.
  - [ ] O revisor lê task, relatório e pacote numa chamada paralela e confere os commits do pacote contra a task.
  - [ ] Log da revisão, `aiadev tasks done` e o hash da próxima `Base` saem num comando só.
  - [ ] `model-tiers.md` é lido uma vez por sessão; revisão da branch e re-revisão da onda em `intermediário`; `capaz` fica para as rodadas 4 e 5.
  - [ ] O total do pipeline continua dentro do teto de 13910, sem subir teto.
  - [ ] Nenhuma regra de revisão, gate ou teto de rodadas some; nenhum outro teste existente regride.
  - [ ] Commit: `perf(implement): T026 Cortar turnos do implement`.
- **Notes:** ADR-7. `docs/instruction-budget.json` só no texto de `reason`, sem subir teto. Muda arquivos cobertos por `evals/coverage.yaml`: o registro de evals fica desatualizado até nova gravação paga, com autorização.

### T027 — Micro-feature `ledger-0040`: fase `implement` com diffs realistas

- **Status:** done
- **Depends on:** T024
- **Files:**
  - create: `docs/benchmark-0030/ledger-0040/README.md`
  - create: `docs/benchmark-0030/ledger-0040/prompt.txt`
  - create: `docs/benchmark-0030/ledger-0040/seed/`
  - create: `docs/benchmark-0030/ledger-0040/reference/`
  - create: `docs/benchmark-0030/ledger-0040/verify.py`
  - create: `docs/benchmark-0030/ledger-0040/setup.sh`
  - create: `docs/benchmark-0030/ledger-0040/pair.sh`
  - modify: `docs/benchmark-0030/run_arm.py`
  - test: `tests/test_benchmark_ledger_0040.py`
- **Spec scenarios:** Success criterion #1, Success criterion #2
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] A semente traz spec, plano e tasks aprovados; `aiadev preflight implement` passa nos dois braços.
  - [ ] Pelo menos 7 tasks: 4 com solução de referência de 80 linhas ou mais de diff, 3 num lote.
  - [ ] O verificador aprova a referência e reprova a versão com o defeito plantado; ele, a referência e o gabarito nunca chegam ao projeto da sessão.
  - [ ] Cada par roda com cópia própria do framework, e a rodada para se uma sessão não deixar evidência utilizável.
  - [ ] Tudo é conferido sem chamar agente pago.
  - [ ] Commit: `test(benchmark): T027 Micro-feature ledger-0040`.
- **Notes:** ADR-8.

### T028 — Segunda rodada paga do benchmark

- **Status:** done
- **Depends on:** T026, T027
- **Files:**
  - modify: `docs/benchmark-0030.md`
  - modify: `evals/record.json`
  - modify: `docs/benchmark-0030/derive_log.py`
  - modify: `docs/benchmark-0030/runs-0040/`
  - modify: `CHANGELOG.md`
  - create: `docs/benchmark-0030/pares-0040-r2.json`
  - create: `docs/benchmark-0030/runs-0040-r2/`
  - create: `docs/benchmark-0030/ledger-0040/probe_defects.py`
  - test: `tests/test_implement_dispatch_text.py`
  - test: `tests/test_benchmark_ledger_0040.py`
  - test: `tests/test_benchmark_microfeature_0040.py`
- **Spec scenarios:** Success criterion #1, Success criterion #2
- **Acceptance:**
  - [x] Evals regravados e verdes antes da rodada.
  - [x] 5 pares; resultado registrado como sair, ao lado do da primeira rodada.
  - [x] Commit: `docs(benchmark): T028 Segunda rodada paga do benchmark`.
- **Notes:** Só com autorização explícita do mantenedor (`--max-budget-usd 8` por sessão).

### T029 — Textos do `implement` de volta ao fluxo da 0.31.0

- **Status:** done
- **Depends on:** T008, T028
- **Files:**
  - modify: `skills/implement/SKILL.md`
  - modify: `skills/implement/references/task-context.md`
  - modify: `skills/requesting-code-review/SKILL.md`
  - modify: `skills/requesting-code-review/references/review-gate.md`
  - modify: `skills/tasks/SKILL.md`
  - modify: `agents/implementer.md`
  - modify: `agents/code-reviewer.md`
  - modify: `templates/tasks-template.md`
  - modify: `docs/pipeline-path.yaml`
  - modify: `docs/platform-compat.md`
  - modify: `docs/metrics.md`
  - modify: `docs/instruction-budget.json`
  - test: `tests/test_implement_dispatch_text.py`
  - test: `tests/test_implement_flow_0040.py`
  - test: `tests/test_design_budget.py`
  - test: `tests/test_find_skills_budget.py`
  - test: `tests/test_implement_skill_drift.py`
  - test: `tests/test_review_redispatch_skills.py`
  - test: `tests/test_platform_compat_tiers.py`
  - test: `tests/test_tasks_graph.py`
- **Spec scenarios:** Story 6 scenario 1, scenario 2; Success criterion #14
- **Acceptance:**
  - [x] Teste novo observado falhando antes da retirada.
  - [x] `git diff ef90ea0` dos textos mostra só a frase do trailer.
  - [x] `instruction_budget.py --check` e `validate_skills.py` passam.
  - [x] Commit: `revert(implement): T029 Textos do `implement` de volta ao fluxo da 0.31.0`.
- **Notes:** Apaga `fix-loop.md`, `batching.md` e `model-tiers.md`. Texto restaurado por `git checkout ef90ea0`; os testes de prosa do que saiu saem junto.

### T030 — Retirar `review-package`, `tasks scan` e `Batch`

- **Status:** done
- **Depends on:** T029
- **Files:**
  - modify: `src/aiadev/cli.py`
  - modify: `src/aiadev/commands/tasks.py`
  - modify: `src/aiadev/preflight.py`
  - modify: `src/aiadev/tasks_graph.py`
  - test: `tests/test_tasks_graph.py`
  - test: `tests/test_preflight_conflicts.py`
  - test: `tests/test_benchmark_ledger_0040.py`
  - test: `tests/test_implement_flow_0040.py`
  - test: `tests/test_benchmark_microfeature_0040.py`
- **Spec scenarios:** Story 4 scenario 1, scenario 2, scenario 3, scenario 4, scenario 5; Story 6 scenario 3, scenario 4
- **Acceptance:**
  - [x] Teste novo observado falhando antes da retirada.
  - [x] Preflight de conflitos continua com os mesmos bloqueios e avisos.
  - [x] Commit: `refactor(cli): T030 Retirar `review-package`, `tasks scan` e `Batch``.
- **Notes:** Apaga `src/aiadev/review_package.py`, `src/aiadev/commands/review_package.py` e `tests/test_review_package.py`. A semente `ledger-0040` não muda.

### T031 — Documentação, CHANGELOG, CREDITS e eval retirado

- **Status:** done
- **Depends on:** T030
- **Files:**
  - modify: `CHANGELOG.md`
  - modify: `CREDITS.md`
  - modify: `docs/benchmark-0030.md`
  - modify: `evals/coverage.yaml`
  - modify: `evals/record.json`
  - modify: `CONTRIBUTING.md`
  - test: `tests/test_implement_flow_0040.py`
  - test: `tests/test_evals_record.py`
  - test: `tests/fixtures/evals/`
- **Spec scenarios:** Story 6 scenario 1, scenario 5; Success criterion #14
- **Acceptance:**
  - [x] CHANGELOG diz só o que a versão entrega e que as duas rodadas reprovaram.
  - [x] Commit: `docs(changelog): T031 Documentação, CHANGELOG, CREDITS e eval retirado`.
- **Notes:** Apaga `evals/review-reads-package-file/` e o teste dele; tira a entrada dele do registro. O `--scaffold` fica.

### T032 — Regravar os evals depois da retirada

- **Status:** blocked
- **Depends on:** T031
- **Files:**
  - modify: `evals/record.json`
- **Spec scenarios:** Success criterion #3
- **Acceptance:**
  - [ ] `evals_check.py --check` passa.
  - [ ] Commit: `test(evals): T032 Regravar os evals depois da retirada`.
- **Notes:** Pago (cerca de US$ 4); só com autorização explícita do mantenedor.

## Parallelization hints

- Parallel group A: T012 e T019 (arquivos disjuntos de T001–T011); o resto é serial porque várias tasks tocam `skills/implement/SKILL.md`, `agents/code-reviewer.md` e `src/aiadev/preflight.py`.

## Post-task checklist

After every task: commit references the task id; status updated.

After all tasks:

- [ ] Full test suite passes (`pytest`).
- [ ] `analyze` skill runs and reports no drift vs spec / plan.
- [ ] Hand off to `requesting-code-review` to open the PR.
