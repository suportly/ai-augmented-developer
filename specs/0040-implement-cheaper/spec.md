# Feature specification: `implement` mais barato (arquivos em vez de prompt, laço de correção em rodadas, modelo por papel, varredura de conflitos, lotes)

> Produced by `specify`. **What** and **why** only; planning and code belong in `plan.md` and `tasks.md`.

**Branch:** `feature/0040-implement-cheaper`
**Created:** 2026-12-18
**Status:** PR Open — #78 <!-- Draft | In review | Approved | Implemented -->
**Spec ID:** 0040 <!-- auto-incrementing integer -->
**Language:** pt-BR <!-- BCP-47 tag; downstream artifacts use it. -->
**UI:** no <!-- yes if the feature adds or changes screens -->

---

<!-- section: Amendment -->
## Emenda de 2026-12-27: o que vale

O benchmark reprovou duas vezes (`docs/benchmark-0030.md`): custo mediano 1,14 e depois 1,05, turnos por task 1,20 e 1,15, e aprovação de primeira em queda nas duas. O mantenedor aprovou reduzir a entrega. O benchmark mediu o conjunto; nenhum mecanismo retirado foi reprovado sozinho, só não há prova de ganho.

**Fica:** checagem de conflitos no `preflight implement` (Story 4); proibição de trailer de coautoria nos commits do `implement` (Story 6); benchmark (regra de turnos por task, micro-features, `derive_log.py` corrigido, registro das duas rodadas); `--scaffold` na gravação dos evals.

**Sai:** pacote de revisão e relatório em arquivo (Story 1), laço em rodadas e achados menores (Story 2), níveis de modelo (Story 3), lotes (Story 5), o comando `aiadev tasks scan` e o eval `review-reads-package-file`. O fluxo do `implement` volta ao da 0.31.0.

Critérios e histórias marcados **[retirado]** ficam como registro do que foi construído e medido e **não descrevem o produto**. A numeração não muda porque `tasks.md` aponta para ela. Problema, riscos, premissas, dados tocados e efeitos fora de banda abaixo são do desenho original.

<!-- section: Problem -->
## Problem

A skill `implement` despacha um implementador e um revisor por task. Cada despacho custa uma janela de contexto nova, e o orquestrador carrega, até o fim da sessão, tudo o que cola num prompt e tudo o que um subagente devolve. Hoje há cinco pontos em que esse custo é maior do que precisa ser:

1. **O diff e a saída de teste vão colados no prompt do revisor**, e o relatório do implementador volta inteiro como resposta. Tudo isso fica residente no contexto do orquestrador e é relido a cada turno seguinte.
2. **O laço de correção é um único parágrafo**: "depois de 5 iterações fix → re-review numa task, pare e escale". Não diz quem corrige (o mesmo implementador, com o contexto intacto, ou um novo), o que a re-revisão olha (o diff da correção ou a task inteira de novo) nem o que fazer com achado menor, que hoje ou entra no laço ou se perde.
3. **O modelo é fixo no agente** (`model: sonnet` em `agents/implementer.md` e `agents/code-reviewer.md`), igual para um ajuste mecânico e para a revisão da branch inteira. O superpowers mostra que a escolha por papel e por tamanho de task muda o custo, e que o modelo mais barato costuma gastar de 2 a 3 vezes mais turnos em trabalho de vários passos e sair mais caro.
4. **Nada olha o conjunto das tasks antes da primeira.** Contradições entre tasks, ou entre uma task e o plano, só aparecem no laço de revisão, e o superpowers atribui a maior parte dos laços de revisão à ambiguidade do plano.
5. **Toda task paga um despacho e uma revisão**, mesmo quando várias são a mesma edição pequena repetida em arquivos diferentes. O único atalho hoje é o nível "prosa, sem revisor", que não serve a código.

Quem sente: o mantenedor e qualquer pessoa que roda `implement` em feature com mais de três tasks, onde o custo por feature (a régua da 0030) cresce com cada despacho e cada rodada de revisão. O ponto de partida é a análise do superpowers v7.1.0 feita em 2026-12-18, que traz esses cinco mecanismos já medidos por eles; esta spec traz os cinco para o `implement` sem remover nenhum gate.

<!-- section: Reconnaissance -->
## Reconnaissance

- **Skill `implement` (orquestrador)** — entry: `skills/implement/SKILL.md` (prompt do implementador, tratamento de status, prompt do revisor com insumos "embedded", `Correction loop: after 5 fix → re-review iterations`, nível "prosa, sem revisor") · auth: none · integration: `skills/requesting-code-review/references/review-gate.md` (gate de re-despacho e `.review-log.jsonl` com `task_id`).
- **Agents** — entry: `agents/implementer.md` (`model: sonnet`, status DONE/DONE_WITH_CONCERNS/NEEDS_CONTEXT/BLOCKED) e `agents/code-reviewer.md` (`model: sonnet`, regra "Per task (diff and test output embedded)", bloco `### Why no issues`) · auth: none · integration: `agents/README.md`; `src/aiadev/platforms/antigravity.py` (remove `tools` e `model` dos agents), `src/aiadev/platforms/opencode.py` e `src/aiadev/platforms/_frontmatter.py` (tratam `model` por alvo).
- **Preflight e tasks** — entry: `src/aiadev/preflight.py` (`check`, `_coverage_issues`, `_checklist_issues`, `build_payload`) · auth: none · integration: `templates/tasks-template.md` (cada task tem `Depends on`, `Files` com `create`/`modify`/`test` e `Spec scenarios`) e `src/aiadev/tasks_status.py` (gramática de `**Status:**`).
- **Medição de custo** — entry: `src/aiadev/token_metrics.py` (custo por sessão e por subagente, agrupado por papel) · auth: none · integration: `scripts/benchmark_pairs.py` e `docs/benchmark-0030.md` (regra: 5 pares, mediana da razão menor que 1,0, aprovação de primeira sem cair mais de 5 pontos); `docs/benchmark-0030/microfeature.md` (3 tasks pequenas e distintas, sem task repetida nem defeito plantado).
- **Superpowers v7.1.0 (superfície externa, lida nesta sessão, commit 522986d)** — fontes dos cinco mecanismos: `skills/subagent-driven-development/` do repositório obra/superpowers (`SKILL.md`, `references/fix-loop.md`, `references/preflight.md`, `references/batching.md`, `scripts/review-package`, `implementer-prompt.md`, `task-reviewer-prompt.md`). Licença MIT; o crédito já existe em `CREDITS.md`.

<!-- section: Users and stakeholders -->
## Users and stakeholders

- **Mantenedor do aiadev (primário):** paga o custo das próprias features e decide o que entra; quer uma redução medida, sem perder a aprovação de primeira.
- **Quem roda `implement` num projeto consumidor:** quer o mesmo resultado com menos turnos e menos espera.
- **Quem usa o framework fora do Claude Code (Codex, Gemini CLI, OpenCode, Antigravity):** o que muda nos agents e nas skills precisa continuar carregando nesses alvos (`docs/platform-compat.md`).

<!-- section: Success criteria -->
## Success criteria

- **Custo por feature (régua da 0030, Art. IV).** *Não atendido nas duas rodadas; por isso a emenda de 2026-12-27. A régua continua valendo para quem tentar de novo.* Na comparação antes/depois do `docs/benchmark-0030.md`, com pelo menos 5 pares, a mediana da razão de custo depois/antes é menor que 1,0 e a aprovação de primeira agregada não cai mais de 5 pontos percentuais. A comparação acrescenta uma segunda régua, o número de turnos do orquestrador por task concluída, que não pode subir. Nenhum resultado é reportado como "tokens economizados".
- **Micro-feature que exercita os mecanismos.** A micro-feature atual (3 tasks pequenas e distintas) não exercita laço de correção nem lotes. O benchmark desta spec usa uma segunda micro-feature fixa, com pelo menos 6 tasks, três delas a mesma edição repetida em arquivos diferentes e uma com defeito plantado que a primeira revisão deve pegar, e registra o resultado dela junto com o da micro-feature atual. **Emenda de 2026-12-26:** a segunda rodada usa uma terceira micro-feature fixa, com spec, plano e tasks já prontos no projeto e diffs maiores, para medir a fase `implement` sem o ruído das fases anteriores; as regras de aceitação não mudam e o resultado da primeira rodada (reprovado) fica registrado ao lado.
- **Nenhum gate removido.** Revisão de conformidade e de qualidade por task, revisão da branch, `aiadev tasks done` atômico, gate de re-despacho do `review-gate.md` e `.aiadev/review.yaml` continuam como estão; os testes existentes de `implement` (`tests/test_implement_skill_drift.py`, `tests/test_implementer_agent.py`) continuam passando, ajustados só no que a spec muda.
- **[retirado] Revisor sem diff no prompt.** O prompt de despacho do revisor por task passa só caminhos (task, relatório, pacote de revisão) mais as restrições que ligam a task; nenhum diff nem saída de teste vai embutido. Verificável por teste que lê o texto da skill e do agent.
- **[retirado] Pacote de revisão determinístico.** Um comando do CLI grava, num arquivo, a lista de commits, o resumo de arquivos alterados e o diff com contexto de um intervalo `BASE..HEAD`, e imprime o caminho. Recusa intervalo vazio, `HEAD` que não descende de `BASE` e revisão que não é commit, com código de saída diferente de zero e mensagem; teste de unidade para cada recusa.
- **[retirado] Relatório do implementador em arquivo.** O implementador grava o relatório completo num arquivo e responde com no máximo 15 linhas (status, commits, resumo de teste em uma linha, preocupações, caminho do relatório). O orquestrador não lê o arquivo, só o passa ao revisor.
- **[retirado] Laço de correção em rodadas.** Rodadas 1 a 3 retomam o mesmo implementador com os achados abertos; rodadas 4 e 5 despacham um implementador novo, num modelo um nível acima, apontando o relatório do que já foi tentado. A re-revisão recebe só o diff da correção e responde, por achado, resolvido ou não resolvido, e aponta quebra nova só dentro desse diff. Teto de 5 rodadas por task, depois do qual o orquestrador escala ao usuário como hoje (a regra de escala existente não muda).
- **[retirado] Achados menores não entram no laço.** Ficam anotados (um arquivo por feature, fora do git) e são entregues ao revisor da branch para triagem; os que ele marcar como obrigatórios antes do merge entram na única onda de correção final. O número de despachos de correção após a revisão da branch é no máximo 1 por onda, nunca um por achado.
- **[retirado] Nível explícito em todo despacho.** Todo despacho de implementador e de revisor nomeia um nível (`barato`, `intermediário` ou `capaz`); um despacho sem nível é um erro que um teste do texto da skill pega. A regra de escolha está escrita: task mecânica com código completo no plano usa `barato`; task com integração ou julgamento usa `intermediário`, que é também o piso dos revisores; a revisão final da branch usa `intermediário`, como na 0.31.0 (emenda de 2026-12-26, depois da rodada que reprovou; antes era `capaz`); a rodada 4 ou 5 do laço de correção sobe um nível acima do implementador anterior. No Claude Code o nível se resolve para um modelo concreto numa tabela única, versionada no repositório; nos outros alvos ele é só texto.
- **Checagem de conflitos antes da primeira task.** `aiadev preflight implement` compara os arquivos em `Files` das tasks e **bloqueia** (código de saída diferente de zero) só quando duas têm o mesmo arquivo em `modify` e nenhuma depende da outra, direta ou indiretamente; os demais achados saem como aviso. O bloqueio some quando a dependência é declarada. Teste com `tasks.md` de fixture que tem um par bloqueante, um par que só avisa (mesmo arquivo só em `test`) e um par limpo. (Emenda de 2026-12-27: sem tabela e sem etapa nova para o orquestrador.)
- **[retirado] Lotes de tasks pequenas e do mesmo formato.** A skill `tasks` marca no `tasks.md` as tasks que formam um lote (um campo no template, lido pelo `aiadev`); o preflight recusa lote de uma task só, task em dois lotes e lote que mistura task com teste de comportamento novo. Duas ou mais tasks marcadas no mesmo lote vão num único despacho, com um único revisor, que confere o diff arquivo por arquivo contra a lista do lote (arquivo da lista sem alteração no diff é achado de "faltando"). Cada task do lote continua tendo seu `aiadev tasks done` e seu commit com o id. Lote não se mistura com task que tem teste próprio de comportamento novo.
- **[retirado] Privacidade e escopo de arquivos (Art. VI).** Pacote de revisão, relatórios e lista de achados menores ficam num diretório ignorado pelo git (`.aiadev/` já está no `.gitignore`), nunca no PR, e são apagados quando a revisão final da branch termina limpa. O CLI não faz rede e não grava nada fora do repositório.
- **[retirado] Alvos que não resolvem nível.** Nos alvos em que o agent perde o campo `model` (Antigravity) ou o mapeia por conta própria, o `implement` ainda funciona: o nível vira recomendação textual no despacho, o agent instalado não muda, e `docs/platform-compat.md` registra o que mudou.
- **Fluxo da 0.31.0 de volta.** Os textos de `implement`, `requesting-code-review`, `tasks`, dos agents e do template de tasks são iguais aos da 0.31.0 (`ef90ea0`), salvo a frase que proíbe o trailer no `implement/SKILL.md`; nenhum texto, comando ou teste do produto cita o que saiu.

<!-- section: Non-goals -->
## Non-goals

- Não incluir "decisões registradas em vez de paradas" (o orquestrador decidir sozinho conflitos do plano): depende de decisão do mantenedor sobre os gates humanos e fica para outra spec.
- Não criar a faixa rápida de mudança pequena (R009) nem o executor inline de contexto único.
- Não adicionar `Global Constraints` nem `Interfaces:` aos templates de plano e de tasks; a varredura desta spec usa o que `tasks.md` já tem (`Depends on`, `Files`, `Spec scenarios`).
- Não paralelizar implementadores (R012); a regra "nenhum implementador em paralelo em tasks que tocam os mesmos arquivos" continua.
- Não copiar o livro-razão em markdown nem os scripts bash do superpowers: o `tasks.md` com `Status` e `aiadev tasks done` já faz a retomada.
- Não mudar o `code-reviewer` na revisão da branch nem o gate de re-despacho, salvo para aceitar os insumos por caminho.
- Não mapear níveis para modelos fora do Claude Code (cl-1): os outros alvos recebem só a recomendação textual até serem conferidos no agente real.
- Não prometer um percentual de redução: a meta é a régua de aceitação acima, e um resultado que a reprove é registrado como está.

<!-- section: User stories -->
## User stories

### Story 1 — [retirado] Revisor e relatório por arquivo (P1)

As a mantenedor que roda `implement`, I want que o diff, a saída de teste e o relatório do implementador viajem por arquivo e não pelo prompt, so that o contexto do orquestrador não acumule o que ele só repassa.

**Acceptance scenarios** (≥ 3 per story):

1. Given um intervalo `BASE..HEAD` com dois commits de uma task, When rodo o comando de pacote de revisão, Then ele grava um arquivo com os dois commits, o resumo de arquivos alterados e o diff com contexto, e imprime o caminho do arquivo e o tamanho.
2. Given um intervalo vazio, ou um `HEAD` que não descende de `BASE`, ou um `BASE` que não é commit, When rodo o comando, Then ele sai com código diferente de zero, nomeia o problema e não grava arquivo.
3. Given um implementador que terminou a task, When responde ao orquestrador, Then a resposta tem no máximo 15 linhas e aponta o arquivo do relatório, que traz o que foi feito, os testes rodados com saída e os arquivos alterados.
4. Given o despacho do revisor por task, When leio o texto do prompt na skill, Then ele contém os caminhos da task, do relatório e do pacote de revisão e não contém diff nem saída de teste embutidos.

### Story 2 — [retirado] Laço de correção em rodadas (P1)

As a mantenedor, I want que a correção de um achado tenha rodadas definidas (quem corrige, o que a re-revisão olha, o que fica para depois), so that um achado não volte a custar uma task inteira de revisão e achado menor não trave a task.

**Acceptance scenarios** (≥ 3 per story):

1. Given um revisor que reprova a task com um achado importante, When o orquestrador abre a rodada 1, Then ele retoma o mesmo implementador com o achado, e a re-revisão recebe só o diff da correção e responde resolvido ou não resolvido para o achado.
2. Given um achado ainda aberto depois da rodada 3, When o orquestrador abre a rodada 4, Then despacha um implementador novo, num modelo um nível acima, com o caminho do relatório do que já foi tentado.
3. Given um achado ainda aberto depois da rodada 5, When o teto é atingido, Then o orquestrador escala ao usuário com os achados abertos, como hoje, e não abre rodada 6.
4. Given um achado classificado como menor, When o revisor o reporta, Then ele é anotado na lista de menores e não abre rodada, e o revisor da branch recebe essa lista para dizer quais precisam ser corrigidos antes do merge.
5. Given a revisão da branch com achados obrigatórios, When o orquestrador corrige, Then despacha um único implementador com a lista inteira e roda uma re-revisão só do diff dessa onda, sem uma segunda onda.

### Story 3 — [retirado] Nível de modelo explícito por papel e por task (P1)

As a mantenedor, I want que cada despacho diga qual nível de modelo usar, so that uma task mecânica não rode no modelo da revisão final e uma revisão difícil não rode no mais barato.

**Acceptance scenarios** (≥ 3 per story):

1. Given uma task cujo plano traz o código completo e toca 1 ou 2 arquivos, When o orquestrador despacha o implementador, Then nomeia o nível `barato`.
2. Given uma task com integração entre arquivos ou julgamento de design, When despacha, Then nomeia o nível `intermediário`; e o revisor por task nunca fica abaixo desse piso.
3. Given a revisão da branch, When despacha o `code-reviewer`, Then nomeia o nível `intermediário` (emenda de 2026-12-26).
4. Given um alvo que não resolve nível (Antigravity, Codex, Gemini CLI, OpenCode), When o `implement` despacha, Then o nível aparece como recomendação no texto do despacho, o agent instalado continua carregando e `docs/platform-compat.md` registra a diferença.
5. Given um despacho sem nível nomeado, When o teste do texto da skill roda, Then falha.
6. Given o Claude Code, When o orquestrador nomeia o nível `barato`, `intermediário` ou `capaz`, Then o despacho usa o modelo que a tabela única do repositório associa a esse nível, e trocar o modelo de um nível é uma mudança de uma linha nessa tabela.

### Story 4 — Varredura de conflitos antes da primeira task (P2)

As a mantenedor, I want ver, antes de despachar a primeira task, onde duas tasks se contradizem ou disputam o mesmo arquivo, so that o conflito seja decidido uma vez e não descoberto na revisão de cada task.

**Acceptance scenarios** (≥ 3 per story):

1. Given um `tasks.md` em que T002 e T004 têm o mesmo arquivo em `modify` e T004 não depende de T002 (nem de nada que dependa dela), When rodo `aiadev preflight implement`, Then a saída nomeia o par T002/T004, o arquivo em comum e a ausência de dependência, e o comando sai com código diferente de zero.
2. Given um `tasks.md` sem pares que compartilhem arquivo, When rodo o preflight, Then ele não traz achado de conflito e nenhum despacho é bloqueado.
3. Given um conflito que bloqueia, When a dependência é declarada no `tasks.md`, Then o preflight deixa de bloquear; enquanto não for, o `implement` não começa (salvo `AIADEV_PREFLIGHT=warn`).
4. Given um `tasks.md` com linha de `Files` ilegível, When rodo o preflight, Then ele aponta a task e a linha em vez de ignorar a task.
5. Given duas tasks que têm o mesmo arquivo só em `test` (ou uma em `create` e outra em `test`), When rodo o preflight, Then o par sai como aviso e o comando sai com código zero.

### Story 5 — [retirado] Lote de tasks pequenas do mesmo formato (P2)

As a mantenedor, I want que a skill `tasks` marque e o `implement` despache numa só vez várias tasks que são a mesma edição pequena em arquivos diferentes, so that eu não pague um implementador e um revisor por cada uma.

**Acceptance scenarios** (≥ 3 per story):

1. Given três tasks que a skill `tasks` marcou como um lote, cada uma a mesma edição em um arquivo, When o `implement` as executa, Then despacha um implementador e um revisor, com a lista de arquivo e mudança de cada task.
2. Given o diff de um lote em que um arquivo da lista ficou sem alteração, When o revisor confere arquivo por arquivo, Then reporta o arquivo como faltando e a task correspondente não é fechada.
3. Given um lote aprovado, When o orquestrador o fecha, Then roda `aiadev tasks done` e faz um commit com o id por task do lote, e o `.review-log.jsonl` registra um review com os ids das tasks do lote.
4. Given uma task com teste de comportamento novo no meio de tasks do mesmo formato, When a skill `tasks` marca os lotes, Then essa task fica de fora e, se um `tasks.md` a marcar dentro de um lote, o preflight recusa e aponta a task.
5. Given um `tasks.md` sem nenhuma marca de lote, When o `implement` roda, Then cada task tem seu despacho e sua revisão, como hoje.

### Story 6 — Voltar ao fluxo da 0.31.0 sem perder o que fica (P1)

As a mantenedor, I want retirar o que não mostrou ganho e manter o que se sustenta sozinho, so that a próxima versão não custe mais nem reprove mais do que a 0.31.0.

**Acceptance scenarios** (≥ 3 per story):

1. Given os textos de `implement`, `requesting-code-review`, `tasks`, dos agents e do template, When comparo com `ef90ea0`, Then a única diferença é a frase do trailer em `skills/implement/SKILL.md`.
2. Given um projeto cujas regras não pedem trailer de coautoria, When o `implement` faz commits, Then a skill diz para não acrescentar `Co-Authored-By`; se as regras do projeto pedem, ele entra.
3. Given a CLI instalada, When listo os comandos, Then `aiadev review-package` e `aiadev tasks scan` não existem, e `aiadev tasks done` e `aiadev preflight implement` continuam.
4. Given um `tasks.md` antigo com o campo `Batch`, When rodo o preflight, Then o campo é ignorado e nada falha por causa dele.
5. Given os registros das duas rodadas, When rodo `scripts/benchmark_pairs.py` com os transcripts locais, Then os dois vereditos continuam FAIL, com os números do documento.

<!-- section: Clarifications -->
## Clarifications

Resolvidas pelo mantenedor em 2026-12-18 (aceitou as recomendações); nenhuma pendente. As respostas cl-1 e cl-2 tratam do que saiu na emenda de 2026-12-27; a cl-3 continua valendo.

- **cl-1 (modelo portátil):** o despacho nomeia um **nível abstrato** (`barato`, `intermediário`, `capaz`), não um modelo. Só o Claude Code resolve o nível para um modelo concreto, nesta spec. Nos demais alvos o nível vira recomendação textual no despacho e o agent instalado não muda. Mapear níveis para modelos de outros alvos fica para quando esse alvo for conferido no agente real.
- **cl-2 (quem decide o lote):** a skill `tasks` marca a task como lote no `tasks.md`, uma vez, com o plano em mãos. O `implement` só executa o que está marcado, e o preflight verifica a marcação. Muda `templates/tasks-template.md` e a skill `tasks`.
- **cl-3 (conflito na varredura):** bloqueia o `implement` (preflight sai com código diferente de zero) só quando duas tasks têm o mesmo arquivo em `modify` e nenhuma depende da outra, direta ou indiretamente. Os demais achados (mesmo arquivo só em `create` ou `test`, interface compartilhada, texto da task que não concorda consigo) aparecem na tabela como aviso e o orquestrador decide.

<!-- section: Data touched -->
## Data touched

- `skills/implement/SKILL.md`, `agents/implementer.md`, `agents/code-reviewer.md` e `skills/requesting-code-review/references/review-gate.md`: texto do orquestrador, dos agents e do gate (insumos por caminho, rodadas, nível de modelo, lotes).
- `src/aiadev/` (novo módulo e subcomando para o pacote de revisão; extensão do `preflight` para a varredura) e `tests/` correspondentes; `templates/tasks-template.md` e a skill `tasks` (marca de lote), e a tabela de níveis para modelos do Claude Code.
- Arquivos de trabalho por feature em `.aiadev/` (pacote de revisão, relatórios, lista de achados menores): criados pelo `implement`, apagados ao fim da revisão final limpa; não versionados.
- `docs/benchmark-0030.md` e `docs/benchmark-0030/` (segunda micro-feature e registro dos pares); `docs/platform-compat.md` (nota sobre `model`); `CHANGELOG.md` e `CREDITS.md` (crédito dos mecanismos ao superpowers).
- Nenhum dado de usuário final, nenhuma variável de ambiente nova, nenhuma chamada de rede.

<!-- section: Out-of-band effects -->
## Out-of-band effects

- Projetos consumidores recebem as skills e os agents novos pelo `aiadev sync`; a mudança de `model` nos agents muda o custo e o comportamento de quem já roda `implement`, e entra no `CHANGELOG.md`.
- A mensuração do benchmark roda sessões reais do Claude Code e gasta dinheiro: o teto por execução fica no script (`--max-budget-usd` em `docs/benchmark-0030/run_arm.py`) e o mantenedor autoriza a rodada antes de ela começar.
- O orçamento de instruções (`docs/instruction-budget.json`) cobre a skill `implement`; a mudança tem de caber nele ou o orçamento é ajustado de forma explícita e justificada.

<!-- section: Open risks -->
## Open risks

- **Revisor sem o diff no prompt pode ler menos.** O pacote em arquivo pode ser ignorado ou lido parcialmente. Mitigação: o prompt do revisor exige ler o arquivo e o teste de comportamento (defeito plantado, como em `evals/defect-weakened-test`) mede se ele ainda pega o defeito.
- **Modelo mais barato pode custar mais.** O superpowers mediu 2 a 3 vezes mais turnos nos modelos baratos em trabalho de vários passos. Por isso a régua inclui turnos por task e o nível mais barato só vale para task com código completo no plano; se o benchmark mostrar custo maior, a regra volta a nível intermediário.
- **Retomar o implementador depende do alvo.** Nem todo agente deixa mandar outra mensagem a um subagente vivo. Sem isso, a rodada despacha um implementador novo com o relatório em arquivo, que é a memória nos dois casos.
- **Evidência de fonte externa.** Os números do superpowers (por exemplo, a onda de correção que custou mais que todas as tasks) são medições deles, num fluxo diferente do nosso. Valem como hipótese, não como resultado nosso; a régua local é a 0030.
- **Lote relaxa o gate por task.** Um revisor para várias tasks pega menos erro por task. Mitigação: só edição pequena do mesmo formato, conferência arquivo por arquivo, e ficar de fora task com comportamento novo.
- **Falso positivo na varredura.** O bloqueio é estreito (mesmo `modify`, sem dependência); mesmo assim uma task pode tocar o mesmo arquivo em regiões distintas sem precisar de ordem. A saída é declarar a dependência, que custa uma linha, e o benchmark conta quantas vezes isso aconteceu.
- **Nível sem modelo fora do Claude Code.** Nos outros alvos o ganho de custo por nível não existe até haver mapeamento; os ganhos de arquivo, rodadas, varredura e lote valem em todos.

## Assumptions

- O teto de 5 rodadas por task e a escala ao usuário depois dele ficam como estão; o que muda é o conteúdo de cada rodada. [impact: low]
- O pacote de revisão usa 10 linhas de contexto por hunk, como o do superpowers, até haver evidência melhor. [impact: low]
- O comando do pacote de revisão entra como subcomando do `aiadev` já existente, e não como script solto, para valer nos alvos que instalam o CLI. [impact: low]
- A re-revisão usa o mesmo `code-reviewer`, com um prompt mais curto, e o gate de re-despacho do `review-gate.md` continua valendo para ela. [impact: medium]
- O nível "prosa, sem revisor" do `implement` não muda. [impact: low]

<!-- section: Traceability -->
## Traceability

- Originating issue: pedido do mantenedor em 2026-12-18, depois da análise do pacote obra/superpowers v7.1.0 (commit 522986d); itens 1, 2, 3, 5 e 7 da análise.
- Related specs: `0013-implement-task-status-tracking` (status por task), `0014-bmad-inspired-evolutions` (task-context), `0029-artifact-only-handoffs` (hand-off por arquivo), `0030-lean-pipeline` (régua de custo por feature e benchmark), `0031-context-hygiene` (contexto acumulado), `0038-post-radar-evolution` (evals de comportamento e fases adiadas, R016).
- Roadmap entry: nenhuma ainda; a entrada (candidata R017, depende de R008) é proposta ao mantenedor e não foi criada por esta spec.
- Constitution articles invoked: I, III, IV, VI, VII
