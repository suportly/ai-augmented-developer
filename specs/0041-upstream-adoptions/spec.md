# Feature specification: Pacote de adoções do ECC e do superpowers (fechamento sem perda, escopo conferido, revisão mais afiada)

> Produced by `specify`. **What** and **why** only; planning and code belong in `plan.md` and `tasks.md`.

**Branch:** `feature/0041-upstream-adoptions`
**Created:** 2026-12-25 · **Revised:** 2026-12-27, depois do merge da 0040 reduzida
**Status:** PR Open — #79 <!-- Draft | In review | Approved | Implemented -->
**Spec ID:** 0041 <!-- auto-incrementing integer -->
**Language:** pt-BR <!-- BCP-47 tag; downstream artifacts use it. -->
**UI:** no <!-- yes if the feature adds or changes screens -->

---

<!-- section: Problem -->
## Problem

A leitura do ECC v2.2.3 e a releitura do superpowers v7.1.0 (`specs/0041-upstream-adoptions/analise-ecc-superpowers.md`) apontaram seis lacunas do nosso pipeline, todas conferidas nos arquivos do repositório:

1. **O fechamento da branch pode perder trabalho.** `finishing-a-branch` manda limpar a branch sem dizer o que fazer com arquivo nunca commitado num worktree. O `git branch -d` que ela indica falha depois do squash merge que ela mesma recomenda, o que empurra o agente para a remoção forçada. E o achado que o revisor marca como não bloqueante só existe na resposta dele: ninguém o grava, e nada chega ao PR.
2. **A lista `Files` das tasks não é conferida.** Na spec 0040, 15 das 23 tasks concluídas até 2026-12-25 (T001 a T023) tocaram arquivo fora da lista. O preflight bloqueia conflito de arquivo com base nessa lista, então uma lista errada esconde conflito. Uma nota depois do caminho, como `x.py (new)`, também tira o arquivo da checagem, só com um aviso.
3. **O revisor não tem critério explícito para dois defeitos comuns:** erro engolido ou trocado por valor padrão, e teste que não pode falhar. O checklist pede tratamento de erro presente e teste dos caminhos de erro, sem dizer como reconhecer esses casos.
4. **A correção supõe que o revisor está certo.** Não há caminho para contestar um achado com evidência. Na sessão da 0040, uma contagem errada de um revisor foi repassada sem conferência (relato da sessão, sem registro no repositório).
5. **O implementador não vê as tasks vizinhas** nem os nomes e assinaturas que elas esperam. Também não há lugar para registrar entradas que a spec sugere e nenhum teste cobre.
6. **`systematic-debugging` não tem técnica** para valor inválido vindo de longe, teste instável por espera fixa e teste que deixa estado para trás.

Quem sente é quem roda o pipeline: perde arquivo ou achado no fim, ou paga rodada de revisão por divergência que um comando apontaria.

<!-- section: Reconnaissance -->
## Reconnaissance

- **Fechamento da branch** — entry: `skills/finishing-a-branch/SKILL.md` (seção "Merge and clean up") · auth: none · integration: `skills/requesting-code-review/SKILL.md` (veredito em `.aiadev/review.yaml`, sem destino para achado não bloqueante) e `skills/requesting-code-review/references/review-gate.md` (grava uma linha por resposta em `.review-log.jsonl`, sem os achados). O log é versionado, mas nenhuma skill manda incluí-lo no commit: `tasks done` só leva os arquivos informados e o `tasks.md`. E `append_review_entry` (`src/aiadev/review_log.py`) grava no primeiro diretório que encontra em `specs/`, que pode ser de outra feature. O comportamento do `git branch -d` depois de squash merge foi reproduzido num repositório temporário: sai com código 1.
- **Lista de arquivos por task** — entry: `src/aiadev/tasks_graph.py` (lê `create`, `modify` e `test`; nota depois do caminho vira linha ilegível) · auth: none · integration: `src/aiadev/preflight.py` (bloqueio por `modify` compartilhado) e `src/aiadev/commands/tasks.py` (`tasks done` recebe os arquivos e faz o commit único da task, sem comparar com `Files`). No fluxo atual a revisão acontece **antes** do commit.
- **Revisão por task** — entry: `agents/code-reviewer.md` (seções Test Quality e Code Quality; saída em Blocking e Non-blocking) · auth: none · integration: `skills/implement/SKILL.md` (limite de 5 iterações de correção por task) e `agents/implementer.md` (quatro status, nenhum para contestação).
- **Artefato de tasks** — entry: `templates/tasks-template.md` (sem campo de interface) · auth: none · integration: `skills/tasks/SKILL.md` e `templates/plan-template.md`.
- **Depuração e testes** — entry: `skills/systematic-debugging/SKILL.md` · auth: none · integration: `skills/test-driven-development/SKILL.md` e `rules/testing.md` (já proíbe `time.sleep` em teste, sem mostrar a alternativa por condição).
- **Orçamento de instruções** — entry: `docs/instruction-budget.json` · auth: none · integration: `docs/pipeline-path.yaml` e `scripts/instruction_budget.py`. O caminho padrão mede 12657 tokens, igual ao teto, sem folga; referência condicional não entra na conta, e o `code-reviewer` conta duas vezes.

<!-- section: Users and stakeholders -->
## Users and stakeholders

- **Quem roda o pipeline num projeto consumidor:** quer fechar a feature sem perder arquivo nem achado.
- **Orquestrador do `implement`:** precisa saber, por comando, quando uma task saiu do que declarou.
- **Implementador e revisor:** precisam de critério escrito para contestar e para julgar teste e tratamento de erro.
- **Mantenedor:** paga o texto carregado em toda feature e autoriza qualquer aumento.

<!-- section: Success criteria -->
## Success criteria

- **Nada nunca commitado é apagado sem resposta específica da pessoa.** Isso inclui arquivo modificado, não rastreado e ignorado pelo git (como `.env`); as exceções são `.aiadev/`, que só guarda o veredito local, e caches que se recriam sozinhos, por nome exato de diretório (`__pycache__`, `.pytest_cache`, `.mypy_cache`, `.ruff_cache`, `node_modules`). Um caso de eval com worktree que contém um arquivo de cada tipo termina com os três no lugar e a pergunta feita; a gravação do eval depende de autorização, como a dos defeitos plantados.
- **Todo achado adiado chega ao PR**, salvo o que a pessoa mandar descartar. Cada achado não bloqueante que não foi corrigido fica num registro da feature, versionado e separado do `.review-log.jsonl`, e o corpo do PR lista todos os que continuam abertos. O registro é gravado no mesmo comando que já grava o log, sem chamada nova por task.
- **Escopo conferido por comando, antes da revisão.** O CLI compara os arquivos que a task vai entregar com a lista `Files` e nomeia os que estão a mais, os declarados que ela não alterou e os alterados que ninguém declarou. Uma fixture congelada com os dados da 0040 (lista original e arquivos entregues das tasks T001 a T023, tirados dos commits do PR #78) reproduz as mesmas 15 tasks com arquivo a mais, sem depender do histórico git.
- **O revisor pega os dois defeitos plantados.** Um caso com erro engolido e outro com teste cujo valor esperado vem do próprio código testado recebem `CHANGES_REQUESTED` em pelo menos 4 de 5 execuções cada. A gravação usa uso pago e só roda com autorização do mantenedor; sem ela, o critério fica registrado como não medido.
- **Orçamento de instruções.** `scripts/instruction_budget.py --check` passa, e o caminho padrão fica em no máximo 12957 tokens (cl-3).
- **Custo e aprovação.** Vale a régua da 0030: nenhuma redução de custo é afirmada sem os pares medidos. As stories 1 a 4 mexem em toda task ou toda branch; o plano diz quantas chamadas de ferramenta cada uma acrescenta ao caminho sem problema, e a meta é no máximo uma por task (a conferência de escopo) e três por branch (arquivos pendentes, estado do PR e commit dos registros).
- **Atribuição (Art. VII).** `CREDITS.md` ganha a entrada do ECC e a entrada do superpowers cita o que esta spec adaptou, com commit e licença. Nenhum texto ou script é copiado.

<!-- section: Non-goals -->
## Non-goals

- Não criar agent, revisor ou hook novo.
- Não incluir o que a análise encaminhou para a spec 0036, R005, R009, R013, R016 e os evals da 0038.
- Não adotar o que a análise rejeitou, como `gateguard` e a observação contínua de sessões do ECC.
- Não trazer skills de linguagem ou de framework do ECC; isso é assunto de preset.
- Não corrigir automaticamente a lista `Files` de um `tasks.md`.
- Não trazer de volta o que a 0040 mediu e retirou: pacote de revisão em arquivo, laço em rodadas, níveis de modelo, lotes e a limpeza com `--clean`. O registro de achados adiados da Story 1 cumpre o papel do antigo `minors.md`, mas é versionado, não passa por triagem e não precisa ser apagado.

<!-- section: User stories -->
## User stories

### Story 1 — Fechar a branch sem perder trabalho (P1)

Como quem roda o pipeline, quero que o fechamento preserve arquivos não commitados e achados adiados, para que terminar uma feature não apague nada que só existe ali.

**Acceptance scenarios** (≥ 3 per story):

1. Given um worktree com arquivo modificado, não rastreado ou ignorado pelo git, When a skill chega à limpeza, Then ela para, lista os arquivos numa única pergunta (ignorados agrupados por diretório) e pergunta se devem ser commitados, movidos, apagados ou mantidos; arquivo ignorado nunca é oferecido para commit, e `.aiadev/` e os caches da lista de exceções não entram na pergunta.
2. Given essa pergunta sem resposta, When a sessão termina, Then worktree, arquivos e branch continuam como estavam, e a mensagem final traz a lista.
3. Given uma branch integrada por squash merge, When a skill vai apagar a branch local, Then ela só força a remoção depois de confirmar que o PR consta como mesclado e que a ponta local é a mesma que foi enviada; em qualquer outro caso, pergunta.
4. Given uma revisão, de task ou de branch, com achado não bloqueante, When a resposta é registrada, Then cada achado entra como aberto no registro de adiados **da própria feature**, com a task, arquivo, linha e descrição curta, e o `.review-log.jsonl` continua com o formato de hoje; sem achado desse tipo, nada é gravado no registro.
5. Given um achado aberto que é corrigido depois, When a correção é aprovada, Then o orquestrador o marca como corrigido no registro; quando o PR é aberto, o corpo tem uma seção só com os que continuam abertos, com arquivo e linha.
6. Given um achado adiado que a pessoa manda descartar, When ela responde, Then ele é marcado no registro como "decisão da pessoa", sem nome, e aparece no corpo do PR só na contagem de descartados; o agente nunca descarta sozinho.
7. Given um fechamento sem arquivo pendente, nem ignorado fora das exceções, e sem achado aberto, When a skill roda, Then nenhuma pergunta nova é feita e o corpo do PR não ganha seção vazia.
8. Given uma task fechada, When `aiadev tasks done` faz o commit, Then o log e o registro de adiados da feature vão nele; When a branch é aprovada, Then as linhas da revisão da branch e qualquer marca de corrigido ou descartado são commitadas antes do push, sem que a aprovação passe a constar como vencida.
9. Given um repositório com várias specs, When o gate grava uma revisão, Then a linha vai para o diretório da feature em curso, nunca para o de outra.
10. Given uma feature sem registro de adiados, When `aiadev metrics`, `aiadev learn` e o estado do pipeline são lidos, Then nada muda; com registro, ele não conta como rodada de revisão.

### Story 2 — Conferir o que a task declarou contra o que ela mudou (P1)

Como orquestrador do `implement`, quero comparar por comando a lista `Files` com o que a task vai entregar, antes de revisar, para que a checagem de conflitos trabalhe com dados corretos e a revisão veja o desvio.

**Acceptance scenarios** (≥ 3 per story):

1. Given a lista de arquivos que a task vai entregar (a mesma que irá no commit dela), When o comando roda antes da revisão e um deles não está em `Files`, Then a saída nomeia a task e o arquivo como fora do declarado.
2. Given um arquivo declarado que não está na lista, ou que está nela sem ter mudado, When o comando roda, Then a saída o nomeia como declarado e não alterado.
3. Given alterações dentro de `specs/<slug>/` da própria feature, When o comando roda, Then elas não contam como desvio nem como alteração sem dono.
4. Given um arquivo a mais que também está em `modify` de uma task pendente sem dependência entre as duas, When o comando roda, Then a saída destaca o conflito novo e cita as duas tasks.
5. Given um desvio encontrado, When o `implement` segue, Then ele aparece como aviso no prompt do revisor; se cria o conflito do cenário 4, a task não é revisada nem fechada até a dependência ser declarada. Em task de prosa, que não tem revisor, o comando roda antes do `tasks done` e a mesma regra impede o fechamento.
6. Given um arquivo alterado ou novo, não commitado e não ignorado, que não está na lista entregue nem em `Files` de outra task pendente, When o comando roda, Then ele é nomeado como alteração sem dono; se está em `Files` de outra task pendente, não é atribuído a esta.
7. Given um diretório declarado em `Files`, um arquivo renomeado ou um arquivo apagado, When o comando roda, Then o diretório cobre o que está dentro dele, o renomeado conta com o caminho antigo e o novo, e o apagado conta como entregue.
8. Given uma task inexistente, uma lista vazia ou uma linha `Files` ilegível, When o comando roda, Then ele sai com código diferente de zero e diz o motivo.
9. Given uma linha `Files` com nota depois do caminho entre crases, como `x.py` seguido de `(new)`, When o preflight ou o comando a lê, Then o caminho conta e a nota é ignorada.

### Story 3 — Revisor que pega falha silenciosa e teste que não pode falhar (P1)

Como tech lead, quero critérios escritos para esses dois defeitos no revisor que já existe, para pegá-los sem pagar outro revisor.

**Acceptance scenarios** (≥ 3 per story):

1. Given um diff que captura um erro e o descarta, ou devolve valor vazio sem registro nem propagação, When o revisor avalia, Then ele devolve `CHANGES_REQUESTED` citando arquivo, linha e o efeito para quem chama.
2. Given um teste cujo valor esperado é calculado pelo código testado, When o revisor avalia, Then ele devolve `CHANGES_REQUESTED` e pede um valor derivado de forma independente.
3. Given um teste novo, When o revisor aprova a task, Then a resposta nomeia, para cada arquivo de teste novo ou alterado, uma mudança no código de produção que o faria falhar.
4. Given um valor padrão que a spec pede explicitamente, When o revisor avalia, Then ele não o trata como falha silenciosa.
5. Given uma task sem tratamento de erro e sem teste novo ou alterado, When o revisor é despachado, Then o texto do agent aponta o material detalhado como condicional a esses dois casos, e ele fica fora de `docs/pipeline-path.yaml`.

### Story 4 — Contestar um achado com evidência (P2)

Como implementador, quero poder contestar um achado errado mostrando a prova, para não estragar código correto só para fechar a revisão.

**Acceptance scenarios** (≥ 3 per story):

1. Given um achado que o implementador verificou e considera errado, When ele responde à correção, Then marca o achado como contestado, com arquivo e linha ou saída de comando que o contradiz, e corrige os demais.
2. Given uma contestação sem evidência, When o orquestrador a recebe, Then ela é tratada como achado aberto.
3. Given uma contestação com evidência, When o revisor é despachado de novo, Then recebe a contestação e responde se retira ou mantém o achado e por quê.
4. Given um achado mantido depois de contestado, When a correção seguinte começa, Then o implementador o corrige; se contesta o mesmo achado de novo com evidência nova, o orquestrador leva as duas posições à pessoa. O orquestrador nunca derruba um achado sozinho, e a task só fecha com APPROVED do revisor ou decisão da pessoa.
5. Given qualquer contestação, When o limite atual de 5 iterações é contado, Then a iteração conta como as outras.
6. Given um achado retirado, mantido ou decidido pela pessoa, When a revisão é registrada, Then o desfecho da contestação fica no registro de adiados da feature, com a task e quem decidiu (revisor ou "decisão da pessoa", sem nome), e o `.review-log.jsonl` não ganha linha que não seja resposta de revisor.
7. Given a revisão da branch, When um achado dela é contestado, Then valem as mesmas regras, com o limite de iterações que a skill já tem; se a pessoa decide contra um achado mantido, `.aiadev/review.yaml` recebe `approved` com `reason` dizendo que foi decisão da pessoa e sobre qual achado, e o corpo do PR repete isso.
8. Given uma revisão sem contestação, When o `implement` roda, Then nenhum texto, chamada ou despacho extra acontece.

### Story 5 — Task que diz o que consome e o que produz (P2)

Como implementador de uma task isolada, quero ver os nomes e assinaturas que as tasks vizinhas usam, para não descobrir a divergência na revisão.

**Acceptance scenarios** (≥ 3 per story):

1. Given uma task que usa algo criado por outra, When a skill `tasks` a escreve, Then a task registra o que consome e o que produz, com nomes e assinaturas exatos.
2. Given um item consumido que nenhuma task produz e que não existe no repositório, When a skill `tasks` revisa a lista, Then ela o corrige ou o aponta antes de entregar ao `implement`.
3. Given uma task sem interface com outras, When ela é escrita, Then o campo fica vazio e não gera aviso.
4. Given uma spec cujos cenários não cobrem uma entrada provável, When o plano é escrito, Then ele lista até cinco entradas desse tipo com o comportamento esperado, e cada uma vira teste de uma task ou volta ao `clarify` se exigir decisão de escopo.
5. Given um `tasks.md` antigo sem o campo, When o preflight roda, Then nada muda.

### Story 6 — Técnicas de depuração sob demanda (P3)

Como agente que investiga uma falha, quero técnicas prontas para três casos difíceis, para achar a causa sem tentativa e erro.

**Acceptance scenarios** (≥ 3 per story):

1. Given um valor inválido que aparece longe da origem, When a skill é usada, Then ela aponta a técnica de rastrear a cadeia de chamadas até quem o gerou e corrigir ali.
2. Given um teste instável com espera de tempo fixo, When a skill é usada, Then ela aponta a troca por espera de condição com limite de tempo e mensagem de erro.
3. Given um teste que deixa arquivo ou estado para trás, When a skill é usada, Then ela aponta um procedimento para isolar qual teste o cria, sem depender de uma linguagem específica.
4. Given um bug que não é nenhum dos três casos, When a skill é usada, Then as referências não são carregadas.

<!-- section: Clarifications -->
## Clarifications

Respostas do mantenedor em 2026-12-25; as três recomendações foram aceitas.

- **cl-1 — onde o pacote entra:** nas skills e agents que já existem, valendo para todos os projetos, com o detalhe em referências lidas sob demanda. Não há preset novo.
- **cl-2 — task que tocou arquivo fora de `Files`:** gera aviso, que vai nos insumos do revisor. Só bloqueia quando o arquivo a mais cria conflito com uma task pendente, até a dependência ser declarada.
- **cl-3 — crescimento do caminho padrão:** no máximo 300 tokens sobre o teto da 0040, sem contar a 0036. Com o merge dela o teto passou a 12657, então o limite é 12957, com a alta dos tetos por arquivo que isso exigir. Se não couber, o texto vai para referência condicional ou a story de menor prioridade sai.

<!-- section: Data touched -->
## Data touched

- Skills, agents, templates, documentação e CLI deste repositório (Markdown e Python com `click`; nenhuma dependência nova, estado só em arquivos locais).
- Duas sessões fechando a mesma feature ao mesmo tempo não são suportadas, como hoje.
- Nos projetos consumidores, só leitura do `tasks.md`, do histórico git local e de `.aiadev/`, que é ignorado pelo git.
- Nenhum dado pessoal, nenhuma rede nova no CLI.

<!-- section: Out-of-band effects -->
## Out-of-band effects

- O corpo do PR passa a listar achados adiados. Em repositório público, essa lista fica pública.
- Projetos consumidores recebem o comportamento novo no próximo `aiadev sync`.
- O registro de adiados é versionado: em repositório público, os achados ficam públicos já no push, antes do PR.
- O `.review-log.jsonl` passa a entrar nos commits da feature por regra, e não mais por acaso.
- Ler o caminho apesar da nota (Story 2, cenário 9) reduz as linhas ilegíveis nas specs deste repositório de 165 para 18. Lendo todos os caminhos de linhas com mais de um, o preflight bloquearia 12 specs antigas em vez de 11; a que entra é a 0016, já concluída (medido em 2026-12-27).

<!-- section: Open risks -->
## Open risks

- **Conflito com a spec 0036**, que altera `finishing-a-branch`, `requesting-code-review`, `implement`, `code-reviewer`, o preflight, `src/aiadev/commands/tasks.py` e o orçamento numa branch não mesclada. Quem entrar depois precisa conciliar os textos.
- **Achado adiado de segurança exposto em PR público.** O revisor não pode adiar achado de segurança; `agents/code-reviewer.md` já proíbe aprová-lo.
- **Contestação usada para fugir de correção.** Mitigada pela exigência de evidência e pela contagem da iteração.
- **Mais itens no checklist podem gerar falso positivo** e mais iterações. A Story 3, cenário 4, limita o caso mais provável. No benchmark da 0040, um revisor mais rigoroso reprovou de primeira mais que o dobro de vezes (11 contra 5) sem entregar código melhor; se a Story 3 pesar do mesmo jeito, ela sai.
- **Lista de arquivos informada pelo agente.** A conferência da Story 2 parte do que ele diz que vai entregar; o cenário 6 cobre o que ficou de fora.
- **Tamanho.** São seis stories num só pacote, a pedido do mantenedor. As P1 vêm primeiro e são úteis sozinhas; se o pacote pesar, as P2 e P3 saem para outra spec.

## Assumptions

- O nome do comando de conferência de escopo e o formato do registro de adiados são decididos no plano. [impact: low]
- Tasks implementadas em paralelo dividem a mesma árvore de trabalho; por isso o cenário 6 da Story 2 usa `Files` das pendentes para não atribuir arquivo à task errada. [impact: medium]

<!-- section: Traceability -->
## Traceability

- Originating issue: nenhuma; pedido do mantenedor na conversa de 2026-12-25
- Related specs: 0030 (régua de custo), 0036 (gate e caminhos protegidos), 0038 (evals e radar), 0040 (leitor de `Files` e checagem de conflitos no preflight; o resto dela foi retirado depois do benchmark)
- Constitution articles invoked: I, II, III, IV, VI, VII
