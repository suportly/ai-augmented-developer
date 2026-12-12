# Tasks: Evolução pós-radar de dezembro de 2026 — alvos conferidos e alvo Antigravity, lint de spec e evals de comportamento

**Branch:** `feature/0038-post-radar-evolution`
**Plan:** [plan.md](./plan.md)
**Generated:** 2026-12-12
**Language:** pt-BR

---

## How to read this file

- Tasks run top-to-bottom, one commit each, message starting with the task id.
- `Status` (`pending`, `in_progress`, `blocked`, `done`) is owned by `implement`.
- T022 e T023 dependem de uma ação do mantenedor (instalar o `agy`; aceitar o custo da gravação dos evals). O `implement` para nelas e pergunta; não as executa sozinho.

## Task list

**Phase 1 — Alvo Antigravity e notas de instalação**

### T001 — Motor honra role_supported do handler

- **Status:** done
- **Depends on:** —
- **Files:**
  - modify: `src/aiadev/install_engine.py`
  - test: `tests/test_install_engine.py`
- **Spec scenarios:** Story 1 scenario 8
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: com um handler falso cujo `role_supported("command")` devolve `False`, `install()` em escopo de projeto não chama `resolve_target` para comandos, não grava arquivo de comando e lista os comandos em `skipped_unsupported` do relatório; `_managed_roots` não chama `resolve_target` para o papel recusado; um handler sem a função instala todos os papéis, como hoje.
  - [ ] Minimum implementation makes the test pass: leitura da função por `getattr` nos dois pontos (ADR-2).
  - [ ] No other existing test regresses (`pytest tests/test_install_engine.py tests/test_install_e2e.py`).
  - [ ] Commit message: `feat(install): T001 motor honra role_supported do handler`.

### T002 — InstallReport.notes a partir de install_notes

- **Status:** done
- **Depends on:** T001
- **Files:**
  - modify: `src/aiadev/install_engine.py`
  - test: `tests/test_install_notes.py`
- **Spec scenarios:** Story 1 scenario 2, scenario 8
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason (arquivo novo): um handler falso com `install_notes()` devolvendo duas notas faz `install()` devolver `InstallReport.notes` com as duas, na ordem; handler sem a função devolve `notes` vazio; `DRY_RUN` também preenche as notas.
  - [ ] Minimum implementation makes the test pass: campo novo no relatório, preenchido por `getattr` (ADR-4).
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(install): T002 InstallReport.notes a partir de install_notes`.

### T003 — Handler antigravity: caminhos de projeto e de usuário

- **Status:** done
- **Depends on:** T001
- **Files:**
  - create: `src/aiadev/platforms/antigravity.py`
  - modify: `src/aiadev/platforms/__init__.py`
  - test: `tests/test_install_antigravity.py`
- **Spec scenarios:** Story 1 scenario 6, scenario 8
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason (arquivo novo): `resolve_target` devolve, em escopo de projeto, `AGENTS.md`, `constitution.md`, `.agents/skills/<nome>/SKILL.md`, `.agents/agents/<nome>.md`, `.agents/rules/<nome>.md` e `.agents/mcp_config.json`; em escopo de usuário, `.gemini/config/skills/<nome>/SKILL.md`, `.gemini/config/agents/<nome>.md`, `.gemini/config/rules/<nome>.md` e `.gemini/config/mcp_config.json` sob a raiz dada; `role_supported("command")` é `False` e os demais papéis `True`; `user_scope_supported` segue os outros handlers; `iter_preset_artifacts` enumera o mini-preset de `tests/fixtures/mini-preset` sem comandos; nome vazio levanta `ValueError`.
  - [ ] Minimum implementation makes the test pass: módulo novo pelos ADR-1 e ADR-2; a docstring de `platforms/__init__.py` cita o alvo e as duas funções opcionais.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(antigravity): T003 handler com caminhos de projeto e de usuário`.

### T004 — Handler antigravity: render de agents, regras e MCP

- **Status:** done
- **Depends on:** T003
- **Files:**
  - modify: `src/aiadev/platforms/antigravity.py`
  - test: `tests/test_install_antigravity.py`
- **Spec scenarios:** Story 1 scenario 6, scenario 8
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `render_target("agent", ...)` remove `tools` e `model` do frontmatter e mantém `name`, `description` e o corpo; `render_target("rule", ...)` produz frontmatter com `trigger: glob` e `globs` (lista separada por vírgula) quando a fonte tem `paths`, e `trigger: always_on` quando não tem ou quando não há frontmatter; `render_target("mcp", ...)` produz JSON com a chave `mcpServers`, `command`/`args`/`env` para cada servidor (o `mcps.yaml` só descreve servidores locais; servidor remoto fica fora desta task); `skill` e `agent_file` passam sem mudança.
  - [ ] Minimum implementation makes the test pass (ADR-3), reusando `load_servers_from_text` de `src/aiadev/mcp.py`.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(antigravity): T004 render de agents, regras e MCP`.

### T005 — Alvo antigravity no install, com instalação e remoção de ponta a ponta

- **Status:** done
- **Depends on:** T002, T004
- **Files:**
  - modify: `src/aiadev/install_engine.py`
  - modify: `src/aiadev/commands/install.py`
  - modify: `src/aiadev/platforms/antigravity.py`
  - test: `tests/test_install_e2e.py`
  - test: `tests/test_install_command_and_agent_roles.py`
  - test: `tests/test_mcp.py`
  - test: `tests/test_rules_paths.py`
  - test: `tests/test_product_install_platforms.py`
- **Spec scenarios:** Story 1 scenario 5, scenario 6, scenario 7, scenario 8
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `aiadev install --preset lean --platform antigravity` num diretório temporário grava `AGENTS.md`, as skills em `.agents/skills/`, os agents em `.agents/agents/` e as regras em `.agents/rules/`, e não cria nenhum arquivo de comando nem diretório de outro agente (`.claude`, `.gemini`, `.cursor`, `.opencode`, `.codex`); a saída traz como aviso as notas do alvo (comandos não instalados, cada skill vira `/<nome>`, `.agents/skills/` é lido também por outros agentes); a remoção apaga só o que o framework instalou e preserva um arquivo criado à mão em `.agents/skills/`; as listas de plataforma dos quatro testes que as fixam passam a incluir `antigravity` (de 5 para 6).
  - [ ] Minimum implementation makes the test pass: `_PLATFORMS`, `_PLATFORM_ALIASES`, texto de ajuda de `--platform`, `install_notes()` do handler e a impressão das notas no comando.
  - [ ] No other existing test regresses (`pytest tests/test_install*.py tests/test_mcp.py tests/test_rules_paths.py tests/test_product_install_platforms.py`).
  - [ ] Commit message: `feat(antigravity): T005 alvo no aiadev install`.

### T006 — Alvo antigravity no aiadev sync

- **Status:** done
- **Depends on:** T005
- **Files:**
  - modify: `src/aiadev/commands/sync.py`
  - test: `tests/test_install_antigravity.py`
- **Spec scenarios:** Story 1 scenario 7
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `aiadev sync --platform antigravity` numa instalação do alvo atualiza um arquivo instalado cuja fonte mudou e não toca um arquivo que o framework não instalou; sem `--platform`, o alvo é detectado quando nenhum dos cinco diretórios de plataforma existe e `.agents/skills/` existe; com `.opencode/` e `.agents/skills/` presentes, a detecção continua devolvendo `opencode`; o bloco de stack vai para `AGENTS.md`; o texto de erro de detecção cita `.agents/skills`; cada nota distinta do alvo é impressa uma única vez, mesmo com dois presets instalados.
  - [ ] Minimum implementation makes the test pass (ADR-7): `click.Choice`, `_PLATFORM_AGENT_FILE`, `_detect_platform` e impressão das notas; `_PLATFORM_DIRS` não muda.
  - [ ] No other existing test regresses (`pytest tests/test_sync_*.py`).
  - [ ] Commit message: `feat(antigravity): T006 alvo no aiadev sync`.

### T007 — Notas de instalação para OpenCode e Cursor

- **Status:** done
- **Depends on:** T002
- **Files:**
  - modify: `src/aiadev/platforms/opencode.py`
  - modify: `src/aiadev/platforms/cursor.py`
  - modify: `src/aiadev/commands/install.py`
  - test: `tests/test_install_notes.py`
  - test: `tests/test_install_opencode.py`
  - test: `tests/test_install_cursor.py`
- **Spec scenarios:** Story 1 scenario 2, scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `aiadev install --platform opencode` avisa que `.opencode/rules/` não é lido automaticamente e como referenciar as regras em `instructions`, e que os comandos ficam como `/aia/<nome>`; `aiadev install --platform cursor` avisa que `.cursor/commands` é legado no Grok Build; os caminhos gravados pelos dois handlers são os mesmos de antes (a chave `cursor` e os diretórios `.cursor/` não mudam); `aiadev install --platform claude-code` não imprime aviso novo.
  - [ ] Minimum implementation makes the test pass (ADR-5, ADR-6).
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(install): T007 notas de instalação para OpenCode e Cursor`.

### T008 — Alvo Gemini continua igual

- **Status:** done
- **Depends on:** T005, T006
- **Files:**
  - test: `tests/test_install_gemini.py`
- **Spec scenarios:** Story 1 scenario 3, scenario 9
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o teste novo fixa a lista de arquivos de uma instalação `--platform gemini` do preset lean (wrapper `GEMINI.md`, `.gemini/skills/`, `.gemini/commands/aia/*.toml`) e afirma que um `aiadev sync` posterior não cria `.agents/` nem remove nada de `.gemini/`. Se o teste já nascer verde, é observado falhando com uma alteração temporária do handler que simule a migração, desfeita antes do commit, e isso é dito na mensagem do commit.
  - [ ] Minimum implementation makes the test pass: nenhuma mudança em `src/aiadev/platforms/gemini.py`.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `test(gemini): T008 instalação Gemini não muda nem migra`.

### T025 — OpenCode grava agents sem `tools`

- **Status:** done
- **Depends on:** T007
- **Files:**
  - modify: `src/aiadev/platforms/opencode.py`
  - test: `tests/test_install_opencode.py`
  - test: `tests/test_install_notes.py`
  - test: `tests/test_implementer_agent.py`
- **Spec scenarios:** Story 1 scenario 2
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: depois de `aiadev install --platform opencode` do preset lean, nenhum arquivo em `.opencode/agents/` tem a chave `tools` no frontmatter, as demais chaves e o corpo ficam iguais à fonte, um agent sem `tools` sai byte a byte igual, e `install_notes()` do OpenCode traz uma nota sobre os agents sem restrição de ferramentas.
  - [ ] Minimum implementation makes the test pass: `render_target` do OpenCode trata o papel `agent` (ADR-16).
  - [ ] Conferido no OpenCode real desta máquina: com a instalação completa do preset lean num diretório temporário, o OpenCode resolve a configuração sem erro e lista os agents; o comando e a saída vão no relato.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `fix(opencode): T025 agents sem tools para o OpenCode aceitar a configuração`.

### T026 — Nota de instalação do Gemini sobre agents

- **Status:** done
- **Depends on:** T025
- **Files:**
  - modify: `src/aiadev/platforms/gemini.py`
  - test: `tests/test_install_notes.py`
  - test: `tests/test_install_gemini.py`
- **Spec scenarios:** Story 1 scenario 2, scenario 9
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `install_notes()` do Gemini devolve uma nota dizendo que os agents com `tools` não são carregados pelo Gemini CLI, e `aiadev install --platform gemini` a imprime como aviso.
  - [ ] Minimum implementation makes the test pass: só `install_notes()`; os arquivos gravados pela instalação do Gemini não mudam (os testes do T008 seguem verdes).
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(gemini): T026 nota de instalação sobre agents não carregados`.

**Phase 2 — Registro de compatibilidade**

### T009 — Registro de compatibilidade dos alvos

- **Status:** done
- **Depends on:** T007, T025, T026
- **Files:**
  - create: `docs/platform-compat.md`
  - test: `tests/test_platform_compat_doc.py`
- **Spec scenarios:** Story 1 scenario 1, scenario 2, scenario 3, scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason (arquivo novo): `docs/platform-compat.md` tem uma tabela com uma linha para cada um dos seis alvos e as colunas versão, data, o que foi exercitado, resultado e evidência; nenhuma célula vazia; a linha de Codex e a de Cursor trazem "não conferido no agente real" e uma URL oficial; a linha do Gemini diz o estado do produto e cita a fonte; a linha do Cursor cita a mudança de nome para Grok Build e a fonte.
  - [ ] Minimum implementation makes the test pass: Claude Code, OpenCode e Gemini CLI são conferidos nesta máquina com o agente real (instalar o preset lean num diretório temporário, abrir o agente, confirmar que o arquivo de instruções é lido e que uma skill do pipeline é encontrada pelo nome), e o comando e a saída vão para a evidência; as conferências parciais do Gemini CLI e do Claude Code ficam escritas como parciais, com o motivo (cl-8); a linha do Antigravity fica "pendente da conferência (T022)" com a documentação oficial lida.
  - [ ] No other existing test regresses; `npx markdownlint-cli2 docs/platform-compat.md` passa.
  - [ ] Commit message: `docs(platforms): T009 registro de compatibilidade dos alvos`.
- **Notes:** se a conferência mostrar um artefato que a versão testada não carrega e que não esteja coberto por T007, o `implement` para e pergunta: corrigir o handler ou declarar a limitação é decisão a registrar na linha.

### T010 — README e guia do OpenCode com o que foi conferido

- **Status:** done
- **Depends on:** T009
- **Files:**
  - modify: `README.md`
  - modify: `docs/README.opencode.md`
  - test: `tests/test_platform_compat_doc.py`
- **Spec scenarios:** Story 1 scenario 2, scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o `README.md` lista `antigravity` entre os valores de `--platform`, descreve o Gemini CLI como alvo mantido para quem ainda o usa, cita "Grok Build" junto de Cursor e aponta para `docs/platform-compat.md`; `docs/README.opencode.md` cita a versão conferida, `/aia/<nome>` e a limitação das regras.
  - [ ] Minimum implementation makes the test pass.
  - [ ] No other existing test regresses (`pytest tests/test_interop_docs.py tests/test_pipeline_reference_drift.py`); markdownlint passa nos dois arquivos.
  - [ ] Commit message: `docs(platforms): T010 README e guia do OpenCode atualizados`.

**Phase 3 — Lint de spec e de plano**

### T011 — Cenário sem When na spec 0032 e fixtures congeladas

- **Status:** done
- **Depends on:** —
- **Files:**
  - modify: `specs/0032-find-skills/spec.md`
  - create: `tests/fixtures/spec_lint/` (cópias de `spec.md` e `plan.md` das specs 0030 a 0035, sem links relativos)
  - test: `tests/test_spec_lint.py`
- **Spec scenarios:** Story 2 scenario 8
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason (arquivo novo): existem doze fixtures (seis specs, seis planos) e o cenário 2 da Story 2 da fixture 0032 contém Given, When e Then nesta ordem.
  - [ ] Minimum implementation makes the test pass: o cenário da spec 0032 ganha o When sem mudar o sentido (cl-4) e as cópias são congeladas depois da correção.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `test(lint): T011 fixtures 0030-0035 e When na spec 0032`.

### T012 — Lint de seções obrigatórias da spec

- **Status:** done
- **Depends on:** T011
- **Files:**
  - create: `src/aiadev/spec_lint.py`
  - test: `tests/test_spec_lint.py`
- **Spec scenarios:** Story 2 scenario 1
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: para cada uma das seções Problem, Users and stakeholders, Success criteria, Non-goals e User stories, uma spec com a âncora e corpo vazio, só com marcador de lista vazio ou igual ao corpo do template gera um item com `would_abort=True` que nomeia a seção; Clarifications, Data touched, Out-of-band effects e Open risks vazias não geram item; o comentário do template que contém `-->` dentro do texto não deixa resíduo na comparação; sem o template disponível, só a checagem de corpo vazio roda.
  - [ ] Minimum implementation makes the test pass: funções puras, sem leitura de ambiente (ADR-8).
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(lint): T012 seções obrigatórias da spec`.

### T013 — Lint de stories e cenários

- **Status:** done
- **Depends on:** T012
- **Files:**
  - modify: `src/aiadev/spec_lint.py`
  - test: `tests/test_spec_lint.py`
- **Spec scenarios:** Story 2 scenario 2
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: story com 2 cenários gera abort que nomeia a story; cenário sem Given, sem When ou sem Then, ou com os três fora de ordem, gera abort que nomeia a story e o número do cenário; Dado, Quando e Então são aceitos; maiúsculas e minúsculas não importam; uma story com 3 cenários válidos não gera item; o título "Acceptance scenarios" com ou sem o sufixo "(≥ 3 per story)" é reconhecido.
  - [ ] Minimum implementation makes the test pass (ADR-9).
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(lint): T013 stories e cenários`.

### T014 — Aviso de qualificador vago com lista em camadas

- **Status:** done
- **Depends on:** T013
- **Files:**
  - create: `templates/lint/vague-qualifiers.toml`
  - modify: `src/aiadev/spec_lint.py`
  - modify: `templates/_aiadev/team.toml`
  - test: `tests/test_spec_lint.py`
- **Spec scenarios:** Story 2 scenario 3, scenario 5, scenario 6
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: critério de sucesso ou cenário com um termo da lista como palavra inteira e nenhum dígito na frase gera item com `would_abort=False` e o número da linha; a mesma frase com um dígito não gera item; termo dentro de outra palavra não conta; spec com `Language` sem lista (por exemplo `es`) gera uma nota de checagem pulada e as outras regras continuam valendo; uma tabela `[lint.vague_qualifiers]` no `team.toml` do projeto substitui a lista do idioma e muda o resultado; sem o arquivo base, a checagem é pulada com nota.
  - [ ] Minimum implementation makes the test pass (ADR-10): arquivo base com as chaves `en` e `pt-BR` na tabela `[lint.vague_qualifiers]`, resolução por `customization.resolve`, exemplo comentado no `team.toml` de template.
  - [ ] No other existing test regresses (`pytest tests/test_sync_ships_assets.py` confirma que o arquivo novo é empacotado).
  - [ ] Commit message: `feat(lint): T014 aviso de qualificador vago`.

### T015 — Lint do plano

- **Status:** done
- **Depends on:** T011
- **Files:**
  - modify: `src/aiadev/spec_lint.py`
  - test: `tests/test_plan_lint.py`
- **Spec scenarios:** Story 2 scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason (arquivo novo): plano com Summary, Technical context, Constitution check, Architecture decisions, Project structure changes ou Phase breakdown vazia ou igual ao template gera abort que nomeia a seção; linha do Constitution Check com Status vazio ou com o texto literal `PASS / FAIL / N/A` gera abort que nomeia o artigo; Status `PASS (com task)` passa; plano sem os títulos em inglês gera aviso, não abort.
  - [ ] Minimum implementation makes the test pass (ADR-11).
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(lint): T015 lint do plano`.

### T016 — Lint ligado ao preflight, com regressão sobre as fixtures

- **Status:** done
- **Depends on:** T014, T015
- **Files:**
  - modify: `src/aiadev/preflight.py`
  - modify: `src/aiadev/spec_lint.py`
  - test: `tests/test_plan_lint.py`
  - test: `tests/test_preflight_spec_lint.py`
- **Spec scenarios:** Story 2 scenario 1, scenario 2, scenario 3, scenario 4, scenario 7, scenario 8
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason (arquivo novo): `check("plan", ...)` devolve os aborts e avisos do lint da spec; `check("tasks", ...)` devolve os do plano; com `AIADEV_PREFLIGHT=warn` todo abort do lint vira aviso; as seis specs e os seis planos de `tests/fixtures/spec_lint/` produzem zero abort; `aiadev preflight plan --format json` traz os itens novos nas chaves já existentes (`message`, `would_abort`).
  - [ ] Minimum implementation makes the test pass: poucas linhas de chamada em `check`, sem lógica de lint dentro de `preflight.py`.
  - [ ] Pendências das revisões de T014 e T015 fechadas aqui, com teste: um `team.toml` malformado vira item visível do preflight, não traceback; um Constitution Check sem nenhuma linha com Status gera abort (Story 2, cenário 4).
  - [ ] No other existing test regresses (`pytest tests/test_preflight*.py`); `aiadev preflight plan --feature 0038-post-radar-evolution` e `aiadev preflight tasks --feature 0038-post-radar-evolution` continuam saindo com 0.
  - [ ] Commit message: `feat(preflight): T016 lint de spec e de plano no preflight`.

**Phase 4 — Evals de comportamento**

### T017 — Casos de eval e mapa de cobertura

- **Status:** done
- **Depends on:** —
- **Files:**
  - create: `evals/coverage.yaml`
  - create: `evals/trigger-specify/`, `evals/trigger-plan/`, `evals/trigger-tasks/`, `evals/trigger-implement/`, `evals/defect-spec-contradiction/`, `evals/defect-weakened-test/`
  - modify: `.gitignore`
  - test: `tests/test_evals_check.py`
- **Spec scenarios:** Story 3 scenario 2, scenario 3, scenario 6
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason (arquivo novo): todo diretório de caso em `evals/` tem entrada em `evals/coverage.yaml` e vice-versa; cada entrada tem `covers` (caminhos que existem) e `min_k`; os arquivos cobertos incluem `skills/specify/SKILL.md`, `skills/plan/SKILL.md`, `skills/tasks/SKILL.md`, `skills/implement/SKILL.md`, `agents/spec-document-reviewer.md` e `agents/code-reviewer.md`; `evals/results/` está no `.gitignore`.
  - [ ] Minimum implementation makes the test pass: o molde do caso é gerado com `claude plugin eval init --bare <nome>` e lido antes de escrever (ADR-13); quatro casos de disparo (o grader confere que a skill foi invocada antes de qualquer edição de código) e dois de defeito plantado, com fixtures fictícias; `min_k` nasce em 3 e é recalibrado em T023.
  - [ ] No other existing test regresses; `aiadev validate` e `python3 scripts/validate_skills.py` continuam verdes.
  - [ ] Commit message: `feat(evals): T017 casos de eval e mapa de cobertura`.
- **Notes:** gerar o molde não executa casos. Se `claude plugin eval init --bare` exigir interação que o agente não consegue responder, o `implement` para e pede ao mantenedor que rode o comando.

### T018 — evals_check: registro confere com o conteúdo e com os mínimos

- **Status:** done
- **Depends on:** T017
- **Files:**
  - create: `scripts/evals_check.py`
  - test: `tests/test_evals_check.py`
- **Spec scenarios:** Story 3 scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: com um registro cujo hash confere e k ≥ mínimo, `--check` sai com 0; alterar um arquivo coberto, ou um arquivo do próprio caso, faz `--check` sair com 1 e nomear o caso; k abaixo do mínimo sai com 1; caso sem registro, registro de caso inexistente ou `n` menor que 5 saem com 1; o script não invoca nenhum processo externo (o teste falha se `subprocess` for chamado).
  - [ ] Minimum implementation makes the test pass (ADR-14): sha256 da concatenação, em ordem fixa, dos arquivos cobertos e dos arquivos do caso.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(evals): T018 evals_check determinístico`.

### T019 — evals_record: grava k de n e nunca grava registro parcial

- **Status:** done
- **Depends on:** T018
- **Files:**
  - create: `scripts/evals_record.py`
  - test: `tests/test_evals_record.py`
- **Spec scenarios:** Story 3 scenario 1, scenario 5
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason (arquivo novo), com o comando do agente substituído por um executável falso: saída JSON completa gera `evals/record.json` com, por caso, k, n, mínimo, data, versão do agente e hash; `--runs` menor que 5 é recusado; comando ausente, versão sem `plugin eval`, saída diferente de 0 ou saída 2 (teto de custo) encerram com erro, dizem o que falta e deixam o registro anterior intacto; a linha de comando montada contém `--runs`, `--ablation none`, `--trust-plugin`, `--allow-tools`, `--max-cost-usd` e `--json`.
  - [ ] Minimum implementation makes the test pass (ADR-14): escrita atômica do registro; os nomes dos campos lidos do JSON do agente são conferidos contra uma amostra guardada em `tests/fixtures/`, montada a partir da documentação oficial do formato e marcada como tal; a amostra real só existe depois de uma execução paga e substitui esta em T023.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(evals): T019 evals_record sem registro parcial`.

### T020 — Job de CI para o registro de evals

- **Status:** done
- **Depends on:** T018
- **Files:**
  - modify: `.github/workflows/validate.yml`
  - test: `tests/test_evals_check.py`
- **Spec scenarios:** Story 3 scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o `validate.yml` tem um job que roda `python scripts/evals_check.py --check` e nenhum passo que chame `claude`; o job de links exclui `tests/fixtures/spec_lint/`.
  - [ ] Minimum implementation makes the test pass.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `ci(evals): T020 job evals-record-check`.

**Phase 5 — Documentação, ações do mantenedor e fechamento**

### T021 — CHANGELOG, CONTRIBUTING e documentação de customização

- **Status:** done
- **Depends on:** T010, T016, T020
- **Files:**
  - modify: `CHANGELOG.md`
  - modify: `CONTRIBUTING.md`
  - modify: `docs/customization.md`
  - modify: `docs/pipeline-reference.md`
  - test: `tests/test_platform_compat_doc.py`
- **Spec scenarios:** Success criterion #4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o `[Unreleased]` do `CHANGELOG.md` cita a 0038, o alvo `antigravity`, os aborts novos de `preflight plan` e `preflight tasks` como mudança de comportamento e a suíte de evals; o `CONTRIBUTING.md` diz quando o registro de evals precisa ser regravado e quem o faz; `docs/customization.md` documenta `[lint.vague_qualifiers]` e que a lista do idioma é substituída por inteiro.
  - [ ] Minimum implementation makes the test pass; `docs/pipeline-reference.md` só muda se `pytest tests/test_pipeline_reference_drift.py` pedir.
  - [ ] No other existing test regresses (`pytest tests/test_changelog_entry.py tests/test_customization_docs.py`); markdownlint passa.
  - [ ] Commit message: `docs: T021 changelog, contributing e customização da 0038`.

### T022 — Conferência do Antigravity no agente real

- **Status:** pending
- **Depends on:** T006, T009
- **Files:**
  - modify: `docs/platform-compat.md`
  - test: `tests/test_platform_compat_doc.py`
- **Spec scenarios:** Story 1 scenario 1, scenario 6
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: a linha do Antigravity não contém "pendente" e traz versão do `agy`, data e evidência.
  - [ ] Minimum implementation makes the test pass: com o `agy` instalado pelo mantenedor, `aiadev install --preset lean --platform antigravity` num projeto de teste; dentro do agente, uma skill do pipeline é encontrada pelo nome e os agents e as regras carregam; a saída vai para a evidência. Diferença entre a documentação e o comportamento real vira correção no handler nesta task, com teste.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `docs(platforms): T022 Antigravity conferido no agente real`.
- **Notes:** ação do mantenedor (cl-5). O `implement` não instala o `agy`: para aqui, pede a instalação e a conferência, e registra o que o mantenedor informar. O PR não é aberto sem esta task concluída.

### T027 — Manifesto do plugin aceito pelo Claude Code atual

- **Status:** done
- **Depends on:** T019
- **Files:**
  - modify: `src/aiadev/manifests.py`
  - modify: `.claude-plugin/plugin.json`
  - modify: `scripts/evals_record.py`
  - test: `tests/test_manifests.py`
  - test: `tests/test_evals_record.py`
- **Spec scenarios:** Story 1 scenario 2, Story 3 scenario 5
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o manifesto derivado para o Claude Code não traz `agents` como diretório; todo caminho em `agents` termina em `.md`, existe e não é o `README.md`; `evals_record.py` recusa gravar, deixando o registro anterior intacto, quando o resultado traz um plugin com `problem`.
  - [ ] Minimum implementation makes the test pass (ADR-17); `aiadev manifests --check` sai com 0.
  - [ ] Conferido no agente real: `claude plugin validate .` não acusa erro no `plugin.json` nem no `marketplace.json`; a saída vai no relato.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `fix(manifest): T027 agents do plugin em forma aceita pelo Claude Code`.

### T023 — Primeira gravação do registro de evals

- **Status:** pending
- **Depends on:** T019, T027
- **Files:**
  - create: `evals/record.json`
  - modify: `evals/coverage.yaml`
  - test: `tests/test_evals_check.py`
- **Spec scenarios:** Story 3 scenario 1, scenario 2, scenario 3
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `python scripts/evals_check.py --check` sai com 0 no repositório real (hoje falha porque não há registro).
  - [ ] Minimum implementation makes the test pass: `python scripts/evals_record.py` com n = 5; o `min_k` de cada caso passa a ser o k observado menos 1, nunca abaixo de 3; caso que observar 2 de 5 ou menos é corrigido e regravado, ou retirado junto com a sua entrada, antes do commit (ADR-15).
  - [ ] A saída JSON real da primeira gravação substitui a amostra montada da documentação em `tests/fixtures/` (T019), e os nomes de campo lidos por `evals_record.py` são corrigidos se diferirem.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(evals): T023 primeira gravação do registro`.
- **Notes:** consome uso pago do agente na máquina do mantenedor. O `implement` informa o teto de custo configurado e só roda depois do aceite explícito do mantenedor.

### T024 — Verificação final

- **Status:** pending
- **Depends on:** T008, T021, T022, T023
- **Files:**
  - test: `tests/test_instruction_budget.py`
- **Spec scenarios:** Success criterion #4
- **Acceptance:**
  - [ ] `python scripts/instruction_budget.py --check` passa sem nenhum teto alterado; se algum teto tiver subido, a entrada tem `reason` citando a 0038 e a autorização do mantenedor.
  - [ ] `aiadev validate`, `aiadev doctor`, `aiadev manifests --check` e `python scripts/evals_check.py --check` saem com 0.
  - [ ] `pytest --cov=src/aiadev --cov-report=term --cov-fail-under=80` passa; a saída resumida é colada no corpo do PR.
  - [ ] Commit message: `chore: T024 verificação final da 0038` (só se houver ajuste a commitar).

## Parallelization hints

- Parallel group A (arquivos disjuntos, sem dependência entre si): T001, T011, T017.
- Dentro de cada fase as tasks são seriais, na ordem do arquivo; as fases 1, 3 e 4 não dependem uma da outra.

## Post-task checklist

After every task: commit references the task id; status updated.

After all tasks:

- [ ] Full test suite passes (`pytest --cov=src/aiadev --cov-report=term --cov-fail-under=80`).
- [ ] `analyze` skill runs and reports no drift vs spec / plan.
- [ ] Hand off to `requesting-code-review` to open the PR.
