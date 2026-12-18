# Registro de compatibilidade dos alvos

Este registro diz, para cada agente que o `aiadev install` atende, em qual
versão a instalação do preset `lean` foi conferida, o que foi exercitado e o
que foi visto. Ele existe para quem usa o framework fora do Claude Code saber
se as skills, os comandos e os agents instalados são carregados pela versão do
seu agente.

Regras de leitura:

- "Conferido" quer dizer que o agente real, na versão da coluna, foi aberto
  num diretório temporário com o preset instalado e o resultado foi observado.
- "não conferido no agente real" quer dizer que o agente não estava nesta
  máquina; a linha cita a fonte oficial lida e o que o `aiadev install` grava,
  e isso não é verificação do agente (spec 0038, cl-5).
- O Antigravity também não foi conferido no agente real: o mantenedor
  dispensou essa conferência (spec 0038, cl-10). A linha traz a documentação
  oficial lida e o que o `aiadev install` grava.
- Todas as conferências abaixo foram feitas em 2026-12-12 com o
  `aiadev install --preset lean --platform <alvo> --non-interactive --vars
  PROJECT_NAME=<nome>` num diretório vazio.

## Registro

| Alvo | Versão do agente | Data | O que foi exercitado | Resultado | Evidência |
| --- | --- | --- | --- | --- | --- |
| Claude Code | 2.1.346 | 2026-12-12 | Skill `specify` pelo nome, comandos `aia:*` e agent `implementer` na sessão headless; arquivo de instruções. | conferência parcial: skills, comandos e agents carregados. A leitura do `CLAUDE.md` não é observável via `claude -p` nesta máquina (nem um `CLAUDE.md` de controle entra no contexto); ficou fora da conferência (cl-8). | [Evidência: Claude Code](#claude-code) |
| Codex | não instalado nesta máquina | 2026-12-12 | Nada no agente; leitura da documentação oficial e do que o `aiadev install` grava. | não conferido no agente real. Documentação: o Codex lê `AGENTS.md`. | <https://developers.openai.com/codex> e [Evidência: Codex](#codex) |
| Cursor | não instalado nesta máquina (o produto agora se chama Grok Build) | 2026-12-12 | Nada no agente; leitura da documentação oficial e do que o `aiadev install` grava. | não conferido no agente real. Mudança de nome para Grok Build confirmada na fonte: `cursor.com/docs` redireciona para `docs.grok.com/build/`; `.cursor/rules`, `.cursor/skills` e `.cursor/agents` seguem documentados e `.cursor/commands` não. | <https://docs.grok.com/build/> e [Evidência: Cursor](#cursor) |
| OpenCode | 1.18.30 | 2026-12-12 | Instalação completa: agents, configuração, skills e comandos listados pelo agente; uma sessão headless com `AGENTS.md`. | Conferido, depois da correção do handler (cl-6). A primeira conferência, no mesmo dia, falhou: o OpenCode recusava a configuração inteira por causa do `tools` dos agents revisores. O handler agora grava os agents sem `tools`; na instalação completa o OpenCode lista os 4 agents, resolve 16 comandos `aia/<nome>`, lê o `AGENTS.md` e encontra a skill `specify`. Invocar um agent com `model: sonnet`: não exercitado. | [Evidência: OpenCode](#opencode) |
| Gemini CLI | 0.46.0 | 2026-12-12 | Descoberta de skills e agents pelo agente (`gemini skills list`); tentativa de sessão headless. | conferência parcial: só a descoberta de skills e agents foi observada, porque o produto recusa a sessão headless de conta individual (`IneligibleTierError`); a leitura de `GEMINI.md`/`AGENTS.md` pelo modelo e os comandos não foram observados (cl-8). Skills encontradas (16 do projeto, `specify` incluída). Os três agents que declaram `tools` não carregam (ele espera lista); a instalação não muda e a limitação é declarada pela nota do `aiadev install` (cl-7). Produto em transição: o acesso gratuito e Google AI Pro/Ultra passou ao Antigravity CLI em 2026-06-18 e o Gemini CLI segue mantido para fluxos enterprise do Gemini Code Assist. | <https://github.com/google-gemini/gemini-cli> e [Evidência: Gemini CLI](#gemini-cli) |
| Antigravity | `agy` não instalado nesta máquina | 2026-12-12 | Nada no agente; leitura da documentação oficial e do que o `aiadev install` grava. | não conferido no agente real (conferência dispensada pelo mantenedor, spec 0038, cl-10); caminhos lidos na documentação oficial e cobertos pelos testes de instalação. | <https://antigravity.google/docs/rules/>, <https://antigravity.google/docs/skills/>, <https://antigravity.google/docs/subagents/>, <https://antigravity.google/docs/mcp/> e [Evidência: Antigravity](#antigravity) |

## Evidência

Nos comandos abaixo, `<tmp>` é o diretório temporário do teste e `~` é o
diretório do usuário. Cada diretório de teste foi criado vazio e só recebeu o
que o `aiadev install` grava.

### Claude Code

Conferência parcial (cl-8): skills, comandos e agents foram confirmados; a
leitura do `CLAUDE.md` não é observável via `claude -p` nesta máquina, como
mostra o fim desta seção, e por isso ficou fora da conferência.

Instalação:

```bash
aiadev install --preset lean --platform claude-code --non-interactive \
  --vars PROJECT_NAME=compat-claude-code --project-root <tmp>/claude-code
```

Layout gravado: `.claude/{agents,commands,rules,skills}`, `.mcp.json`,
`AGENTS.md`, `CLAUDE.md` (um ponteiro de uma linha para `AGENTS.md`).

Versão:

```text
$ claude --version
2.1.346 (Claude Code)
```

Sessão headless dentro do diretório do teste, com
`--setting-sources project` (só a configuração do projeto, para o resultado
não vir das skills globais do usuário) e
`--output-format stream-json --verbose`. O evento `system/init` do agente
lista o que ele carregou:

```text
cwd    <tmp>/claude-code
agents ['claude', 'claude-code-guide', 'code-reviewer', 'Explore', 'general-purpose',
        'implementer', 'Plan', 'plan-document-reviewer', 'spec-document-reviewer', ...]
skills ['analyze', 'checklist', 'clarify', 'constitution', 'design', 'find-skills',
        'finishing-a-branch', 'implement', 'plan', 'product', 'requesting-code-review',
        'specify', 'systematic-debugging', 'task-context', 'tasks',
        'test-driven-development', ...]
slash_commands ['analyze', ..., 'specify', ..., 'aia:analyze', 'aia:checklist',
        'aia:clarify', 'aia:constitution', 'aia:design', 'aia:finishing-a-branch',
        'aia:implement', 'aia:lang', 'aia:plan', 'aia:product', ... 'aia:sync', ...]
```

Resposta do agente à pergunta sobre a skill `specify`:

```text
Is a skill named exactly `specify` available? Yes. There's also a separate skill named `aia:specify`.
```

Arquivo de instruções. A primeira pergunta ao agente, sem ferramentas, pediu o
primeiro título do `CLAUDE.md` ou `AGENTS.md` que ele recebeu na partida:

```text
1) I can't quote one: no CLAUDE.md or AGENTS.md content was given to me at startup, so I have no heading to cite.
```

Para saber se isso é do preset ou do ambiente, o mesmo pedido foi repetido num
diretório de controle com só um `CLAUDE.md` de duas linhas (`# CONTROL-HEADING-7731`),
fora do `aiadev`, e também com variáveis `CLAUDE_CODE_*` de sessão removidas:

```text
None. I wasn't given any CLAUDE.md file at startup, so there's no heading to quote.
None. No CLAUDE.md was loaded into my context at startup.
```

Pedindo que o agente leia os arquivos com a ferramenta `Read`, ele os acha
(`./CLAUDE.md` começa por `# AGENTS.md` e `./AGENTS.md` por
`# compat-claude-code — lean preset`). Conclusão: skills, comandos e agents do
preset são carregados; se o `CLAUDE.md` entra no contexto de partida não pôde
ser confirmado em modo headless nesta máquina, porque nem o arquivo de
controle entrou. A conferência do arquivo de instruções precisa de uma sessão
interativa.

Manifesto do plugin (cl-9, task T027). O Claude Code 2.1.346 rejeitava o
manifesto `.claude-plugin/plugin.json` da época, que trazia
`"agents": "./agents/"`, com a mensagem "must end with .md": ele espera uma
lista de arquivos `.md`, e não um diretório. Por isso recusava carregar o
plugin e rodar a suíte de evals. A derivação do manifesto
(`src/aiadev/manifests.py`) agora grava a lista dos arquivos de agent, sem o
`agents/README.md`:

```json
"agents": [
  "./agents/code-reviewer.md",
  "./agents/implementer.md",
  "./agents/plan-document-reviewer.md",
  "./agents/spec-document-reviewer.md"
]
```

O manifesto do Cursor não mudou: o defeito não foi demonstrado nele.

O comando local `claude plugin validate .`, rodado na raiz do repositório em
2026-12-12 com o Claude Code 2.1.346 (sai com código 0), mostra os quatro
agents e passa com avisos. O caminho do repositório está trocado por
`<repo>`. Os avisos abaixo já existiam e não são tratados nesta spec: o
`CLAUDE.md` na raiz do plugin, o `agents/README.md` sem frontmatter e a falta
de ícone.

```text
Validating marketplace manifest: <repo>/.claude-plugin/marketplace.json

Validating plugin: <repo>/CLAUDE.md

⚠ Found 1 warning:

  ❯ root: CLAUDE.md at the plugin root is not loaded as project context. To ship context with your plugin, use a skill (skills/<name>/SKILL.md) instead.

Validating agent: <repo>/agents/README.md

⚠ Found 1 warning:

  ❯ frontmatter: No frontmatter block found. Add YAML frontmatter between --- delimiters at the top of the file to set description and other metadata.

Provides:

  ❯ skills: ai-augmented-developer:analyze
  ❯ skills: ai-augmented-developer:checklist
  ❯ skills: ai-augmented-developer:clarify
  ❯ skills: ai-augmented-developer:constitution
  ❯ skills: ai-augmented-developer:design
  ❯ skills: ai-augmented-developer:find-skills
  ❯ skills: ai-augmented-developer:finishing-a-branch
  ❯ skills: ai-augmented-developer:implement
  ❯ skills: ai-augmented-developer:plan
  ❯ skills: ai-augmented-developer:product
  ❯ skills: ai-augmented-developer:requesting-code-review
  ❯ skills: ai-augmented-developer:specify
  ❯ skills: ai-augmented-developer:systematic-debugging
  ❯ skills: ai-augmented-developer:task-context
  ❯ skills: ai-augmented-developer:tasks
  ❯ skills: ai-augmented-developer:test-driven-development
  ❯ commands: ai-augmented-developer:analyze
  ❯ commands: ai-augmented-developer:checklist
  ❯ commands: ai-augmented-developer:clarify
  ❯ commands: ai-augmented-developer:constitution
  ❯ commands: ai-augmented-developer:design
  ❯ commands: ai-augmented-developer:finishing-a-branch
  ❯ commands: ai-augmented-developer:implement
  ❯ commands: ai-augmented-developer:lang
  ❯ commands: ai-augmented-developer:plan
  ❯ commands: ai-augmented-developer:product
  ❯ commands: ai-augmented-developer:requesting-code-review
  ❯ commands: ai-augmented-developer:specify
  ❯ commands: ai-augmented-developer:sync
  ❯ commands: ai-augmented-developer:systematic-debugging
  ❯ commands: ai-augmented-developer:tasks
  ❯ commands: ai-augmented-developer:test-driven-development
  ❯ agents: ai-augmented-developer:code-reviewer
  ❯ agents: ai-augmented-developer:implementer
  ❯ agents: ai-augmented-developer:plan-document-reviewer
  ❯ agents: ai-augmented-developer:spec-document-reviewer

Hosts not read for: skills (16), commands (16)

Plugin directory checks for <repo>. The plugin directory is the catalog that plugins are submitted to; this is a subset of what it runs.

⚠ Found 1 plugin directory warning:

  ❯ .claude-plugin/plugin.json icon: No icon (ICON_MISSING). No icon found in the plugin. The validator looked for `icon` in plugin.json and for a file at .claude-plugin/icon.png or .svg, assets/icon.png or .svg, or a similar path.
    Fix: Add a square PNG to the plugin folder at .claude-plugin/icon.png, or set `icon` in plugin.json to the path of a square PNG or JPEG in the plugin: 512 to 2048 px on each side, under 2 MB. SVG and WebP are not accepted. That file may become the listing icon only once: the first time the plugin is saved or submitted in the developer portal. Adding or changing it later does not change the icon.

About these checks:

  ❯ This folder also holds a marketplace manifest. The plugin directory treats such a folder as a plugin, so these checks cover only the plugin in this folder. To check another plugin that the marketplace lists, run validate on that plugin's folder.

These plugin directory checks do not change the result below.

The directory also runs a safety scan and a policy review that this command does not.

✔ Validation passed with warnings
```

### Codex

O Codex não está instalado nesta máquina (`which codex` não acha o
executável). Fonte oficial lida: <https://developers.openai.com/codex>; o
Codex lê `AGENTS.md`.

O que o `aiadev install` grava (não é verificação do agente):

```bash
aiadev install --preset lean --platform codex --non-interactive \
  --vars PROJECT_NAME=compat-codex --project-root <tmp>/codex
```

```text
.codex/{agents,commands,config.toml,rules,skills}
AGENTS.md
```

### Cursor

O Cursor (agora Grok Build) não está instalado nesta máquina (`which cursor`
não acha o executável). Fontes oficiais lidas em 2026-12-12:

- `cursor.com/docs` redireciona para <https://docs.grok.com/build/>, que é a
  fonte da mudança de nome para Grok Build. Nenhum nome muda no código do
  `aiadev`; o alvo continua `cursor`.
- Regras (`.cursor/rules`, `.mdc`): <https://docs.grok.com/build/agents-window/rules>
- Skills (`.cursor/skills`): <https://docs.grok.com/build/agents-window/skills>
- Agents (`.cursor/agents`): <https://docs.grok.com/build/agents-window/subagents>
- `.cursor/commands` não é mais documentado.

O que o `aiadev install` grava (não é verificação do agente):

```bash
aiadev install --preset lean --platform cursor --non-interactive \
  --vars PROJECT_NAME=compat-cursor --project-root <tmp>/cursor
```

```text
.cursor/{agents,commands,mcp.json,rules,skills}
AGENTS.md
warning: .cursor/commands is legacy in Grok Build (the former Cursor) and is no
longer documented; skills, rules and agents under .cursor/ are still read.
```

### OpenCode

Conferido em 2026-12-12 com o OpenCode 1.18.30, na instalação completa do
preset `lean` (sem retirar nenhum artefato).

Histórico. A primeira conferência, no mesmo dia, com o layout anterior do
handler, falhou. O handler gravava os agents revisores com `tools: Read, Glob,
Grep` (texto), e o OpenCode recusava a configuração inteira, de modo que
nenhum comando rodava:

```text
Error: Configuration is invalid at <tmp>/opencode/.opencode/agents/plan-document-reviewer.md
↳ Expected object | undefined, got "Read, Glob, Grep" tools
```

Correção (spec 0038, cl-6, task T025): o handler do OpenCode grava os agents
sem o campo `tools`, e a perda da restrição de só-leitura dos revisores
passou a ser nota de instalação. A conferência abaixo foi refeita com o código
corrigido.

Instalação:

```bash
aiadev install --preset lean --platform opencode --non-interactive \
  --vars PROJECT_NAME=Demo --project-root <tmp>/opencode
```

Layout gravado: `.opencode/{agents,commands,rules,skills}`, `AGENTS.md`,
`opencode.json`. Avisos do `aiadev install`:

```text
warning: .opencode/rules/ is not read automatically by OpenCode. List the files
in the `instructions` array of opencode.json, for example "instructions":
[".opencode/rules/*.md"].
warning: Commands live in a subdirectory, so they are invoked as `/aia/<name>`,
not `/aia:<name>`.
warning: Agents are written without the `tools` field because OpenCode rejects
the Claude Code list format and refuses the whole configuration, so reviewer
agents are not restricted to read-only tools on OpenCode.
```

Versão e agents, dentro do diretório do teste (`grep tools` nos quatro
arquivos de `.opencode/agents/` não acha nada):

```text
$ opencode --version
1.18.30
$ opencode agent list   # agents embutidos do OpenCode omitidos
code-reviewer (all)
implementer (all)
plan-document-reviewer (all)
spec-document-reviewer (all)
```

A configuração resolve sem erro. Os comandos foram só listados; invocar um
comando não foi exercitado. `opencode debug config` traz os quatro
agents e as chaves de `command`, 16 comandos:

```text
aia/analyze, aia/checklist, aia/clarify, aia/constitution, aia/design,
aia/finishing-a-branch, aia/implement, aia/lang, aia/plan, aia/product,
aia/requesting-code-review, aia/specify, aia/sync, aia/systematic-debugging,
aia/tasks, aia/test-driven-development
```

`opencode debug skill` lista as 16 skills do projeto. Doze vêm de
`<tmp>/opencode/.opencode/skills/` (entre elas `checklist`, `implement`,
`product`, `tasks`). As outras quatro (`analyze`, `clarify`, `plan`,
`specify`) aparecem com o caminho `~/.agents/skills/ai-augmented-developer/`,
a instalação global do próprio usuário, que tem o mesmo nome e vence a do
projeto: isso é sombreamento por instalação global, não defeito do handler.

Uma sessão headless. O modelo padrão da máquina (`moonshotai/kimi-k3`) está
fora de linha (`410 Gone`, fim de vida em 2026-10-15), então a execução usou o
modelo gratuito `opencode/deepseek-v4.1-flash-free` por flag, sem mexer na
configuração global, sem flag de permissão e com timeout de 180 s. O pedido
foi, sem modificar arquivos, citar o primeiro título das instruções do projeto
carregadas e dizer se há uma skill chamada `specify`:

```text
$ opencode run -m opencode/deepseek-v4.1-flash-free "<pedido>"
> build · deepseek-v4.1-flash-free
1. `# Demo — lean preset`
2. Yes
```

O título citado é o primeiro do `AGENTS.md` instalado, e `specify` foi
encontrada. Nenhum arquivo do projeto foi alterado pela sessão. Não
exercitado: invocar um agent (por exemplo `implementer`, com `model: sonnet`)
numa sessão; só a listagem dos agents foi observada.

Fontes oficiais: <https://opencode.ai/docs/rules/> (lê `AGENTS.md`, não lê
`.opencode/rules/`), <https://opencode.ai/docs/skills/>,
<https://opencode.ai/docs/commands/> (caminho aninhado vira `/aia/<nome>`).

### Gemini CLI

Conferência parcial (cl-8): só a descoberta de skills e agents foi observada.
O produto recusa a sessão headless de uma conta individual
(`IneligibleTierError`), então a leitura de `GEMINI.md` e `AGENTS.md` pelo
modelo e os comandos não foram observados.

Instalação:

```bash
aiadev install --preset lean --platform gemini --non-interactive \
  --vars PROJECT_NAME=compat-gemini --project-root <tmp>/gemini
```

Layout gravado: `.gemini/{agents,commands,rules,settings.json,skills}`,
`AGENTS.md`, `GEMINI.md`.

Versão e sessão headless:

```text
$ gemini --version
0.46.0
$ gemini -p "<pergunta>"
Error authenticating: IneligibleTierError: This client is no longer supported for Gemini Code Assist for individuals. To continue using Gemini, please migrate to the Antigravity suite of products: https://antigravity.google
  reasonCode: 'UNSUPPORTED_CLIENT'
exit code 55
```

A conta desta máquina é pessoal, e o produto recusa o cliente antes de
qualquer resposta; por isso a leitura de `GEMINI.md` e `AGENTS.md` pelo modelo
não foi observada. Sem login e sem mexer na configuração global, o que o
próprio agente descobre no projeto foi conferido com `gemini skills list`
(que não precisa de modelo), com a variável `GEMINI_CLI_TRUST_WORKSPACE=true`
só nesse processo, porque sem ela o Gemini ignora o projeto
("Skipping project agents due to untrusted folder"):

```text
$ GEMINI_CLI_TRUST_WORKSPACE=true gemini skills list
Agent loading error: Failed to load agent from <tmp>/gemini/.gemini/agents/code-reviewer.md: Validation failed: Agent Definition:
(Local Agent) tools: Expected array, received string
Agent loading error: Failed to load agent from <tmp>/gemini/.gemini/agents/plan-document-reviewer.md: ...
Agent loading error: Failed to load agent from <tmp>/gemini/.gemini/agents/spec-document-reviewer.md: ...
Discovered Agent Skills:
specify [Enabled]
  Description: Turn a natural-language demand into a numbered spec.md under specs/<NNNN-slug>/. ...
  Location:    <tmp>/gemini/.gemini/skills/specify/SKILL.md
```

As 16 skills do projeto (`analyze` a `test-driven-development`) aparecem com
o caminho em `<tmp>/gemini/.gemini/skills/`. Os agents `code-reviewer`,
`plan-document-reviewer` e `spec-document-reviewer` não carregam; o
`implementer` (sem `tools`) não gerou erro. A instalação do Gemini não muda
(spec 0038, cenário 9); a limitação é declarada pela nota de instalação do
alvo (cl-7). Os comandos em
`.gemini/commands/aia/` não têm listagem sem modelo e não foram conferidos.

Estado do produto, fonte primária (README do repositório, lido em
2026-12-12): o acesso gratuito individual e o do Google AI Pro/Ultra passou ao
Antigravity CLI em 2026-06-18, e o Gemini CLI fica "maintained for enterprise
Gemini Code Assist workflows on Google Cloud":
<https://github.com/google-gemini/gemini-cli>. O erro acima, do próprio
agente, diz o mesmo para contas individuais. O alvo `gemini` continua
instalando como antes (spec 0038, Story 1, cenário 9); nada é migrado.

### Antigravity

O `agy` não está instalado nesta máquina (`which agy` não acha o
executável) e o alvo não foi conferido no agente real: o mantenedor dispensou
essa conferência (spec 0038, cl-10). Documentação oficial lida em 2026-12-12
para os caminhos:
<https://antigravity.google/docs/rules/>,
<https://antigravity.google/docs/skills/>,
<https://antigravity.google/docs/subagents/> e
<https://antigravity.google/docs/mcp/>.

O que o `aiadev install` grava (não é verificação do agente):

```bash
aiadev install --preset lean --platform antigravity --non-interactive \
  --vars PROJECT_NAME=compat-antigravity --project-root <tmp>/antigravity
```

```text
.agents/{agents,mcp_config.json,rules,skills}
AGENTS.md
note: role='command' skipped: not supported by platform 'antigravity'
```

O que sustenta o alvo hoje são a documentação oficial acima e os testes de
instalação (`tests/test_install_antigravity.py`). Se o comportamento do agente
diferir da documentação, a correção é no handler `antigravity`.

## Limitações conhecidas

Declaradas pelos handlers e impressas pelo `aiadev install` do alvo:

- OpenCode: `.opencode/rules/` não é lido automaticamente; liste os arquivos
  no array `instructions` do `opencode.json`, por exemplo
  `"instructions": [".opencode/rules/*.md"]`.
- OpenCode: os comandos ficam em subdiretório e são chamados como
  `/aia/<nome>`, não `/aia:<nome>`.
- OpenCode: os agents são gravados sem o campo `tools`, porque o OpenCode
  recusa o formato de lista do Claude Code e a configuração inteira; os
  agents revisores não ficam restritos a ferramentas de só-leitura no
  OpenCode.
- Cursor (Grok Build): `.cursor/commands` é legado e não é mais documentado;
  skills, regras e agents sob `.cursor/` continuam lidos.
- Antigravity: não há diretório de comandos, então comandos não são
  instalados; cada skill é chamada como `/<nome-da-skill>`.
- Antigravity: `.agents/skills/` também é lido por outros agentes (OpenCode,
  Cursor/Grok Build); instalar dois alvos no mesmo projeto mostra as skills
  duas vezes.
- Antigravity: os agents são gravados sem `tools` e `model`, porque o
  Antigravity usa nomes próprios de ferramentas e modelos.
- Gemini CLI: os agents que declaram `tools` (os agents revisores) não são
  carregados pelo Gemini CLI, que espera uma lista e os ignora; skills e
  comandos não são afetados.
- Níveis do `implement` (`barato`, `intermediário`, `capaz`): só o Claude Code
  os converte em modelo, pelo parâmetro `model` da chamada `Agent`. Em
  Antigravity, Codex, Gemini CLI e OpenCode o nível é recomendação textual no
  despacho. O nível não altera o agent instalado: esses alvos mantêm o
  `model: sonnet` do agent de origem (o Antigravity o remove, junto com
  `tools`). O efeito desse valor em Codex, Gemini CLI e OpenCode não foi
  conferido no agente real, e o mapeamento nível→modelo desses alvos fica
  para essa conferência (cl-1). A tabela está em
  `skills/implement/references/model-tiers.md`.

Conferências parciais (cl-8):

- Gemini CLI 0.46.0: só a descoberta de skills e agents foi observada; o
  produto recusa a sessão headless de conta individual
  (`IneligibleTierError`); a conferência com modelo só seria possível com
  uma conta elegível (o README cita fluxos enterprise do Gemini Code Assist).
- Claude Code 2.1.346: skills, comandos e agents confirmados; a leitura do
  `CLAUDE.md` não é observável via `claude -p` nesta máquina e fica por
  conferir em sessão interativa.

Observado na conferência e que não é defeito do handler:

- Sombreamento: skills do mesmo nome instaladas globalmente pelo usuário em
  `~/.agents/skills/` vencem as do projeto no OpenCode (4 de 16 nesta
  máquina).
