# Feature specification: Plugin do Orca para acompanhar as specs do aiadev

> Produced by `specify`. **What** and **why** only; planning and code belong in `plan.md` and `tasks.md`.

**Branch:** `feature/0037-orca-spec-explorer`
**Created:** 2026-12-11
**Status:** Draft <!-- Draft | In review | Approved | Implemented -->
**Spec ID:** 0037 <!-- auto-incrementing integer -->
**Language:** pt-BR <!-- BCP-47 tag; downstream artifacts use it. -->
**UI:** yes <!-- yes if the feature adds or changes screens -->

---

<!-- section: Problem -->
## Problem

Quem conduz uma feature do aiadev no [Orca](https://onorca.dev) (app de desktop que roda vários agentes de código lado a lado, cada um em seu worktree) não tem como ver o estado das specs dentro dele. O estado vive em três arquivos Markdown por feature (`spec.md`, `plan.md`, `tasks.md`), e o que o supervisor quer saber de relance (em que etapa do pipeline está, quantas tasks faltam, se há pergunta de clarificação aberta) obriga a abrir os arquivos e reler, ou a confiar no relato do agente. A extensão VS Code (spec 0012) resolveu isso para quem usa o VS Code; no Orca, que é onde o agente de fato roda, não existe equivalente.

O Orca tem um sistema de plugins próprio (manifesto `orca-plugin.json`, painéis na barra lateral direita, worker Node), então a lacuna é preenchível sem tocar no Orca. Quem sente: o desenvolvedor que supervisiona o agente no Orca e o tech lead que acompanha várias features em worktrees paralelos.

<!-- section: Reconnaissance -->
## Reconnaissance

- **Extensão VS Code (comportamento de referência)** — entry: `vscode-extension/src/extension.ts` · auth: none · integration: `buildSpecModels` em `vscode-extension/src/model/aggregate.ts`; a árvore em `vscode-extension/src/views/specTreeProvider.ts` mostra estado do pipeline, rollup de tasks, marcadores de clarificação e destaque da branch atual (`vscode-extension/README.md`).
- **Parsers de spec, plan e tasks** — entry: `vscode-extension/src/parser/spec.ts` · auth: none · integration: `vscode-extension/src/parser/tasks.ts`, `vscode-extension/src/parser/clarifications.ts`, `vscode-extension/src/model/pipelineState.ts` (derivação de 5 estados); os formatos lidos vêm de `templates/spec-template.md` e `templates/tasks-template.md`. As funções são puras e recebem um `FileSystem` injetado (`vscode-extension/src/io/filesystem.ts`), sem dependência do módulo `vscode` nos parsers e no modelo.
- **Pipeline de release da extensão (precedente de distribuição)** — entry: `.github/workflows/vscode-extension.yml` · auth: none · integration: `vscode-extension/package.json` (publisher, scripts `lint`, `typecheck`, `test:unit`, `package`); tags `vscode-extension-v*` disparam o release; fixtures de teste em `vscode-extension/test/fixtures`.

**Superfície externa: Orca (inspecionada nesta sessão, não é arquivo deste repositório).** Fonte: documentação em github.com/stablyai/orca, `docs/reference/plugin-authoring.md`, `plugin-manifest.md` e `plugin-host-api.md` (host API 1.10), e o Orca 1.4.x instalado nesta máquina (`~/Library/Application Support/orca/plugins`, com dois plugins de tema oficiais como exemplo de manifesto v2).

- Manifesto `orca-plugin.json` v2 com `execution` em quatro perfis (`data`, `declarative`, `sandboxed-ui`, `trusted-worker`). Só `trusted-worker` roda código Node com acesso ao disco; painel em frame isolado e sem rede, que fala com o worker por `plugin.request`.
- Métodos de host relevantes, todos chamáveis só pelo worker: `workspace.list` (devolve `path`, `branch` e `hostId` de cada workspace), `workspace.readContext` (workspace em foco), `editor.open` (recebe `workspaceId` e `path`, **sem número de linha**; exige a capability `workspace:write`). Evento `workspace.changed` avisa troca de foco.
- Distribuição: `orca plugin install <owner/repo[@ref]>` por URL Git, ou catálogo Git (`orca-catalog.json`) com release fixada por commit e hash; catálogos oficial e comunitário exigem a política de listagem do Orca (plugin gratuito). Um repositório pode conter vários plugins, cada um em um subdiretório (`source.path` no catálogo).
- Ferramentas de autoria: `orca plugin create/validate/dev watch/shot`; `orca plugin shot` produz PNG do painel (evidência de UI, Art. IV). Os plugins do Orca estão em Alpha: manifesto v2 e host API 1 são declarados estáveis, com mudanças só aditivas.

<!-- section: Users and stakeholders -->
## Users and stakeholders

- **Supervisor da feature (primário):** desenvolvedor que roda o pipeline do aiadev com um agente no Orca e precisa ver o andamento sem sair do app.
- **Tech lead:** acompanha várias features em worktrees paralelos e quer o estado de cada uma de relance (público principal do framework, `specs/_product/mission.md`).
- **Mantenedor do aiadev:** passa a manter um segundo cliente de leitura das specs, ao lado da extensão VS Code.

<!-- section: Success criteria -->
## Success criteria

- Com um projeto em foco no Orca, o painel agrupa por worktree (nome e branch) e lista, em cada grupo, cada `specs/*/spec.md` com título, status, estado do pipeline (`spec`, `spec → plan`, `spec → plan → tasks`, `implementing`, `complete`), tasks concluídas sobre o total e número de clarificações abertas, na mesma ordem (id decrescente) da extensão VS Code. Os testes de unidade rodam sobre as mesmas fixtures da extensão (`vscode-extension/test/fixtures`) e dão o mesmo resultado.
- Quando um agente edita `tasks.md` ou `spec.md` no workspace, o painel reflete a mudança em até 2 segundos, sem ação da pessoa.
- Clicar em uma spec, plan ou tasks abre o arquivo em uma aba do editor do Orca.
- O plugin só lê: nenhuma escrita no repositório da pessoa e nenhuma conexão de rede, verificado por teste com um `FileSystem` falso que registra operações e por inspeção do manifesto (nenhuma capability de rede ou de envio ao terminal).
- Um catálogo `orca-catalog.json` neste repositório lista o plugin (`source.path` e `ref`). A **entrada de release** (commit completo e hash, gerada por `orca plugin release-entry`) nasce de um passo manual **depois do merge**, descrito em `docs/RELEASING.md`; só depois dele o catálogo passa em `orca plugin validate .` (código 0) e o plugin pode ser instalado por ele. Antes disso, `orca plugin validate` sai com 0 sobre o plugin (em CI e localmente) e o catálogo é validado de forma informativa. A evidência da primeira versão vem do plugin carregado por `orca plugin dev load` num Orca real e das saídas de `orca plugin validate`, `check`, `test` e `shot`, com o PNG de `orca plugin shot` anexado à PR (Art. IV); **instalação pelo catálogo não foi exercitada**. *(Redação emendada em 2026-12-12; ver Amendment.)*

> **Amendment (2026-12-12):** o critério 5 original dizia: "Um catálogo `orca-catalog.json` neste repositório lista o plugin com release fixada por commit e hash, e `orca plugin validate` sai com código 0 sobre o plugin e sobre o catálogo em CI; o painel instalado a partir do zero num Orca real é demonstrado com um PNG de `orca plugin shot` anexado à PR (Art. IV)." Isso não podia ser atendido dentro da PR, por três fatos medidos na implementação: (1) o Orca exige ao menos uma release pinada por plugin e `orca plugin validate .` na raiz sai com 2 (`plugins[0]: releases: is required`, Orca 1.4.305); (2) a entrada de release fixa um commit que já esteja em `main` (o ref do catálogo) e o hash só existe depois do commit do plugin, então com squash merge ela só pode ser gerada depois do merge (`docs/RELEASING.md`); (3) por isso o passo do catálogo no CI é informativo (`continue-on-error`) e o PNG vem do plugin carregado por `dev load`, não de uma instalação pelo catálogo. A emenda só ajusta **quando e como** o critério é verificado; não acrescenta escopo, capability, comando nem arquivo. Ela também registra o que a evidência cobre e não cobre: o limite de 2 s do critério 2 foi medido só do lado do worker (492 ms no pior de 3, `evidence/commands.txt`), sem o `post` e o redesenho; a história 3 (cenários 2 e 5) e a história 2 (cenário 3, caminho `missing`) foram exercitadas em teste de unidade e no kit de teste do painel, não ao vivo no Orca, e o cenário 3 da história 3 só foi visto por `dev request` depois de criar o worktree, sem o painel aberto; e a capability `workspace:write` aparece na aprovação do Orca com um texto bem mais amplo do que o uso do plugin (abrir arquivo e mostrar o worktree), que o README do plugin cita. **O `Status` desta spec continua `Draft`:** a revisão não-autor da spec ainda não aconteceu, e é ela, não esta nota, que a levaria a `Approved`.

<!-- section: Non-goals -->
## Non-goals

- Não escrever nas specs, nem disparar skills ou agentes a partir do painel (sem `terminal:send` nem `agent:launch`): é um acompanhamento, como a extensão VS Code.
- Não abrir o arquivo na linha da task ou do marcador: `editor.open` do Orca só recebe o caminho.
- Não ler outros projetos além do que está em foco, nem agregar repositórios não relacionados.
- Não cobrir workspaces em SSH, WSL ou outro host: o worker roda na máquina de desktop e só lê o disco dela; esses workspaces mostram um aviso, não a lista.
- Não alterar os templates nem o formato dos artefatos do pipeline para agradar o plugin.
- Não listar o plugin nos catálogos oficial ou comunitário do Orca nem cumprir a política de listagem deles (possível follow-up, sem mudança de código).
- Não portar o plugin para outros apps (Cursor, Zed etc.) nem criar um pacote de parsers compartilhado além do que o plano justificar pelo Art. III.

<!-- section: User stories -->
## User stories

### Story 1 — Ver o estado das specs do workspace (P1)

As a supervisor de feature, I want ver no Orca a lista de specs do workspace com estado do pipeline e progresso de tasks so that eu saiba em que ponto está cada feature sem abrir arquivo.

**Acceptance scenarios** (≥ 3 per story):

1. Given um worktree com `specs/0012-x` (só `spec.md`) e `specs/0013-y` (com `spec.md`, `plan.md` e `tasks.md` com 3 de 5 tasks `done` e uma `in_progress`), When o painel é aberto, Then `0013-y` aparece antes de `0012-x`, com estado `implementing` e "3/5", e `0012-x` aparece com estado `spec`.
2. Given uma spec com 2 marcadores de clarificação em aberto no `spec.md`, When o painel a lista, Then a linha mostra 2 clarificações abertas.
3. Given um workspace sem diretório `specs/` (ou sem nenhum `spec.md`), When o painel é aberto, Then ele mostra um estado vazio que diz onde as specs são procuradas, sem erro.
4. Given um `spec.md` cujo cabeçalho não pode ser lido, When o painel o lista, Then a spec aparece com status desconhecido e o motivo, e as demais continuam listadas.

### Story 2 — Abrir o artefato no editor do Orca (P1)

As a supervisor de feature, I want abrir `spec.md`, `plan.md` ou `tasks.md` de uma spec direto do painel so that eu leia ou revise sem procurar o arquivo.

**Acceptance scenarios**:

1. Given uma spec com os três artefatos, When a pessoa ativa "plan" na linha da spec, Then `plan.md` abre em uma aba do editor do Orca no workspace de origem.
2. Given uma spec sem `plan.md`, When o painel a lista, Then a ação de abrir plan não é oferecida (ou aparece desabilitada), e `spec.md` continua abrindo.
3. Given um arquivo apagado depois da listagem, When a pessoa tenta abri-lo, Then o painel mostra uma mensagem de erro e se atualiza, sem travar.

### Story 3 — Acompanhar o agente ao vivo (P2)

As a supervisor de feature, I want que o painel se atualize sozinho enquanto o agente trabalha so that eu veja as tasks andando sem recarregar nada.

**Acceptance scenarios**:

1. Given o painel aberto e um agente que muda uma task de `in_progress` para `done` em `tasks.md`, When o arquivo é salvo, Then o rollup e o estado do pipeline da spec mudam em até 2 segundos.
2. Given o painel aberto, When a pessoa troca para um workspace de outro projeto, Then a lista passa a mostrar os worktrees e as specs desse projeto; trocar de worktree dentro do mesmo projeto não esvazia nem reordena a lista.
3. Given um worktree do projeto que é criado ou removido enquanto o painel está aberto, When o Orca emite o evento correspondente, Then o grupo aparece ou some sem recarregar.
4. Given a branch do worktree em foco coincide com o `**Branch:**` de uma spec, When o painel é desenhado, Then essa spec é destacada como a feature atual e o grupo do worktree em foco fica marcado.
5. Given um workspace remoto (SSH ou WSL) em foco, When o painel é aberto, Then ele diz que só workspaces locais são lidos, em vez de mostrar uma lista vazia como se não houvesse specs.

<!-- section: Clarifications -->
## Clarifications

- **cl-1 (resolvida, 2026-12-11):** o painel lê as specs de todos os worktrees locais do projeto em foco, agrupadas por workspace/branch. Motivo: as specs em andamento só existem na branch do worktree da feature, então a visão por projeto é a que mostra todas as features em andamento. Não lê outros projetos.
- **cl-2 (resolvida, 2026-12-11):** o plugin vive em um subdiretório deste repositório, com CI e release próprios como o `vscode-extension/`, e é distribuído por um catálogo Git próprio (`orca-catalog.json` com `source.path`, commit e hash fixados), que a pessoa adiciona em Settings > Plugins > Catalog sources. Listagem nos catálogos oficial ou comunitário do Orca fica fora desta spec. Motivo: segue o precedente da extensão VS Code, permite reusar os parsers sem duplicar e não depende de revisão de terceiros; é só URL Git, coerente com a exclusão de registro central da missão.

<!-- section: Data touched -->
## Data touched

- Leitura de `specs/*/spec.md`, `plan.md` e `tasks.md` (e existência dos dois últimos) nos workspaces locais do Orca. Só leitura; nenhum arquivo do usuário é criado ou alterado.
- Armazenamento próprio do plugin no Orca (`storage:own`), apenas se o plano justificar guardar preferência de interface; por padrão, nada é persistido.

<!-- section: Out-of-band effects -->
## Out-of-band effects

- Na instalação, o Orca mostra à pessoa a aprovação de um plugin de acesso total (o worker Node roda como o usuário e lê os arquivos dele), mais a capability `workspace:write` que o `editor.open` exige.
- Abrir um artefato abre uma aba no editor do Orca. Quando o artefato é de um worktree que não está em foco, o Orca também mostra esse worktree (o foco passa para ele), como clicar nele na barra lateral; decisão da pessoa em 2026-12-11, registrada no ADR-5 do plano.
- Nenhuma conexão de rede, nenhum envio de dado a serviço externo (alinhado à regra de que as ferramentas de auditoria do aiadev são locais, `specs/_product/mission.md`, *Out of scope*).

<!-- section: Open risks -->
## Open risks

- **Acesso total para ler arquivos.** Só o perfil `trusted-worker` lê o disco, e ele pede aprovação de acesso total na instalação. A mitigação possível é o código ser pequeno, só leitura e auditável; o atrito de confiança fica.
- **Capability de escrita só para abrir arquivo.** `editor.open` exige `workspace:write`, mais ampla que o uso (só abre abas); a pessoa vê o pedido ao instalar.
- **Plugins do Orca em Alpha.** O manifesto v2 e a host API 1 são declarados estáveis, mas o worker e o `agent.status.changed` são marcados como experimentais; uma versão futura do Orca pode quebrar o plugin. Convém fixar `engines.orca` e testar contra a versão alvo.
- **Parsers duplicados.** Reusar os parsers da extensão VS Code evita divergência de formato, mas a extensão não os publica como pacote; copiar cria dois lugares para corrigir. A decisão (compartilhar, copiar com teste de paridade, ou extrair) é do plano, sob o Art. III.
- **Eventos em rajada ou fora de ordem.** `workspace.changed` e o monitoramento de arquivos podem chegar fora de ordem ou em rajada (agentes escrevem muito); o painel não pode piscar nem ficar defasado.

## Assumptions

- Os rótulos da interface ficam em inglês, como na extensão VS Code, e podem ser traduzidos depois pelo mecanismo de idioma do Orca. [impact: low]
- A raiz das specs é `specs` por padrão, com o mesmo ajuste que a extensão oferece (`aiadev.specExplorer.specsRoot`), por paridade; se o plano não achar usuário para ele, o ajuste sai (Art. III). [impact: low]
- O formato lido dos três artefatos é o que a extensão VS Code já lê; nenhum campo novo é exigido dos templates. [impact: low]
- O Orca na versão alvo oferece `workspace.list`, `editor.open` e `workspace.changed` (host API 1.3+), e a branch de cada workspace vem de `workspace.list`. [impact: medium]

<!-- section: Traceability -->
## Traceability

- Originating issue: nenhuma; demanda feita em conversa em 2026-12-11 ("quero criar plugin para acompanhar as specs também para o orca.dev").
- Related specs: `0012-vscode-spec-explorer` (comportamento de referência). Nenhuma entrada de `specs/_product/roadmap.md` corresponde à demanda e nenhuma exclusão de *Out of scope* da missão a contradiz; não foi criado id `R<NNN>`.
- Constitution articles invoked: I (spec antes do código), II (testes nos parsers e no worker com fixtures da extensão), III (parsers compartilhados e ajuste de `specsRoot` só se justificados), IV (PNG de `orca plugin shot` e saída de `orca plugin validate` na PR), VI (somente leitura, sem rede, sem log de conteúdo de spec), VII (se algum exemplo do Orca for adaptado, `CREDITS.md` com fonte e licença). Art. V não se aplica: a host API do Orca é IPC local, sem fronteira de rede.
