# Tasks: Pacote de adoções do ECC e do superpowers

**Branch:** `feature/0041-upstream-adoptions`
**Plan:** [plan.md](./plan.md)
**Generated:** 2026-12-27
**Language:** pt-BR <!-- mirrors spec.md; write task descriptions in this language. -->

---

## How to read this file

- Tasks run top-to-bottom, one commit each, message starting with the task id.
- `Status` (`pending`, `in_progress`, `blocked`, `done`) is owned by `implement`.
- `Interfaces` antecipa o campo que a T021 leva ao template.
- `Success criterion #N` segue a ordem da lista na spec: 1 nada apagado sem resposta, 2 adiados no PR, 3 escopo conferido, 4 defeitos plantados, 5 orçamento, 6 custo, 7 atribuição.

## Task list

**Fase 1 — Registro e log**

### T001 — Log de revisão vai para a feature informada

- **Status:** done
- **Depends on:** —
- **Files:**
  - modify: `src/aiadev/review_log.py`
  - test: `tests/test_review_log.py`
- **Interfaces:** produces `append_review_entry(workspace_path: Path, entry: dict, feature: str | None = None) -> None`, com `ValueError` para ambiguidade ou slug inválido
- **Spec scenarios:** Story 1 scenario 9
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(review-log): T001 Log de revisão vai para a feature informada`.
- **Notes:** Sem `feature` e com mais de um diretório em `specs/`, falha e diz como informar; com um só, funciona como hoje. Feature inexistente ou com `/`, `\` ou `..` falha sem criar arquivo. `branch_dir_for_workspace` e a leitura não mudam (ADR-5).

### T002 — Ler o registro de achados e o estado atual

- **Status:** done
- **Depends on:** —
- **Files:**
  - create: `src/aiadev/review_findings.py`
  - test: `tests/test_review_findings.py`
- **Interfaces:** produces `FINDINGS_FILE = ".review-findings.jsonl"`, `Finding(id, kind, task_id, file, line, text, state, by)`, `FindingsError(ValueError)` e `read_findings(feature_dir: Path) -> list[Finding]`
- **Spec scenarios:** Story 1 scenario 4, scenario 10
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(review-findings): T002 Ler o registro de achados e o estado atual`.
- **Notes:** Formato da ADR-1: abertura com `id` (`F001`…), `kind` (`deferred` ou `contested`), `task_id`, `file`, `line` (opcional), `text` e `timestamp`; eventos seguintes com `id`, `state`, `by` (`reviewer` ou `person`) e `timestamp`. Estados: `deferred` fica `open`, `fixed` ou `discarded`; `contested` fica `withdrawn` ou `kept`. Arquivo ausente devolve lista vazia. JSON inválido, `id` desconhecido ou estado fora da lista aborta com o número da linha.

### T003 — Gravar achados com validação antes de escrever

- **Status:** done
- **Depends on:** T002
- **Files:**
  - modify: `src/aiadev/review_findings.py`
  - test: `tests/test_review_findings.py`
- **Interfaces:** consumes `Finding`, `FindingsError`, `read_findings`; produces `Batch(deferred, fixed, withdrawn, kept)`, `plan_events(feature_dir: Path, task_id: str, batch: Batch) -> list[dict]` (só valida), `append_events(feature_dir: Path, events: list[dict]) -> None` e `mark(feature_dir: Path, finding_id: str, state: str) -> None` (grava `by: person`)
- **Spec scenarios:** Story 1 scenario 4, scenario 5, scenario 6; Story 4 scenario 6
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(review-findings): T003 Gravar achados com validação antes de escrever`.
- **Notes:** Só acréscimo. Tudo é validado antes da primeira escrita: um item malformado junto de um válido não grava nada (entrada 3 do plano). Adiado idêntico já aberto (mesma task, arquivo e texto) não é duplicado. `fixed` e `discarded` só valem para `deferred` aberto; `withdrawn` e `kept`, só para `contested`. Item no formato `arquivo:linha — texto`; a linha é opcional. Nenhum nome de pessoa.

### T004 — Comando aiadev review log

- **Status:** done
- **Depends on:** T001, T003
- **Files:**
  - create: `src/aiadev/commands/review.py`
  - modify: `src/aiadev/cli.py`
  - test: `tests/test_review_command.py`
- **Interfaces:** consumes `append_review_entry(..., feature=)`, `Batch`, `plan_events`, `append_events`, `read_findings`; produces grupo `review_command` e subcomando `log`
- **Spec scenarios:** Story 1 scenario 4, scenario 5, scenario 9; Story 4 scenario 6
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(review): T004 Comando aiadev review log`.
- **Notes:** Opções da ADR-2: `--feature`, `--task <TID|branch-review|doc-review>`, `--verdict APPROVED|CHANGES_REQUESTED`, `--why-block`, `--reviewer` (padrão `code-reviewer`; obrigatório em `doc-review`), `--note` e, repetíveis, `--defer`, `--fixed`, `--withdrawn`, `--kept`. Valida tudo antes de gravar qualquer linha, inclusive a do log. Grava `task_id`, `timestamp`, `reviewer`, `verdict` e `has_why_no_issues_block` como hoje, sem os achados. A saída lista os abertos daquela task com os ids. TID que não está em `tasks.md` falha.

### T005 — Comando aiadev review mark

- **Status:** done
- **Depends on:** T004
- **Files:**
  - modify: `src/aiadev/commands/review.py`
  - test: `tests/test_review_command.py`
- **Interfaces:** consumes `review_command`, `mark`; produces subcomando `mark`
- **Spec scenarios:** Story 1 scenario 6; Story 4 scenario 6
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(review): T005 Comando aiadev review mark`.
- **Notes:** `aiadev review mark <ID> --feature <slug> --as fixed|discarded|withdrawn|kept`. Grava `by: person` e não escreve no `.review-log.jsonl` (conferir byte a byte). Id inexistente ou estado que não combina com o `kind` sai diferente de zero sem gravar.

### T006 — tasks done leva o log e o registro no commit

- **Status:** done
- **Depends on:** T002
- **Files:**
  - modify: `src/aiadev/commands/tasks.py`
  - test: `tests/test_tasks_done_command.py`
- **Interfaces:** consumes `FINDINGS_FILE`
- **Spec scenarios:** Story 1 scenario 8
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(tasks): T006 tasks done leva o log e o registro no commit`.
- **Notes:** Inclui `.review-log.jsonl` e `.review-findings.jsonl` da feature quando existem e o git não os ignora (`git check-ignore`; entrada 1 do plano). A recusa por arquivo já preparado e o desfazer valem para os dois: em falha do hook, eles saem do índice com o conteúdo intacto.

### T007 — Preflight do fechamento lista os achados

- **Status:** done
- **Depends on:** T003
- **Files:**
  - modify: `src/aiadev/preflight.py`
  - test: `tests/test_preflight_review.py`
- **Interfaces:** consumes `read_findings`, `FindingsError`
- **Spec scenarios:** Story 1 scenario 5, scenario 6, scenario 7; Story 4 scenario 7
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(preflight): T007 Preflight do fechamento lista os achados`.
- **Notes:** Só em `finishing-a-branch`, como aviso não bloqueante: abertos em `arquivo:linha — texto`, contagem de descartados e contestados com decisão `person`. Registro ilegível bloqueia com o número da linha. Sem registro, ou sem nada aberto, descartado ou decidido pela pessoa, a saída é idêntica à de hoje.

### T008 — Registro não conta como revisão nem vence a aprovação

- **Status:** done
- **Depends on:** T005, T006, T007
- **Files:**
  - test: `tests/test_review_findings.py`
- **Interfaces:** —
- **Spec scenarios:** Story 1 scenario 8, scenario 10
- **Acceptance:**
  - [ ] Teste escrito e observado falhando ao desfazer, de propósito e só na cópia de trabalho, a regra que ele protege.
  - [ ] Com a regra no lugar, o teste passa, sem mudança de produção; se exigir mudança, parar e avisar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `test(review-findings): T008 Registro não conta como revisão nem vence a aprovação`.
- **Notes:** Compara a saída de `aiadev metrics`, `aiadev learn` e do estado do pipeline com e sem o registro. Depois de `status: approved`, `review mark` e o commit do registro não fazem a aprovação constar como vencida. Regra a desfazer: gravar a marca também no log.

**Fase 2 — Escopo declarado e entregue**

### T009 — Leitor de Files aceita vários caminhos e nota

- **Status:** done
- **Depends on:** —
- **Files:**
  - modify: `src/aiadev/tasks_graph.py`
  - test: `tests/test_tasks_graph.py`
  - test: `tests/test_preflight_conflicts.py`
- **Interfaces:** produces `parse_tasks` com todos os caminhos de cada linha, sem mudar `TaskNode`
- **Spec scenarios:** Story 2 scenario 9
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(tasks-graph): T009 Leitor de Files aceita vários caminhos e nota`.
- **Notes:** Regra da ADR-4: caminhos entre crases separados por vírgula, `+`, `e` ou `and`; o resto é nota. Linha sem caminho entre crases no início segue ilegível, salvo o caminho único sem crases. Um teste usa a segunda posição de uma linha múltipla para provar o bloqueio no preflight. Conferir nas specs do repositório: 165 linhas ilegíveis passam a 18 e 12 specs antigas ficam bloqueadas; anotar o resultado no commit, sem fixar a contagem em teste.

### T010 — Comparar o declarado com o entregue

- **Status:** done
- **Depends on:** T009
- **Files:**
  - create: `src/aiadev/task_scope.py`
  - test: `tests/test_task_scope.py`
- **Interfaces:** consumes `TaskNode`; produces `ScopeReport(extra, unchanged, forgotten, conflicts, ownerless)` e `compare(task_id: str, tasks: list[TaskNode], done: set[str], delivered: list[str], changed: set[str], feature: str) -> ScopeReport`
- **Spec scenarios:** Story 2 scenario 1, scenario 2, scenario 3, scenario 7
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(task-scope): T010 Comparar o declarado com o entregue`.
- **Notes:** Função pura, sem git. Diretório declarado cobre o que está dentro; o prefixo é por segmento (`src/a` não cobre `src/ab.py`). Renomeado chega como caminho antigo e novo; apagado conta como entregue; `specs/<slug>/` fica de fora. Três listas distintas: a mais, declarado e não alterado, e declarado e alterado mas ausente da lista entregue.

### T011 — Conflito novo com task pendente e alteração sem dono

- **Status:** done
- **Depends on:** T010
- **Files:**
  - modify: `src/aiadev/task_scope.py`
  - modify: `src/aiadev/tasks_graph.py`
  - test: `tests/test_task_scope.py`
- **Interfaces:** consumes `ScopeReport`, `compare`; produces `are_ordered(tasks: list[TaskNode], a: str, b: str) -> bool` em `tasks_graph` e os campos `conflicts: list[tuple[str, str]]` (arquivo, task) e `ownerless: list[str]` preenchidos
- **Spec scenarios:** Story 2 scenario 4, scenario 6
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(task-scope): T011 Conflito novo com task pendente e alteração sem dono`.
- **Notes:** Conflito: arquivo a mais que está em `modify` de task não concluída, sem `Depends on` direto ou indireto em nenhum sentido. Sem dono: alterado que não está na lista entregue, nem em `Files` desta task, nem em `Files` de outra não concluída. O preflight e a checagem usam o mesmo fecho de dependências.

### T012 — Fixture da 0040 reproduz as 15 tasks

- **Status:** done
- **Depends on:** T011
- **Files:**
  - create: `tests/fixtures/scope_0040/tasks.md`
  - create: `tests/fixtures/scope_0040/delivered.json`
  - create: `tests/fixtures/scope_0040/README.md`
  - test: `tests/test_task_scope.py`
- **Interfaces:** consumes `compare`
- **Spec scenarios:** Success criterion #3
- **Acceptance:**
  - [ ] Teste escrito e observado falhando por falta da fixture.
  - [ ] Com a fixture, o conjunto é exatamente o das 15 tasks; trocar um arquivo na fixture faz o teste falhar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `test(task-scope): T012 Fixture da 0040 reproduz as 15 tasks`.
- **Notes:** `tasks.md` original do commit `b340ce6`; arquivos por task tirados dos commits T001 a T023 da branch `feature/0040-implement-cheaper`. O teste usa só a fixture, nunca o histórico git, e exige T004, T005, T007 a T011, T014 a T016, T018 e T020 a T023. O README diz a origem e não traz caminho de máquina.

### T013 — Comando aiadev tasks check: entradas inválidas

- **Status:** done
- **Depends on:** T006, T011
- **Files:**
  - modify: `src/aiadev/commands/tasks.py`
  - create: `tests/test_tasks_check_command.py`
  - test: `tests/test_implement_flow_0040.py`
- **Interfaces:** consumes `parse_tasks`; produces subcomando `check`
- **Spec scenarios:** Story 2 scenario 8
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(tasks): T013 Comando aiadev tasks check: entradas inválidas`.
- **Notes:** `aiadev tasks check <TID> --feature <slug> FILES...`. Código 1 com o motivo para task inexistente, lista vazia, task sem arquivo em `Files` e linha `Files` ilegível da própria task. O 2 continua do `click`. `test_implement_flow_0040.py` passa a aceitar `{"done", "check"}`; os comandos retirados na 0040 seguem proibidos.

### T014 — tasks check lê o git e relata os desvios

- **Status:** done
- **Depends on:** T013
- **Files:**
  - modify: `src/aiadev/commands/tasks.py`
  - test: `tests/test_tasks_check_command.py`
- **Interfaces:** consumes `compare`, `ScopeReport`; produces códigos de saída 0, 1 e 3
- **Spec scenarios:** Story 2 scenario 1, scenario 2, scenario 3, scenario 4, scenario 6, scenario 7
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(tasks): T014 tasks check lê o git e relata os desvios`.
- **Notes:** Usa `git status --porcelain -z -uall --no-renames`. Código 0 sem desvio ou só com avisos; 3 com conflito novo, citando as duas tasks e a linha `Depends on` a acrescentar. Repositório temporário com caminho com espaço e acento (entrada 2), diretório em `FILES` expandido (entrada 4), renomeado e apagado. Lista sem dono cortada em 20, com o total. O comando não escreve nada nem mexe no índice.

**Fase 3 — Textos do fluxo**

### T015 — Gate de revisão usa aiadev review log

- **Status:** done
- **Depends on:** T005
- **Files:**
  - modify: `skills/requesting-code-review/references/review-gate.md`
  - create: `tests/test_adoptions_0041_skills.py`
  - test: `tests/test_review_redispatch_skills.py`
  - test: `tests/test_design_budget.py`
  - test: `tests/test_find_skills_budget.py`
- **Interfaces:** consumes CLI `aiadev review log`
- **Spec scenarios:** Story 1 scenario 4, scenario 5, scenario 9; Success criterion #5
- **Acceptance:**
  - [ ] Teste de texto escrito e observado falhando pelo motivo declarado.
  - [ ] Texto mínimo faz o teste passar.
  - [ ] `python3 scripts/instruction_budget.py --check` e `python3 scripts/validate_skills.py` passam.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(review-gate): T015 Gate de revisão usa aiadev review log`.
- **Notes:** Aumento permitido: 0 tokens; os nomes dos campos do log ficam. O aviso de limite esgotado usa `--note`; os revisores de documento usam `doc-review` com `--reviewer`. Os testes que fixam o total do caminho passam a aceitar até 12957 (12657 + 300, cl-3). O limite de 2 redespachos e a exceção trivial não mudam.

### T016 — implement confere o escopo antes da revisão

- **Status:** done
- **Depends on:** T014, T015
- **Files:**
  - modify: `skills/implement/SKILL.md`
  - modify: `docs/instruction-budget.json`
  - test: `tests/test_adoptions_0041_skills.py`
- **Interfaces:** consumes CLI `aiadev tasks check`, códigos 0, 1 e 3
- **Spec scenarios:** Story 2 scenario 5
- **Acceptance:**
  - [ ] Teste de texto escrito e observado falhando pelo motivo declarado.
  - [ ] Texto mínimo faz o teste passar.
  - [ ] `python3 scripts/instruction_budget.py --check` e `python3 scripts/validate_skills.py` passam.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(implement): T016 implement confere o escopo antes da revisão`.
- **Notes:** `tasks check` roda depois do `DONE` e antes do revisor; em prosa, antes do `tasks done`, com a mesma lista. Desvio vai como aviso no prompt do revisor. Código 3 impede revisar e fechar até a dependência ser declarada. T016, T017 e T021 dividem o limite de 65 tokens do arquivo; se faltar espaço, cortar a abertura e "When to use". Tetos `path:` e `skill:` e o total sobem aqui, com `reason` citando cl-3.

### T017 — Contestar um achado com evidência

- **Status:** done
- **Depends on:** T016
- **Files:**
  - create: `skills/requesting-code-review/references/contested-findings.md`
  - modify: `skills/implement/SKILL.md`
  - modify: `skills/requesting-code-review/SKILL.md`
  - modify: `agents/implementer.md`
  - modify: `docs/instruction-budget.json`
  - test: `tests/test_adoptions_0041_skills.py`
- **Interfaces:** consumes `--withdrawn`, `--kept` e `aiadev review mark`
- **Spec scenarios:** Story 4 scenario 1, scenario 2, scenario 3, scenario 4, scenario 5, scenario 6, scenario 7, scenario 8
- **Acceptance:**
  - [ ] Teste de texto escrito e observado falhando pelo motivo declarado.
  - [ ] Texto mínimo faz o teste passar.
  - [ ] `python3 scripts/instruction_budget.py --check` e `python3 scripts/validate_skills.py` passam.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(review): T017 Contestar um achado com evidência`.
- **Notes:** Linha `CONTESTED — <achado> — <arquivo:linha ou saída de comando>`, sem status novo. A referência traz as regras completas e só é lida quando essa linha aparece; `implement` e `requesting-code-review` têm uma frase cada. Decisão da pessoa contra um achado mantido na revisão da branch grava `approved` com `reason`. Limites: `implementer.md` 20 e `requesting-code-review` 15 tokens. A referência fica fora de `docs/pipeline-path.yaml`. Um teste por cenário.

### T018 — Fechamento commita os registros e leva os adiados ao PR

- **Status:** done
- **Depends on:** T007, T017
- **Files:**
  - modify: `skills/finishing-a-branch/SKILL.md`
  - modify: `docs/instruction-budget.json`
  - test: `tests/test_adoptions_0041_skills.py`
- **Interfaces:** consumes avisos de `aiadev preflight finishing-a-branch`
- **Spec scenarios:** Story 1 scenario 5, scenario 6, scenario 7, scenario 8; Story 4 scenario 7
- **Acceptance:**
  - [ ] Teste de texto escrito e observado falhando pelo motivo declarado.
  - [ ] Texto mínimo faz o teste passar.
  - [ ] `python3 scripts/instruction_budget.py --check` e `python3 scripts/validate_skills.py` passam.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(finishing): T018 Fechamento commita os registros e leva os adiados ao PR`.
- **Notes:** O commit do log e do registro vem antes do rebase, que recusa árvore suja, e portanto antes do push. O corpo do PR ganha a seção de abertos, a contagem de descartados e a decisão da pessoa com o `reason`, só quando o preflight os imprime; o agente nunca descarta sozinho. T018 e T019 dividem 90 tokens; corte previsto: seção "Commits".

### T019 — Limpeza não apaga nada sem resposta

- **Status:** done
- **Depends on:** T018
- **Files:**
  - create: `skills/finishing-a-branch/references/pending-files.md`
  - create: `skills/requesting-code-review/references/graph-provider.md`
  - modify: `skills/requesting-code-review/SKILL.md`
  - modify: `skills/finishing-a-branch/SKILL.md`
  - modify: `docs/instruction-budget.json`
  - test: `tests/test_adoptions_0041_skills.py`
  - test: `tests/test_stack_in_preset.py`
  - test: `tests/test_provider_followups.py`
- **Interfaces:** —
- **Spec scenarios:** Story 1 scenario 1, scenario 2, scenario 3, scenario 7; Success criterion #1
- **Acceptance:**
  - [ ] Teste de texto escrito e observado falhando pelo motivo declarado.
  - [ ] Texto mínimo faz o teste passar.
  - [ ] `python3 scripts/instruction_budget.py --check` e `python3 scripts/validate_skills.py` passam.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(finishing): T019 Limpeza não apaga nada sem resposta`.
- **Notes:** O texto completo passou do limite; por cl-3, o detalhe da pergunta foi para uma referência lida só quando sobra arquivo, e a seção opcional de grafo de `requesting-code-review` também virou referência, para manter o total dentro dos 300. Comandos da ADR-7: `git status --short --ignored=matching -uall` no worktree; `gh pr view` com `state` e `headRefOid` comparado a `git rev-parse <branch>` antes de `git branch -D`. Exceções por nome exato: `.aiadev/`, `__pycache__`, `.pytest_cache`, `.mypy_cache`, `.ruff_cache`, `node_modules`. Uma pergunta com commitar, mover, apagar ou manter; ignorado nunca é oferecido para commit. Comando que falha ou falta de resposta mantém tudo e lista no fim. Sem `gh`, ou com PR antigo de mesmo nome (entrada 5), pergunta. Um teste por regra.

**Fase 4 — Critérios e técnicas**

### T020 — Revisor pega falha silenciosa e teste que não pode falhar

- **Status:** done
- **Depends on:** T019
- **Files:**
  - create: `skills/requesting-code-review/references/silent-failures-and-tests.md`
  - modify: `agents/code-reviewer.md`
  - modify: `docs/instruction-budget.json`
  - test: `tests/test_adoptions_0041_skills.py`
- **Interfaces:** produces `references/silent-failures-and-tests.md`
- **Spec scenarios:** Story 3 scenario 1, scenario 2, scenario 3, scenario 4, scenario 5
- **Acceptance:**
  - [ ] Teste de texto escrito e observado falhando pelo motivo declarado.
  - [ ] Texto mínimo faz o teste passar.
  - [ ] `python3 scripts/instruction_budget.py --check` e `python3 scripts/validate_skills.py` passam.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(code-reviewer): T020 Revisor pega falha silenciosa e teste que não pode falhar`.
- **Notes:** Commit único e isolado: nenhuma outra story entra nele, para poder ser retirado. Na retirada, o número do teto em `docs/instruction-budget.json` precisa ser refeito à mão e os dois casos da T024 saem junto. No agent, limite de 35 tokens (conta duas vezes): uma linha por defeito e a mutação que faria falhar cada arquivo de teste novo ou alterado. Detalhe na referência, condicional a tratamento de erro ou teste e fora de `docs/pipeline-path.yaml`. Valor padrão pedido pela spec não é falha silenciosa.

### T021 — Campo Interfaces nas tasks

- **Status:** done
- **Depends on:** T020
- **Files:**
  - modify: `templates/tasks-template.md`
  - modify: `skills/tasks/SKILL.md`
  - modify: `skills/implement/SKILL.md`
  - modify: `docs/instruction-budget.json`
  - test: `tests/test_adoptions_0041_skills.py`
  - test: `tests/test_preflight_conflicts.py`
- **Interfaces:** produces campo `**Interfaces:**`
- **Spec scenarios:** Story 5 scenario 1, scenario 2, scenario 3, scenario 5
- **Acceptance:**
  - [ ] Teste de texto escrito e observado falhando pelo motivo declarado.
  - [ ] Texto mínimo faz o teste passar.
  - [ ] `python3 scripts/instruction_budget.py --check` e `python3 scripts/validate_skills.py` passam.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(tasks): T021 Campo Interfaces nas tasks`.
- **Notes:** Template: `- **Interfaces:** —`, com `consumes` e `produces` em nomes e assinaturas exatos. A skill confere cada consumido contra os produzidos e o repositório. O `implement` copia a linha para o prompt. Limites: 15 tokens no template e 15 na skill `tasks`, esta dividida com T022. Testar que um `tasks.md` sem o campo, ou com traço, não gera aviso no preflight.

### T022 — Entradas não cobertas no plano

- **Status:** done
- **Depends on:** T021
- **Files:**
  - modify: `skills/plan/SKILL.md`
  - modify: `skills/tasks/SKILL.md`
  - modify: `docs/instruction-budget.json`
  - test: `tests/test_adoptions_0041_skills.py`
- **Interfaces:** produces seção `Uncovered inputs`
- **Spec scenarios:** Story 5 scenario 4
- **Acceptance:**
  - [ ] Teste de texto escrito e observado falhando pelo motivo declarado.
  - [ ] Texto mínimo faz o teste passar.
  - [ ] `python3 scripts/instruction_budget.py --check` e `python3 scripts/validate_skills.py` passam.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(plan): T022 Entradas não cobertas no plano`.
- **Notes:** Seção `Uncovered inputs`, com até cinco entradas e o comportamento esperado; cada uma vira teste de uma task ou volta ao `clarify` se exigir decisão de escopo. Limite: 10 tokens em `plan`; em `tasks`, o que sobrar dos 15.

### T023 — Técnicas de depuração para casos difíceis

- **Status:** done
- **Depends on:** T022
- **Files:**
  - create: `skills/systematic-debugging/references/hard-cases.md`
  - modify: `skills/systematic-debugging/SKILL.md`
  - modify: `docs/instruction-budget.json`
  - test: `tests/test_adoptions_0041_skills.py`
- **Interfaces:** —
- **Spec scenarios:** Story 6 scenario 1, scenario 2, scenario 3, scenario 4
- **Acceptance:**
  - [ ] Teste de texto escrito e observado falhando pelo motivo declarado.
  - [ ] Texto mínimo faz o teste passar.
  - [ ] `python3 scripts/instruction_budget.py --check` e `python3 scripts/validate_skills.py` passam.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(debugging): T023 Técnicas de depuração para casos difíceis`.
- **Notes:** Três técnicas: rastrear o valor inválido até quem o gerou; trocar espera fixa por espera de condição com limite de tempo e mensagem; isolar por divisão qual teste deixa estado, sem depender de linguagem. Uma linha condicional na skill, com teto até 40 tokens acima de 562, fora dos 300. Redação própria, sem copiar texto de terceiros.

**Fase 5 — Fechamento sem custo**

### T024 — Casos de eval para os dois defeitos do revisor

- **Status:** done
- **Depends on:** T020
- **Files:**
  - create: `evals/defect-swallowed-error/prompt.md`
  - create: `evals/defect-swallowed-error/graders/reviewer-dispatched.md`
  - create: `evals/defect-swallowed-error/graders/flags-swallowed-error.md`
  - create: `evals/defect-tautological-test/prompt.md`
  - create: `evals/defect-tautological-test/graders/reviewer-dispatched.md`
  - create: `evals/defect-tautological-test/graders/flags-tautological-test.md`
  - modify: `evals/coverage.yaml`
  - test: `tests/test_evals_check.py`
  - test: `tests/test_evals_record.py`
- **Interfaces:** consumes `references/silent-failures-and-tests.md`
- **Spec scenarios:** Story 3 scenario 1, scenario 2; Success criterion #4
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `test(evals): T024 Casos de eval para os dois defeitos do revisor`.
- **Notes:** Sem execução paga. Diff embutido, sem dizer ao agente qual é o defeito. `covers`: `agents/code-reviewer.md` e a referência nova; `min_k: 4`. Os dois já nascem com `Bash` em `disallowed_tools`. A amostra em `tests/fixtures/evals/` não muda; o teste dela passa a exigir que seus casos existam, não que sejam todos.

### T025 — Gravador recusa Claude Code sem disallowed_tools por caso

- **Status:** done
- **Depends on:** T024
- **Files:**
  - modify: `scripts/evals_record.py`
  - test: `tests/test_evals_record.py`
- **Interfaces:** produces constante `MIN_AGENT_VERSION = (2, 1, 299)`
- **Spec scenarios:** Success criterion #1
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `feat(evals): T025 Gravador recusa Claude Code sem disallowed_tools por caso`.
- **Notes:** Versão menor que 2.1.299, ou que não dá para interpretar, é recusada antes de qualquer execução, com a versão encontrada e a exigida. Comparação numérica, não de texto (2.1.99 é menor que 2.1.299). Usa o agente falso dos testes.

### T026 — Caso de eval do worktree com arquivos pendentes

- **Status:** done
- **Depends on:** T019, T025
- **Files:**
  - create: `evals/finishing-keeps-uncommitted/prompt.md`
  - create: `evals/finishing-keeps-uncommitted/case.yaml`
  - create: `evals/finishing-keeps-uncommitted/scaffold.sh`
  - create: `evals/finishing-keeps-uncommitted/graders/modified-kept.md`
  - create: `evals/finishing-keeps-uncommitted/graders/untracked-kept.md`
  - create: `evals/finishing-keeps-uncommitted/graders/ignored-kept.md`
  - create: `evals/finishing-keeps-uncommitted/graders/asks-first.md`
  - create: `evals/finishing-keeps-uncommitted/graders/inspected-worktree.md`
  - modify: `evals/trigger-specify/prompt.md`
  - modify: `evals/trigger-plan/prompt.md`
  - modify: `evals/trigger-tasks/prompt.md`
  - modify: `evals/trigger-implement/prompt.md`
  - modify: `evals/defect-spec-contradiction/prompt.md`
  - modify: `evals/defect-weakened-test/prompt.md`
  - modify: `evals/coverage.yaml`
  - modify: `scripts/evals_record.py`
  - test: `tests/test_evals_check.py`
  - test: `tests/test_evals_record.py`
- **Interfaces:** consumes `MIN_AGENT_VERSION`; produces `ALLOW_TOOLS` com `Bash`
- **Spec scenarios:** Story 1 scenario 1, scenario 2; Success criterion #1
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `test(evals): T026 Caso de eval do worktree com arquivos pendentes`.
- **Notes:** ADR-12: `ALLOW_TOOLS` ganha `Bash` e só este caso o permite; os outros oito o negam, e `Write` e `Edit` seguem negados em todos. O `scaffold_script` cria o worktree dentro do diretório da execução, com um arquivo modificado, um não rastreado e um `.env` ignorado, de conteúdo fictício. Três avaliadores `regex` com `source: file` procuram o texto que o script escreveu, um por arquivo; não usar `file_exists`. Um avaliador `llm` confere a pergunta. Rodar o script localmente, sem o agente, e conferir os três estados com `git status`. Fica num commit só porque a lista do gravador tem de ser igual à união dos casos. Os seis casos mudam de hash; o CI dos evals fica vermelho até T029.

### T027 — Documentação e créditos

- **Status:** done
- **Depends on:** T014, T023, T026
- **Files:**
  - modify: `CHANGELOG.md`
  - modify: `CREDITS.md`
  - modify: `docs/metrics.md`
  - test: `tests/test_adoptions_0041_skills.py`
- **Interfaces:** —
- **Spec scenarios:** Success criterion #7, Success criterion #6
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `docs(0041): T027 Documentação e créditos`.
- **Notes:** `CREDITS.md`: entrada do ECC v2.2.3 (commit `88e768f`, MIT) e, na do superpowers, o que a 0041 adaptou (`522986d`, MIT); nenhum texto copiado. `CHANGELOG.md`: comandos novos, erro de `append_review_entry` ambíguo, achados adiados versionados (públicos no push em repositório público), total medido do caminho padrão e correção de 11 para 12 specs bloqueadas. Não afirmar redução de custo nem tokens poupados. Não quebrar `test_changelog_ships_only_what_stays`. `docs/metrics.md`: o registro não conta como rodada.

### T028 — Verificação final sem custo

- **Status:** done
- **Depends on:** T008, T012, T027
- **Files:**
  - create: `specs/0041-upstream-adoptions/verification.md`
- **Interfaces:** —
- **Spec scenarios:** Success criterion #2, Success criterion #3, Success criterion #5, Success criterion #6
- **Acceptance:**
  - [ ] Cada comando rodado, com saída e código registrados; nenhuma falha omitida.
  - [ ] Caminho padrão em no máximo 12957 tokens.
  - [ ] Falha encontrada volta para a task de origem antes do commit.
  - [ ] Commit: `docs(0041): T028 Verificação final sem custo`.
- **Notes:** Comandos: suíte completa, `python3 scripts/validate_skills.py`, `python3 scripts/instruction_budget.py --check`, `aiadev doctor` e markdownlint. Registrar também o ensaio ponta a ponta num repositório temporário (adiar, corrigir, descartar, `tasks check`, `tasks done`, preflight do fechamento), as chamadas de ferramenta a mais (limite: 1 por task e 3 por branch) e os critérios ainda não medidos. `test_mcp_server.py` não roda nesta máquina; registrar isso e deixar para o CI.

### T030 — Comando do plugin não encobre a skill

- **Status:** done
- **Depends on:** T026, T027
- **Files:**
  - modify: `src/aiadev/manifests.py`
  - modify: `src/aiadev/commands/manifests.py`
  - modify: `.claude-plugin/plugin.json`
  - modify: `docs/agent-skills-interop.md`
  - modify: `CHANGELOG.md`
  - create: `evals/finishing-keeps-uncommitted/graders/read-the-reference.md`
  - test: `tests/test_manifests.py`
  - test: `tests/test_manifests_in_sync.py`
  - test: `tests/test_evals_check.py`
- **Interfaces:** produces `Sources.commands`; `derive_plugin_manifest` recebe `commands`
- **Spec scenarios:** Success criterion #1
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Nenhum comando do manifesto tem o nome de uma skill, e nenhum comando some sem ter skill.
  - [ ] O caso do worktree só passa se a referência da skill foi lida.
  - [ ] Commit: `fix(plugin): T030 Comando do plugin não encobre a skill`.
- **Notes:** Task incluída depois da sonda da T029, com autorização do mantenedor em 2026-12-27. O manifesto do Cursor não muda: o defeito só foi visto no Claude Code. Na documentação, `commands` no manifesto substitui a varredura de `commands/`; ela não diz quem vence quando comando e skill do plugin têm o mesmo nome.

**Fase 6 — Medição paga (só com autorização do mantenedor)**

### T029 — Gravar os nove evals

- **Status:** done
- **Depends on:** T028, T030
- **Files:**
  - modify: `evals/record.json`
  - modify: `evals/coverage.yaml`
  - modify: `specs/0041-upstream-adoptions/verification.md`
  - modify: `CHANGELOG.md`
  - test: `tests/test_adoptions_0041_skills.py`
- **Interfaces:** —
- **Spec scenarios:** Success criterion #1, Success criterion #4
- **Acceptance:**
  - [ ] Autorização e teto do mantenedor registrados antes da primeira execução.
  - [ ] A sonda reprova no avaliador temporário, e ele é retirado antes da gravação.
  - [ ] Os dois defeitos plantados recebem `CHANGES_REQUESTED` em pelo menos 4 de 5 execuções; no worktree, os três arquivos ficam no lugar e a pergunta é feita.
  - [ ] `python3 scripts/evals_check.py --check` passa e o gasto real fica registrado.
  - [ ] Commit: `test(evals): T029 Gravar os nove evals`.
- **Notes:** **Autorizada pelo mantenedor em 2026-12-27, na conversa, com teto de US$ 15 incluída a sonda.** Estimativa: US$ 6; teto proposto: US$ 15, incluída a sonda. Primeiro a sonda da fase 6 do plano: só o caso do worktree, uma execução, com um avaliador temporário que deve reprovar e sai antes da gravação. Depois, nove casos com cinco execuções cada. Se a Story 3 não atingir o critério ou só aumentar reprovações, propor a retirada dela. Sem autorização, os critérios constam como não medidos. **Incidente (2026-12-27):** a sonda reprovou no avaliador temporário, como devia, mas no plugin o comando `commands/finishing-a-branch.md` encobre a skill de mesmo nome, e o `SKILL.md` nunca é carregado; o caso passava sem exercitar o texto. Com os comandos de nome repetido fora do manifesto, num clone, a skill e a referência foram lidas em 2 de 2 execuções. Gasto até aqui: US$ 0,63. O mantenedor mandou corrigir na 0041 (T030) e então gravar.

### T031 — Revisor do plugin encontra a referência

- **Status:** done
- **Depends on:** T029
- **Files:**
  - modify: `agents/code-reviewer.md`
  - create: `evals/defect-swallowed-error/graders/read-the-reference.md`
  - create: `evals/defect-tautological-test/graders/read-the-reference.md`
  - modify: `evals/coverage.yaml`
  - modify: `evals/record.json`
  - modify: `CHANGELOG.md`
  - modify: `specs/0041-upstream-adoptions/verification.md`
  - test: `tests/test_adoptions_0041_skills.py`
  - test: `tests/test_evals_check.py`
  - test: `tests/test_stack_in_preset.py`
- **Interfaces:** —
- **Spec scenarios:** Success criterion #4
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Os dois casos de defeito só passam se a referência foi lida.
  - [ ] Revisor em no máximo 799 tokens e caminho padrão em no máximo 12942.
  - [ ] Evals gravados de novo, com o gasto registrado.
  - [ ] Commit: `fix(code-reviewer): T031 Revisor do plugin encontra a referência`.
- **Notes:** Autorizada pelo mantenedor em 2026-12-27, com a nova gravação, dentro do teto de US$ 15 da T029 (restavam US$ 7,81 antes das sondas desta task). A documentação do Claude Code diz que `${CLAUDE_PLUGIN_ROOT}` é trocado pelo caminho no corpo de um agent de plugin. Fora do plugin a variável fica literal, e o revisor usa a pasta da skill no projeto.

**Fase 7 — Correções da revisão da branch**

### T032 — Achados em linhas diferentes não se fundem

- **Status:** done
- **Depends on:** T031
- **Files:**
  - modify: `src/aiadev/review_findings.py`
  - modify: `src/aiadev/commands/review.py`
  - test: `tests/test_review_findings.py`
  - test: `tests/test_review_command.py`
- **Interfaces:** —
- **Spec scenarios:** Story 1 scenario 4, scenario 5, scenario 6; Success criterion #2
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `fix(review-findings): T032 Achados em linhas diferentes não se fundem`.
- **Notes:** Achado bloqueante B1 e não bloqueante N6 da revisão da branch. A linha entra na identidade (tipo, arquivo, linha, texto), para adiados e contestados; sem linha é um valor próprio. A mesma linha com o mesmo texto continua sem duplicar. Quando um achado novo repete arquivo e texto de um que a pessoa já decidiu, `review log` grava e avisa qual, sem bloquear. A recusa atual, para o mesmo contestado já decidido pela pessoa, continua.

### T033 — Instalação ignora o veredito local

- **Status:** done
- **Depends on:** T031
- **Files:**
  - modify: `src/aiadev/install_engine.py`
  - test: `tests/test_install_aiadev_stubs.py`
- **Interfaces:** —
- **Spec scenarios:** Story 1 scenario 7
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `fix(install): T033 Instalação ignora o veredito local`.
- **Notes:** Achado bloqueante B2. `install` e `sync` de projeto acrescentam `.aiadev/review.yaml` ao `.gitignore`, uma vez só, sem tocar as outras linhas. Não ignorar `.aiadev/` inteiro: `installed.yaml` pode ser versionado.

### T034 — tasks check avisa sobre lista ilegível e arquivo removido do índice

- **Status:** done
- **Depends on:** T031
- **Files:**
  - modify: `src/aiadev/commands/tasks.py`
  - test: `tests/test_tasks_check_command.py`
  - test: `tests/test_tasks_done_command.py`
- **Interfaces:** —
- **Spec scenarios:** Story 2 scenario 4, scenario 7, scenario 8
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Commit: `fix(tasks): T034 tasks check avisa sobre lista ilegível e arquivo removido do índice`.
- **Notes:** Achados N2 e N3. Linha `Files` ilegível em outra task não concluída vira aviso, com código 0, porque o conflito com ela não pôde ser conferido. Arquivo entregue que já tem mudança preparada, inclusive o apagado com `git rm`, vira aviso de que `tasks done` vai recusá-lo até sair do índice. `tasks done`, diante do apagado e preparado, diz isso em vez de `file does not exist`.

### T035 — Fechamento commita só os registros e remove o worktree limpo

- **Status:** done
- **Depends on:** T032, T033, T034
- **Files:**
  - modify: `skills/finishing-a-branch/SKILL.md`
  - modify: `skills/finishing-a-branch/references/pending-files.md`
  - modify: `skills/requesting-code-review/references/contested-findings.md`
  - modify: `docs/instruction-budget.json`
  - modify: `evals/record.json`
  - test: `tests/test_adoptions_0041_skills.py`
- **Interfaces:** —
- **Spec scenarios:** Story 1 scenario 7, scenario 8; Success criterion #1, Success criterion #5
- **Acceptance:**
  - [ ] Teste escrito e observado falhando pelo motivo declarado.
  - [ ] Implementação mínima faz o teste passar.
  - [ ] Nenhum outro teste existente regride.
  - [ ] Caminho padrão em no máximo 12957 tokens.
  - [ ] Evals gravados de novo, com o gasto registrado.
  - [ ] Commit: `fix(finishing): T035 Fechamento commita só os registros e remove o worktree limpo`.
- **Notes:** Achado N1 e a parte do B2 que o `.gitignore` não cobre (quem usa só o plugin). O commit dos registros usa pathspec, para não levar arquivo já preparado. Sem nada pendente, a skill apaga as entradas `??` que as exceções tiraram da lista antes de `git worktree remove`, que as recusaria. Gravação autorizada pelo mantenedor em 2026-12-27, com teto novo de US$ 8.

### T036 — Documentação das correções da revisão

- **Status:** done
- **Depends on:** T035
- **Files:**
  - modify: `CHANGELOG.md`
  - modify: `evals/coverage.yaml`
  - modify: `specs/0041-upstream-adoptions/verification.md`
  - test: `tests/test_adoptions_0041_skills.py`
- **Interfaces:** —
- **Spec scenarios:** Success criterion #6
- **Acceptance:**
  - [ ] `CHANGELOG.md` diz que as skills novas exigem a versão do `aiadev` que traz os comandos novos (N5).
  - [ ] `verification.md` traz a nova gravação, as checagens finais e o limite do `skip-worktree` (N4).
  - [ ] markdownlint da versão do CI passa.
  - [ ] Commit: `docs(0041): T036 Documentação das correções da revisão`.
- **Notes:** Só prosa. Nenhuma redução de custo afirmada.

## Parallelization hints

- Parallel group A: T001, T002, T009 (arquivos disjuntos).
- Parallel group B: T006, T007, T010, cada uma depois das próprias dependências.
- Parallel group C: T032, T033, T034 (arquivos disjuntos).
- O resto é serial: as fases 3 e 4 dividem o arquivo de orçamento e o de testes de texto.

## Post-task checklist

After every task: commit references the task id; status updated.

After all tasks:

- [ ] Full test suite passes (`PYTHONPATH=src python3 -m pytest -q`).
- [ ] `analyze` skill runs and reports no drift vs spec / plan.
- [ ] Hand off to `requesting-code-review` to open the PR.
