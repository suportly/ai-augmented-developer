# Feature specification: Evolução pós-radar de dezembro de 2026 — alvos conferidos e alvo Antigravity, lint de spec e evals de comportamento (em fases)

> Produced by `specify`. **What** and **why** only; planning and code belong in `plan.md` and `tasks.md`.

**Branch:** `feature/0038-post-radar-evolution`
**Created:** 2026-12-12
**Status:** Implemented <!-- Draft | In review | Approved | Implemented -->
**Spec ID:** 0038 <!-- auto-incrementing integer -->
**Language:** pt-BR <!-- BCP-47 tag; downstream artifacts use it. -->
**UI:** no <!-- yes if the feature adds or changes screens -->

---

<!-- section: Problem -->
## Problem

Uma pesquisa de 2026-12-12 sobre como os projetos parecidos evoluíram no ano (spec-kit, BMAD, OpenSpec, superpowers, Kiro e as plataformas de agente) está em `specs/0038-post-radar-evolution/radar-2026-12.md`. A conclusão dela é que os pares ganharam removendo cerimônia e trocando regra escrita em prompt por checagem mecânica. Conferida contra o repositório, ela deixa seis lacunas que nenhuma spec existente cobre. Esta spec trata as três primeiras; as três últimas ficam para a spec seguinte (cl-2) e estão em `specs/0038-post-radar-evolution/deferred-phases.md`:

1. **Ninguém conferiu os alvos dos handlers depois que eles mudaram.** O radar relata que o OpenCode 2.x mudou a descoberta de skills e de instruções, que o Gemini CLI está sendo substituído pelo Antigravity e que o Cursor exibe outro nome. O repositório não tem registro de qual versão de cada agente foi testada, nem quando.
2. **O preflight checa que a spec existe, não que ela diz algo.** `aiadev preflight plan` aborta por âncora ausente, marcador aberto e `Assumptions` malformada; uma seção com a âncora e só o texto do template passa. Critério de aceite subjetivo e story com menos de três cenários dependem de um agente revisor notar.
3. **As skills são testadas por presença de texto, não por comportamento.** Os testes de skill conferem strings do `SKILL.md`; nenhum roda um agente para ver se a skill dispara e se o gate pega um defeito plantado. Uma mudança de texto de skill entra sem número algum de antes e depois.
4. **Os revisores de documento recebem contexto do orquestrador e o limite de correção vive em prosa.** `specify` e `plan` despacham `spec-document-reviewer` e `plan-document-reviewer` com prompt montado pelo agente da conversa; o limite de 5 iterações de correção do `implement` é uma frase da skill, que uma compactação de contexto pode apagar.
5. **Não há caminho para corrigir a spec no meio do `implement`.** Quando o implementer devolve `BLOCKED` por conflito de desenho, a skill diz só "escalate". O que se aprende implementando ou fica fora da spec ou vira edição sem registro de quem aprovou.
6. **Não se sabe quanto custam as re-revisões nem quanto as specs antigas pesam.** `aiadev metrics --tokens` soma o papel `review`, sem separar a primeira revisão das seguintes, e nada mede quantas vezes um agente lê specs de outras features.

Quem sente: o tech lead, que hoje aceita mudanças de skill sem medição e depende de um revisor notar spec vazia; e quem usa o framework em OpenCode, Gemini ou Cursor, que pode estar com uma instalação que a versão atual do agente não carrega.

<!-- section: Reconnaissance -->
## Reconnaissance

- **handlers de plataforma** — entry: `src/aiadev/platforms/opencode.py` · auth: none · integration: grava `AGENTS.md` na raiz e skills em `.opencode/skills/<nome>/SKILL.md`, comandos em `.opencode/commands/aia/`; `src/aiadev/platforms/gemini.py` grava um wrapper `GEMINI.md`; `src/aiadev/platforms/cursor.py` grava em `.cursor/skills`, `.cursor/commands/aia` e regras `.mdc`. Não existe handler para Antigravity. `docs/README.opencode.md` não cita versão do OpenCode.
- **arquivo de instruções** — entry: `src/aiadev/platforms/claude_code.py` · auth: none · integration: `AGENTS.md` já é o arquivo canônico e `CLAUDE.md` é um wrapper fino (linhas 6-10). A recomendação do radar de tornar `AGENTS.md` canônico já está entregue e fica fora desta spec.
- **preflight** — entry: `src/aiadev/preflight.py` · auth: none · integration: checa âncoras (`SPEC_ANCHORS`, linha 42), marcadores abertos, formato de `Assumptions`, cobertura cenário→task (`src/aiadev/spec_coverage.py`) e checklists; não lê o conteúdo das seções nem conta cenários por story. `AIADEV_PREFLIGHT=warn` rebaixa todo abort a aviso (linhas 198-199).
- **testes de skill e CI** — entry: `.github/workflows/validate.yml` · auth: none · integration: jobs de `aiadev validate`, pytest, `aiadev doctor`, manifests, install end-to-end, markdownlint, `clarifications` e `links`; nenhum executa um agente. `scripts/validate_skills.py` valida frontmatter. Não há diretório de evals.
- **revisores de documento** — entry: `agents/spec-document-reviewer.md` · auth: none · integration: despachado por `skills/specify/SKILL.md` (linha 46) e, o de plano (`agents/plan-document-reviewer.md`), por `skills/plan/SKILL.md` (linha 43); ambos citados em `skills/requesting-code-review/references/review-gate.md` e em `docs/pipeline-path.yaml`; `tests/test_spec_document_reviewer_assumptions.py` depende do primeiro.
- **despacho no implement** — entry: `skills/implement/SKILL.md` · auth: none · integration: o prompt do revisor recebe "the diff, the test output" (linha 87); limite de 5 iterações em prosa (linha 96); `BLOCKED` manda escalar sem dizer como (linha 77). Os agents fixam `model: sonnet` no frontmatter; nenhum despacho nomeia esforço. `src/aiadev/review_log.py` grava uma entrada por revisão em `specs/<branch>/.review-log.jsonl`.
- **métricas** — entry: `src/aiadev/token_metrics.py` · auth: none · integration: classifica subagentes pelo prefixo da `description` (`implement:`, `review:`, `doc-review:`, `design:`; `_subagent_role`, linha 674); não distingue a primeira revisão de uma task das seguintes e não registra quais arquivos foram lidos. Não há leitura de OpenTelemetry em `src/` nem em `docs/`.
- **plugin do Claude Code** — entry: `.claude-plugin/plugin.json` · auth: none · integration: declara só `skills` e `agents`; não existe diretório `hooks/` na raiz. O único precedente são os trechos de hook para instalação manual em `presets/token-economy/hooks/`. A spec `specs/0031-context-hygiene/spec.md` (linha 50) lista "instalar hooks no consumidor" como non-goal.
- **riscos do radar já cobertos** — entry: `src/aiadev/install_engine.py` · auth: none · integration: `sync` e uninstall só apagam arquivo cujo hash confere com o que o framework instalou (linhas 289-299, 590); `skills/find-skills/SKILL.md` só instala depois de a pessoa confirmar (linha 37); `templates/tasks-template.md` exige teste falhando por task (linha 27); o maior `SKILL.md` de `skills/` tem 5.366 bytes e o maior de preset 8.438, longe do limite de truncamento citado. Esses quatro itens do radar não pedem trabalho.
- **spec 0036 (não mesclada)** — entry: `src/aiadev/preflight.py` · auth: none · integration: a branch `feature/0036-deterministic-spine` (spec em Draft, com commits de tasks, fora da `main` e sem entrada no roadmap) altera o preflight e as skills e entrega gate de checks, caminhos protegidos, custo por feature, roteamento de revisão por risco, aprovar ou escalar e intake por issue. Esta spec não repete nada disso e nenhuma das suas três fases depende dela.

Premissa conferida contra a missão (`specs/_product/mission.md`, *Out of scope*): nenhuma fase cria registro central, serviço hospedado ou envio de dados; as medições continuam locais e somente leitura.

<!-- section: Users and stakeholders -->
## Users and stakeholders

- **Tech lead / mantenedor** — quer provar com número que uma mudança de skill ajudou e que spec vazia não passe do preflight.
- **Usuários de OpenCode, Gemini e Cursor** — precisam saber se a instalação funciona na versão atual do agente que usam.
- **Agente que executa o pipeline** — recebe erro determinístico para spec ou plano sem conteúdo.
- **Contribuidores de skills** — passam a ter uma régua de comportamento para alterar texto de skill, agent ou rule.
- **Projetos consumidores** — ganham o lint no preflight.

<!-- section: Success criteria -->
## Success criteria

<!-- Each criterion testable. -->

- **Fase 1.** Existe um registro versionado com uma linha por alvo (Claude Code, Codex, Cursor, OpenCode, Gemini): versão do agente testada, data, o que foi exercitado, resultado e a evidência. Codex, Cursor e Antigravity podem constar como não conferidos no agente real, com a fonte oficial lida (cl-5, cl-10). Todo artefato que a versão testada não carrega está corrigido no handler ou declarado como limitação no registro e avisado pelo `aiadev install` daquele alvo. Existe um alvo novo para o Antigravity CLI, com instalação, sincronização e remoção como nos demais, e o alvo Gemini continua disponível como legado.
- **Fase 2.** `aiadev preflight plan` aborta para seção obrigatória só com texto de template, story com menos de 3 cenários e cenário sem Given/When/Then, nomeando o ponto; avisa, sem abortar, para qualificador vago em critério ou cenário. Rodado sobre as specs do repositório a partir da 0030 com status Approved ou Implemented, o lint não produz abort algum, e esse resultado fica gravado como caso de teste.
- **Fase 3.** Existe uma suíte de evals no repositório que roda um agente contra casos de disparo de skill e de defeito plantado e registra o resultado como "k de n" por caso num arquivo versionado, com n de pelo menos 5; cada caso declara o seu mínimo de k. O CI falha quando um PR altera texto de skill, agent ou rule coberto por caso e o registro não corresponde ao conteúdo novo, ou quando algum caso está abaixo do seu mínimo.
- **Em todas as fases.** Só a suíte de evals é opcional. Para todo projeto que atualizar mudam o aviso de limitação no `aiadev install` (fase 1) e os aborts novos do preflight (fase 2); para quem instala no OpenCode mudam também os agents, gravados sem o campo `tools` (cl-6), e para quem usa o plugin do Claude Code muda o manifesto, que passa a listar os agents arquivo a arquivo (cl-9). `scripts/instruction_budget.py --check` passa, e todo teto de `docs/instruction-budget.json` que subir tem `reason` citando a 0038 e a autorização do mantenedor.

<!-- section: Non-goals -->
## Non-goals

- **Repetir a spec 0036 ou itens do roadmap.** Gate de checks, custo por feature, roteamento por risco e intake ficam na 0036; faixa rápida, aceite humano, converge, brownfield, waves e catálogo ficam em R009, R003, R010, R005, R012 e R013. As remodelagens que o radar sugere para esses itens entram no roadmap pela skill `product`, não aqui.
- **O que o radar manda não construir.** Registro ou marketplace próprio, memória por embeddings ou grafo como padrão, agent teams, mais revisores por task, personas, decision-log em arquivo separado, trailer `Assisted-by:` obrigatório, specs retroativas e reconciliação que reescreve a spec para aceitar o código. Emendar o Artigo II também fica fora: a evidência sobre TDD com agentes é conflitante, e um teste A/B é trabalho separado.
- **Skill roteadora e `disable-model-invocation`.** As skills `help` e `using-ai-augmented-developer` foram removidas na spec 0030 e `aiadev next` já responde "o que vem agora"; tirar as skills do pipeline da listagem contraria a regra central de invocar a skill antes de agir.
- **Hooks como gate distribuídos pelo plugin.** Retirados por decisão do mantenedor (cl-1): continuam valendo o non-goal de hooks da spec 0031 e a retirada do hook na spec 0036. Ficam como candidatos a uma spec própria, depois que os evals da fase 3 existirem para provar o bloqueio.
- **Leitor de contexto limpo, contrato de despacho, emenda no `implement` e medição de re-revisão.** Saem para a spec seguinte por decisão do mantenedor (cl-2); o rascunho das três stories está em `specs/0038-post-radar-evolution/deferred-phases.md`. Também ficam fora, em observação: arquivar specs concluídas, ler OpenTelemetry, gerar `REVIEW.md`, workflows de plugin e workflows do GitHub por label.

## Phases

| Fase | Entrega | Stories | Prioridade | Depende de |
| --- | --- | --- | --- | --- |
| 1 | Alvos dos handlers conferidos e alvo novo para o Antigravity | 1 | P1 | — |
| 2 | Lint determinístico de spec e plano no preflight | 2 | P1 | — |
| 3 | Evals de comportamento com registro versionado | 3 | P1 | — |

<!-- section: User stories -->
## User stories

### Story 1 — Alvos dos handlers conferidos contra a versão atual (P1, Fase 1)

Como usuário do framework fora do Claude Code, quero saber em qual versão do meu agente a instalação foi conferida, para não descobrir no meio do trabalho que as skills não carregam.

**Acceptance scenarios** (≥ 3 per story):

1. Given os cinco alvos suportados e o alvo novo do Antigravity, When a conferência é feita, Then existe um registro versionado com uma linha por alvo: versão do agente, data, o que foi exercitado (arquivo de instruções lido, uma skill encontrada pelo nome, um comando, um agent), resultado e o comando ou a transcrição que o comprova; para Codex, Cursor e Antigravity a linha pode dizer "não conferido no agente real" e citar a fonte oficial lida (cl-5, cl-10).
2. Given um alvo cuja versão testada não carrega algum artefato instalado, When a fase termina, Then o handler foi corrigido e a linha do registro mostra o resultado depois da correção, ou a limitação está escrita no registro e `aiadev install` para aquele alvo a avisa.
3. Given o alvo Gemini, When a fase termina, Then quem ainda usa o Gemini CLI continua instalando como hoje e o registro diz o estado do produto conforme fonte primária conferida.
4. Given a mudança de nome do Cursor, que o radar viu numa única página, When a fase termina, Then nenhum nome muda no código sem fonte primária, e o registro diz o que foi conferido e onde.
5. Given qualquer handler alterado, When a suíte roda, Then os testes de instalação end-to-end existentes continuam verdes.
6. Given um projeto, When rodo `aiadev install` para o alvo Antigravity, Then o arquivo de instruções, as skills, os agents e as regras são gravados nos caminhos que a documentação oficial do Antigravity CLI indica (cl-10: o carregamento dentro do agente não foi conferido).
7. Given o alvo Antigravity instalado, When rodo `aiadev sync` ou a remoção, Then o comportamento é o dos demais alvos: o que o framework instalou é atualizado ou removido e nenhum arquivo que ele não instalou é tocado.
8. Given um tipo de artefato que o Antigravity não carrega, When instalo, Then nada é gravado para ele em formato de outro agente, e a limitação aparece no aviso do `aiadev install` e no registro.
9. Given um projeto que já usa o alvo Gemini, When atualizo o framework, Then a instalação dele não muda e nada é migrado para o Antigravity sem a pessoa pedir.

A evidência dos cenários 1 a 4 é o próprio registro, conferido à mão; os cenários 5 a 9 têm teste automático de instalação.

### Story 2 — Lint determinístico de spec e plano (P1, Fase 2)

Como tech lead, quero que o preflight recuse uma spec ou um plano que tem as seções mas não tem conteúdo, para que isso não dependa de um revisor notar.

**Acceptance scenarios** (≥ 3 per story):

1. Given uma `spec.md` em que uma seção obrigatória tem a âncora e só o texto do template ou nada, When rodo `aiadev preflight plan`, Then ele aborta e nomeia a seção.
2. Given uma story com menos de 3 cenários, ou um cenário sem Given, When e Then, When rodo `aiadev preflight plan`, Then ele aborta e nomeia a story e o cenário.
3. Given um critério de sucesso ou cenário com um qualificador vago da lista versionada (por exemplo "rápido", "fácil", "adequado") e sem nenhum dígito na mesma frase, When rodo o preflight, Then ele avisa com a linha, sem abortar.
4. Given um `plan.md` com seção obrigatória vazia ou com o Constitution Check sem nenhum artigo marcado nem justificado, When rodo `aiadev preflight tasks`, Then ele aborta e nomeia o ponto.
5. Given uma spec cujo cabeçalho `Language` não tem lista de qualificadores, When rodo o preflight, Then a checagem de qualificador vago é pulada com uma nota e as demais valem.
6. Given a lista de qualificadores editada na configuração do projeto, When rodo o preflight de novo, Then o resultado muda sem alteração em skill ou agent.
7. Given `AIADEV_PREFLIGHT=warn`, When o lint encontra um abort, Then ele vira aviso, como os demais aborts de hoje.
8. Given as specs deste repositório a partir da 0030 com status Approved ou Implemented, When o lint roda sobre elas, Then não há abort algum, e o resultado esperado de cada uma está gravado como caso de teste; o único cenário dessas specs sem When, na spec 0032, é corrigido nesta branch (cl-4).

### Story 3 — Evals de comportamento das skills (P1, Fase 3)

Como mantenedor, quero casos que rodam um agente de verdade e contam em quantas execuções a skill dispara e o gate pega o defeito, para aceitar mudança de texto por número e não por leitura.

**Acceptance scenarios** (≥ 3 per story):

1. Given a suíte no repositório, When rodo o comando documentado, Then cada caso é executado n vezes, com n de pelo menos 5, e o resultado é gravado como "k de n" por caso, com a data, a versão do agente e a identificação do conteúdo das skills avaliadas.
2. Given um caso de disparo (um pedido de feature sem spec existente), When a suíte roda, Then o registro diz em quantas execuções a skill `specify` foi invocada antes de qualquer edição de código.
3. Given um caso de defeito plantado (uma spec com contradição interna, um diff que enfraquece um teste existente), When a suíte roda, Then o registro diz em quantas execuções o revisor apontou o defeito.
4. Given um PR que altera o texto de uma skill, agent ou rule coberto por algum caso, When o CI roda, Then ele falha se o registro versionado não corresponde ao conteúdo novo ou se algum caso coberto ficou abaixo do mínimo de k que o próprio caso declara; o CI não executa agente algum.
5. Given uma máquina sem o comando de eval do agente ou com versão que não o tem, When rodo a suíte, Then ela diz o que falta e encerra sem gravar registro parcial.
6. Given a suíte criada, When a fase termina, Then cada skill do caminho do pipeline (`specify`, `plan`, `tasks`, `implement`) tem ao menos um caso, e os testes de presença de texto existentes continuam como estão.

<!-- section: Clarifications -->
## Clarifications

- **cl-1** (2026-12-12, mantenedor): a fase de hooks como gate sai desta spec. O non-goal de hooks da spec 0031 e a retirada do hook na spec 0036 continuam valendo; o tema fica como candidato a spec própria, depois dos evals da fase 3.
- **cl-2** (2026-12-12, mantenedor): duas specs. A 0038 fica com as fases 1 a 3, numa branch e num PR, sem esperar a spec 0036. As fases de leitor de contexto limpo, emenda no `implement` e medição saem para uma spec seguinte, escrita depois que a 0036 estiver na `main` e os evals da fase 3 existirem como régua.
- **cl-3** (2026-12-12, mantenedor): a fase 1 cria o alvo novo para o Antigravity CLI, além de conferir os cinco existentes; o alvo Gemini fica como legado (Story 1, cenários 6 a 9).
- **cl-4** (2026-12-12, mantenedor): a spec 0032 (Implemented) tem um cenário sem When (Story 2, cenário 2). A regra de Given/When/Then continua sendo abort e o cenário da 0032 é corrigido nesta branch, sem mudar o sentido.
- **cl-5** (2026-12-12, mantenedor): só o Antigravity, que é o handler novo, precisa ser conferido no agente real antes do merge; o mantenedor instala o `agy` e roda a conferência. Codex e Cursor podem entrar no registro como não conferidos no agente real, com a fonte oficial lida.
- **cl-6** (2026-12-12, mantenedor): a conferência no OpenCode 1.18.30 real mostrou que os agents revisores, gravados com `tools` em texto, fazem o OpenCode recusar a configuração inteira. O handler do OpenCode é corrigido nesta branch: grava os agents sem o campo `tools`, e a perda da restrição de só-leitura dos revisores vira nota de instalação.
- **cl-7** (2026-12-12, mantenedor): no Gemini CLI 0.46.0 os mesmos agents não carregam (`tools` em texto, ele espera lista). A instalação do Gemini não muda (cenário 9); a falha é declarada no registro e numa nota de instalação do alvo.
- **cl-8** (2026-12-12, mantenedor): duas conferências ficam parciais no registro, com o motivo escrito: no Gemini CLI só a descoberta de skills e agents (o produto recusa sessão headless de conta individual); no Claude Code, skills, comandos e agents, sem a leitura do `CLAUDE.md` (não observável via `claude -p` na máquina da conferência).
- **cl-9** (2026-12-12, achado da sonda de evals autorizada pelo mantenedor): o Claude Code 2.1.346 rejeita o manifesto do plugin (`agents: "./agents/"` — "must end with .md") e por isso recusa rodar os casos de eval. O manifesto é corrigido nesta branch, na derivação (`src/aiadev/manifests.py`), e conferido com `claude plugin validate`.
- **cl-10** (2026-12-12, mantenedor): a conferência do Antigravity no agente real, exigida pela cl-5, é dispensada; o `agy` não é instalado para esta spec. A linha do Antigravity entra no registro como "não conferido no agente real", com a documentação oficial lida, como as de Codex e Cursor. O alvo novo vai para o merge conferido só contra a documentação e pelos testes de instalação.
- **cl-11** (2026-12-12, mantenedor): depois do `analyze`, o mantenedor pediu a correção do drift na própria branch, antes do review. A spec passa a `Implemented` e as seções Success criteria, Data touched, Out-of-band effects e Open risks passam a citar o que cl-6 e cl-9 mudaram. Fica registrado também o aceite dado na conversa para o uso pago dos evals: sondas com teto de 2 USD cada e, depois, a gravação completa com teto de 15 USD; o gasto foi de cerca de 6 USD (sondas, somadas, perto de 2,40; gravação 3,69), e o relatório do comando não foi publicado. Esse aceite não cobre gravações futuras. As tasks T029 e T030, abertas por esta clarificação, fecham antes do review de branch.

<!-- section: Data touched -->
## Data touched

- Arquivos novos versionados: registro de compatibilidade dos alvos (fase 1), lista de qualificadores vagos (fase 2), casos e registro de evals (fase 3).
- Arquivos existentes alterados fora do código do CLI: `.claude-plugin/plugin.json` (lista de agents, cl-9) e `specs/0032-find-skills/spec.md` (um cenário reescrito em Given/When/Then, para a spec passar no lint da fase 2).
- Uma saída real do `claude plugin eval` fica versionada como amostra de teste em `tests/fixtures/evals/`, com os caminhos locais trocados por `<repo>` e `<tmp>`; ela traz custos e horários das execuções e também os textos fictícios dos casos e as respostas do agente e do juiz sobre eles; nenhum dado pessoal nem caminho local.
- Nenhum dado pessoal, credencial ou dado de usuário final.

<!-- section: Out-of-band effects -->
## Out-of-band effects

- O Antigravity passa a aparecer como alvo na instalação e na documentação; quem usa o alvo Gemini não é migrado.
- Projetos consumidores passam a ter `preflight plan` e `preflight tasks` abortando para spec ou plano sem conteúdo depois de atualizar; isso pede nota de mudança de comportamento no CHANGELOG.
- Rodar a suíte de evals consome uso pago do agente na máquina de quem roda; o CI não a executa. A primeira gravação e as sondas que a precederam já foram feitas, com o aceite registrado na cl-11.
- No OpenCode, os agents revisores deixam de ter a restrição de só-leitura, porque o campo `tools` sai do arquivo instalado (cl-6); a instalação avisa.
- O manifesto do plugin do Claude Code muda de `agents: "./agents/"` para a lista dos arquivos `.md` (cl-9); quem tem o plugin instalado recebe a mudança na atualização.
- Depois de aprovada esta spec, as remodelagens do roadmap sugeridas no radar (R005, R006, R009, R011, R012, R013) são levadas ao `specs/_product/roadmap.md` pela skill `product`.

<!-- section: Open risks -->
## Open risks

- **Variância dos evals.** Com n pequeno, "k de n" oscila entre execuções; um mínimo mal escolhido num caso bloqueia PRs sem motivo ou não pega regressão. A spec fixa o n mínimo e a regra; o mínimo de cada caso é calibrado na primeira execução.
- **Formato do comando de eval.** Na pesquisa a página de referência do `claude plugin eval` não tinha sido localizada; ela foi achada durante a implementação (`https://code.claude.com/docs/en/plugin-evals.md`, citada em `tests/fixtures/evals/README.md`) e o formato dos casos foi conferido contra ela e contra o próprio comando. O risco que resta é o formato mudar numa versão futura do Claude Code; o script de gravação recusa uma saída que não reconhece.
- **Falso positivo do lint.** Qualificador vago depende de idioma e contexto; por isso é aviso, não abort.
- **Formato do Antigravity não conferido.** O radar não leu em fonte primária o manifesto nem os diretórios que o Antigravity CLI carrega; o plano começa por essa leitura, e o que ele não suportar vira limitação declarada, não improviso.
- **Fatos de segunda mão.** O que o radar diz sobre OpenCode 2.x, a data de corte do Gemini CLI e o nome do Cursor vem de fontes secundárias; a fase 1 existe para conferir, não para agir sobre o relato.
- **Sobreposição com a 0036.** As duas specs alteram `src/aiadev/preflight.py` e o orçamento de instruções; quem mesclar depois resolve o conflito.

## Assumptions

- A suíte de evals roda sob demanda, na máquina do mantenedor, e não em todo push. [impact: medium]
- O registro de compatibilidade da fase 1 é conferido à mão, com evidência anexada; não há teste automático contra os agentes reais no CI. [impact: low]
- A lista de qualificadores vagos nasce com `en` e `pt-BR`. [impact: low]

<!-- section: Traceability -->
## Traceability

- Originating issue: nenhuma; a origem é o relatório `specs/0038-post-radar-evolution/radar-2026-12.md` (2026-12-12), recomendações A2, A3 e E1 a E3; A4, A5, A6, A8 e A9 ficam para a spec seguinte.
- Related specs: 0030-lean-pipeline (revisão única, medição por custo), 0031-context-hygiene (non-goal de hooks), 0036-deterministic-spine (gate, custo por feature; não mesclada), 0016-agent-skills-interop.
- Roadmap: nenhuma entrada de `specs/_product/roadmap.md` corresponde a esta spec; a entrada é criada pela skill `product`.
- Constitution articles invoked: I, II, III, IV, VII
