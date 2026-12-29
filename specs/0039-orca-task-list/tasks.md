# Tasks: Lista de tasks com ícone de status no plugin do Orca

**Branch:** `feature/0039-orca-task-list`
**Plan:** [plan.md](./plan.md)
**Generated:** 2026-12-18
**Language:** pt-BR

---

## How to read this file

- Tasks run top-to-bottom, one commit each, message starting with the task id.
- `Status` (`pending`, `in_progress`, `blocked`, `done`) is owned by `implement`.
- Os caminhos `orca-plugin/…`, `vscode-extension/…` e `specs/…` são relativos à raiz do repositório. Os testes do plugin rodam com `npm --prefix orca-plugin test` (mocha; com o Node 20 no `PATH`, porque o Node 26 do sistema quebra o mocha) e o kit do painel com `orca plugin test orca-plugin`.
- Cada task registra, na própria caixa de *Failing test*, o comando e a saída vermelha vistos antes do código (a 0037 não gravou o vermelho: lição aplicada aqui). Onde o teste já passaria sem código novo, a task diz isso e o vermelho é a ausência do teste.
- Subagentes **nunca** rodam `orca plugin dev load/request/unload/install`, `plugin shot`, nem aprovam capabilities: só o orquestrador, com a autorização do usuário.

## Task list


**Phase 1 — Worker: tasks no DTO e no `rev`**

### T001 — DTO de tasks: tipos, `toTaskRow` e `buildWorktreeSnapshot` com tasks

- **Status:** done
- **Depends on:** —
- **Files:**
  - modify: `orca-plugin/src/protocol.ts` (`TaskRow { id, title, status }`, `OpenSpec { workspaceId, specDirName }`, `SpecsListRequest { open?: OpenSpec[] }`, `SpecRow.tasks?: TaskRow[]`; corrigir o comentário "no task list")
  - modify: `orca-plugin/src/specs/snapshot.ts` (`toTaskRow`: id cortado em 32 unidades, título em `MAX_TITLE_CHARS` (200) com `truncate`; `buildWorktreeSnapshot` passa a devolver `{ rows, tasks }`, com `tasks` um mapa de `specDirName` para `TaskRow[]` na ordem do arquivo; `tasksSig` por spec: FNV-1a de 32 bits sobre `id|status|título` de cada task mais o total, calculada uma vez por leitura)
  - modify: `orca-plugin/test/unit/snapshotWorktree.spec.ts`, `orca-plugin/test/unit/currentFeature.spec.ts` (o novo tipo de retorno, ~12 chamadas)
  - test: `orca-plugin/test/unit/snapshotTasks.spec.ts` (novo)
- **Spec scenarios:** Story 1 scenario 1, scenario 2, scenario 3; Success criterion #1
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `snapshotTasks.spec.ts` roda `buildWorktreeSnapshot` sobre as fixtures da extensão (`vscode-extension/test/fixtures/specs/canonical` e `malformed-task-status`) com o parser vendorizado e afirma: as tasks saem na ordem do arquivo com `id`, `title` e `status`; a task de status ilegível sai `unknown`, nunca `pending`; uma spec sem `tasks.md` não tem entrada; id de 100 unidades sai com 32 e título de 500 com 200 (sem partir par substituto); `tasksSig` muda quando só o status muda e não muda quando nada muda. Falha porque `buildWorktreeSnapshot` devolve `SpecRow[]`.
  - [ ] Minimum implementation makes the test pass: o teste passa e os testes de `snapshotWorktree.spec.ts` e `currentFeature.spec.ts`, adaptados ao `{ rows, tasks }`, continuam verdes.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(orca-plugin): T001 DTO de tasks: tipos, `toTaskRow` e `buildWorktreeSnapshot` com tasks`.
- **Notes:** Quote do plano (ADR-2, ADR-6): id 32, título 200 (`MAX_TITLE_CHARS`). `SpecRow.tasks` só é preenchida por `list(open)` (T003), nunca pelo snapshot.

### T002 — Estado do serviço guarda as tasks e o `rev` anda com elas

- **Status:** done
- **Depends on:** T001
- **Files:**
  - modify: `orca-plugin/src/specs/service.ts` (`WorktreeState.tasks`; `snapshotKey` inclui a `tasksSig` de cada spec)
  - test: `orca-plugin/test/unit/serviceTasks.spec.ts` (novo)
- **Spec scenarios:** Story 3 scenario 1, scenario 2, scenario 3; Success criterion #3
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `serviceTasks.spec.ts`, com `FileSystem` e `Watcher` falsos como nos testes do serviço, afirma: trocar `in_progress` por `blocked` em `tasks.md` sem mudar o contador **move o `rev`** e chama `onChanged`; uma task nova no fim move o `rev`; apagar `tasks.md` move o `rev`; reler sem mudança não move o `rev`; a mudança numa spec fechada também move o `rev`. Falha porque o `rev` só olha as linhas.
  - [ ] Minimum implementation makes the test pass: o teste passa e a suíte do serviço (`service*.spec.ts`) segue verde.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(orca-plugin): T002 Estado do serviço guarda as tasks e o `rev` anda com elas`.
- **Notes:** A `tasksSig` vem do T001 e fica em `WorktreeState`, não é recalculada em `changed()`.

### T003 — `list(open)`: validação do pedido, só linhas conhecidas e corte de 200 por spec

- **Status:** done
- **Depends on:** T002
- **Files:**
  - modify: `orca-plugin/src/specs/service.ts` (`list(open?)`)
  - modify: `orca-plugin/src/specs/snapshot.ts` (função pura que anexa `tasks` às linhas pedidas)
  - test: `orca-plugin/test/unit/serviceTasks.spec.ts`
- **Spec scenarios:** Story 1 scenario 3, scenario 4; Success criterion #7
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: Casos que falham hoje: `list([{ workspaceId, specDirName }])` devolve `tasks` só nas linhas pedidas; `list(undefined)`, `list("x")` e `list([null, 1, {}])` se comportam como sem `open` e nunca lançam; só as **100 primeiras entradas** valem (a 101ª fica sem `tasks`); um par que não existe é ignorado; um worktree remoto devolve a linha sem `tasks`; uma spec com 300 tasks sai com 200 (`MAX_TASKS_PER_SPEC = 200`) e `tasksTotal` continua 300; uma spec sem `tasks.md` (ou sem nenhuma task) é pedida e sai sem `tasks` ou com `tasks: []`, e o contador `done/total` (`tasksDone`/`tasksTotal`) bate com as tasks que vieram. O teste afirma também que o `FileSystem` falso não recebe nenhuma escrita e que `list()` não faz I/O de disco.
  - [ ] Minimum implementation makes the test pass: os casos passam e `list()` sem argumento devolve exatamente o que devolvia (sem `tasks`).
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(orca-plugin): T003 `list(open)`: validação do pedido, só linhas conhecidas e corte de 200 por spec`.
- **Notes:** Quote do plano (ADR-6): "só as **100 primeiras entradas** de `open` são consideradas; cada uma precisa ter `workspaceId` e `specDirName` strings de até 1024 unidades e ser um par que existe nas linhas atuais".

### T004 — Orçamento de bytes de tasks por resposta, antes do `capResponse`

- **Status:** done
- **Depends on:** T003
- **Files:**
  - modify: `orca-plugin/src/specs/service.ts`, `orca-plugin/src/specs/snapshot.ts` (orçamento `min(256 KiB, MAX_RESPONSE_BYTES − bytes da resposta sem tasks)`, corte por igual entre as specs abertas pelo fim, conferência final na resposta serializada inteira em laço)
  - test: `orca-plugin/test/unit/serviceTasks.spec.ts`
- **Spec scenarios:** Success criterion #4; Success criterion #5
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: Falham hoje: (a) com 100 specs abertas de 40 tasks, a parte de tasks da resposta é ≤ 256 KiB e a resposta inteira ≤ `MAX_RESPONSE_BYTES`; (b) com linhas que sozinhas ocupam perto de 900 KiB, as tasks vão a zero (`tasks: []`) e **nenhuma spec é cortada por causa das tasks** (`truncated` só se as linhas já estouravam); (c) o corte é por igual entre as specs abertas e pela cauda de cada uma; (d) o `"tasks":[…]` e as vírgulas entram na conta (a resposta final é medida inteira).
  - [ ] Minimum implementation makes the test pass: os casos passam; a suíte do `capResponse` existente continua verde.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(orca-plugin): T004 Orçamento de bytes de tasks por resposta, antes do `capResponse``.
- **Notes:** Quote (ADR-3): "orçamento de bytes de tasks por resposta de `min(256 KiB, MAX_RESPONSE_BYTES − bytes da resposta sem tasks)`". Aqui nasce o número de bytes por task que o T013 registra.

### T005 — Handler de `specs.list` lê `open` e o log não vê conteúdo

- **Status:** done
- **Depends on:** T004
- **Files:**
  - modify: `orca-plugin/src/worker.ts` (o handler passa o input a `service.list`; nenhum campo novo no log)
  - test: `orca-plugin/test/unit/workerLogs.spec.ts`, `orca-plugin/test/unit/workerTasks.spec.ts` (novo)
- **Spec scenarios:** Story 1 scenario 4; Success criterion #6; Success criterion #7
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: Falham hoje: a chamada de `specs.list` com `{ open }` traz `tasks` e a sem input não; `open` com getters que lançam, com Proxy e com 10 000 itens não derruba o handler; uma task com id e título contendo um segredo e um caminho absoluto, e uma spec lida com falha, **nunca** chegam ao `orca.log` (as linhas de log continuam só códigos e contagens, `logSafe`); o manifesto `orca-plugin.json` continua com as capabilities `workspace:read` e `workspace:write` e mais nada.
  - [ ] Minimum implementation makes the test pass: os casos passam e `workerLogs.spec.ts` segue verde.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(orca-plugin): T005 Handler de `specs.list` lê `open` e o log não vê conteúdo`.
- **Notes:** Art. VI: nenhuma chamada nova de `log`; o teste procura o segredo em todas as linhas capturadas.

### T006 — Leitura hostil de `tasks.md`: tempo e tamanho

- **Status:** done
- **Depends on:** T005
- **Files:**
  - test: `orca-plugin/test/unit/snapshotTasks.spec.ts` (casos novos)
  - modify: `orca-plugin/src/specs/snapshot.ts` somente se o teste vermelho mostrar custo acima do teto
- **Spec scenarios:** Story 4 scenario 2; Success criterion #6
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: Casos: (a) com `FileSystem` falso, um `tasks.md` com 5000 tasks, uma delas com título de 4000 unidades (linha ≤ 4096) e outra com linha de 1 MB (> 4096, ignorada pelo parser) é lido em **menos de 100 ms**, a primeira sai com título cortado em 200 e a segunda não aparece; (b) com `NodeFileSystem` real num diretório temporário, um `tasks.md` acima de 512 KiB deixa a spec sem tasks e com a leitura recusada (comportamento da 0037), sem lançar. Se (a) já passar, o vermelho é a ausência do teste: registrar isso na task em vez de inventar código.
  - [ ] Minimum implementation makes the test pass: os dois casos passam com o código de T001 a T005, ou com a menor correção que o vermelho exigir.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(orca-plugin): T006 Leitura hostil de `tasks.md`: tempo e tamanho`.
- **Notes:** Quote da spec: "lido em menos de 100 ms no worker"; `MAX_INTERPRETED_LINE` 4096 e o teto de arquivo de 512 KiB são da 0037 (`vendor/parser/limits.ts`, `nodeFileSystem.ts`).


**Phase 2 — Modelo da árvore: ícones, nós e limites**

### T007 — Nós de task: ícones, rótulo, descrição, chaves e alvo de clique

- **Status:** done
- **Depends on:** T001
- **Files:**
  - modify: `orca-plugin/src/panelModel.ts` (`TaskIcon`, tabela `pending`→`more`, `in_progress`→`play`, `blocked`→`error`, `done`→`check`, `unknown`→`info`; folha por task depois dos artefatos; chave `<chave da spec>/t:<id escapado>` com `distinct`; descrição = estado em texto; rótulo `id — título` ≤ 256 unidades, só o id se o título for vazio; `buildActions` leva a folha ao alvo `artifact: "tasks"` da spec)
  - test: `orca-plugin/test/unit/panelModelTasks.spec.ts` (novo)
- **Spec scenarios:** Story 1 scenario 1, scenario 2, scenario 4; Story 2 scenario 3; Success criterion #1; Success criterion #2; Success criterion #8
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: Falham hoje: os cinco estados têm cinco ícones distintos (`new Set(icons).size === 5`) e cada um é um `IconName` válido; a descrição traz `pending`, `in progress`, `blocked`, `done` ou `unknown`; `unknown` nunca é desenhado com o ícone de `pending`; a ordem é a do arquivo; o contador `3/5 tasks` da linha da spec fica igual e bate com as folhas; o rótulo de um id e título gigantes fica ≤ 256 e sem partir par substituto; duas tasks `T001` em dois worktrees têm chaves diferentes e apontam cada uma para o `tasks.md` da **sua** spec e do **seu** `workspaceId`; duas `T001` na mesma spec têm chaves distintas (`distinct`); uma spec colapsada não desenha folha.
  - [ ] Minimum implementation makes the test pass: os casos passam e `panelModel*.spec.ts` existentes seguem verdes (a folha só aparece quando a linha traz `tasks`).
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(orca-plugin): T007 Nós de task: ícones, rótulo, descrição, chaves e alvo de clique`.
- **Notes:** Quote (ADR-4): "`pending` → `more`, `in_progress` → `play`, `blocked` → `error`, `done` → `check`, `unknown` → `info`". A tabela era provisória até o `shot` do T015; com a captura dispensada (nota do T015), fica como está, sem conferência visual no Orca real.

### T008 — Desenho com `taskCap`: custo, base sem corte, busca binária e folha de aviso

- **Status:** done
- **Depends on:** T007
- **Files:**
  - modify: `orca-plugin/src/panelModel.ts` (`specCost` com `drawn` e a folha `… N more tasks not shown` quando `tasksTotal > drawn`; etapa 1: base sem tasks, e se ela corta specs as tasks ficam desligadas; etapa 2: busca binária do maior `taskCap` em 0..200 com `hiddenSpecs = 0` e `treeBytes ≤ MAX_TREE_BYTES` a `limit = MAX_TREE_ITEMS`; fallback: tasks desligadas; `TreeResult.hiddenTasks`)
  - modify: `orca-plugin/test/unit/panelModel.spec.ts`, `orca-plugin/test/unit/panelUi.spec.ts`, `orca-plugin/test/unit/panelStates.spec.ts` (`TreeResult` ganha `hiddenTasks`; o `deep.equal` exato da linha ~316)
  - test: `orca-plugin/test/unit/panelModelTasks.spec.ts`
- **Spec scenarios:** Story 4 scenario 1, scenario 3; Success criterion #4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: Falham hoje: com 5 worktrees × 60 specs × 40 tasks (300 specs abertas, 12 000 tasks alimentadas direto nas linhas) a árvore fica em ≤ 1900 itens e ≤ 400 KiB, **nenhuma spec é cortada** (`hiddenSpecs` 0), cada spec aberta mostra o mesmo número de tasks e a folha `… N more tasks not shown` com `N = tasksTotal − desenhadas`, e `hiddenTasks` soma o que faltou; uma linha com `tasks` de 200 e `tasksTotal` de 300 ganha folha de aviso mesmo com `taskCap` 200; `tasks: []` com `tasksTotal` 5 ganha folha de aviso; sem o campo `tasks` (não carregada) só há artefatos e nenhum aviso; quando a base (sem tasks) já corta specs, as tasks não são desenhadas e `hiddenTasks` soma `tasksTotal` das abertas que trouxeram `tasks`; se nem `taskCap = 0` cabe, as tasks voltam a ficar desligadas; o predicado é monótono (teste com `taskCap` crescente).
  - [ ] Minimum implementation makes the test pass: os casos passam, e a cena `huge long titles` e as de 0037 seguem iguais quando nenhuma linha traz `tasks`.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(orca-plugin): T008 Desenho com `taskCap`: custo, base sem corte, busca binária e folha de aviso`.
- **Notes:** Quote da spec: "as tasks são cortadas antes das specs … o corte de specs que a 0037 já faz … continua valendo"; limites `MAX_TREE_ITEMS = 1900`, `MAX_TREE_BYTES = 400 * 1024`.

### T009 — Aviso do painel quando tasks foram omitidas

- **Status:** done
- **Depends on:** T008
- **Files:**
  - modify: `orca-plugin/src/panelModel.ts` (`TASKS_CLIPPED_NOTICE`, fixo, sem conteúdo de spec; entra em `notices` quando `hiddenTasks > 0`)
  - test: `orca-plugin/test/unit/panelStates.spec.ts`, `orca-plugin/test/unit/panelModelTasks.spec.ts`
- **Spec scenarios:** Story 4 scenario 1; Success criterion #4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: Falham hoje: com `hiddenTasks > 0` o `viewState` traz `TASKS_CLIPPED_NOTICE` e a árvore continua; com `hiddenTasks` 0 o aviso não aparece; o aviso é uma constante (nenhum título, id ou caminho nele); o aviso convive com `CLIPPED_NOTICE` e `TRUNCATED_NOTICE` sem se repetir.
  - [ ] Minimum implementation makes the test pass: os casos passam.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(orca-plugin): T009 Aviso do painel quando tasks foram omitidas`.
- **Notes:** Art. VI: o texto do aviso é fixo, como os da 0037.

### T010 — Tipos do Orca, fixtures e cenas de `orca plugin check` com tasks

- **Status:** done
- **Depends on:** T009
- **Files:**
  - modify: `orca-plugin/scripts/orca-types.check.ts` (os ícones das folhas e o input de `specs.list` compilam contra os tipos reais)
  - modify: `orca-plugin/src/panelFixtures.ts`, `orca-plugin/src/panel.check.ts` (cenas `tasks` e `tasks clipped`; `remote out of focus` continua sem folhas)
  - test: `orca-plugin/test/unit/panelCheck.spec.ts`, `orca-plugin/test/unit/orcaTypes.spec.ts`
- **Spec scenarios:** Story 1 scenario 1, scenario 3; Success criterion #2
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: Falham hoje: `panelCheck.spec.ts` lista as cenas esperadas (agora com `tasks` e `tasks clipped`) e a cena `tasks` mostra, na árvore desenhada, as cinco descrições de estado; a cena `remote out of focus` não tem folha de task; `orcaTypes.spec.ts` (com `.orca/types`) compila `buildTree(...).items` como `readonly TreeItem[]` com `icon` e o `specs.list` com input.
  - [ ] Minimum implementation makes the test pass: os casos passam, `npm run typecheck` e `npx tsc -p tsconfig.orca.json` passam.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(orca-plugin): T010 Tipos do Orca, fixtures e cenas de `orca plugin check` com tasks`.
- **Notes:** `orca plugin check` roda só nas cenas (não pressiona); a validação visual real é o T015. **Nota (revisão T010):** as cenas de `orca plugin check` não conseguem abrir uma spec (o `ui` é um átomo de memória que `persisted` não semeia; três tentativas confirmaram), então as cenas `tasks` e `tasks clipped` mostram as specs fechadas e as cinco folhas e a nota de corte são provadas pelo modelo sobre as mesmas fixtures. O T011 prova a spec aberta no kit (`panel.expand`) e o T015 precisa de um `shot` depois de abrir a spec no Orca real. `listInput` em `scripts/orca-types.check.ts` é um marcador `= undefined`: o T011 deve trocá-lo por `= listRequest`.


**Phase 3 — Painel: fiação e compatibilidade**

### T011 — Painel: pede tasks das specs abertas e atualiza ao abrir ou fechar

- **Status:** done
- **Depends on:** T005, T010
- **Files:**
  - modify: `orca-plugin/src/panel.tsx` (`PluginRequests['specs.list']` com `input`; `fetch` envia `{ open }` com no máximo 100 specs abertas, na ordem em que foram abertas; `onToggle` pede `refresh("changed")`)
  - modify: `orca-plugin/src/panelModel.ts` (função pura que devolve o `open` a partir de `PanelUi` e dos alvos de `buildActions`)
  - modify: `orca-plugin/src/panel.test.tsx` (as contagens e sequências de `specs.list` mudam: linhas ~149, 292, 328, 362-366, 495)
  - test: `orca-plugin/src/panel.test.tsx`, `orca-plugin/test/unit/panelUi.spec.ts`
- **Spec scenarios:** Story 3 scenario 1, scenario 2; Story 2 scenario 1, scenario 2, scenario 4; Success criterion #3; Success criterion #8
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: No kit `orca/testing`, falham hoje: abrir uma spec dispara um `specs.list` com a spec em `open` e as tasks aparecem na resposta seguinte, **sem recolher a spec e sem mover a seleção**; fechar tira a spec do `open`; um `specs.changed` com `in_progress`→`done` troca o ícone e a descrição da task e o contador da linha; uma task nova aparece no fim; `tasks.md` apagado faz a lista sumir; pressionar uma task envia `artifact.open` com `artifact: "tasks"`, `workspaceId` e `specDirName` da spec dela; com `missing` o painel mostra a mensagem e pede a lista de novo; uma task de worktree fora de foco usa o mesmo `artifact.open` (o `workspace.open` é do worker, da 0037); mais de 100 abertas mandam só 100.
  - [ ] Minimum implementation makes the test pass: os cenários passam e os 38 do kit anteriores seguem verdes, com as contagens atualizadas e justificadas no diff.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(orca-plugin): T011 Painel: pede tasks das specs abertas e atualiza ao abrir ou fechar`.
- **Notes:** O painel nunca envia caminho, só ids (como na 0037). A primeira chamada (`mount`) vai sem `open`: o estado inicial não mudou.

### T012 — Compatibilidade nos dois sentidos: painel antigo e worker antigo

- **Status:** done
- **Depends on:** T011
- **Files:**
  - test: `orca-plugin/src/panel.test.tsx`, `orca-plugin/test/unit/workerTasks.spec.ts`
- **Spec scenarios:** Story 1 scenario 3; Success criterion #7
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: Falham hoje (ou, se já passarem, o vermelho é a ausência do teste): (a) um worker que ignora `open` e devolve linhas sem `tasks` faz o painel desenhar a spec aberta só com os artefatos, sem erro, sem aviso e sem estado de carregamento preso; (b) um painel antigo que chama `specs.list` sem input recebe a lista como hoje; (c) uma resposta cujo `tasks` é malformado (não array, itens sem `id`, `status` desconhecido) nunca lança: o painel cai em "sem tasks" ou em `unknown`.
  - [ ] Minimum implementation makes the test pass: os casos passam, com o menor ajuste no modelo se o vermelho mostrar uma exceção.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(orca-plugin): T012 Compatibilidade nos dois sentidos: painel antigo e worker antigo`.
- **Notes:** ADR-1: "a degradação é 'sem lista', nunca erro".


**Phase 4 — Evidência e documentação**

### T013 — Medições: bytes por task, tamanho da resposta e latência do worker

- **Status:** done
- **Depends on:** T012
- **Files:**
  - create: `specs/0039-orca-task-list/evidence/commands.txt`
  - create: `specs/0039-orca-task-list/research.md`
  - test: script descartável em `scratchpad` que importa `createWorker` e mede (não entra no repositório)
- **Spec scenarios:** Success criterion #3; Success criterion #5
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: O "teste" é o script de medição: ele afirma que (a) a resposta com 100 specs abertas de 40 tasks fica ≤ 900 KiB e a parte de tasks ≤ 256 KiB; (b) do `tasks.md` salvo até o `specs.list` trazer o novo `rev`, o worker leva ≤ 2 s com as tasks enviadas (a 0037 mediu 492 ms sem elas). Sai com erro enquanto `evidence/commands.txt` não tem os números reais.
  - [ ] Minimum implementation makes the test pass: `commands.txt` e `research.md` registram, com o comando e a saída reais, os bytes por task, o tamanho da resposta e a latência; dizem em uma frase que o `post` e o redesenho do painel **não** foram cronometrados.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `docs(orca-plugin): T013 Medições: bytes por task, tamanho da resposta e latência do worker`.
- **Notes:** Se a leitura com 12 000 tasks passar de 50 ms (ADR-2), parar e rever o plano antes de seguir.

### T014 — Docs: README, CHANGELOG `[Unreleased]`, testes de documentação e nota na 0037

- **Status:** done
- **Depends on:** T012
- **Files:**
  - modify: `orca-plugin/README.md`, `orca-plugin/CHANGELOG.md` (a primeira entrada em `[Unreleased]` depois da 0.1.0)
  - modify: `orca-plugin/test/unit/docs.spec.ts` (deixa de exigir `[Unreleased]` vazio; mantém a ordem dos títulos e as asserções do bloco da 0.1.0)
  - modify: `README.md` (raiz, só se descrever o painel sem tasks), `specs/0037-orca-spec-explorer/plan.md` (nota no ADR-4 apontando para a 0039, sem reescrever)
  - test: `orca-plugin/test/unit/docs.spec.ts`, `orca-plugin/test/unit/repoDocs.spec.ts`
- **Spec scenarios:** Success criterion #1; Success criterion #2
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: Falham hoje: `docs.spec.ts` exige que o README diga que o painel lista as tasks de uma spec aberta, com o ícone e o estado em texto, e que o limite é de 100 specs abertas e 200 tasks por spec; exige que o CHANGELOG `[Unreleased]` tenha a entrada e que o bloco da 0.1.0 não mude; `repoDocs.spec.ts` continua proibindo `\d+ s|ms`, "instant" e "real-time" no README raiz.
  - [ ] Minimum implementation makes the test pass: os testes passam e `npx markdownlint-cli2` (sem o PATH do Node 20) não acusa nada nos `.md` alterados.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `docs(orca-plugin): T014 Docs: README, CHANGELOG `[Unreleased]`, testes de documentação e nota na 0037`.
- **Notes:** Sem promessa de latência no README (a 0037 não cronometrou o redesenho).

### T015 — Evidência no Orca real: `plugin validate`, `check`, `test` e `shot` com tasks abertas

- **Status:** done
- **Depends on:** T014
- **Files:**
  - modify: `specs/0039-orca-task-list/evidence/commands.txt`
  - create: `specs/0039-orca-task-list/evidence/panel-live.png` (no lugar de `panel-tasks.png`, dispensado)
  - test: `orca plugin validate|check|test orca-plugin` e `orca plugin shot local.aiadev-spec-explorer`
- **Spec scenarios:** Success criterion #1; Success criterion #2
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: O "teste" é a captura: `orca plugin validate`, `check` e `test` saem com 0, e o PNG de `shot` mostra uma spec com tasks abertas, cinco estados reconhecíveis. **Só o orquestrador executa `dev load/reload`, `shot` e qualquer aprovação, com a autorização do usuário na conversa** (nunca um subagente). Se dois ícones se confundirem no PNG, a tabela do T007 muda (um arquivo e seus testes) antes de seguir.
  - [ ] Minimum implementation makes the test pass: `commands.txt` tem as saídas e o PNG está em `evidence/`; o plugin `dev` volta ao estado em que o usuário o deixou.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `docs(orca-plugin): T015 Evidência no Orca real: `plugin validate`, `check`, `test` e `shot` com tasks abertas`.
- **Notes:** A captura depende do foco do Orca no projeto certo (o painel segue o foco): confirmar com o usuário antes de trocar de projeto. **Dispensa (2026-12-29):** o mantenedor dispensou, na conversa, o PNG com uma spec aberta; os cinco estados reconhecíveis na tela não foram conferidos no Orca real. `validate`, `check` e `test` saíram com 0 e `panel-live.png` mostra o painel ao vivo com as specs recolhidas. Detalhes em `evidence/commands.txt` e na *Complexity tracking* do `plan.md`.

### T016 — Verificação final: suítes, validadores e conferência com a spec

- **Status:** pending
- **Depends on:** T015
- **Files:**
  - modify: `specs/0039-orca-task-list/tasks.md` (caixas marcadas só com evidência)
  - test: `npm --prefix orca-plugin test`, `npm --prefix orca-plugin run typecheck`, `npx tsc -p tsconfig.orca.json`, `node orca-plugin/scripts/sync-vendor.mjs --check`, `npm --prefix vscode-extension run test:unit`, `python3 scripts/validate_skills.py`
- **Spec scenarios:** Success criterion #1; Success criterion #2; Success criterion #3; Success criterion #4; Success criterion #5; Success criterion #6; Success criterion #7; Success criterion #8; Story 2 scenario 3
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: O "teste" é a suíte inteira no estado final, mais `aiadev preflight finishing-a-branch` e a conferência de cada critério da spec contra o código (`analyze`).
  - [ ] Minimum implementation makes the test pass: todos os comandos saem com 0 e o resultado vai para a descrição da PR.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `chore(orca-plugin): T016 Verificação final: suítes, validadores e conferência com a spec`.
- **Notes:** A release do plugin (0.2.0, tag, entrada de catálogo) fica fora e só acontece se o usuário pedir.

### T017 — Fechar as lacunas do `analyze`: limites no README e conferência do ADR-2

- **Status:** done
- **Depends on:** T014
- **Files:**
  - modify: `orca-plugin/README.md` (limites que faltam: o corte pode esconder a task `in_progress` ou `blocked`; o orçamento de 256 KiB de tasks por resposta do worker faz uma spec com 40 tasks mostrar menos quando há muitas specs abertas; um worktree remoto fora de foco não mostra tasks; as tasks chegam uma ida e volta depois dos artefatos)
  - modify: `orca-plugin/test/unit/docs.spec.ts` (exige cada um desses limites no README)
  - modify: `specs/0039-orca-task-list/plan.md` (a nota do ADR-2 ganha o A/B contra `main`; `Plan version` sobe para 2)
  - test: `orca-plugin/test/unit/docs.spec.ts`
- **Spec scenarios:** Success criterion #4; Success criterion #6
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `docs.spec.ts` exige as quatro frases de limite no README e falha porque o README não as tem.
  - [ ] Minimum implementation makes the test pass: README com os quatro limites, sem promessa de latência; suíte inteira verde.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `docs(orca-plugin): T017 Fechar as lacunas do analyze: limites no README e conferência do ADR-2`.
- **Notes:** Origem: relatório do `analyze` (G3 a G6). G3 (a saída vermelha de cada task não foi registrada nas caixas, e as caixas de aceite ficaram sem marcar) é tratada na PR: o histórico de commits com testes e o `.review-log.jsonl` são a evidência; as caixas não são marcadas retroativamente.

## Parallelization hints

- Serial por padrão: T001 a T006 mexem em `service.ts`, `snapshot.ts` e `serviceTasks.spec.ts`.
- Parallel group A: T007 (só `panelModel.ts`, depende de T001) pode correr ao lado de T002 a T006 (arquivos do worker); T008 em diante é serial.
- O resto é serial.

## Post-task checklist

After every task: commit references the task id; status updated.

After all tasks:

- [ ] Full test suite passes (`npm --prefix orca-plugin test`; `npm --prefix vscode-extension run test:unit`).
- [ ] `analyze` skill runs and reports no drift vs spec / plan.
- [ ] Hand off to `requesting-code-review` to open the PR.
