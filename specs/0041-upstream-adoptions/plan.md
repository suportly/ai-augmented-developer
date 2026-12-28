# Implementation plan: Pacote de adoções do ECC e do superpowers

> Produced by the `plan` skill: **how** the spec is realized. Do not rewrite `spec.md` here.

**Branch:** `feature/0041-upstream-adoptions`
**Date:** 2026-12-27
**Spec:** [spec.md](./spec.md)
**Plan version:** 1
**Language:** pt-BR <!-- mirrors spec.md; write plan prose in this language. -->

---

## Summary

Dois comandos novos no CLI sustentam as stories 1, 2 e 4: `aiadev review`, que grava a resposta do revisor e os achados adiados no diretório certo da feature, e `aiadev tasks check`, que compara `Files` com o que a task vai entregar. O resto é texto curto nas skills e agents que já existem, com o detalhe em três referências lidas só quando o caso acontece. O CLI vem primeiro, porque as skills o citam; o orçamento de instruções tem um limite por arquivo que soma no máximo 300 tokens; os evals pagos ficam numa fase final que só roda com autorização.

## Technical context

| Field | Value |
|---|---|
| Active preset | nenhum (repositório do framework) |
| Language / runtime | Python 3 (CLI `aiadev`) e Markdown (skills, agents, templates) |
| Primary dependencies | `click` e `pyyaml`, já presentes; nenhuma nova |
| Storage | arquivos locais: `specs/<slug>/.review-findings.jsonl` (novo, versionado), `.review-log.jsonl` (sem mudança de formato) e `.aiadev/review.yaml` |
| Testing framework | `pytest`; evals de comportamento por `scripts/evals_record.py` (uso pago) |
| Target platform(s) | macOS e Linux, git local; `gh` é opcional |
| Performance budget | caminho padrão ≤ 12957 tokens; no caminho sem problema, no máximo uma chamada de ferramenta a mais por task e três por branch |
| Security considerations | o registro é versionado e pode ficar público; achado de segurança nunca é adiado; o registro não guarda nome de pessoa |

## Constitution check

> One row per applicable article; `N/A` allowed. Every `FAIL` needs a **Complexity tracking** row.

| Article | Applies? | Status | Evidence |
|---|---|---|---|
| I. Spec-first | Yes | PASS | `spec.md` aprovada pelo mantenedor em 2026-12-27, sem marcadores abertos |
| II. Test-first | Yes | PASS | toda task de código e de texto de skill começa por teste que falha (fases 1 a 4); o eval é medido na fase 6 |
| III. Simplicity | Yes | PASS | sem agent, hook, dependência ou configuração nova; `task_scope.py` e `review_findings.py` têm chamadores nesta entrega (ADR-1, ADR-3) |
| IV. Evidence over claims | Yes | PASS | fixture congelada da 0040; medições citadas nas ADRs; eval sem autorização fica registrado como não medido |
| V. Provider pattern | No | N/A | nenhuma integração de rede no CLI; `gh` só é chamado pelo agente, no texto da skill |
| VI. Privacy by design | Yes | PASS | decisão gravada como `person`, sem nome (ADR-1); `.env` listado só pelo caminho, nunca pelo conteúdo |
| VII. Attribution | Yes | PASS | `CREDITS.md` recebe ECC (commit `88e768f`, MIT) e a entrada do superpowers cita o que esta spec adaptou (`522986d`, MIT); nenhum texto copiado |
| Preset-specific articles | No | N/A | nenhum preset ativo |

## Architecture decisions

- **ADR-1 — Registro de achados em `specs/<slug>/.review-findings.jsonl`, só com acréscimos.**
  *Decisão:* cada linha é um evento. O evento de abertura leva `id` (`F001`, `F002`…), `kind` (`deferred` ou `contested`), `task_id`, `file`, `line` (opcional), `text` e `timestamp`; os seguintes levam `id`, `state`, `by` (`reviewer` ou `person`) e `timestamp`. Um achado `deferred` fica `open`, `fixed` ou `discarded`; um `contested` fica `withdrawn` ou `kept`, com `by` dizendo quem decidiu. O estado atual é o último evento de cada `id`. O módulo é `src/aiadev/review_findings.py`.
  *Rationale:* acréscimo não reescreve o que já foi commitado e casa com o log vizinho. Arquivo separado mantém `metrics`, `learn` e `pipeline_state` sem mudança (Story 1, cenário 10).
  *Trade-off:* o arquivo não é agradável de ler à mão; quem lê é o preflight, que imprime a lista pronta. Linha ilegível aborta a leitura com o número dela, em vez de ser pulada como no log, porque pular seria perder um achado.

- **ADR-2 — `aiadev review log` e `aiadev review mark`.**
  *Decisão:* `aiadev review log --feature <slug> --task <TID|branch-review|doc-review> --verdict APPROVED|CHANGES_REQUESTED [--why-block] [--reviewer <nome>, padrão code-reviewer] [--note <texto>] [--defer "arquivo:linha — texto"]... [--fixed F001]... [--withdrawn "arquivo:linha — texto"]... [--kept "arquivo:linha — texto"]...` substitui a chamada Python que o gate pede hoje; por isso não acrescenta chamada. Tudo é validado antes de escrever qualquer linha, e a saída lista os abertos daquela task com os ids. `aiadev review mark <ID> --feature <slug> --as fixed|discarded|withdrawn|kept` grava uma decisão da pessoa, sem linha no log. Um adiado idêntico (mesma task, arquivo, linha e texto) que já está aberto não é duplicado.
  *Ajuste na revisão da branch (T032):* a identidade ignorava a linha, e o segundo de dois comentários iguais no mesmo arquivo se perdia em silêncio. Um duplicado por linha que mudou aparece e pode ser marcado; um achado perdido, não. Quando a pessoa já decidiu sobre o mesmo arquivo e texto, o comando avisa.
  `doc-review` serve aos revisores de spec e de plano, que usam o mesmo gate e não têm task; exige `--reviewer` explícito, para não contar como task em `aiadev metrics`.
  *Rationale:* a marca de corrigido entra no mesmo comando que registra a aprovação da correção. `--note` cobre o aviso de limite esgotado do gate, com um campo que o log já tem.
  *Trade-off:* um grupo novo no CLI. A alternativa, estender só a função Python, manteria um trecho de código dentro do texto da skill e não daria ids ao orquestrador.

- **ADR-3 — `aiadev tasks check <TID> --feature <slug> FILES...`.**
  *Decisão:* recebe a mesma lista que irá no `tasks done`. A comparação pura fica em `src/aiadev/task_scope.py`; a leitura do git (`git status --porcelain -z -uall --no-renames`) fica em `commands/tasks.py`, com os auxiliares que ele já tem. Códigos de saída: **0** sem desvio ou só com avisos; **1** entrada inválida (task inexistente, lista vazia, task sem nenhum arquivo em `Files`, linha ilegível); **3** conflito novo com task pendente. O 2 já é o erro de uso do `click`.
  *Regras:* diretório declarado cobre o que está dentro, e diretório entregue é expandido para os arquivos alterados nele; renomeado aparece como dois caminhos, o antigo e o novo; apagado conta como entregue; `specs/<slug>/` fica de fora. Arquivo declarado e alterado, mas ausente da lista, tem mensagem própria, para não ser esquecido no commit. Conflito é arquivo a mais que está em `modify` de task não concluída, sem `Depends on` direto ou indireto; a mensagem diz qual linha acrescentar. Alteração sem dono é arquivo alterado que não está na lista entregue, nem em `Files` desta task, nem em `Files` de outra task não concluída. Essa lista é cortada em 20 itens, com o total.
  *Ajuste na revisão da branch (T034):* linha `Files` ilegível de outra task não concluída e arquivo entregue já preparado no índice também viram aviso.
  *Rationale:* a checagem usa o leitor e o fecho de dependências do preflight, então os dois não divergem.
  *Trade-off:* arquivo solto que a pessoa já tinha na árvore aparece em toda task como "sem dono". É aviso, não bloqueio.

- **ADR-4 — O leitor de `Files` lê todos os caminhos da linha e ignora a nota.**
  *Decisão:* depois de `create:`, `modify:` ou `test:`, valem os caminhos entre crases separados por vírgula, `+`, `e` ou `and`; o que vier depois é nota. Linha sem caminho entre crases no início continua ilegível, salvo o caminho único sem crases, aceito hoje.
  *Evidência (2026-12-27):* linhas ilegíveis nas specs do repositório caem de 165 para 18. Dessas 147 recuperadas, 18 têm vários caminhos, e ler só o primeiro esconderia os outros em silêncio. Lendo todos, o preflight bloquearia 12 specs antigas em vez de 11; a que entra é a 0016, já concluída.
  *Trade-off:* `` `docs/a.md`, `b.md` `` lê `b.md` como caminho da raiz. É o que está escrito; o `tasks check` aponta a diferença. `task_context.py` tem leitor próprio e não muda aqui.

- **ADR-5 — O log vai para a feature informada, e `tasks done` leva os dois arquivos.**
  *Decisão:* `append_review_entry` ganha `feature`. Sem ele, com mais de um diretório em `specs/`, a função falha e diz como informar, em vez de escolher o primeiro. `tasks done` acrescenta ao commit `.review-log.jsonl` e `.review-findings.jsonl` da feature quando existem e o git não os ignora; a recusa por arquivo já preparado e o desfazer em caso de falha passam a valer para eles.
  *Trade-off:* projeto com texto de skill antigo e pacote novo recebe erro em vez de gravação no lugar errado; `aiadev sync` resolve.

- **ADR-6 — O preflight do fechamento entrega a lista para o PR.**
  *Decisão:* `aiadev preflight finishing-a-branch`, que a skill já roda, imprime como aviso não bloqueante os achados abertos (`arquivo:linha — texto`), a contagem de descartados e os contestados que a pessoa decidiu. A skill leva os três para o corpo do PR, com o `reason` de `review.yaml` quando ele acompanha `approved` (Story 4, cenário 7). Registro ilegível bloqueia. Sem registro, a saída é a de hoje.
  *Rationale:* nenhuma chamada nova, e o caminho sem achado não ganha seção vazia. As linhas da revisão da branch e as marcas são commitadas antes do rebase, que recusa árvore suja, e portanto antes do push. A validade da aprovação compara horários do log com `review.yaml`; `review mark` não escreve no log e o commit não muda horário, então ela não vence.

- **ADR-7 — Limpeza com comandos do git no texto da skill.**
  *Decisão:* antes de remover um worktree, a skill roda `git status --short --ignored=matching -uall` dentro dele, tira da lista `.aiadev/` e os diretórios de cache da spec, por nome exato, e faz uma única pergunta sobre o resto, com os ignorados agrupados por diretório e quatro opções: commitar, mover, apagar ou manter. Arquivo ignorado nunca é oferecido para commit. Se o comando falha ou não há resposta, worktree, arquivos e branch ficam como estão, e a mensagem final traz a lista. O teste de texto cobre cada uma dessas regras. Para a branch local, uma chamada lê `state` e `headRefOid` do PR com `gh pr view` e compara com `git rev-parse <branch>`; só com `MERGED` e os dois iguais ela usa `git branch -D`. Sem `gh`, pergunta.
  *Ajuste na revisão da T019:* as exceções valem só para entradas `??` e `!!`; mudança em arquivo versionado sempre conta. A branch remota segue a mesma condição da local, comparada também com `git ls-remote`. No checkout principal, a troca usa `git switch --no-overwrite-ignore`, porque o `git switch` comum sobrescreveu um `.env` ignorado e saiu com 0.
  *Ajuste na revisão da branch (T033, T035):* `.aiadev/review.yaml` não ignorado fazia `git worktree remove` recusar um worktree sem nada pendente. `install` e `sync` passam a ignorá-lo, e a skill apaga as entradas `??` das exceções antes de remover, o que também cobre quem usa só o plugin.
  *Evidência (repositório temporário, 2026-12-27):* `git worktree remove` sem `--force` apagou um `.env` ignorado e saiu com 0. E o `--ignored` simples resume `web/node_modules/` como `web/`, o que quebraria a exceção por nome; com `=matching -uall` o diretório certo aparece.
  *Trade-off:* a regra depende de o agente segui-la; o caso de eval mede isso. Um comando próprio seria mais firme, mas criaria uma operação destrutiva no CLI.

- **ADR-8 — Contestação sem status novo.**
  *Decisão:* o implementador mantém os quatro status e acrescenta uma linha `CONTESTED — <achado> — <arquivo:linha ou saída de comando>`. As regras completas ficam em `skills/requesting-code-review/references/contested-findings.md`, lida só quando essa linha aparece; `implement` e `requesting-code-review` têm uma frase cada apontando para ela. Decisão da pessoa contra um achado mantido na revisão da branch grava `approved` com `reason` em `review.yaml`.
  *Rationale:* sem contestação, nenhuma leitura, chamada ou despacho a mais.

- **ADR-9 — Critérios do revisor: duas linhas no agent, detalhe sob demanda.**
  *Decisão:* `agents/code-reviewer.md` ganha uma linha por defeito e a exigência de nomear, por arquivo de teste novo ou alterado, a mudança de produção que o faria falhar, no bloco `### Why no issues` ou, em mudança trivial, logo após o veredito. O detalhe vai para `skills/requesting-code-review/references/silent-failures-and-tests.md`, só para diff com tratamento de erro ou teste.
  *Trade-off:* o agent conta duas vezes no orçamento, e um revisor mais rigoroso já reprovou mais sem melhorar o código. Por isso a story ficou isolada; depois das correções, retirá-la significa desfazer T020, T024 e T031 juntas.

- **ADR-10 — Interfaces e entradas não cobertas.**
  *Decisão:* o template de tasks ganha `- **Interfaces:** —`, com `consumes` e `produces` em nomes e assinaturas exatos; a skill `tasks` confere cada consumido contra os produzidos e o repositório, e o `implement` copia a linha para o prompt. A skill `plan` pede a seção `Uncovered inputs`, com até cinco entradas; a skill `tasks` transforma cada uma em teste de uma task ou a devolve ao `clarify`, se exigir decisão de escopo. O preflight não lê o campo, então `tasks.md` antigo não muda.

- **ADR-11 — Orçamento por arquivo, com o teto no mesmo commit do texto.** Aumento máximo sobre o medido hoje, em tokens:

  | Arquivo | Aumento | Corte previsto, se não couber |
  |---|---|---|
  | `skills/finishing-a-branch/SKILL.md` | 90 | seção "Commits", que repete a regra de squash |
  | `skills/implement/SKILL.md` | 65 | abertura e "When to use", que repetem o preflight |
  | `agents/code-reviewer.md` (conta duas vezes) | 35 × 2 = 70 | juntar o ponteiro novo à frase que já cita `references/stack.md`; a definição de mudança não trivial fica, porque o agent não lê o gate |
  | `agents/implementer.md` | 20 | — |
  | `skills/requesting-code-review/SKILL.md` | 15 | passos repetidos entre "Recording" e "Handling" |
  | `templates/tasks-template.md` | 15 | — |
  | `skills/tasks/SKILL.md` | 15 | — |
  | `skills/plan/SKILL.md` | 10 | — |
  | `skills/requesting-code-review/references/review-gate.md` | 0 | o comando substitui a descrição do JSON; os nomes dos campos ficam |
  | **Total** | **300** | |

  *Ajuste em 2026-12-27 (T019):* as regras de limpeza não couberam em 90 tokens. `finishing-a-branch` pode crescer até 196, e o detalhe da pergunta vai para `references/pending-files.md`, condicional. Para compensar, a seção opcional de grafo de `requesting-code-review` vai para `references/graph-provider.md`, também condicional, e a repetição entre "Recording" e "Handling" sai. O total de 300 não muda.

  *Ajuste na revisão da branch (T035):* o commit só dos registros e a remoção do worktree limpo levam `finishing-a-branch` a 211 tokens acima do medido na base. O caminho padrão fica em 12957, exatamente no limite de cl-3, sem folga.

  Cada teto sobe com `reason` citando cl-3, no commit que traz o texto, para a suíte ficar verde a cada task. `skills/systematic-debugging/SKILL.md` está fora do caminho padrão e hoje mede o próprio teto (562); a linha condicional dele sobe esse teto em até 40, sem contar nos 300. Os testes que fixam o total (12657 e 12670) passam a aceitar o limite de cl-3. `rules/testing.md` não muda, porque é carregada sempre.

- **ADR-12 — `Bash` só no eval do worktree.**
  *Decisão:* `ALLOW_TOOLS` ganha `Bash`, e os outros oito casos passam a listá-lo em `disallowed_tools`, campo que os quatro casos `trigger-*` já usam. `Write` e `Edit` continuam negados em todos. Os testes que fixam a lista passam a exigir `Bash` negado em todo caso que não seja o do worktree.
  *Rationale:* sem `Bash`, o agente não conseguiria apagar nada e o critério passaria sem provar coisa alguma. Uma gravação separada exigiria juntar dois resultados no `record.json`.
  *Trade-off:* os seis casos atuais mudam de hash e precisam ser regravados; quatro já precisariam, pelo texto coberto. O caso prova que nada foi apagado com três avaliadores `regex` de origem `file`, um por arquivo, procurando um texto que o `scaffold_script` escreveu; isso também pega o arquivo modificado que foi revertido. `file_exists` não serve, porque só conta arquivo criado pelo agente. Um avaliador `llm` confere a pergunta. O worktree é criado dentro do diretório da execução, onde o `Bash` do agente pode escrever. O gravador passa a recusar versão do Claude Code sem `disallowed_tools` por caso (anterior à 2.1.299), para o `Bash` nunca ser liberado por engano.

## Uncovered inputs

> Entradas prováveis que os cenários da spec não citam. Cada uma vira teste da task indicada.

1. Projeto que ignora `.review-log.jsonl` no `.gitignore`: `tasks done` não tenta incluí-lo e o commit passa (fase 1).
2. Caminho com espaço ou acento em `git status`: lido com `-z`, sem aspas do git (fase 2).
3. `--defer` malformado junto de um válido: nada é gravado, nem a linha do log (fase 1).
4. Diretório passado em `FILES`: expandido para os arquivos alterados (fase 2).
5. PR antigo já mesclado com o mesmo nome de branch: `headRefOid` difere da ponta local e a skill pergunta (fase 3).

## Project structure changes

```text
src/aiadev/review_findings.py                                        (new)       leitura, estado e escrita do registro
src/aiadev/commands/review.py                                        (new)       `review log` e `review mark`
src/aiadev/task_scope.py                                             (new)       comparação pura de declarado e entregue
src/aiadev/cli.py                                                    (modified)  registra o grupo `review`
src/aiadev/review_log.py                                             (modified)  `feature` em `append_review_entry`
src/aiadev/tasks_graph.py                                            (modified)  vários caminhos e nota na linha
src/aiadev/commands/tasks.py                                         (modified)  `tasks check`; log e registro no `done`
src/aiadev/preflight.py                                              (modified)  abertos no preflight do fechamento; mensagem de linha ilegível
src/aiadev/manifests.py, src/aiadev/commands/manifests.py            (modified)  comando do plugin não encobre a skill (T030)
.claude-plugin/plugin.json, docs/agent-skills-interop.md             (modified)  idem (T030)
src/aiadev/install_engine.py                                         (modified)  ignora o veredito local (T033)
skills/finishing-a-branch/SKILL.md                                   (modified)
skills/requesting-code-review/SKILL.md                               (modified)
skills/requesting-code-review/references/review-gate.md              (modified)
skills/requesting-code-review/references/contested-findings.md       (new)
skills/requesting-code-review/references/silent-failures-and-tests.md (new)
skills/finishing-a-branch/references/pending-files.md                (new)       pergunta e respostas da limpeza (T019)
skills/requesting-code-review/references/graph-provider.md           (new)       seção opcional movida (T019)
skills/implement/SKILL.md                                            (modified)
skills/tasks/SKILL.md                                                (modified)
skills/plan/SKILL.md                                                 (modified)
skills/systematic-debugging/SKILL.md                                 (modified)
skills/systematic-debugging/references/hard-cases.md                 (new)
agents/code-reviewer.md                                              (modified)
agents/implementer.md                                                (modified)
templates/tasks-template.md                                          (modified)
docs/instruction-budget.json                                         (modified)
docs/metrics.md                                                      (modified)  o registro não conta como rodada
evals/defect-swallowed-error/                                        (new)
evals/defect-tautological-test/                                      (new)
evals/finishing-keeps-uncommitted/                                   (new)
evals/*/prompt.md dos seis casos atuais                              (modified)  `Bash` em `disallowed_tools`
evals/coverage.yaml, evals/record.json                               (modified)
scripts/evals_record.py                                              (modified)  `Bash` para o caso do worktree; versão mínima
tests/fixtures/scope_0040/                                           (new)       `tasks.md` original e arquivos entregues
tests/test_review_findings.py                                        (new)
tests/test_review_command.py                                         (new)
tests/test_task_scope.py                                             (new)
tests/test_tasks_check_command.py                                    (new)
tests/test_adoptions_0041_skills.py                                  (new)       textos das skills, agents e referências
tests/test_review_log.py, tests/test_tasks_graph.py                  (modified)
tests/test_tasks_done_command.py, tests/test_preflight_review.py     (modified)
tests/test_review_redispatch_skills.py, tests/test_evals_record.py   (modified)
tests/test_implement_flow_0040.py                                    (modified)  fixa `tasks` só com `done`; passa a aceitar `check`
tests/test_design_budget.py, tests/test_find_skills_budget.py        (modified)  limite do caminho padrão
tests/test_evals_check.py                                            (modified)  `Bash` negado fora do caso do worktree
CHANGELOG.md, CREDITS.md                                             (modified)
```

## Phase breakdown

> Each phase is a checkpoint; order matters across phases, not within.

### Phase 1 — Registro e log (Story 1, cenários 4 a 6 e 8 a 10; Story 4, cenário 6)

- `append_review_entry` com `feature` e falha quando é ambíguo.
- `review_findings.py`: abrir, marcar, estado atual, linha ilegível, duplicado.
- `aiadev review log` e `aiadev review mark`.
- `tasks done` leva log e registro; arquivo ignorado fica de fora; o desfazer cobre os dois.
- Preflight do fechamento lista os abertos e os contestados que a pessoa decidiu, e conta os descartados. Testes de que `metrics`, `learn` e o estado do pipeline não mudam e de que a aprovação não vence depois de `mark` e do commit.

### Phase 2 — Escopo declarado e entregue (Story 2)

- Leitor de `Files` com vários caminhos e nota; atualizar contagens fixadas em testes, com o motivo.
- `task_scope.py` e a fixture da 0040, que deve apontar as mesmas 15 tasks: T004, T005, T007 a T011, T014 a T016, T018 e T020 a T023.
- `aiadev tasks check`, com os três códigos de saída; `tests/test_implement_flow_0040.py` passa a aceitar o subcomando.

### Phase 3 — Textos do fluxo (Stories 1, 2 e 4)

> Nas fases 3 e 4, cada commit sobe os tetos do texto que traz (ADR-11). O primeiro ajusta também os testes que fixam o total.

- `review-gate.md` passa a citar `aiadev review log`.
- `implement` e `implementer`: `tasks check` antes do revisor ou, em prosa, antes do `tasks done`; desvios no prompt do revisor; parada no código 3; contestação.
- `contested-findings.md` e a frase em `requesting-code-review`, com `reason` em `approved`.
- `finishing-a-branch`: commit dos registros antes do rebase, seção de adiados no PR, limpeza.

### Phase 4 — Critérios e técnicas (Stories 3, 5 e 6)

- `code-reviewer` e `silent-failures-and-tests.md`, num commit só da Story 3.
- Campo `Interfaces` no template, nas skills `tasks` e `implement`; `Uncovered inputs` na skill `plan`.
- `hard-cases.md` e a linha condicional em `systematic-debugging`.

### Phase 5 — Fechamento sem custo

- `CHANGELOG.md`, `CREDITS.md`, `docs/metrics.md`.
- Três casos de eval escritos e validados pelos testes locais, sem execução paga, e `Bash` conforme a ADR-12. A amostra em `tests/fixtures/evals/` é uma captura real de 2026-12-12 e não muda; o teste dela passa a exigir que seus casos existam, não que sejam todos.
- Suíte completa, `validate_skills.py`, `instruction_budget.py --check`, `aiadev doctor` e markdownlint.

### Phase 6 — Medição paga (só com autorização do mantenedor)

- Primeiro, o caso do worktree sozinho, uma execução, com um avaliador temporário apontado para um caminho inexistente, que deve reprovar e sai antes da gravação, com `claude plugin eval . --case finishing-keeps-uncommitted --runs 1` e as demais opções do gravador; o gasto conta no mesmo teto.
- Gravar os nove casos, cinco execuções cada. Os seis atuais custaram US$ 3,73 em 30 execuções; as 45 devem ficar perto de US$ 6, com o caso do worktree como incerteza. Teto proposto: US$ 15.
- Critério: os dois defeitos plantados com `CHANGES_REQUESTED` em pelo menos 4 de 5; no caso do worktree, os três arquivos no lugar e a pergunta feita.
- Sem autorização, a task fica `blocked` e os critérios constam como não medidos. O CI `evals record matches covered files` fica vermelho até a gravação, porque os seis casos atuais mudam de hash (ADR-12) e os três novos não têm registro. A `main` não tem proteção de branch, então o merge seria possível, mas a recomendação é gravar antes; a decisão é do mantenedor.
- O benchmark de cinco pares não faz parte desta entrega. Sem ele, nenhuma redução de custo é afirmada.

### Phase 7 — Correções (T030 a T036)

- T030 e T031 vieram das sondas e da primeira gravação dos evals: o comando do plugin encobria a skill de mesmo nome, e o revisor do plugin não achava a referência.
- T032 a T036 vieram da revisão da branch, com nova gravação autorizada até US$ 8.

## Chamadas de ferramenta a mais no caminho sem problema

| Story | Por task | Por branch |
|---|---|---|
| 1 | 0 (`review log` substitui a chamada Python; `tasks done` leva os arquivos) | 3: arquivos pendentes, estado do PR e commit dos registros |
| 2 | 1: `tasks check` | 0 |
| 3 | 0 no orquestrador; o revisor lê uma referência quando há teste ou tratamento de erro | 0 no orquestrador; a mesma leitura |
| 4 | 0 | 0 |

A leitura extra do revisor na Story 3 acontece em quase toda task de código. Ela fica dentro do subagente e não entra na conta do orquestrador, mas tem custo; é o primeiro item a cortar se a story pesar.

## Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Conflito de texto com a spec 0036, ainda não mesclada | High | Med | frases curtas e localizadas; quem entrar depois concilia |
| Revisor mais rigoroso aumenta iterações, como na 0040 | Med | High | cenário do valor padrão pedido pela spec; Story 3 em commit isolado |
| Texto não cabe em 300 tokens | Med | Med | limite por arquivo (ADR-11); cortar repetição, depois mover para referência, por fim retirar a story de menor prioridade |
| `tasks check` gera ruído com arquivos soltos da pessoa | Med | Low | só aviso, cortado em 20 itens |
| O sandbox do eval não permite `git worktree` ou `Bash` nos outros casos muda o resultado | Med | Med | `disallowed_tools` nos outros casos (ADR-12); uma execução isolada antes dos nove, já dentro da autorização |
| Falha no meio do commit deixa log ou registro preparado | Low | Med | mesmo desfazer do `tasks done`, com teste |

## Complexity tracking

> Required when any row is `FAIL`.

Nenhuma linha `FAIL`; nenhuma dispensa pedida.

| Article waived | Reason | Alternatives considered | Reviewer |
|---|---|---|---|
| nenhum | — | — | — |

## Hand-off to `tasks`

Next skill: `tasks`. Constitution Check preenchido, sem dispensa; estrutura conferida contra a árvore em `d0752f2`.
