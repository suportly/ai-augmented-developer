# Implementation plan: Plugin do Orca para acompanhar as specs do aiadev

> Produced by the `plan` skill: **how** the spec is realized. Do not rewrite `spec.md` here.

**Branch:** `feature/0037-orca-spec-explorer`
**Date:** 2026-12-11
**Spec:** [spec.md](./spec.md)
**Plan version:** 3 (com a emenda do code review de 2026-12-12)
**Language:** pt-BR <!-- mirrors spec.md; write plan prose in this language. -->

**Revisão da versão 2 (2026-12-11, T003):** a Phase 0 rodou no Orca 1.4.305 (resultados em [research.md](./research.md)). Mudaram: ADR-5 (caminho relativo ao worktree, existência checada pelo worker e `workspace.open` antes de `editor.open` **somente quando o worktree clicado não é o do foco**, o que passa o foco do Orca para ele: decisão da pessoa), ADR-6 (ids confirmados; fallback por `displayName` + `branch` removido; o serviço reconstrói o conjunto por `workspace.list` a cada evento), ADR-4 e ADR-8 (notas de latência e de cobertura medida), ADR-2 (nota de cobertura estreita e onde se verifica), Phase 0 (concluída), Technical context (piso de `engines.orca`), Security considerations (`workspace.open`) e Risks. Fora do plano, a revisão tocou `spec.md` (efeito de foco em *Out-of-band effects*) e as tasks T003, T012, T013, T014, T015, T019, T024, T025, T026, T027, T028 e T034. Os ADRs 1, 3, 7 e 9 ficam como na versão 1.

**Revisão da versão 3 (2026-12-12, depois da implementação e do `analyze`):** o plano acompanha o que foi construído e medido, sem mudar o escopo da spec. Mudaram: ADR-4 (o `rev` só vale dentro de um `epoch`; épocas aposentadas; batimento de 60 s; recuo de 1 a 30 s com dívida de releitura), ADR-5 (a hipótese sobre `workspace.open` foi observada no Orca 1.4.305: [evidence/commands.txt](./evidence/commands.txt)), ADR-9 (o CI **não** confere a entrada do catálogo; o que existe de fato está descrito), o ADR-10 novo (sincronização painel e worker) e o ADR-11 novo (o painel é testado pelo kit `orca/testing`, além de `orca plugin check`), a estrutura de arquivos, o Technical context (dependências de dev, orçamento de desempenho com o que foi e o que não foi medido), a Constitution check (Art. I a IV), os Riscos e o Complexity tracking (Art. III). Fora do plano, a revisão tocou `spec.md` (nota *Amendment* de 2026-12-12, critério de sucesso 5) e `tasks.md` (Acceptance de T027 e T028, caixas marcadas só onde há evidência). Os ADRs 1, 2, 3, 6, 7 e 8 ficam como na versão 2 (o `analyze` os conferiu com o código). **Pendente:** revisão não-autor da spec e do plano (Art. I); nada nesta versão a dispensa.

**Emenda do code review (2026-12-12, sem nova versão):** o commit `5cab852` mudou o parser da extensão VS Code sem tarefa, emenda ou ADR; o plano passa a registrá-lo (ADR-12 novo, estrutura de arquivos, Risks), junto da tarefa T036 e da emenda *Leitura de `**Status:**`* da spec. Também mudaram: Constitution check (Art. I, II e VI), Security considerations, ADR-11 (o achado que ele citava agora é descrito, não referido por um código sem arquivo) e Risks (repositório não confiável, paridade com a extensão).

---

## Summary

Um plugin do Orca em `orca-plugin/`, no perfil `trusted-worker`, com duas peças: um **worker** (Node, roda na máquina de desktop) que descobre os worktrees locais do projeto em foco, lê `specs/*/{spec,plan,tasks}.md` e observa mudanças; e um **painel `components`** na barra lateral direita que mostra uma árvore worktree → spec → artefato. Os parsers e o agregador não são reescritos: vêm da extensão VS Code por um script de sincronização que copia os arquivos para `orca-plugin/src/vendor/` (o Orca instala só o diretório do plugin, então importar de `../vscode-extension` não funciona depois de instalado), com um teste de deriva no CI. O plugin é distribuído por um `orca-catalog.json` na raiz deste repositório; a entrada de release (commit e hash) nasce de um passo manual depois do merge, descrito em `docs/RELEASING.md` (ADR-9). Só lê; não escreve no repositório, não usa rede e não envia nada ao terminal.

## Technical context

| Field | Value |
| --- | --- |
| Active preset | nenhum (repositório do próprio framework; `specs/_product/tech-stack.md` como referência) |
| Language / runtime | TypeScript ^5 (worker `.ts` e painel `.tsx` sem etapa de build, transpilados pelo Orca, `engines.orca >=1.4.259`). Sem dependências de runtime |
| Primary dependencies | Nenhuma em runtime. Dev: `typescript`, `mocha`, `chai`, `ts-node`, `@types/node` (mesma cadeia de `vscode-extension/package.json`) e `js-yaml`, só para `ciWorkflow.spec.ts` ler o YAML do workflow (a única dev dependency que a extensão não tem). Typings do Orca (`orca`, `orca/worker`) gerados por `orca plugin types`, não versionados |
| Storage | Nenhum. Não usa `storage:own` nem `settings:own`; o estado é um snapshot em memória no worker |
| Testing framework | mocha + chai + ts-node para a lógica do worker e o agregador; `orca plugin check` com cenários (`panel.check.ts`, só desenha) e `orca plugin test` com o kit `orca/testing` (`panel.test.tsx`, pressiona itens e simula `post` e relógio) para o painel (ADR-11); `orca plugin validate` e `orca plugin shot` como evidência |
| Target platform(s) | Orca desktop >= 1.4.259 (host API 1.7+, `Tree`, `editor.open`); testado em macOS com Orca 1.4.305. Workspaces locais apenas. Piso de `engines.orca`: `workspace:write` exige no mínimo 1.4.248, então 1.4.259 continua válido. O worker roda em Node v24 no Orca 1.4.305; o job rápido de CI (testes, deriva) usa Node 20 e o job de validação com o Orca usa o Node que o checkout do Orca pedir |
| Performance budget | Snapshot inicial de 10 worktrees × 50 specs abaixo de 1 s em SSD local; mudança em arquivo refletida no painel em até 2 s (spec, Success criteria): debounce de 250 ms + releitura só do worktree afetado. **Medido (versão 3):** 3 worktrees × ~360 specs, `specs.list` a frio em 1,14 s com a partida do worker e o CLI (research.md, T024); salvar `tasks.md` até `specs.list` trazer novo `rev`, 492 ms no pior de 3 (commands.txt), só do lado do worker, com ~200 ms de espera do CLI; o `post` e o redesenho do painel **não** foram cronometrados. 10 × 50 não tem medição própria |
| Security considerations | Perfil de acesso total (worker Node como o usuário). Capabilities mínimas: `workspace:read` (listar, ler contexto, eventos) e `workspace:write` (exigida por `editor.open` e por `workspace.open`, que mostra o worktree clicado quando ele não é o do foco). O painel nunca envia caminho: envia `workspaceId`, `specDirName` e um artefato do enum `spec\|plan\|tasks`, e o worker resolve o caminho a partir do próprio snapshot. Nenhum log de conteúdo de spec (logs só por lista branca, `log.ts`). Exceção deliberada fora dos logs: o texto de um `**Status:**` ilegível (`Unrecognised Status value: "<raw>"`) vai ao DTO e ao painel (ADR-12) |

**Comparação com `specs/_product/tech-stack.md`:** a pilha declarada lista TypeScript e Node para `vscode-extension/` e `packages/smart-mcp-proxy/` (tech-stack.md, *Languages*). O plugin é um terceiro pacote TypeScript e não muda nenhuma entrada; a seção *Languages* fica desatualizada por omissão (não cita `orca-plugin/`) e deve ser atualizada pelo mantenedor via `product` depois do merge. Não há bloco `aiadev:auto-stack` em `AGENTS.md` para comparar.

## Constitution check

| Article | Applies? | Status | Evidence |
| --- | --- | --- | --- |
| I. Spec-first | Yes | PARCIAL | `spec.md` com 0 marcadores (`aiadev next`, 2026-12-11), 2 clarificações respondidas pelo usuário, e duas emendas de 2026-12-12 (critério 5; leitura de `**Status:**`, esta registrada **depois** do código `5cab852`, o que é um desvio do Art. I, só reparado por escrito). `Status` da spec continua `Draft`: a revisão não-autor da spec e deste plano **não aconteceu** (o `spec-document-reviewer` e o `plan-document-reviewer` não foram despachados; ver Risks) e a spec só vira `Approved` depois dela |
| II. Test-first | Yes | PARCIAL | Toda task de lógica começa por teste falhando: agregador e parsers rodam as fixtures de `vscode-extension/test/fixtures`; resolução de escopo, snapshot, watcher e abertura de artefato rodam contra fakes de `HostPort`, `FileSystem` e `Watcher`. A cola (`worker.ts`) é fina e o painel é coberto por cenários `orca plugin check` (desenho) e por `panel.test.tsx` e `panelSync.spec.ts` (comportamento). O histórico de commits (um por task, com o id) é a trilha, mas o vermelho ("teste visto falhando") **não está registrado em nenhum arquivo**: `tasks.md` tem 80 caixas `[ ]`, 72 delas (36 + 36) "Failing test written and observed failing" e "No other existing test regresses", e a suíte inteira só foi rodada no estado final, não commit a commit. Há testes para tudo o que foi construído, mas o Art. II pede o teste visto falhando antes do código, e isso não se comprova; por isso PARCIAL, não PASS. A T036 (parser) também entrou depois do código |
| III. Simplicity | Yes | PASS com ressalva | Segundo chamador existe hoje para a interface `FileSystem` (VS Code e Node). Sem nenhuma setting nova: o `specsRoot` da suposição da spec é removido (ADR-7). Sem pacote compartilhado e sem monorepo de workspaces (ADR-2). Dependências de dev iguais às da extensão, mais `js-yaml`; rejeitado `node --test` por exigir um carregador de TypeScript extra. **Ressalva:** a sincronização painel e worker (ADR-10) e o kit de teste do painel (ADR-11) cresceram além do que a versão 2 previa; a justificativa medida está em *Complexity tracking* |
| IV. Evidence over claims | Yes | PARCIAL | O PR lista `npm test`, `node scripts/sync-vendor.mjs --check`, `orca plugin validate orca-plugin`, `orca plugin check`, `orca plugin test` e anexa o PNG de `orca plugin shot` (Orca 1.4.305, macOS). Lacunas que a PR diz em voz alta: o catálogo não foi validado com exit 0 nem instalado a partir dele (ADR-9, passo manual pós-merge); a latência de 2 s foi medida só do lado do worker; o CI (`orca-plugin.yml`) ainda não rodou num PR; "Loading specs…" apareceu em 2 de ~25 capturas com a janela minimizada, causa desconhecida (commands.txt) |
| V. Provider pattern | No | N/A | Nenhuma fronteira de rede: a host API do Orca é IPC local e o plugin não faz requisições. A interface `HostPort` do worker existe para teste (Art. II), não como provider de sistema externo |
| VI. Privacy by design | Yes | PASS | Somente leitura; sem rede; sem `storage:own`, `secrets:own` nem `terminal:send`; logs só com contagens e nomes de diretório, nunca conteúdo de spec (task com teste que varre os logs do fake). Precisão: a garantia vale para os **logs**. O DTO e o painel levam um pedaço de conteúdo de spec, o texto de um `**Status:**` ilegível (`parseError`, cortado em 300 caracteres no worker e em 120 no painel); fica na máquina e não vai a rede nem a log |
| VII. Attribution | Yes | PASS | Task de `CREDITS.md`: o manifesto parte do scaffold `orca plugin create` / `examples/plugins/hello-worker-panel` e o CI segue o `validate-catalog.yml` do catálogo oficial, ambos de stablyai (MIT, Lovecast Inc.). O código copiado da extensão VS Code é deste repositório |
| Preset-specific articles | No | N/A | Sem preset ativo |

## Architecture decisions

**ADR-1 — Worker lê o disco; painel `components` desenha.**
- *Decisão:* perfil `trusted-worker` com `main: src/worker.ts` e um painel `ui: "components"` (`src/panel.tsx`, componente `Tree`).
- *Razão:* só esse perfil lê arquivos; o `Tree` entrega navegação por teclado, tema e acessibilidade do Orca sem CSS próprio nem etapa de build.
- *Trade-off:* vocabulário de UI limitado (cada item tem `label` e `description` em texto). O estado e o progresso vão na `description` ("implementing · 3/5 tasks · 2 open"), sem barra de progresso nem badge colorido por linha. Painel `html` rejeitado: mais código, CSS próprio e frame sem rede a manter.

**ADR-2 — Parsers vendorizados por script, com teste de deriva.**
- *Decisão:* `orca-plugin/scripts/sync-vendor.mjs` copia `vscode-extension/src/{parser,model}` e `io/filesystem.ts` para `orca-plugin/src/vendor/`, com um cabeçalho "arquivo gerado, não editar". `--check` falha se a cópia divergir; roda no CI e no teste.
- *Razão:* o Orca instala só `source.path`, então `../vscode-extension` quebra depois de instalado. A cópia é versionada porque o catálogo fixa commit e hash.
- *Medido (research.md, T002a):* a sonda importou `./vendor/x` sem extensão por `import()` dinâmico, num `.ts` com um único `export`. Import transitivo entre os arquivos vendorizados (o agregador importa os parsers) e `index.ts` de diretório **não foram sondados**; valem pela doc até o `dev load` do plugin real (a T024, que cria o manifesto, carrega o worker real com `orca plugin dev load` e `dev request specs.list`, antes da T034).
- *Trade-off:* arquivos duplicados no repositório. Rejeitados: pacote npm compartilhado (dois releases e reestruturar a extensão), submódulo e symlink (não entram no hash do plugin instalado), reescrever os parsers (diverge do formato da extensão).

**ADR-3 — A extensão VS Code separa a interface `FileSystem`.**
- *Decisão:* `vscode-extension/src/io/filesystem.ts` passa a conter só a interface; a classe `VsCodeFileSystem` vai para `io/vscodeFileSystem.ts`. Comportamento da extensão inalterado.
- *Razão:* hoje o arquivo importa `vscode` no topo, o que impede vendorizá-lo. Dois chamadores existem (VS Code e Node), o que justifica a interface (Art. III).
- *Trade-off:* toca a extensão (release de patch com o refactor). Os testes de unidade e integração dela são a rede de proteção.

**ADR-4 — Snapshot no worker; aviso mínimo, leitura pelo painel.**
- *Decisão:* o worker guarda o snapshot por worktree. Ao mudar, faz `orca.panels.post('specs.changed', { rev })` (poucos bytes) e o painel chama `plugin.request('specs.list')`. A resposta leva `epoch` e `rev`. **O `rev` só vale dentro de um `epoch`**: o `epoch` é um identificador aleatório (`randomUUID`) gerado a cada ativação do worker, e o `rev` volta a 0 a cada ativação (recarga do plugin, ou worker morto por ociosidade e reiniciado pelo pedido seguinte). O painel descarta uma resposta (`isStale`, `panelSync.ts`) quando (a) ela é do mesmo `epoch` do que está na tela e o `rev` é **menor**; ou (b) o `epoch` dela já foi **aposentado**, isto é, o painel já viu esse `epoch` ser substituído por outro (lista de até 16 épocas aposentadas, `RETIRED_LIMIT`): resposta tardia de um worker que já não existe. Um `epoch` que o painel nunca viu nunca é "mais velho", qualquer que seja o `rev`. Como épocas são aleatórias, "mais novo" não se lê delas: por isso a lista de aposentadas. Uma resposta que não é um snapshot válido (sem `epoch` string ou sem `rev` finito) nunca é julgada velha: a tela decide o que desenhar, e ela nunca vira a referência.
- *Razão:* um `post` aceita até 256 KiB e 200 por 10 s; um projeto com 20 worktrees × 40 specs passa disso. O pedido aceita resposta de até 1 MiB (o serviço corta em ~900 KiB com `capResponse`, e `truncated: true` vira aviso). O DTO leva só contagens e flags, nunca a lista de tasks. A versão 2 dizia "descarta respostas com `rev` menor que o exibido", o que erra depois de um reinício do worker (o painel ignoraria os dados novos até o `rev` novo passar o antigo): a regra por `epoch` corrige isso (task T021, nota; T028).
- *Batimento e recuo:* o painel pede `specs.list` a cada 60 s (`HEARTBEAT_MS`), sem enfileirar atrás de um pedido em voo, para o worker não ser morto por ociosidade (ver ADR-10). Depois de uma falha (rejeição, tempo-limite de 45 s, resposta ilegível) o painel recua: 1 s, dobrando a cada falha seguida até 30 s (`cooldownMs`). Dentro do recuo um gatilho não inicia pedido, mas fica como **dívida de releitura**: um único temporizador relê quando a pausa acaba (muitos gatilhos, um temporizador), a menos que outra releitura passe antes e pague a dívida. `mount` e `retry` (a pessoa clica em Retry) nunca esperam o recuo.
- *Trade-off:* uma viagem a mais por atualização, e uma peça de estado no painel (ADR-10).
- *Medido (research.md, T002c; 8 rodadas):* a ida e volta do `post` até o `ack` do painel levou de 11 ms a ~1,2 s e, em algumas rodadas anteriores, o `ack` não chegou dentro da janela de espera. *Segundo a doc* (não medido): um painel `components` só roda enquanto sua aba está aberta. O evento é, portanto, só uma **dica**: o painel chama `specs.list` ao montar e de novo ao remontar e não depende de entrega em tempo fixo.
- *Nota (spec 0039):* o painel passou a mostrar as tasks das specs abertas (parâmetro `open` em `specs.list`); o DTO deixa de levar só contagens para essas specs. Ver [specs/0039-orca-task-list](../0039-orca-task-list/plan.md).

**ADR-5 — O painel envia identificadores, o worker resolve o caminho.**
- *Decisão:* `artifact.open` recebe `{ workspaceId, specDirName, artifact }`, valida contra o snapshot, confere que o arquivo ainda existe e só então chama `editor.open({ workspaceId, path })` (precedido de `workspace.open` só quando o worktree não é o do foco, ver abaixo), com `path` **relativo ao worktree**: `specs/<specDirName>/<spec|plan|tasks>.md`.
- *Razão:* o frame do painel é menos confiável que o worker; sem caminho vindo do painel não há travessia de diretório. Artefato inexistente devolve `{ opened: false, reason }` e dispara releitura (Story 2, cenário 3).
- *Medido (research.md, T001):* `editor.open` recusa caminho absoluto e `..` (`invalid_params`), não tem parâmetro de linha e devolve `{ opened: true }` mesmo para arquivo inexistente; por isso o worker monta o caminho relativo e checa a existência por conta própria (o host não sinaliza "ausente").
- *Decisão sobre worktree que não é o do foco (escolhida pela pessoa, 2026-12-11):* clicar num artefato de um worktree que não está em foco **mostra esse worktree e abre o arquivo**. `editor.open` não foi observado fora do worktree em foco (o repositório só tinha um) e a doc diz que `workspace.open` é quem mostra o workspace, "as clicking it in the sidebar does". Por isso o worker chama `workspace.open({ workspaceId })` **somente quando o `workspaceId` é diferente do `workspaceId` de `workspace.readContext`**, e em seguida `editor.open`; para o worktree já em foco chama só `editor.open`. Efeito colateral aceito: o foco do Orca passa para o worktree clicado e o destaque da feature atual (Story 3, cenário 4) acompanha, sem reordenar nem esvaziar a lista (Story 3, cenário 2). Capability: `workspace:write`, já concedida. *Confirmado (T034, Orca 1.4.305, macOS; evidence/commands.txt, linha `open-nonfocused`):* com dois worktrees reais, `artifact.open` num artefato do worktree que **não** estava em foco devolveu `{ "opened": true }`; logo depois a lista manteve a ordem (principal primeiro, o outro depois), nenhum grupo foi esvaziado (36 specs em cada) e a marca `current` passou do worktree principal para o outro. Ou seja, `workspace.open` antes de `editor.open` **moveu o foco do Orca** para o worktree clicado, como o ADR previa. Limite do que a evidência mostra: a conclusão vem da resposta e da mudança de `current`; a aba aberta não foi capturada em imagem, e `editor.open` devolve `opened: true` mesmo quando não há arquivo (research.md, T001c). Não há razão para reabrir o ADR.

**ADR-6 — Escopo = projeto em foco, worktrees locais.**
- *Decisão:* `workspace.readContext` dá o workspace em foco; `workspace.list` dá o `projectId` e todos os worktrees do projeto; entram os de `hostId` `null` ou `local` cujo `path` não começa por `\\wsl.localhost\`, `\\wsl$\` ou `//wsl.localhost/` (regra da doc de autoria). Os demais viram um aviso por grupo. `truncated: true` vira aviso no painel.
- *Razão:* cl-1 da spec e as limitações do worker de desktop.
- *Medido (research.md, T001a):* o `workspaceId` de `readContext` é igual ao `id` de `workspace.list` (igualdade de string, uma amostra local) e o `editor.open` aceita esse id; não há tradução. Metade dos worktrees mora fora do repositório principal, então o caminho de cada worktree é sempre o `path` da própria linha de `workspace.list`.
- *Trade-off:* para `workspace.created` e `workspace.removed` o Orca documenta `workspaceListId` como o id de `workspace.list` (não sondado). O serviço não depende dele: a cada evento reconstrói o conjunto chamando `workspace.list` (T019) e identifica cada worktree pelo `id` da linha. O fallback por `displayName` + `branch` da versão 1 foi removido: a evidência o torna desnecessário (Art. III).

**ADR-7 — Sem settings.**
- *Decisão:* a raiz das specs é a constante `specs`. Isso resolve a suposição 2 da spec ("se o plano não achar usuário para o ajuste, ele sai"): o `aiadev init` e as skills sempre escrevem em `specs/`, e nenhum usuário de outro valor foi nomeado.
- *Trade-off:* quem usar outra raiz não é atendido; uma setting entra depois, aditivamente.

**ADR-8 — Observação de arquivos.**
- *Decisão:* uma interface `Watcher` com implementação `fs.watch(<worktree>/specs, { recursive: true })`, debounce de 250 ms por worktree e releitura do worktree inteiro (50 specs, barato). Se o diretório `specs` não existe, observa a raiz do worktree sem recursão e liga o recursivo quando `specs` aparece. Erro do watcher ou `ERR_FEATURE_UNAVAILABLE_ON_PLATFORM` cai para releitura por varredura a cada 2 s (só enquanto o painel tem assinante). Eventos `workspace.created`, `workspace.removed` e `workspace.changed` reconstroem o conjunto de worktrees e religam os watchers.
- *Trade-off:* varredura é mais cara que evento, mas só vale no caminho de falha.
- *Medido (research.md, T002b; 3 execuções):* no macOS, o `fs.watch` recursivo entregou a criação de um arquivo em subdiretório existente em 104 a 135 ms medidos, ~4 a 35 ms descontando os 100 ms de espera da sonda (Node v24 do worker). Pasta nova, reescrita de arquivo (`change`), Linux e Windows não foram medidos: a T018 cobre os dois primeiros em teste, e o fallback por varredura permanece para as demais plataformas.

**ADR-9 — Distribuição por catálogo no repositório.**
- *Decisão:* `orca-catalog.json` na raiz lista `suportly.aiadev-spec-explorer` com `source.path: "orca-plugin"` e `ref: "main"`; o `id` do plugin no manifesto é `aiadev-spec-explorer` (ids com prefixo `orca-` são reservados). O publisher é o dono do repositório, derivado pelo Orca; o manifesto não declara `publisher`. A entrada de release (commit completo, `contentHash`, resumo de capabilities) vem de `orca plugin release-entry orca-plugin`, colada e não escrita à mão.
- *Release:* tag `orca-plugin-v<versão>`; um commit posterior atualiza a entrada do catálogo, porque o hash só existe depois do commit do plugin e o commit tem de estar em `main`. **Isso é um passo manual depois do merge** (`docs/RELEASING.md`, seção *Releasing the Orca plugin*), não uma etapa da PR.
- *O que existe de fato (versão 3):* o catálogo da branch **não tem `releases`**, então `orca plugin validate .` na raiz sai com 2 e uma única reclamação, `plugins[0]: releases: is required` (Orca 1.4.305; `catalog.spec.ts` afirma isso). O workflow `orca-plugin.yml` valida o catálogo num passo com `continue-on-error: true`, ou seja, **informativo, não barra nada**. O CI **não** confere que a entrada de release está atual em relação ao conteúdo de `orca-plugin/` (a frase da versão 1 prometia isso e foi removida: `docs/RELEASING.md` já diz que o gate do catálogo só valida o formato). `release-entry` nunca foi executado de verdade e a instalação pelo catálogo nunca foi exercitada. Enquanto não houver release em `main`, o catálogo público é inválido para o Orca: a PR diz isso e a pessoa decide quando fazer o passo manual. Implementar a checagem de "entrada atual" no CI não está no escopo desta spec; fica como follow-up caso se queira.
- *Razão:* cl-2 da spec. Compatível com a exclusão de registro central da missão (só URL git).

**ADR-10 — Sincronização painel e worker: `epoch`, batimento e recuo.**
- *Decisão:* a lógica de **quando** pedir e **o que** guardar fica em `src/panelSync.ts`, um módulo puro (sem `orca`, sem temporizador global, sem I/O): recebe `fetch`, `apply`, `fail`, um relógio e um `after`, e decide a coalescência (um pedido em voo e no máximo um na fila: uma rajada de `specs.changed` vira uma releitura), o recuo, a dívida de releitura, o batimento e a guarda de resposta velha (ADR-4). O painel (`panel.tsx`) só liga isso ao `plugin.request`, ao `plugin.on('specs.changed')` e a um `setInterval` de 60 s. `src/panelTimers.ts` isola o relógio e o `after` para o teste trocá-los (o kit de teste espera em `setTimeout` por conta própria; ADR-11). O tempo-limite do `plugin.request` é de 45 s (`REQUEST_TIMEOUT_MS`), bem acima dos 1,5 s que o worker espera pela lista (`LIST_WAIT_MS`) mais a partida a frio (`START_TIMEOUT_MS`, 3 s), e nunca abaixo dos 30 s padrão do Orca.
- *Razão (o que pesou, e o que foi medido ou só lido):*
  - O Orca encerra um worker sem IPC por 300 s. **Lido no código do Orca** (`reapIdle`, notas da T022 e da T024), **não medido** em execução; o batimento de 60 s existe por causa disso, porque sem ele cinco minutos sem eventos matam os watchers e o painel fica velho. Que o batimento de fato mantém o worker vivo num Orca real **não foi cronometrado** (commands.txt, "not verified": `setInterval` do guest em segundo plano).
  - O `post` pode se perder: **medido** na T002c (ida e volta de 11 ms a ~1,2 s; em algumas rodadas o `ack` não chegou). Por isso o painel pede a lista ao montar e trata o evento como dica.
  - Um worker reiniciado volta com `rev` 0: sem o `epoch`, o painel ignoraria os dados novos (ADR-4).
  - Sem o recuo, um worker morto transformaria cada `specs.changed` e cada batimento num pedido que falha, em laço.
- *Trade-off:* mais código no painel do que "ao mudar, pede a lista" (232 linhas de `panelSync.ts` e 614 de `panelSync.spec.ts`). Rejeitado: um manifesto que mantenha o worker vivo sem batimento (o `keepWarm` do Orca só vale com hooks ou itens de barra de status, que o plugin não declara); fica a limitação conhecida de o `setSubscribed(true)` do primeiro `specs.list` nunca ser desligado (o Orca não avisa o fechamento do painel; custo: a varredura de 2 s só para worktree cujo watcher falhou).

**ADR-11 — O painel é testado pelo kit `orca/testing` (`orca plugin test`), além de `orca plugin check`.**
- *Decisão:* três camadas. (1) `orca plugin check` (`src/panel.check.ts`, 10 cenários) **só desenha**: não pressiona nada e não consegue expressar `specs.changed`, batimento, descarte de resposta velha nem erro de abertura (os `events` de um cenário são eventos do Orca, não `post`s do worker). (2) `orca plugin test` (`src/panel.test.tsx`, 38 testes) monta o painel no runtime do Orca com o kit `orca/testing` (`mockHost`, `mount`, itens do `Tree` pressionados de verdade, `post` simulado, relógio trocado por `panelTimers`) e cobre os cenários `live`, `remount`, `stale`, `open-error`, corrida entre aberturas, batimento e recuo. (3) mocha cobre os módulos puros (`panelModel`, `panelStates`, `panelSync`, `panelUi`), roda em qualquer lugar e é a cobertura do painel no CI; `panelCheck.spec.ts` e `panelKit.spec.ts` chamam os dois comandos do Orca e **pulam sem o binário do Orca** (no CI sempre). `src/panelFixtures.ts` guarda os dados sintéticos compartilhados por `panel.check.ts` e `panel.test.tsx` (inclui `huge` e `restarted`).
- *Razão:* a tela e o comportamento têm provas de natureza diferente; só `orca plugin test` exercita o caminho `plugin.request` e as ações do `Tree` como o Orca as executa. O limite do `Tree` (2000 itens, 16 níveis, 512 KiB) obriga o modelo a carregar as specs sob demanda e a cortar em `MAX_TREE_ITEMS` (1900) com nós "… N more specs not shown" e um marcador `%reset<n>` na chave aberta (`panelModel.ts`), que só o kit consegue provar.
- *Trade-off:* três camadas para manter e o `panelKit.spec.ts` lê a saída do `orca plugin test`, cujo formato é escolha do Node (TAP ou `spec` conforme a versão); o `panelKit.spec.ts` dependia do reporter do `node --test` (o reporter padrão mudou no Node 26 e o `npm test` dava 38 falhas); já corrigido no commit `ce57b73` (o teste lê a saída em TAP e em `spec`).

**ADR-12 — Parser tolerante de `**Status:**`, mantido na fonte (extensão) e vendorizado.**
- *Decisão:* a regra nova vive em `vscode-extension/src/parser/spec.ts` e chega ao plugin pela cópia de `sync-vendor.mjs` (ADR-2), não por um parser próprio do plugin. O parser ignora um comentário HTML depois do valor (`Draft <!-- Draft | In review | ... -->`), aceita um valor conhecido seguido de sufixo separado por ` — `, ` - ` ou ` (` (`PR Open — #34`) e conhece `merged`; o que não começa por um valor conhecido (`Approved by legal`) segue `unknown`. A descrição da spec no painel termina no status (`panelModel.ts`), para o corte do painel estreito atingir primeiro o que muda menos. Implementado no commit `5cab852`, registrado aqui depois (Art. I; tarefa T036, emenda da spec).
- *Razão, medida:* 24 das 36 specs deste repositório eram lidas como `unknown`: o template emite o comentário e specs reais escrevem o sufixo. Um parser só no plugin faria os dois clientes divergirem, o que o ADR-2 evita.
- *Trade-off:* **muda a extensão VS Code** (que a spec tratava como referência intocada) e a paridade entre os dois clientes só vale depois de um release da extensão com a correção; até lá a extensão publicada ainda mostra `Unknown` onde o plugin mostra o status. O plugin lê arquivos de qualquer repositório, então o parser tem de ser linear (sem regex quadrática, sem `.*?` sobre `<!--` sem fechar) e o arquivo lido tem teto de tamanho. **Feito (correção de arquivo hostil):** os parsers da extensão e a cópia vendorizada trocaram as expressões regulares quadráticas por varredura linear (clarificações, `**Status:**`, título, caixa de tarefa, linha de tabela); `limits.ts` define `MAX_INTERPRETED_LINE = 4096` e uma linha acima disso **não é interpretada** como chave, título, caixa, item de Status ou linha de tabela (é ignorada, não cortada: uma linha de `**Status:**` acima do limite vira `unknown` com `Missing **Status:** header`, por decisão); o `MAX_FILE_BYTES` do worker caiu de 5 MiB para 512 KiB (o maior `.md` de `specs/` tem 63 KB).
- *Orçamento de bytes do `Tree` (`panelModel.ts`):* o `Tree` do Orca recusa mais de 2000 itens **e** uma renderização acima de ~512 KiB (`maxTreeBytes`: por nó, 32 mais o `JSON.stringify` das props, em unidades UTF-16); o lado do host mede os mesmos dados em UTF-8 contra 640 KiB. `MAX_TREE_BYTES` = 400 KiB, medido em UTF-8 sobre o JSON dos itens e das chaves `expanded` (nunca menor que a medida UTF-16, então vale para os dois medidores), e o corte é o mesmo de antes (cauda de cada grupo primeiro, busca binária do maior limite de itens que cabe). Motivo: 1900 linhas com títulos de 200 caracteres passam de ~740 KiB sem estourar a contagem de itens. A cena `huge long titles` do `orca plugin check` cobre isso. O corte de `key` e `label` por unidades UTF-16 **não parte mais um par substituto** (uma metade solta vira U+FFFD e a chave deixaria de casar com a do Orca).
- *Não coberto (registrado, não escondido):* só as linhas de grupo já estouram o limite do `Tree` acima de ~950 worktrees; a leitura de specs por worktree não tem teto (o worker lê todas, o painel corta o que desenha); um arquivo acima de 512 KiB deixa a spec ilegível (desconhecida, com o motivo); uma linha acima de 4096 unidades é invisível para os parsers, inclusive uma tarefa nessa linha. Os números de tempo dos parsers (1 MB de linha, de 1 a 15 s para menos de 10 ms) são os do `vscode-extension/CHANGELOG.md`, não remedidos aqui.
- *Privacidade (Art. VI):* o texto do valor ilegível entra em `parseError` (`Unrecognised Status value: "<raw>"`) e viaja ao painel; `panelModel.ts` o corta em 120 caracteres na linha (`unknown status (<motivo>)`) e `snapshot.ts` em 300 no DTO. Nunca vai para `orca.log`.

## Project structure changes

Estado real do branch (versão 3), conferido com `git ls-files` e `git diff --stat main...HEAD`.

```text
specs/0037-orca-spec-explorer/plan.md                  (new)  esta versão 3
specs/0037-orca-spec-explorer/{spec,tasks,research,design}.md  (new)
specs/0037-orca-spec-explorer/evidence/{panel.png,commands.txt}  (new)  T034

orca-plugin/orca-plugin.json                           (new)  manifesto v2, trusted-worker, 1 painel, 3 eventos, 2 capabilities
orca-plugin/package.json, package-lock.json            (new)  scripts: typecheck, test, sync-vendor; dev: typescript, mocha, chai, ts-node, js-yaml
orca-plugin/tsconfig.json                              (new)  typecheck normal, sem os typings do Orca
orca-plugin/tsconfig.orca.json                         (new)  checagem contra os typings reais do Orca (`.orca/types`, gerados por `orca plugin types`)
orca-plugin/.mocharc.cjs                               (new)  timeout de 10 s (subprocessos de vendor); desliga o strip-types do Node >= 22.6
orca-plugin/.gitignore                                 (new)  node_modules/, .orca/
orca-plugin/README.md                                  (new)  instalação, permissões pedidas, limitações
orca-plugin/CHANGELOG.md                               (new)
orca-plugin/scripts/sync-vendor.mjs                    (new)  copia e --check
orca-plugin/scripts/orca-types.check.ts                (new)  checagem de tipos contra o Orca real (worker, Tree, setup)
orca-plugin/src/protocol.ts                            (new)  contrato worker <-> painel (SpecsListResponse com epoch e rev, ArtifactOpen*)
orca-plugin/src/worker.ts                              (new)  activate(orca): cola fina
orca-plugin/src/log.ts                                 (new)  única saída para orca.log: lista branca de contagens, NNNN-slug e códigos (Art. VI)
orca-plugin/src/specs/ports.ts                         (new)  HostPort, Watcher
orca-plugin/src/specs/scope.ts                         (new)  worktrees do projeto em foco, locais e remotos
orca-plugin/src/specs/nodeFileSystem.ts                (new)  FileSystem somente leitura sobre node:fs/promises; teto de 512 KiB por arquivo
orca-plugin/src/specs/snapshot.ts                      (new)  agrega worktrees -> DTO; markCurrent; capResponse
orca-plugin/src/specs/watch.ts                         (new)  WatchCoordinator: debounce, re-attach, fallback por varredura
orca-plugin/src/specs/nodeWatcher.ts                   (new)  Watcher sobre fs.watch recursivo
orca-plugin/src/specs/service.ts                       (new)  serviço central: worktrees por evento, foco, rev e epoch, specs.changed
orca-plugin/src/specs/openArtifact.ts                  (new)  valida e chama workspace.open / editor.open (ADR-5)
orca-plugin/src/panelModel.ts                          (new)  modelo de vista puro: árvore, estados, erro de abertura, corte de itens e de bytes (`MAX_TREE_BYTES`), corte sem partir par substituto
orca-plugin/src/panelSync.ts                           (new)  sincronização painel e worker (ADR-4, ADR-10)
orca-plugin/src/panelTimers.ts                         (new)  relógio e temporizador isolados para o teste (ADR-10)
orca-plugin/src/panel.tsx                              (new)  Tree, estados vazio, remoto e erro; só liga o modelo e a sincronização
orca-plugin/src/panelFixtures.ts                       (new)  dados sintéticos de panel.check.ts e panel.test.tsx
orca-plugin/src/panel.check.ts                         (new)  10 cenários do orca plugin check (só desenha; inclui `huge long titles`)
orca-plugin/src/panel.test.tsx                         (new)  38 testes do kit orca/testing (orca plugin test)
orca-plugin/src/vendor/**                              (new, gerado)  parser/*, model/*, io/filesystem.ts
orca-plugin/test/unit/**                               (new)  fixtures lidas de ../vscode-extension/test/fixtures

orca-catalog.json                                      (new)  catálogo próprio, entrada SEM `releases` (passo manual pós-merge, ADR-9)

vscode-extension/src/io/filesystem.ts                  (modified)  só a interface
vscode-extension/src/io/vscodeFileSystem.ts            (new)       VsCodeFileSystem
vscode-extension/src/extension.ts                      (modified)  import da classe
vscode-extension/src/parser/spec.ts                    (modified)  ADR-12: comentário HTML e sufixo no `**Status:**`, `merged`; chave `**K:**` sem regex quadrática
vscode-extension/src/parser/{tasks,clarifications}.ts  (modified)  ADR-12: varredura linear, linhas acima de `MAX_INTERPRETED_LINE` ignoradas
vscode-extension/src/parser/limits.ts                  (new)       `MAX_INTERPRETED_LINE = 4096`, `LINE_BREAK_RE` (vendorizado)
vscode-extension/src/parser/types.ts                   (modified)  ADR-12: `merged` em `SpecStatus`
vscode-extension/src/views/specTreeProvider.ts         (modified)  ADR-12: rótulo `Merged`
vscode-extension/CHANGELOG.md                          (modified)  [Unreleased]: leitura de `**Status:**` (depende de um release da extensão)
vscode-extension/test/unit/**                          (modified)  imports; parser/spec.spec.ts, types.spec.ts e views/specTreeProvider.spec.ts cobrem o ADR-12

.github/workflows/orca-plugin.yml                      (new)  job rápido (Node 20) + job de validação com Orca pinado; o passo do catálogo é informativo
.gitignore                                             (modified) orca-plugin/node_modules/, orca-plugin/.orca/
docs/RELEASING.md                                      (modified) seção "Releasing the Orca plugin" (passo manual pós-merge)
README.md                                              (modified) parágrafo ao lado do Spec Explorer
CHANGELOG.md                                           (modified) [Unreleased]
CREDITS.md                                             (modified) Orca (stablyai, MIT)
```

`.github/workflows/validate.yml` **não** foi modificado: a T032 só o alteraria se existisse `orca-plugin/test/fixtures`, que não existe. Não há `tsconfig` de build nem etapa de build: o Orca transpila os `.ts`/`.tsx`.

## Phase breakdown

> Each phase is a checkpoint; order matters across phases, not within.

### Phase 0 — Spike no Orca real (descobrir antes de construir) — CONCLUÍDA

Resultados e saídas reais em [research.md](./research.md) (T001, T002); a revisão do plano que decorre deles é a versão 2 deste documento (T003). Escopo original:

Em um plugin descartável carregado com `orca plugin dev watch` no Orca 1.4.305, registrar o que a documentação deixa em aberto e gravar as respostas em `specs/0037-orca-spec-explorer/research.md`:

- Os ids de `workspace.readContext`, `workspace.list` e o `workspaceId` que `editor.open` aceita são o mesmo? O `path` de `editor.open` é absoluto ou relativo ao workspace?
- O worker transpila e resolve imports de `src/vendor/**` sem extensão? `fs.watch` recursivo funciona na versão de Node do worker?
- Um painel `components` assina `plugin.on('specs.changed')` e recebe `orca.panels.post`?

Se uma resposta contradiz um ADR (ADR-6 em especial), o plano é revisado antes da Phase 2.

Desfecho: nenhuma resposta refutou o ADR-6 nem o ADR-8. Uma refutou parte do ADR-5 (o `path` de `editor.open` é relativo, nunca absoluto) e uma deixou lacuna (`editor.open` fora do worktree em foco não foi observado); ambos foram tratados no ADR-5 da versão 2.

### Phase 1 — Base compartilhada

- Refactor da extensão (ADR-3), verde nos testes dela.
- `sync-vendor.mjs` com `--check` e teste de deriva.
- `NodeFileSystem` e teste de paridade: o agregador rodando sobre as fixtures da extensão dá o mesmo `SpecModel[]` que os testes da extensão afirmam.

### Phase 2 — Worker

- `scope.ts` (worktrees do projeto, locais e remotos, `truncated`), `snapshot.ts` (DTO por worktree, spec ilegível isolada), `openArtifact.ts` (ADR-5), `watch.ts` (ADR-8).
- `worker.ts` liga os pedaços ao `orca` real: handlers `specs.list` e `artifact.open`, assinatura dos três eventos, `specs.changed` com `rev`.

### Phase 3 — Painel

- `protocol.ts`, `panelModel.ts`, `panelSync.ts` e `panel.tsx`: árvore worktree → spec → artefatos, destaque do worktree e da spec da branch atual, estado vazio com o caminho procurado, aviso de remoto/truncado, mensagem de erro de abertura, atualização ao vivo e sincronização (ADR-10).
- `panel.check.ts` com um cenário por estado (lista, vazio, remoto, truncado, erro, worker reiniciado, lista enorme) e `panel.test.tsx` com o comportamento (ADR-11).

### Phase 4 — Empacotamento e evidência

- Manifesto, `orca plugin validate`, `orca-catalog.json` (sem `releases`), `orca-plugin.yml`, `RELEASING.md`, README, CHANGELOG, CREDITS.
- `orca plugin shot` do painel num projeto real com worktrees (carregado por `orca plugin dev load`, não por instalação do catálogo); PNG anexado à PR. A entrada de release do catálogo é o passo manual pós-merge de `docs/RELEASING.md`.

## Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| Ids de workspace diferentes entre `readContext`, `workspace.list` e `editor.open` | Low | High | Resolvido na Phase 0: iguais (research.md). O serviço não depende de `workspaceListId` dos eventos: reconstrói por `workspace.list` (ADR-6) |
| `workspace.open` antes de `editor.open` muda o foco do Orca quando o worktree clicado não é o do foco | Med | Low | ADR-5 (decisão da pessoa): `workspace.open` só quando o worktree clicado não é o do foco. Observado na T034 (Orca 1.4.305): o foco passou para o worktree clicado e a lista não reordenou nem esvaziou; a aba aberta não foi capturada em imagem |
| Só o macOS foi medido (`fs.watch` recursivo, separador de caminho do Windows em `editor.open`, Linux) | Med | Low | Fallback por varredura (ADR-8); texto de limitação no README (T029); nenhuma afirmação de suporte a Windows/Linux |
| `specs.changed` atrasa ou se perde (11 ms a ~1,2 s de ida e volta; painel só roda com a aba aberta, segundo a doc) e o pior caso soma com debounce e releitura perto do orçamento de 2 s | Med | Med | O painel busca `specs.list` ao montar e remontar e trata o evento como dica (ADR-4, ADR-10); cenário de remontagem na T028; a T034 mediu o lado do worker (`latency-e2e:` no commands.txt, 492 ms no pior de 3, sem o `post` nem o redesenho: o nome supera o que foi medido) |
| Plugins do Orca em Alpha: worker e eventos marcados como experimentais | Med | Med | `engines.orca` fixo em `>=1.4.259`; só `activate`, `orca.host`, `orca.events`, `orca.panels` e `orca.log`; validação contra uma versão do Orca pinada no CI, reaberta de propósito |
| Cópia vendorizada diverge da extensão | Med | Med | `sync-vendor.mjs --check` no CI e como teste; cabeçalho de arquivo gerado |
| CI de validação pesado (checkout do Orca, pnpm, Node 24) | Med | Low | Job separado e por path (`orca-plugin/**`, `orca-catalog.json`); o job rápido (testes, deriva) não depende dele |
| Rajada de escritas do agente faz o painel piscar ou atrasar | Med | Med | Debounce por worktree, `rev` monotônico dentro de um `epoch`, coalescência de pedidos e descarte de respostas velhas no painel (ADR-4, ADR-10) |
| Worker morto por ociosidade (300 s sem IPC, lido no código do Orca) ou reiniciado: watchers somem e o `rev` volta a 0 | Med | Med | Batimento de 60 s e `epoch` (ADR-4, ADR-10). Que o batimento mantém o worker vivo num Orca real não foi cronometrado |
| "Loading specs…" intermitente no painel real: 2 de ~25 capturas com a janela minimizada, `settled: true`, sem pedido pendente nem erro no log; causa desconhecida (commands.txt) | Low | Med | Item aberto: reproduzir com a janela visível antes do primeiro release; hipótese ainda sem prova (montagem dupla ou `setup` que não roda antes da primeira captura) |
| O catálogo da branch não tem `releases` (`orca plugin validate .` sai com 2) e o CI do catálogo é informativo; instalação pelo catálogo nunca exercitada | High | Med | Passo manual pós-merge de `docs/RELEASING.md` (ADR-9); a PR diz que o catálogo em `main` é inválido para o Orca até lá; `README` do plugin só oferece `dev load` |
| `orca-plugin.yml` nunca rodou num PR (branch sem push no momento do `analyze`) | Med | Low | Primeiro PR roda o job rápido (Node 20) e o de validação (Orca fixado em `ORCA_REF`); até lá as duas rotas são hipótese |
| Muitos worktrees: leitura e watchers em excesso | Low | Med | Releitura só do worktree afetado; `truncated` do `workspace.list` vira aviso; a árvore carrega specs sob demanda e corta em `MAX_TREE_ITEMS` (1900) por causa do limite de 2000 itens do `Tree` (ADR-11); sem outro limite artificial até haver medição (Art. III) |
| `spec-document-reviewer` e `plan-document-reviewer` não estão registrados como subagentes nesta sessão; o plano versão 2 foi revisado por um subagente `general-purpose` com papel de revisor de plano (T003), a spec ainda não teve revisão não-autor, nem a versão 3 deste plano | Med | Med | Rodar a revisão não-autor da spec e do plano antes do merge (Art. I) e só então mudar o `Status` da spec; `analyze` na saída das tasks cobre a deriva entre spec, plano e código (rodou em 2026-12-12 e motivou esta versão) |
| Repositório não confiável: parsers síncronos sobre `spec.md`/`tasks.md` de qualquer repositório aberto no Orca (ReDoS: linha enorme, muitos `<!--` sem fechar) e arquivo grande travam o worker | Med | Med | **Feito:** parsers por varredura linear e `MAX_INTERPRETED_LINE` (ADR-12), teto de leitura de 512 KiB (`nodeFileSystem.ts`) e orçamento de bytes do `Tree` de 400 KiB (`panelModel.ts`, cena `huge long titles`). **Não coberto:** acima de ~950 worktrees só os grupos estouram o `Tree`; sem teto de specs lidas por worktree; linha de `**Status:**` acima de 4096 unidades vira `unknown` por decisão |
| Paridade de `Status` entre clientes depende de um release da extensão VS Code (ADR-12): até lá a extensão publicada mostra `Unknown` onde o plugin mostra o status | High | Low | README do plugin diz isso; `vscode-extension/CHANGELOG.md` em `[Unreleased]`; release da extensão fica fora desta PR (`docs/RELEASING.md`) |
| Acesso total pedido na instalação afasta usuários | Med | Low | README lista o que o plugin lê e o que não faz, e descreve `workspace:write` como o Orca descreve; capabilities mínimas; só leitura, sem rede, sem dependências de runtime e com logs por lista branca (`log.ts`). "Código pequeno" já não descreve o plugin (ver Complexity tracking), então o apoio à confiança é o escopo estreito e auditável, não o tamanho |

## Complexity tracking

> Required when any row is `FAIL`. Nenhuma linha ficou `FAIL`; a tabela registra o waiver parcial do Art. III (status "PASS com ressalva"), com o motivo medido.

| Article waived | Reason | Alternatives considered | Reviewer |
| --- | --- | --- | --- |
| III. Simplicity (parcial): sincronização painel e worker (`panelSync.ts`, `panelTimers.ts`, ADR-10), kit de teste do painel (`panel.test.tsx`, `panelFixtures.ts`, ADR-11) e árvore preguiçosa com corte (`MAX_TREE_ITEMS`, `%reset<n>`) | Motivos, com a origem de cada um. (1) Worker morto por ociosidade: o Orca encerra um worker sem IPC por 300 s (lido no código do Orca, não medido em execução); sem batimento, 5 minutos sem eventos matam os watchers e o painel fica velho. (2) O `post` pode se perder: medido na T002c (11 ms a ~1,2 s e `ack` ausente em algumas rodadas), então o evento é só dica e o painel pede a lista ao montar. (3) Worker reiniciado volta com `rev` 0, o que a regra "descarta `rev` menor" da versão 2 trataria como dado velho: daí `epoch` e épocas aposentadas. (4) Sem recuo, um worker morto vira laço de pedidos que falham. (5) O `Tree` aceita no máximo 2000 itens: 3 worktrees × ~360 specs reais dariam 4279 itens abertos (research.md, T024). Tamanho resultante, medido por `wc -l`: `panelSync.ts` 232 linhas, `panelSync.spec.ts` 614, `panel.test.tsx` 643, contra ~3,1 mil linhas de produção sem o vendor | Manter a versão 2 (painel pede a lista a cada evento, sem `epoch`, sem batimento): falha nos casos (1) a (3) acima. Manifesto que mantém o worker vivo sem batimento: o `keepWarm` do Orca só vale com hooks ou itens de barra de status, que o plugin não declara. Pedido sem recuo: laço contra worker morto. Árvore toda expandida: estoura o limite de 2000 itens do `Tree`. Painel `html` com estado próprio: rejeitado no ADR-1 | Pendente: revisão não-autor da spec e do plano (Art. I) ainda não aconteceu; nenhum revisor registrou aceite deste waiver |

## Hand-off to `tasks`

Next skill: `tasks`. Before hand-off: Constitution Check fully populated (no blank rows), Complexity tracking filled or justified empty, structure delta accurate.

Pontos que `tasks` deve preservar: a Phase 0 é a primeira e bloqueia a Phase 2; cada cenário de aceite da spec (4 + 3 + 5) precisa de pelo menos uma task com teste; a task de `CREDITS.md` e a de `RELEASING.md` não são opcionais.
