# Implementation plan: Evolução pós-radar de dezembro de 2026 — alvos conferidos e alvo Antigravity, lint de spec e evals de comportamento

> Produced by the `plan` skill: **how** the spec is realized. Do not rewrite `spec.md` here.

**Branch:** `feature/0038-post-radar-evolution`
**Date:** 2026-12-12
**Spec:** [spec.md](./spec.md)
**Plan version:** 1
**Language:** pt-BR

---

## Summary

Três fases independentes, numa branch e num PR (cl-2). **Fase 1:** um handler novo `antigravity` grava instruções, skills, agents, regras e MCP nos diretórios `.agents/` que o Antigravity CLI lê; cada handler passa a poder declarar limitações, que o `aiadev install` imprime; e `docs/platform-compat.md` registra, por alvo, a versão conferida e a evidência. **Fase 2:** um módulo puro `spec_lint` (conteúdo de seção, contagem de cenários, Given/When/Then, qualificador vago) e as checagens de `plan.md`, ligados a `preflight plan` e `preflight tasks`. **Fase 3:** uma suíte em `evals/`, rodada sob demanda com `claude plugin eval`, um script que grava o resultado "k de n" em `evals/record.json` e outro que, no CI e sem executar agente, confere se o registro corresponde ao texto atual e se cada caso está no mínimo. Nenhuma skill, agent ou rule muda de texto; o orçamento de instruções não é tocado.

## Technical context

| Field | Value |
| --- | --- |
| Active preset | lean (núcleo; vale para todo preset) |
| Language / runtime | Python >=3.11 + Markdown (de `specs/_product/tech-stack.md`) |
| Primary dependencies | nenhuma nova. Click, PyYAML e jsonschema já declarados; a fase 3 usa o comando `claude plugin eval` do Claude Code (2.1.346 conferido nesta máquina), fora das dependências do pacote |
| Storage | arquivos versionados: `docs/platform-compat.md`, `templates/lint/vague-qualifiers.toml`, `evals/record.json` |
| Testing framework | pytest (`pytest --cov=src/aiadev --cov-fail-under=80`, como em `.github/workflows/validate.yml`) |
| Target platform(s) | Claude Code, Codex, Cursor, OpenCode, Gemini CLI e, novo, Antigravity CLI |
| Performance budget | `aiadev preflight plan` continua abaixo de 1 s numa spec de 300 linhas; o lint é leitura de um arquivo e regex. Conferido por teste em `tests/test_preflight_spec_lint.py` |
| Security considerations | `evals_record.py` executa um agente com as credenciais de quem roda, só sob demanda e nunca no CI; os casos não usam `--scaffold` de terceiros nem servidores MCP reais; nenhum dado sai da máquina além do que o próprio agente envia |

Divergência com `tech-stack.md` e auto-stack: não existe bloco `aiadev:auto-stack` num `AGENTS.md` de raiz deste repositório, então não há o que comparar. A decisão "as cinco plataformas" de `tech-stack.md` passa a seis; o arquivo é atualizado pela skill `product`, fora deste plano.

## Constitution check

> One row per applicable article; `N/A` allowed. Every `FAIL` needs a **Complexity tracking** row.

| Article | Applies? | Status | Evidence |
| --- | --- | --- | --- |
| I. Spec-first | Yes | PASS | `spec.md` 0038 sem marcadores (cl-1 a cl-11 resolvidas em 2026-12-12); `aiadev preflight plan --feature 0038-post-radar-evolution` sai com 0 |
| II. Test-first | Yes | PASS | handler, lint e scripts de eval começam por teste pytest que falha (`tests/test_install_antigravity.py`, `tests/test_spec_lint.py`, `tests/test_plan_lint.py`, `tests/test_evals_check.py`); os casos de eval e o registro de compatibilidade são dados e documentação, cobertos pelo tier de prosa ou pelos testes dos scripts |
| III. Simplicity | Yes | PASS | sem comando novo no `aiadev` (o lint entra no `preflight` existente; os evals são scripts do repositório, como `scripts/instruction_budget.py`); sem manifesto de plugin para o Antigravity; sem dependência nova. As duas funções opcionais novas dos handlers têm uso imediato: `install_notes()` em quatro handlers (antigravity, opencode, cursor e, pelo ADR-16, gemini) e `role_supported()` no antigravity, exigida pelo cenário 8 da Story 1 |
| IV. Evidence over claims | Yes | PASS | `docs/platform-compat.md` guarda comando e saída por alvo; `evals/record.json` guarda k, n, data, versão do agente e hash do conteúdo; o PR lista os comandos rodados |
| V. Provider pattern | No | N/A | nenhum serviço externo novo no código do pacote; `claude plugin eval` é chamado por script de mantenedor, não por código que roda no consumidor |
| VI. Privacy by design | No | N/A | nenhum log, campo ou consulta com dado sensível; os casos de eval usam fixtures fictícias |
| VII. Attribution | Yes | PASS | os formatos do Antigravity vêm da documentação oficial, citada em `docs/platform-compat.md`; nenhum texto, caso ou prompt é copiado de superpowers, BMAD ou spec-kit. `CREDITS.md` ganha uma linha só se algum material for adaptado |
| Preset-specific articles | No | N/A | mudança no núcleo, fora de qualquer preset |

## Architecture decisions

- **ADR-1. Decisão:** o alvo Antigravity grava em `.agents/` no projeto (`.agents/skills/<nome>/SKILL.md`, `.agents/agents/<nome>.md`, `.agents/rules/<nome>.md`, `.agents/mcp_config.json`) e usa o `AGENTS.md` da raiz, sem wrapper; em escopo de usuário, `~/.gemini/config/{skills,agents,rules}` e `~/.gemini/config/mcp_config.json`. **Rationale:** são os caminhos da documentação oficial (antigravity.google/docs, lidos em 2026-12-12; changelog até v1.5.x); o Antigravity lê `AGENTS.md` nativamente e não lê `.gemini/skills/` no projeto. **Trade-off:** `.agents/skills/` também é lido por OpenCode e pela janela de agentes do Cursor; quem instalar dois alvos no mesmo projeto verá as skills duas vezes. Fica como limitação declarada, não resolvida.
- **ADR-2. Decisão:** o alvo Antigravity não instala o papel `command`. Para isso o motor passa a honrar uma função opcional do handler, `role_supported(role) -> bool`: em `install()` o artefato de papel não suportado é pulado e entra em `skipped_unsupported` do relatório, e `_managed_roots` não chama `resolve_target` para esse papel. Handler sem a função suporta todos os papéis, como hoje. O cenário 8 da Story 1 governa: nada é gravado para comandos. **Rationale:** `iter_framework_artifacts` sempre entrega os comandos do framework e o motor só filtra papéis em escopo de usuário; sem a função não há como o handler recusar um papel. Além disso, o Antigravity não tem diretório de comandos; cada skill já vira `/<nome>`, e os workflows em Markdown estão marcados como obsoletos na documentação. **Trade-off:** não existe `/aia:plan` no Antigravity, e sim `/plan`; isso vai para `install_notes()` e para o registro. É uma segunda função opcional no contrato dos handlers.
- **ADR-3. Decisão:** agents e regras passam por `render_target` no handler. Nos agents, as chaves `tools` e `model` do frontmatter são removidas; nas regras, o frontmatter é reescrito para `trigger: glob` com `globs` quando a fonte tem `paths`, e `trigger: always_on` quando não tem. **Rationale:** a documentação diz que nome de ferramenta desconhecido pode travar o subagente e que `model` só aceita `inherit`, `flash` ou `pro`; regra sem frontmatter é descartada em silêncio. **Trade-off:** o revisor deixa de ser somente leitura por configuração no Antigravity; a limitação é declarada.
- **ADR-4. Decisão:** cada handler pode expor `install_notes() -> tuple[str, ...]`; o motor copia as notas para um campo novo `InstallReport.notes`, e `aiadev install` e `aiadev sync` imprimem cada nota distinta uma única vez, como aviso, depois de concluir (o `sync` roda a instalação uma vez por preset e não repete a nota). Handler sem a função não gera nota. **Rationale:** a spec pede que a limitação apareça no install do alvo (Story 1, cenários 2 e 8) sem bloquear. **Trade-off:** uma função opcional a mais no contrato dos handlers, lida por `getattr`; o `sync` repete o aviso a cada execução.
- **ADR-5. Decisão:** a chave de plataforma `cursor` e os diretórios `.cursor/` não mudam. **Rationale:** a mudança de nome para Grok Build é oficial (cursor.com redireciona para docs.grok.com), mas a documentação atual ainda lista `.cursor/rules`, `.cursor/skills` e `.cursor/agents` como diretórios de projeto. `.cursor/commands` saiu da documentação: o handler continua gravando e a nota de instalação avisa que comandos são legado. **Trade-off:** o nome do alvo fica diferente do nome comercial; a documentação cita os dois.
- **ADR-6. Decisão:** para o OpenCode, nenhuma mudança de caminho; duas limitações declaradas: `.opencode/rules/` não é lido automaticamente e comando em subdiretório vira `/aia/<nome>`, não `/aia:<nome>`. **Rationale:** a versão atual é a 1.x (1.18.30 nesta máquina, 1.19.6 no npm); o relato do radar sobre uma 2.x não se confirmou em fonte primária. Fazer o handler editar `opencode.json` para registrar as regras alteraria arquivo do usuário. **Trade-off:** as regras instaladas para o OpenCode só valem se o usuário as referenciar em `instructions`; a nota diz como.
- **ADR-7. Decisão:** `aiadev sync` aceita `--platform antigravity`; sem `--platform`, o alvo Antigravity só é detectado quando nenhum dos cinco diretórios de plataforma existe e `.agents/skills/` existe. `.agents` não entra em `_PLATFORM_DIRS`. O manifest de instalação não ganha campo novo. `_PLATFORM_AGENT_FILE`, a lista do `click.Choice` e o texto de erro de `_detect_platform` ganham o alvo. A migração de layout antigo de skills (`_migrate_installed_skills`) não roda para o Antigravity, de propósito: o alvo nasce no layout atual. **Rationale:** `.agents/` é compartilhada por outros agentes; a regra só age no caso que hoje termina em erro, então nenhum projeto existente muda de resultado. O manifest não registra plataforma e o seu esquema recusa chaves extras; mudá-lo não é necessário. **Trade-off:** projeto com Antigravity e outro alvo precisa de `--platform antigravity` para sincronizar o primeiro.
- **ADR-8. Decisão:** o lint é um módulo puro `src/aiadev/spec_lint.py`, chamado por `preflight.check`; devolve itens com `would_abort`. Seções de conteúdo obrigatório da spec: Problem, Users and stakeholders, Success criteria, Non-goals e User stories. "Só texto de template" significa que o corpo, sem comentários HTML, está vazio, é só marcador de lista vazio ou é igual ao corpo da mesma seção em `templates/spec-template.md`. Clarifications, Data touched, Out-of-band effects e Open risks podem ficar vazias. **Rationale:** são as seções que toda spec aprovada do repositório preenche; as demais são legitimamente vazias em várias. A mesma normalização vale para a spec e para o template antes de comparar: remoção de comentários HTML, inclusive o comentário do template que contém `-->` dentro do texto, e de espaços; há teste para esse caso. O template é achado por `paths.templates_dir()`; se o framework não for encontrado, a comparação com o template é pulada e sobra a checagem de corpo vazio. **Trade-off:** o conjunto é fixo no código; mudar exige PR.
- **ADR-9. Decisão:** story é todo título `### Story N`; cenário é item numerado sob "Acceptance scenarios"; um cenário é válido se contém, nesta ordem, Given, When e Then, ou Dado, Quando e Então, sem diferenciar maiúsculas. **Rationale:** é a gramática do template e de todas as specs desde a 0030. **Trade-off:** spec em outro idioma precisa usar uma das duas formas.
- **ADR-10. Decisão:** a lista de qualificadores vagos fica em `templates/lint/vague-qualifiers.toml`, uma chave por idioma (`en`, `pt-BR`), e o projeto a sobrepõe na tabela `[lint.vague_qualifiers]` de `_aiadev/team.toml`, pela resolução em camadas de `src/aiadev/customization.py`, que hoje não tem chamador em `src/` e ganha o primeiro. O arquivo base usa a mesma tabela `[lint.vague_qualifiers]` do override, para as camadas se combinarem; como listas simples são substituídas por inteiro e não somadas, quem sobrepõe um idioma escreve a lista completa, e isso é documentado. O arquivo base é achado por `paths.templates_dir()`; sem ele, a checagem de qualificador é pulada com nota. O aviso dispara quando a frase tem um termo da lista como palavra inteira e nenhum dígito. **Rationale:** `templates/` já é empacotado no wheel, então não há mudança de empacotamento; o `team.toml` é o arquivo de customização versionado que já existe. **Trade-off:** frase com número em outra parte não avisa; aceito, porque o aviso não bloqueia.
- **ADR-11. Decisão:** no `plan.md`, `preflight tasks` aborta se alguma destas seções estiver vazia ou igual ao template: Summary, Technical context, Constitution check, Architecture decisions, Project structure changes, Phase breakdown; e se alguma linha da tabela do Constitution Check tiver a coluna Status vazia ou com o texto de template `PASS / FAIL / N/A`. As seções são achadas pelo título em inglês do template. **Rationale:** a skill `plan` já diz que linha em branco bloqueia `tasks`; hoje nada confere. **Trade-off:** plano com títulos traduzidos não é reconhecido e recebe um aviso, não um abort.
- **ADR-12. Decisão:** o teste de regressão do lint roda sobre cópias das specs e planos 0030 a 0035 guardadas em `tests/fixtures/spec_lint/` e exige zero abort. **Rationale:** Story 2, cenário 8; cópias congeladas não quebram quando uma spec antiga for editada. A simulação das regras sobre esses doze arquivos achou um único abort: `specs/0032-find-skills/spec.md`, Story 2, cenário 2, sem When. Por cl-4, esse cenário é corrigido na spec 0032 antes de a cópia ser congelada; a regra não muda. O Status `PASS (com task)` do plano 0030 passa, porque a regra só recusa célula vazia ou o texto literal do template. Três testes que varrem o repositório por termos removidos (`test_no_terse_references`, `test_no_dangling_removed_refs`, `test_frontend_design_attribution`) passam a ignorar `tests/fixtures/spec_lint/`, porque as cópias trazem esses termos de propósito. As cópias ficam sem links relativos; `tests/fixtures/` já está fora do markdownlint, e a pasta entra na exclusão do job de links. **Trade-off:** doze arquivos de fixture e uma linha alterada numa spec já implementada.
- **ADR-13. Decisão:** a suíte usa o formato nativo do `claude plugin eval` (`evals/<caso>/case.yaml` ou `prompt.md` com `graders/`), gerado com `claude plugin eval init --bare <nome>` e lido antes de escrever os casos. O que é do `aiadev` (arquivos cobertos por caso e mínimo de k) fica num arquivo separado, `evals/coverage.yaml`. **Rationale:** quando o plano foi escrito a página de referência do formato não tinha sido localizada; ela foi achada na implementação (`https://code.claude.com/docs/en/plugin-evals.md`, citada em `tests/fixtures/evals/README.md`). O `--help` local confirma os diretórios, `--runs`, `--json` e `--ablation`. Separar os metadados evita depender de o esquema aceitar chaves extras. **Trade-off:** dois arquivos por caso para manter em sincronia; `evals_check.py` falha se um caso não tiver entrada em `coverage.yaml` ou o contrário.
- **ADR-14. Decisão:** `scripts/evals_record.py` roda `claude plugin eval . --runs <n> --ablation none --trust-plugin --allow-tools <lista fixa no script> --max-cost-usd <teto> --threshold 0 --no-publish --json <arquivo>`, com n de pelo menos 5 (`--threshold 0` para que um caso com k menor que n não faça o comando sair com 1, e `--no-publish` para que o relatório, com prompts e veredictos, não seja publicado no claude.ai), e grava `evals/record.json` com, por caso, k, n, mínimo, data, versão do agente e o sha256 da concatenação dos arquivos cobertos mais os arquivos do próprio caso (prompt e graders), para que editar um caso também invalide o registro. Se o comando não existir, falhar ou parar pelo teto de custo (saída 2, resultado parcial), o script sai com erro e não grava nada. `scripts/evals_check.py --check` recalcula os hashes, compara com o registro e confere k ≥ mínimo; não chama o agente. O CI ganha um job que roda só o `--check`. **Rationale:** Story 3, cenários 1, 4 e 5; mesmo padrão de `scripts/instruction_budget.py --check`. `--ablation none` corta pela metade o custo de cada gravação; a comparação com e sem plugin fica disponível à mão. **Trade-off:** quem altera texto coberto e não tem acesso ao agente depende de o mantenedor regravar; isso vai para o `CONTRIBUTING.md`.
- **ADR-15. Decisão:** seis casos na primeira versão: disparo de `specify`, `plan`, `tasks` e `implement` (um cada), contradição plantada numa spec (revisor de spec) e teste enfraquecido num diff (revisor de código). O mínimo de k de cada caso é fixado depois da primeira gravação, como o k observado menos 1, nunca abaixo de 3 de 5. Caso que observar 2 de 5 ou menos na primeira gravação é corrigido ou retirado antes do merge; não entra com mínimo que já nasce violado. **Rationale:** Story 3, cenários 2, 3 e 6; a spec deixa a calibração para a primeira execução. **Trade-off:** os mínimos nascem do comportamento atual, não de uma meta.
- **ADR-16. Decisão:** o handler do OpenCode ganha `render_target` para o papel `agent` que remove a chave `tools` do frontmatter, e uma terceira nota em `install_notes()` dizendo que os agents são gravados sem restrição de ferramentas. O handler do Gemini não muda de comportamento; ganha `install_notes()` com uma nota dizendo que os agents com `tools` não são carregados pelo Gemini CLI. **Rationale:** cl-6 e cl-7; o OpenCode 1.18.30 recusa a configuração inteira quando `tools` é texto, e o Gemini CLI 0.46.0 só ignora o agent. **Trade-off:** no OpenCode os revisores deixam de ser só-leitura; converter a lista para o objeto do OpenCode exigiria um mapa de nomes de ferramenta para manter.
- **ADR-17. Decisão:** a derivação do manifesto do plugin do Claude Code passa a gravar `agents` como a lista dos arquivos `.md` de agent, sem o `README.md`, forma que o `claude plugin validate` do Claude Code 2.1.346 aceita. A saída do validador está em `docs/platform-compat.md` (T029). A chave omitida era a outra forma prevista; não há registro de ela ter sido testada no validador, e a lista foi a adotada. `src/aiadev/manifests.py` a deriva do diretório `agents/`. O manifesto do Cursor não muda (continua com `"./agents/"`): o defeito não foi demonstrado nele. `scripts/evals_record.py` recusa gravar quando o resultado traz `suite.plugins[].problem`. **Rationale:** cl-9; sem isso o plugin não carrega na versão atual e a suíte de evals não roda. **Trade-off:** um agent novo precisa entrar na lista; `aiadev manifests --check` já acusa a diferença.

## Project structure changes

```text
src/aiadev/platforms/antigravity.py          (new: handler)
src/aiadev/platforms/opencode.py             (modified: install_notes; render_target tira `tools` dos agents, ADR-16)
src/aiadev/platforms/gemini.py               (modified: install_notes, ADR-16; a instalação não muda)
src/aiadev/platforms/_frontmatter.py         (new: remoção de chaves de frontmatter usada por opencode, gemini e antigravity; pedido do review de branch, T031)
src/aiadev/manifests.py                      (modified: agents do plugin do Claude Code como lista de .md, ADR-17)
src/aiadev/commands/manifests.py             (modified: passa a lista de agents à derivação)
.claude-plugin/plugin.json                   (modified: regenerado pela derivação)
src/aiadev/platforms/cursor.py               (modified: install_notes)
src/aiadev/platforms/__init__.py             (modified: docstring cita o alvo e as funções opcionais)
src/aiadev/install_engine.py                 (modified: _PLATFORMS; role_supported em install() e _managed_roots; InstallReport.notes)
src/aiadev/commands/install.py               (modified: alias antigravity, texto de ajuda, impressão das notas)
src/aiadev/commands/sync.py                  (modified: click.Choice, _PLATFORM_AGENT_FILE, _detect_platform e seu texto de erro, impressão das notas)
src/aiadev/customization.py                  (sem mudança; ganha o primeiro chamador em spec_lint)
src/aiadev/spec_lint.py                      (new: lint de spec e de plano, funções puras)
src/aiadev/preflight.py                      (modified: chama o lint em plan e em tasks)
templates/lint/vague-qualifiers.toml         (new: listas en e pt-BR)
templates/_aiadev/team.toml                  (modified: exemplo comentado de [lint.vague_qualifiers])
evals/<caso>/...                             (new: seis casos no formato do claude plugin eval)
evals/coverage.yaml                          (new: arquivos cobertos e mínimo de k por caso)
evals/record.json                            (new: registro versionado)
scripts/evals_record.py                      (new: roda a suíte e grava o registro)
scripts/evals_check.py                       (new: --check determinístico para o CI)
.github/workflows/validate.yml               (modified: job evals-record-check; exclusão de tests/fixtures/spec_lint/ no job de links)
.gitignore                                   (modified: evals/results/)
tests/test_install_antigravity.py            (new)
tests/test_install_notes.py                  (new)
tests/test_install_e2e.py                    (modified: alvo antigravity)
tests/test_install_engine.py                 (modified: role_supported e notes)
tests/test_install_command_and_agent_roles.py (modified: lista de plataformas)
tests/test_mcp.py                            (modified: lista de plataformas, mcp_config.json)
tests/test_rules_paths.py                    (modified: lista de plataformas, trigger/globs)
tests/test_product_install_platforms.py      (modified: de 5 para 6 plataformas)
tests/test_install_opencode.py               (modified: agents sem `tools`, ADR-16)
tests/test_install_gemini.py                 (modified: layout fixado e nota, cenários 3 e 9)
tests/test_install_cursor.py                 (modified: caminhos inalterados, cenário 4)
tests/test_implementer_agent.py              (modified: agents instalados no OpenCode)
tests/test_manifests.py, test_manifests_command.py, test_manifests_in_sync.py (modified: ADR-17)
tests/test_platform_compat_doc.py            (new: forma do registro de compatibilidade)
tests/test_platform_frontmatter.py           (new: função compartilhada de frontmatter, T031)
specs/0032-find-skills/spec.md               (modified: When no cenário 2 da Story 2, cl-4)
tests/test_spec_lint.py                      (new)
tests/test_plan_lint.py                      (new)
tests/test_preflight_spec_lint.py            (new: integração com o preflight e AIADEV_PREFLIGHT=warn)
tests/fixtures/spec_lint/                    (new: cópias de spec.md e plan.md 0030-0035)
tests/fixtures/preflight/reference/plan.md   (modified: plano de referência preenchido, para passar no lint de plano)
tests/test_no_terse_references.py, test_no_dangling_removed_refs.py, test_frontend_design_attribution.py (modified: ignoram tests/fixtures/spec_lint/, ADR-12)
tests/fixtures/evals/                        (new: saída real do claude plugin eval, sem caminhos locais, e README)
tests/test_evals_check.py                    (new)
tests/test_evals_record.py                   (new: comando ausente, sem registro parcial)
docs/platform-compat.md                      (new: registro por alvo)
specs/0038-post-radar-evolution/             (new: spec, plan, tasks, radar-2026-12, deferred-phases, .review-log.jsonl)
tests/test_interop_docs.py                   (modified: linha do Antigravity na tabela de paths)
docs/README.opencode.md                      (modified: versão conferida, /aia/<nome>, regras)
docs/customization.md                        (modified: [lint.vague_qualifiers])
docs/pipeline-reference.md                   (sem mudança: o teste de drift não exigiu)
docs/articles/preflight.md                   (modified: lint de conteúdo em plan e tasks)
docs/agent-skills-interop.md                 (modified: linha do Antigravity na tabela de paths)
README.md                                    (modified: listas de alvos nas linhas 37 e 149-150; alvo antigravity; Gemini como legado; Cursor/Grok Build)
CONTRIBUTING.md                              (modified: quando e como regravar os evals)
CHANGELOG.md                                 (modified: [Unreleased], com a mudança de comportamento do preflight)
```

Nada é removido. `gemini-extension.json` e `GEMINI.md` ficam como estão, e o que `src/aiadev/platforms/gemini.py` instala não muda (Story 1, cenários 3 e 9); o handler só ganha a nota de instalação do ADR-16.

## Phase breakdown

> Each phase is a checkpoint; order matters across phases. Dentro das fases 2, 3 e 4 os itens estão na ordem em que dependem um do outro.

### Phase 1 — Alvo Antigravity e notas de instalação

- `role_supported` e `InstallReport.notes` no motor, com teste (ADR-2, ADR-4). Vem antes dos demais itens da fase.
- Handler `antigravity` com `resolve_target`, `iter_preset_artifacts`, `render_target`, `user_scope_supported` e `role_supported`, pelos ADR-1 a ADR-3. Cobre Story 1, cenários 6 e 8.
- Registro do alvo em `install_engine`, `install` e `sync` (ADR-7) e nos testes que fixam a lista de plataformas; teste end-to-end de instalar, sincronizar e remover. Cobre Story 1, cenários 5, 7 e 9.
- `install_notes()` em `antigravity`, `opencode` e `cursor`, impresso pelo `aiadev install` e pelo `aiadev sync` (ADR-4 a ADR-6). Cobre Story 1, cenários 2 e 8.
- Depois da conferência da fase 2: agents do OpenCode gravados sem `tools` e nota de instalação no Gemini (ADR-16, cl-6 e cl-7). Cobre Story 1, cenário 2.

### Phase 2 — Registro de compatibilidade

- `docs/platform-compat.md` com uma linha por alvo: versão, data, o que foi exercitado, resultado, comando e saída. Cobre Story 1, cenários 1 a 4.
- Conferência à mão, com o agente real, de Claude Code, OpenCode e Gemini CLI, que já estão nesta máquina. Por cl-8, as de Claude Code e Gemini CLI ficam parciais, com o motivo escrito no registro.
- Codex e Cursor (Grok Build) não estão instalados: por cl-5, a linha de cada um diz "não conferido no agente real" e cita a fonte oficial lida.
- **Condição de saída da fase:** a cl-5 pedia a conferência do Antigravity no agente real; a cl-10 a dispensou. A linha do Antigravity diz "não conferido no agente real" e cita a documentação oficial lida.
- Atualização de `README.md` e `docs/README.opencode.md` com o que a conferência mostrou.

### Phase 3 — Lint de spec e de plano

- Correção do cenário sem When na spec 0032 e congelamento das fixtures (cl-4, ADR-12).
- `spec_lint` com as quatro regras da spec e as regras do plano, cada uma com teste próprio (ADR-8, ADR-9, ADR-11). Cobre Story 2, cenários 1, 2 e 4.
- Lista de qualificadores, resolução em camadas e pulo por idioma (ADR-10). Cobre Story 2, cenários 3, 5 e 6.
- Ligação ao `preflight` e comportamento sob `AIADEV_PREFLIGHT=warn`. Cobre Story 2, cenário 7.
- Fixtures 0030 a 0035 com zero abort (ADR-12). Cobre Story 2, cenário 8.

### Phase 4 — Evals de comportamento

- Ler o formato com `claude plugin eval init --bare` e escrever os seis casos e `evals/coverage.yaml` (ADR-13, ADR-15). Cobre Story 3, cenários 2, 3 e 6.
- `scripts/evals_check.py` e o job de CI (ADR-14). Cobre Story 3, cenário 4.
- `scripts/evals_record.py`, incluindo a saída limpa quando o comando não existe (ADR-14). Cobre Story 3, cenários 1 e 5.
- Manifesto do plugin do Claude Code aceito pelo validador, sem o que a suíte não roda (ADR-17, cl-9).
- Primeira gravação de `evals/record.json` na máquina do mantenedor e fixação dos mínimos. Consome uso pago do agente; só roda com o aceite do mantenedor.

### Phase 5 — Documentação e fechamento

- `CHANGELOG.md`, `CONTRIBUTING.md` e `docs/customization.md`. `docs/pipeline-reference.md` não mudou: o teste de drift não pediu.
- Depois do review de branch (T031): o lint ignora blocos cercados por crases e usa a lista do subtag primário do idioma; os testes do registro deixam de depender de `[Unreleased]`; a remoção de chaves de frontmatter vira uma função só; ida e volta do Antigravity em escopo de usuário coberta por teste.
- Depois do `analyze` (cl-11): `docs/articles/preflight.md` e `docs/agent-skills-interop.md` atualizados, a saída do `claude plugin validate` anexada ao registro de compatibilidade e os asserts que faltavam nos cenários 8 da Story 1 e 6 da Story 2.
- `scripts/instruction_budget.py --check`, `aiadev validate`, `aiadev doctor`, `aiadev manifests --check` e a suíte completa verdes.

## Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| Formato do Antigravity lido só na documentação (cl-10 dispensou a conferência no agente real) | Med | Med | Caminhos isolados num handler de um arquivo, fáceis de corrigir; o registro de compatibilidade e o README dizem que o alvo não foi conferido no agente |
| Lint aborta em spec legítima de projeto consumidor | Med | Med | Fixtures 0030-0035; qualificador vago só avisa; `AIADEV_PREFLIGHT=warn` rebaixa; nota de mudança de comportamento no CHANGELOG |
| Formato de `case.yaml` diferente do esperado | Med | Low | Primeira tarefa da fase 4 é gerar o molde com o próprio comando; metadados do `aiadev` ficam em arquivo separado |
| "k de n" oscila e o CI bloqueia PR sem regressão real | Med | Med | Mínimo = observado menos 1, nunca abaixo de 3 de 5; o CI não roda agente, só confere o registro |
| Custo da gravação dos evals | Med | Low | `--ablation none`, seis casos, n = 5; `--max-cost-usd` no script; gravação só com aceite |
| `.agents/skills/` duplicando skills para quem instala dois alvos | Low | Low | Nota de instalação e linha no registro |
| Conflito com a spec 0036 em `src/aiadev/preflight.py` | Med | Low | O lint mora em módulo próprio; no `preflight.py` entram poucas linhas de chamada |

## Complexity tracking

> Required when any row is `FAIL`.

| Article waived | Reason | Alternatives considered | Reviewer |
| --- | --- | --- | --- |
| nenhum | nenhuma linha FAIL no Constitution Check | — | — |

## Hand-off to `tasks`

Next skill: `tasks`. Before hand-off: Constitution Check fully populated (no blank rows), Complexity tracking filled or justified empty, structure delta accurate.
