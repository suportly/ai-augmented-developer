# Implementation plan: `implement` mais barato

> Produced by the `plan` skill: **how** the spec is realized. Do not rewrite `spec.md` here.

**Branch:** `feature/0040-implement-cheaper`
**Date:** 2026-12-18
**Spec:** [spec.md](./spec.md)
**Plan version:** 2 (emenda de 2026-12-27: ADR-9 prevalece sobre ADR-1, 2, 4, 5 e 7 e sobre parte da 3)
**Language:** pt-BR <!-- mirrors spec.md; write plan prose in this language. -->

---

## Summary

A spec traz cinco mecanismos do superpowers para o `implement`: pacote de revisão e relatório em arquivo, laço de correção em rodadas, nível de modelo por papel, varredura de conflitos antes da primeira task e lotes de tasks pequenas. O plano separa o que é **código determinístico** (um comando `aiadev review-package`, um leitor de `tasks.md` com `aiadev tasks scan` e regras novas no `preflight implement`, o campo de lote no template) do que é **texto de skill e de agent** (rodadas, níveis, re-revisão, lote), e põe o texto novo em `skills/implement/references/` para ser lido só quando o caso aparece, de modo que o `SKILL.md` do `implement` não cresça. O nível de modelo é resolvido pelo orquestrador no despacho, com uma tabela única; o campo `model: sonnet` dos agents fica como está, então nenhum handler de plataforma muda. A aceitação é a régua da 0030 mais turnos por task, medida numa segunda micro-feature que exercita laço, lote e varredura; a rodada paga só roda com autorização do mantenedor.

## Technical context

| Field | Value |
|---|---|
| Active preset | nenhum (repositório do framework); o texto novo chega aos projetos pelos presets `lean` e `django-drf-react` via `aiadev sync` |
| Language / runtime | Python (CLI `aiadev`, `click`) e Markdown de skills, agents e templates |
| Primary dependencies | só o que já existe (`click`, `pyyaml`, `git` via `subprocess`, como em `src/aiadev/commands/tasks.py`); nenhuma dependência nova |
| Storage | arquivos em `.aiadev/implement/<slug>/` (pacotes de revisão, relatórios, lista de menores), efêmeros; `tasks.md` ganha o campo `Batch` |
| Testing framework | `pytest` (`tests/`); testes de prosa no estilo de `tests/test_implement_skill_drift.py`; evals de comportamento em `evals/` (spec 0038) |
| Target platform(s) | Claude Code (resolve níveis e retoma subagente); Codex, Gemini CLI, OpenCode, Antigravity e Cursor recebem o texto e a recomendação de nível (cl-1) |
| Performance budget | `aiadev review-package` e `aiadev tasks scan` abaixo de 1 s para 200 tasks e um diff de 5 000 linhas; o ganho do `implement` é medido por custo por feature e turnos (Success criteria da spec), não por tokens |
| Security considerations | o pacote contém diff do código do projeto: fica só em disco local, num diretório com `.gitignore` próprio, apagado no fim; o CLI não faz rede; argumentos de revisão e slug validados (nada que comece com `-`, slug no formato de `tasks done`) |

## Constitution check

> One row per applicable article; `N/A` allowed. Every `FAIL` needs a **Complexity tracking** row.

| Article | Applies? | Status | Evidence |
|---|---|---|---|
| I. Spec-first | Yes | PASS | `spec.md` sem marcadores, em revisão; as três clarificações foram aceitas pelo mantenedor em 2026-12-18 e estão no corpo da spec |
| II. Test-first | Yes | PASS | cada task do `tasks.md` começa por teste que falha (código: pytest; texto de skill: teste de prosa que lê o texto, como `tests/test_implement_skill_drift.py`); mudança só em Markdown sem comportamento fica coberta por teste de prosa ou pelo eval |
| III. Simplicity | Yes | PASS | `tasks_graph.py` tem dois chamadores hoje (`tasks scan` e `preflight`); `review_package.py` tem um comando e o `implement` como chamador; a tabela de níveis tem um usuário nomeado (o orquestrador do `implement`); nenhuma flag nova sem usuário da opção não padrão; nenhuma dependência nova |
| IV. Evidence over claims | Yes | PASS | aceitação pela régua da 0030 (`scripts/benchmark_pairs.py`, ≥ 5 pares, mediana < 1,0, aprovação de primeira ≥ −5 pp) mais turnos por task; o PR lista os comandos rodados; resultado que reprova é registrado como está |
| V. Provider pattern | No | N/A | nenhum serviço externo novo; `git` é chamado como em `src/aiadev/commands/tasks.py` |
| VI. Privacy by design | Yes | PASS | pacote e relatórios só em `.aiadev/implement/<slug>/` com `.gitignore` próprio (`*`), apagados no fim da revisão final limpa; nenhum conteúdo de diff em log; sem rede; teste cobre o `.gitignore` interno e o apagamento |
| VII. Attribution | Yes | PASS | `CREDITS.md` ganha os cinco mecanismos adaptados do superpowers v7.1.0 (MIT) com o commit 522986d; `CHANGELOG.md` cita a origem |
| Preset-specific articles | No | N/A | repositório do framework, sem preset ativo |

## Architecture decisions

- **ADR-1 — O nível de modelo é decidido no despacho, não no agent (cl-1).**
  *Decisão:* o orquestrador nomeia `barato`, `intermediário` ou `capaz` e traduz para um modelo por uma tabela única em `skills/implement/references/model-tiers.md`; no Claude Code passa o resultado como `model` da chamada `Agent`, que prevalece sobre o frontmatter. O `model: sonnet` de `agents/implementer.md` e `agents/code-reviewer.md` fica como padrão do nível `intermediário`.
  *Rationale:* nenhum handler de plataforma muda (`antigravity.py` continua tirando `model`), `tests/test_implementer_agent.py` continua valendo e a troca de modelo de um nível é uma linha. Mapeamento inicial, ajustável: `barato` → `haiku`, `intermediário` → `sonnet`, `capaz` → `opus`.
  *Trade-off:* o nome do modelo mora no texto lido pelo orquestrador, não em configuração validada; um teste lê a tabela e confere que cada nível tem um valor. Se o benchmark mostrar que `barato` custa mais por causa dos turnos, a tabela passa a apontar `sonnet` para ele sem tocar em mais nada.

- **ADR-2 — `aiadev review-package`, com espaço de trabalho por feature e `.gitignore` próprio.**
  *Decisão:* `aiadev review-package --feature <slug> BASE HEAD` grava `.aiadev/implement/<slug>/review-<base7>..<head7>.diff` (commits em formato médio, `git diff --stat`, `git diff -U10`) e imprime caminho e bytes; `--clean` apaga só `.aiadev/implement/<slug>/`, depois de conferir que o caminho resolvido está sob `.aiadev/implement/` do repositório. O diretório recebe um `.gitignore` com `*` na criação.
  *Rationale:* `.aiadev/` já é ignorado neste repositório, mas projetos consumidores não têm essa garantia (o instalador só grava `.aiadev/installed.yaml`); o `.gitignore` interno resolve sem mexer na configuração do projeto. Recusas (intervalo vazio, `HEAD` que não descende de `BASE`, rev que não é commit, argumento começando com `-`) saem com código ≠ 0 antes de escrever qualquer arquivo. O módulo é novo (`src/aiadev/review_package.py`) e o comando fino (`src/aiadev/commands/review_package.py`), como `tasks`.
  *Trade-off:* o `rm` do `--clean` é a única operação destrutiva do CLI novo; por isso só aceita o diretório da feature e é testado contra caminho fora dele.

- **ADR-3 — Um leitor de `tasks.md` para varredura e lote (`src/aiadev/tasks_graph.py`).**
  *Decisão:* o módulo lê, por task, `Depends on`, `Files` (`create`, `modify`, `test`) e o novo `Batch`, sem tocar em `tasks_status.py` (dono da gramática de `Status`). `aiadev tasks scan --feature <slug> [--format json]` imprime a tabela da spec (uma linha por par que compartilha arquivo, uma por task). `preflight implement` reaproveita o mesmo módulo e emite: **bloqueio** quando duas tasks têm o mesmo caminho em `modify` e nenhuma alcança a outra por `Depends on` (fecho transitivo, com ciclo tratado como "alcança" para não travar em laço); **aviso** (`would_abort=False`) para mesmo arquivo só em `create`/`test`, linha de `Files` ilegível e `Depends on` de id inexistente.
  *Rationale:* cl-3 pede bloqueio estreito; a mesma função serve ao `tasks scan` e ao preflight, então a tabela e o bloqueio não divergem (dois chamadores, Art. III). Falso positivo se resolve declarando a dependência.
  *Trade-off:* a checagem é por caminho exato; duas tasks em regiões distintas do mesmo arquivo bloqueiam até a dependência ser declarada. O benchmark conta quantas vezes isso ocorre. A parte de julgamento da varredura (o texto de uma task contradiz o plano, interface produzida × consumida) continua do orquestrador, com a tabela como roteiro.

- **ADR-4 — Lote é um campo do `tasks.md` (cl-2).**
  *Decisão:* o template ganha `- **Batch:** —` por task; uma marca (`B1`, `B2`…) liga tasks do mesmo lote. O preflight recusa: lote com uma task só; valor com mais de uma marca (task em dois lotes); task de lote com entrada `create:` ou com `test:` que não seja o mesmo caminho em todas as tasks do lote (heurística conservadora para "teste de comportamento novo"); lote cujas tasks não são contíguas em `Depends on` com a ordem do arquivo. A skill `tasks` decide as marcas, `implement` só executa. No `.review-log.jsonl` o review do lote grava `task_id` com os ids unidos por `+` (por exemplo `T004+T005+T006`).
  *Rationale:* a decisão fica tomada uma vez, com o plano em mãos, e é verificável por máquina; `aiadev metrics` e `aiadev learn` continuam lendo `task_id` como texto, sem mudança de esquema.
  *Trade-off:* `task_id` composto conta como uma unidade de retrabalho nas métricas; aceitável, e registrado em `docs/metrics.md`. A heurística de teste novo pode recusar um lote legítimo; a saída é desmarcar o lote.

- **ADR-5 — O texto novo vai para `references/` lidas sob demanda.**
  *Decisão:* `skills/implement/references/fix-loop.md` (rodadas 1–3 retomam o implementador, 4–5 implementador novo um nível acima, re-revisão só do diff da correção, menores adiados, única onda final), `.../batching.md` (como executar um lote) e `.../model-tiers.md` (tabela e regra de escolha). O `SKILL.md` do `implement` fica com uma linha por referência e ganha o que for imprescindível no caminho padrão (insumos por caminho, nível em todo despacho). O `code-reviewer` ganha um modo curto de re-revisão (veredito por achado, só o diff da correção) e a regra "diff por caminho" no lugar de "embedded"; `requesting-code-review` ganha a regra da onda única.
  *Rationale:* o `docs/instruction-budget.json` mede o texto sempre carregado (`skill:implement` com teto 1345 e `agent:code-reviewer` com 789); referências lidas só numa reprovação, num lote ou ao escolher nível não pesam no caminho feliz, e o `docs/pipeline-path.yaml` já exclui leituras sob demanda. Onde o `SKILL.md` ou um agent crescer mesmo assim, o teto sobe com `reason` explícito, conforme a spec.
  *Trade-off:* quem retoma uma sessão depois de compactar precisa reler a referência; a skill manda reler antes de cada rodada (padrão do superpowers para o laço).

- **ADR-6 — Medição: turnos por task e uma segunda micro-feature.**
  *Decisão:* `scripts/benchmark_pairs.py` passa a somar os turnos do orquestrador (`SessionTokens.turns` do `token_metrics`) e a reportar turnos por task concluída, com a regra "a mediana de turnos por task depois/antes não é maior que 1,0" ao lado das duas regras da 0030. Nasce `docs/benchmark-0030/microfeature-0040.md` (≥ 6 tasks: três de mesmo formato marcadas como lote, uma com defeito plantado) e `prompt-0040.txt`, e um eval `evals/review-reads-package-file` (no formato de `evals/defect-weakened-test`) em que o revisor recebe só o caminho do pacote e deve pegar o teste enfraquecido. Os braços são o commit `main` (`ef90ea0`) e o `HEAD` da branch.
  *Rationale:* a micro-feature atual não exercita nenhum dos cinco mecanismos (spec, critério 2); sem o eval, "revisor sem diff no prompt" poderia degradar a revisão sem ninguém ver (risco da spec).
  *Trade-off:* a rodada paga (`run_arm.py`, `--max-budget-usd 8` por sessão, ≥ 10 sessões) só começa com autorização do mantenedor; as tasks de código e de texto fecham sem ela e a task de medição fica `blocked` até o aval, em vez de ser dada como feita.
- **ADR-7 — Ajuste depois da rodada reprovada (2026-12-26).**
  *Evidência:* 5 pares, custo mediano 1,14 e turnos por task 1,20. Por fase, o excesso está na fase `implement`: orquestrador (média de 177 mil para 246 mil em custo equivalente), implementadores (137 para 186 mil) e revisores por task (104 para 132 mil). Em 4 das 5 sessões o orquestrador reescreveu commits do implementador para tirar um trailer que as regras do projeto proíbem.
  *Decisão:* o implementador fecha num comando só (commit com a mensagem exata, relatório curto e `aiadev review-package`) e devolve o caminho do pacote; o orquestrador passa `Base` no despacho, confere que o nome do pacote começa por ela e despacha o revisor sem comando intermediário; o revisor lê os insumos numa chamada paralela; `model-tiers.md` é lido uma vez por sessão; a revisão da branch volta a `intermediário`.
  *Trade-off:* quem gera o pacote é quem escreveu o código; por isso a base vem do orquestrador e o revisor confere os commits do pacote contra a task. Pacote ausente ou com outra base: o orquestrador gera.
- **ADR-8 — Segunda rodada mede a fase `implement`.**
  *Decisão:* micro-feature `ledger-0040` com spec, plano e tasks prontos e versionados, diffs de tamanho realista e um defeito que só aparece comparando o código do plano com a spec; verificador oculto do projeto. Regras de aceitação iguais (≥ 5 pares, mediana de custo < 1,0, queda ≤ 5 pp, turnos/task ≤ 1,0), fixadas antes da rodada; custo em USD relatado ao lado, sem decidir. Uma rodada só: o resultado vale como sair.
  *Trade-off:* as fases `specify` a `tasks` ficam fora da medida, e uma rodada feita depois de ver a primeira não é confirmação independente; as duas ficam registradas.
- **ADR-9 — Reduzir a entrega ao que se sustenta (2026-12-27).**
  *Evidência:* duas rodadas reprovadas (ver a emenda da spec e `docs/benchmark-0030.md`).
  *Decisão:* os textos voltam a `ef90ea0` por `git checkout`, não por reescrita, com uma frase a mais no `implement/SKILL.md` (sem trailer de coautoria, salvo regra do projeto; quem fazia isso no braço antes era o orquestrador). Saem `review_package.py`, seu comando, `tasks scan`, a leitura e as regras de `Batch`, o eval `review-reads-package-file` e os testes deles. Ficam `tasks_graph.py` (leitor e pares) com um chamador, o preflight, e o benchmark inteiro. O projeto `ledger-0040` fica como foi medido, com o campo `Batch` nas tasks dele, que o leitor ignora.
  *Trade-off:* o `tasks_graph.py` passa a ter um chamador só; fica separado porque a 0041 o usa e o `preflight.py` já é grande. Sem nova rodada paga: o fluxo volta ao que era o braço de referência, e nenhum ganho é anunciado.

## Project structure changes

> Lista do desenho original. O que a ADR-9 retira não está mais na árvore; o estado final está na fase 6.


```text
src/aiadev/review_package.py                          (new)   pacote de revisão, espaço de trabalho e --clean
src/aiadev/commands/review_package.py                 (new)   comando `aiadev review-package`
src/aiadev/tasks_graph.py                             (new)   leitor de Depends on / Files / Batch; pares, fecho, regras de lote
src/aiadev/commands/tasks.py                          (modified)  subcomando `tasks scan`
src/aiadev/preflight.py                               (modified)  `implement`: bloqueios e avisos de conflito e de lote
src/aiadev/cli.py                                     (modified)  registra `review-package`
scripts/benchmark_pairs.py                            (modified)  turnos por task e a terceira regra
skills/implement/SKILL.md                             (modified)  insumos por caminho, nível em todo despacho, linhas para as referências
skills/implement/references/fix-loop.md               (new)
skills/implement/references/batching.md               (new)
skills/implement/references/model-tiers.md            (new)
skills/tasks/SKILL.md                                 (modified)  marcar lotes; regra de elegibilidade
skills/requesting-code-review/SKILL.md                (modified)  insumos por caminho; onda única de correção; lista de menores
skills/requesting-code-review/references/review-gate.md (modified) re-revisão e entrada de lote no log
agents/implementer.md                                 (modified)  relatório em arquivo, resposta ≤ 15 linhas
agents/code-reviewer.md                               (modified)  diff por caminho; modo de re-revisão; conferência por arquivo do lote
templates/tasks-template.md                           (modified)  campo `Batch`
docs/benchmark-0030.md                                (modified)  protocolo da 0040 e resultado
docs/benchmark-0030/microfeature-0040.md              (new)
docs/benchmark-0030/prompt-0040.txt                   (new)
docs/platform-compat.md                               (modified)  nível como recomendação textual nos alvos sem resolução
docs/metrics.md                                       (modified)  `task_id` composto de lote
docs/instruction-budget.json                          (modified)  só onde estourar, com `reason`
docs/pipeline-path.yaml                               (modified, se o `implement` ganhar leitura obrigatória nova)
evals/review-reads-package-file/                      (new)   caso de comportamento do revisor
evals/coverage.yaml, evals/record.json                (modified)  cobertura e registro do caso novo
tests/test_review_package.py                          (new)
tests/test_tasks_graph.py                             (new)
tests/test_preflight_conflicts.py                     (new)
tests/test_implement_dispatch_text.py                 (new)   nível em todo despacho, sem diff embutido, relatório ≤ 15 linhas
tests/test_benchmark_pairs.py                         (modified)  turnos por task
tests/test_implementer_agent.py                       (modified, se o texto do agent mudar)
CHANGELOG.md, CREDITS.md                              (modified)
```

## Phase breakdown

> Each phase is a checkpoint; order matters across phases, not within.

### Phase 1 — Pacote de revisão e relatório em arquivo (Story 1)

- `review_package.py` e o comando `aiadev review-package`, com os testes das três recusas, do `.gitignore` interno, do nome por intervalo e do `--clean` restrito.
- Texto do `implement`, do `implementer` e do `code-reviewer`: insumos por caminho, resposta do implementador em até 15 linhas, relatório em `.aiadev/implement/<slug>/task-<id>-report.md`.
- Teste de prosa: o prompt do revisor por task não embute diff nem saída de teste.

### Phase 2 — Nível de modelo por papel (Story 3)

- `model-tiers.md` com a tabela e a regra de escolha (barato com código completo e 1–2 arquivos; intermediário como piso do revisor; capaz na revisão da branch; rodada 4–5 um nível acima).
- Teste: todo despacho descrito na skill nomeia nível; a tabela tem valor para cada nível.
- `docs/platform-compat.md`: nota de que os alvos sem resolução recebem o nível como recomendação textual.

### Phase 3 — Laço de correção em rodadas (Story 2)

- `fix-loop.md`, modo de re-revisão no `code-reviewer`, lista de menores em `.aiadev/implement/<slug>/minors.md`, onda única no `requesting-code-review`.
- Teto de 5 rodadas e escala ao usuário preservados; o gate de re-despacho do `review-gate.md` cobre a re-revisão.
- Testes de prosa para: quem corrige em cada faixa de rodada, re-revisão só do diff da correção, menores fora do laço, uma onda no máximo.

### Phase 4 — Varredura de conflitos e lotes (Stories 4 e 5)

- `tasks_graph.py` e `aiadev tasks scan`; regras de bloqueio e aviso no `preflight implement`, com fixtures de par bloqueante, par de aviso, par limpo, `Files` ilegível e ciclo.
- Campo `Batch` no template, regras de lote no preflight, texto de `tasks` e `batching.md`, entrada de lote no `.review-log.jsonl`.
- O preflight de `implement` continua passando em `tasks.md` antigos sem `Batch` (campo ausente = sem lote).

### Phase 5 — Medição, documentação e crédito (critérios 1 e 2 da spec)

- `benchmark_pairs.py` com turnos por task; segunda micro-feature e prompt; eval `review-reads-package-file` com registro.
- Rodada paga de pelo menos 5 pares, com autorização do mantenedor; resultado em `docs/benchmark-0030.md`, aprovado ou reprovado.
- `CHANGELOG.md`, `CREDITS.md`, ajuste do `instruction-budget.json` com `reason`, `markdownlint` e `python3 scripts/validate_skills.py`.

### Phase 6 — Retirada (Story 6, ADR-9)

- T029: textos de skill, agents e template de volta a `ef90ea0`, mais a frase do trailer; teste que lê a frase e a ausência do que saiu.
- T030: código retirado (`review-package`, `tasks scan`, `Batch`), com os testes do que fica.
- T031: orçamento, documentação, CHANGELOG, CREDITS e eval retirado.
- T032: evals regravados; pago, só com autorização do mantenedor.

## Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Revisor lê menos sem o diff no prompt | Med | High | eval `review-reads-package-file` com defeito plantado; o prompt manda ler o arquivo e citar `arquivo:linha`; reprovar no eval bloqueia a fase 5 |
| `barato` (`haiku`) gasta mais turnos e custa mais | Med | Med | regra de turnos por task no benchmark; reverter é mudar uma linha da tabela de níveis |
| Bloqueio da varredura trava feature legítima (mesmo arquivo, regiões distintas) | Med | Low | a saída é declarar `Depends on`; contagem de ocorrências no resultado; `AIADEV_PREFLIGHT=warn` já rebaixa |
| Heurística de teste novo recusa lote legítimo | Med | Low | desmarcar o lote; mensagem do preflight aponta a task e a regra |
| Estouro do orçamento de instruções | Med | Low | texto novo em `references/`; teto sobe só com `reason`; `scripts/instruction_budget.py --check` na fase 5 |
| `--clean` apaga o que não devia | Low | High | só aceita caminho resolvido sob `.aiadev/implement/`; teste com caminho fora, com `..` e com link simbólico |
| Retomar o implementador não funciona em alvo sem mensagem a subagente vivo | Med | Low | fallback textual: novo implementador com o relatório em arquivo, que é a memória nos dois casos |
| Rodada paga custa mais que o previsto | Low | Med | `--max-budget-usd 8` por sessão; aval do mantenedor antes de começar; resultado parcial é registrado como parcial |

## Complexity tracking

> Required when any row is `FAIL`.

| Article waived | Reason | Alternatives considered | Reviewer |
|---|---|---|---|
| nenhum (nenhuma linha `FAIL`) | n/a | n/a | n/a |

## Hand-off to `tasks`

Next skill: `tasks`. Before hand-off: Constitution Check fully populated (no blank rows), Complexity tracking filled or justified empty, structure delta accurate.
