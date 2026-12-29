# Implementation plan: Lista de tasks com ícone de status no plugin do Orca

> Produced by the `plan` skill: **how** the spec is realized. Do not rewrite `spec.md` here.

**Branch:** `feature/0039-orca-task-list`
**Date:** 2026-12-18
**Spec:** [spec.md](./spec.md)
**Plan version:** 3
**Language:** pt-BR <!-- mirrors spec.md; write plan prose in this language. -->

---

## Summary

O worker passa a guardar, por spec, a lista de tasks que o parser já produz (`id`, título curto, status) e a entregá-la **só para as specs que o painel tem abertas**: `specs.list` ganha um parâmetro opcional `open` (as specs abertas, por `workspaceId` e `specDirName`) e devolve `tasks` nas linhas correspondentes (no máximo 100 specs por chamada). Assim as tasks viajam na mesma resposta, com o mesmo `epoch` e `rev` do contador da linha, e uma spec fechada continua custando o que custa hoje. No painel, `buildTree` desenha cada task como uma folha sob a spec, depois dos artefatos, com um ícone do conjunto fechado do Orca (`check`, `play`, `error`, `more`, `info`) e o estado também em texto na descrição. Os limites são aplicados em camadas: o worker corta tasks por spec e por resposta; o modelo da árvore reduz o número de tasks por spec (igual para todas as abertas) até caber em 1900 itens e 400 KiB **sem cortar nenhuma spec**; se a árvore já corta specs sem tasks (corte da 0037), as tasks não são desenhadas. Clicar numa task usa o `artifact.open` existente, com `artifact: "tasks"`. O plugin continua só leitura, sem capability nova.

## Technical context

| Field | Value |
|---|---|
| Active preset | none (framework repo; `orca-plugin/` is the TypeScript package of spec 0037) |
| Language / runtime | TypeScript 5; worker on Node 24 (Orca 1.4.x), panel in Orca's TSX sandbox (`orca`, `orca/*` and relative imports only) |
| Primary dependencies | none new. Vendored parser (`orca-plugin/src/vendor/parser/`, copy of `vscode-extension/src/parser/`), Orca `Tree` (`TreeItem.icon` is the closed `IconName` union) |
| Storage | none persisted. The worker keeps the tasks of every spec in memory (bounded by the 512 KiB file cap) |
| Testing framework | mocha + chai (`test/unit`), Orca kit `orca/testing` (`panel.test.tsx`), `orca plugin check` scenes (`panel.check.ts`) |
| Target platform(s) | Orca desktop 1.4.x (host API 1.10), macOS first |
| Performance budget | Mudança em `tasks.md` até novo `rev`: ≤ 2 s no worker (a 0037 mediu 492 ms sem tasks; será remedido com tasks, T-evidência). Worker lê um `tasks.md` hostil de 5000 tasks em < 100 ms. Resposta de `specs.list` com tasks ≤ 900 KiB (`MAX_RESPONSE_BYTES`), e a parte de tasks ≤ 256 KiB e ≤ o que sobra de 900 KiB depois das linhas. `post` e redesenho do painel **não** são cronometrados (ponta a ponta não medido, como na 0037) |
| Security considerations | Painel não é confiável: `open` é validado no worker (as 100 primeiras entradas, ids só aceitos se forem linhas conhecidas). Id e título de task vêm de repositório não confiável: cortados no worker (id 32, título 200 unidades), rótulo cortado em 256 no painel; nenhum título, caminho absoluto ou mensagem de exceção em log ou em DTO além do próprio título (Art. VI). Capabilities do manifesto não mudam |

## Constitution check

> One row per applicable article; `N/A` allowed. Every `FAIL` needs a **Complexity tracking** row.

| Article | Applies? | Status | Evidence |
|---|---|---|---|
| I. Spec-first | Yes | PASS | `spec.md` aprovada em 2026-12-18 pelo `spec-document-reviewer` na 4ª rodada (veredito `APPROVED` com `### Why no issues` de 5 bullets; o `.review-log.jsonl` é dos reviewers de código por task, então os vereditos de revisão de documentos não vão para ele: a spec foi aprovada na 4ª rodada e este plano na 3ª, pelos reviewers de documento, com as rodadas anteriores `CHANGES_REQUESTED` corrigidas; o `Status` da spec passa a `Approved`), zero marcadores; o pedido do usuário é de 2026-12-18. Esta feature reabre uma decisão da 0037 (DTO sem tasks); a 0037 recebe uma nota (T-docs) em vez de ser reescrita |
| II. Test-first | Yes | PASS | Cada task do `tasks.md` começa por teste falhando e registra o comando e a saída vermelha na própria task (a 0037 não registrou o vermelho: lição aplicada aqui). Mutação: os reviewers por task rodam as sondas de mutação que a 0037 usou |
| III. Simplicity | Yes | PASS | Sem pacote novo, sem request novo, sem estado novo de sincronização: o parâmetro `open` reaproveita `specs.list` e o `createSync` (uma resposta, um `rev`). O corte reaproveita o padrão da busca binária de `buildTree`. Alternativa mais simples rejeitada: mandar todas as tasks sempre (ADR-1) |
| IV. Evidence over claims | Yes | PASS | O plano exige: bytes por task medidos (T-medição), `orca plugin shot` com tasks expandidas no Orca real, `orca plugin validate/check/test` com saída de 0, e declara o que **não** é medido (post e redesenho). O `shot` com tasks expandidas foi dispensado; ver a nota em *Complexity tracking* |
| V. Provider pattern | No | N/A | Nenhum provider de terceiro adicionado (`orca-plugin/` só lê arquivos locais) |
| VI. Privacy by design | Yes | PASS | Nenhum log novo carrega título, id de task ou caminho; `logSafe` continua sendo a única via (`orca-plugin/src/log.ts`); o DTO leva o título (cortado) porque a tela o mostra, nunca um caminho; `test/unit/workerLogs.spec.ts` (que já cobre vazamento de título com um segredo, linhas 332-389) ganha casos com id e título de task hostis |
| VII. Attribution | No | N/A | Nenhum código nem texto de terceiros novo; o parser vendorizado e o `CREDITS.md` da 0037 não mudam |

## Architecture decisions

### ADR-1 — As tasks viajam em `specs.list`, só das specs abertas (parâmetro `open`)

- **Decisão:** `specs.list` aceita `input?: { open?: OpenSpec[] }` (`OpenSpec = { workspaceId, specDirName }`). Para cada linha cuja spec está em `open`, a resposta traz `tasks: TaskRow[]` (possivelmente `[]` quando o orçamento da resposta acabou). O número de tasks omitidas é sempre `tasksTotal` (já na linha) menos as que vieram. O painel monta `open` a partir das chaves abertas do seu estado (`PanelUi.specs` → `NodeTarget` de `buildActions`), no máximo 100. Ao abrir ou fechar uma spec o painel pede uma atualização (`refresh("changed")`, a razão `soft` que já existe).
- **Razão:** (a) a lista de tasks de uma spec abre depois do contador na mesma resposta, então "3/5" e as cinco tasks nunca divergem (o critério da Story 1, cenário 4); (b) o `rev` e o `epoch` da 0037 continuam valendo sem mudança (`panelSync.ts` guarda o equal-`rev` como não obsoleto, então a mesma revisão com tasks de outra seleção entra); (c) o custo só existe para o que a pessoa abriu (Story 4, cenário 3); (d) não cria um segundo request, nem um segundo estado de sincronização.
- **Alternativas:** (1) mandar as tasks de **todas** as specs em toda resposta: 12 000 tasks × ~75 bytes passa de 900 KiB e o `capResponse` cortaria specs por causa das tasks, o contrário da regra de corte da spec. (2) um request novo `specs.tasks` por spec aberta: dois pedidos em voo, `rev` diferente entre a lista e as tasks, e a máquina de `panelSync` precisaria de uma cópia. (3) `hasChildren` lazy do `Tree` para as tasks: o `Tree` mostra uma linha "carregando" que, na 0037, travou quando o filho nunca chegou (`TreeResult.open`); a abertura continua síncrona para os artefatos e as tasks entram na resposta seguinte.
- **Trade-offs:** abrir uma spec custa um `specs.list` a mais (em memória no worker, sem I/O: `list()` não lê disco); as tasks aparecem depois dos artefatos, uma ida e volta depois. Não é medido de ponta a ponta (ver Performance budget). Um painel antigo que não envia `open` continua funcionando (sem tasks), e um worker antigo ignora `open` (sem tasks): a degradação é "sem lista", nunca erro.

### ADR-2 — O worker guarda as tasks por spec e entra no `rev`

- **Decisão:** `buildWorktreeSnapshot` passa a devolver `{ rows, tasks }`, onde `tasks` mapeia `specDirName` para `TaskRow[]` (`id`, `title` cortado em `MAX_TITLE_CHARS`, `status`), na ordem do arquivo. `WorktreeState` guarda `tasks` ao lado de `rows`. A chave comparada em `changed()` (`snapshotKey`) passa a incluir uma assinatura das tasks de cada spec, para que `in_progress` → `blocked` (que não muda o contador) mova o `rev` e dispare `specs.changed`, **inclusive numa spec fechada** (um `specs.changed` a mais, sem custo: o painel só relê).
- **Razão:** hoje `rev` só anda quando uma linha muda; sem as tasks na chave, uma mudança de status sem mudança de contagem não chegaria ao painel até o batimento de 60 s.
- **Trade-offs:** a chave serializada cresce com o número de tasks (60 000 tasks lidas, ~4,5 MB de JSON por comparação). Mitigação: a assinatura (`tasksSig`: FNV-1a de 32 bits sobre `id|status|título` de cada task, mais o total; uma cópia no worker, porque o `fingerprint` do painel é privado de `panelModel.ts`) é calculada **uma vez por leitura** e guardada em `WorktreeState`, não a cada `changed()`; a chave leva só a assinatura. A medição fica no T-medição e, se a leitura passar de 50 ms com 12 000 tasks, o plano muda aqui. Uma colisão de 32 bits deixaria de mover o `rev` por uma troca de status (probabilidade ~2⁻³² por mudança; o batimento de 60 s corrige).
- **Nota (revisão T013, 2026-12-18):** a medição ([research.md](./research.md)) deu 53,5 ms para ler 300 specs × 40 tasks (12 000), acima do portão literal de 50 ms. O portão existe para proteger o custo que **esta feature** acrescenta (assinatura e linhas de task), e esse custo é de cerca de 4 ms (`tasksSig` 3,3 ms, `toTaskRow` 0,3 ms); o resto é a leitura e o parse dos `tasks.md`, trabalho que a 0037 já fazia (28,5 ms sem `tasks.md`, 54,6 ms em `buildSpecModels` com eles). A leitura roda uma vez por mudança, depois do debounce de 250 ms, e a latência medida do worker ficou em 380 ms no pior caso contra o teto de 2 s. Conferência contra `main` (o revisor do T013 leu o mesmo worktree de 300 specs × 40 tasks com o código do merge-base `ef90ea0` e com a branch, melhor de 7): `main` 57,5 e 54,3 ms, branch 54,3 e 53,5 ms, ou seja, a branch não acrescenta custo além do ruído. Decisão: o desenho do ADR-2 fica, e o portão passa a valer sobre o custo acrescentado (≤ 50 ms), não sobre a leitura total, que depende da máquina (99,9 ms numa rodada ocupada). Não há mudança de código.

### ADR-3 — Corte em camadas: o worker limita tasks pelo orçamento que sobra; o modelo corta tasks antes de cortar specs

- **Decisão (worker):** `MAX_TASKS_PER_SPEC = 200` por spec aberta e um orçamento de bytes de tasks por resposta de `min(256 KiB, MAX_RESPONSE_BYTES − bytes da resposta sem tasks)`. O orçamento é medido **depois** de montadas as linhas, e as tasks que não cabem são cortadas por igual entre as specs abertas, do fim para o começo, até zero (`tasks: []`). A conferência final é sobre a resposta inteira serializada (com o `"tasks":[…]` e as vírgulas de cada spec aberta), num laço que corta mais até caber, para que o orçamento nunca estoure por algo como 1 KB de invólucro e faça o `capResponse` cortar uma spec. Por isso as tasks nunca fazem o `capResponse` cortar specs: quando as linhas sozinhas já passam de 900 KiB, o orçamento é zero e o corte de specs é o da 0037. Teste: resposta base quase cheia (linhas perto de 900 KiB) com specs abertas que têm tasks.
- **Borda do orçamento (nota da T004):** a referência é o corte da 0037 (`capResponse` sobre as linhas sem tasks). As specs abertas ficam com `tasks: []` só quando isso não custa nenhuma linha (mesmas linhas e mesmo `truncated`); quando nem os invólucros vazios (`,"tasks":[]`, ~11 bytes por spec aberta) cabem sem custar uma spec, a resposta é a da 0037 byte a byte e as linhas vão **sem** a chave `tasks` ("não carregada"): o painel desenha só os artefatos, sem folha de aviso. O teto de 256 KiB é macio em `taskCap = 0` pelo mesmo motivo (até ~1,1 KB de invólucros).
- **Decisão (modelo):** `specCost(row, expanded, taskCap)` passa a ser `1 + artefatos + (row.tasks ? drawn + (row.tasksTotal > drawn ? 1 : 0) : 0)`, com `drawn = min(taskCap, row.tasks.length)`; o `1` da folha `… N more tasks not shown` existe quando `tasksTotal > drawn`, seja o corte do worker (200 por spec, ou `tasks: []` com o orçamento gasto) ou do `taskCap`. `N` = `row.tasksTotal − drawn`. O mesmo `drawn`/`tasksTotal` vale em `hiddenTasks` e no predicado da busca. O desenho é feito em duas etapas:
  1. **Base:** `draw` com as tasks desligadas (como na 0037). Se a base já corta specs (`hiddenSpecs > 0`, por itens ou por bytes), as tasks **não são desenhadas** e `hiddenTasks` soma `tasksTotal` das specs abertas cuja linha trouxe o campo `tasks`: a regra da spec diz que o corte de specs da 0037 continua valendo e não é tratado aqui.
  2. **Tasks:** só quando a base não corta nada, busca binária do maior `taskCap` em `0..200` tal que `draw(taskCap)` tenha `hiddenSpecs = 0` e `treeBytes ≤ MAX_TREE_BYTES`, com `limit = MAX_TREE_ITEMS`. O predicado é monótono (mais tasks, mais itens e bytes). Se nem `taskCap = 0` (que custa uma folha de aviso por spec aberta) cabe, as tasks voltam a ficar desligadas e o painel mostra só `TASKS_CLIPPED_NOTICE`.
  - `TreeResult` ganha `hiddenTasks`; os dois casos são distintos. **Sem o campo `tasks`** (a primeira resposta depois de abrir, ou uma spec além das 100 do `open`): "não carregada"; desenha só os artefatos, sem folha de aviso e sem entrar em `hiddenTasks`. **Com `tasks` presente** (inclusive `[]`) e `tasksTotal > drawn`: "cortada"; desenha a folha de aviso e conta `tasksTotal − drawn` em `hiddenTasks`.
- **Razão:** é a regra da spec (tasks antes de specs, partes iguais, cauda de cada spec). A busca binária segue o padrão que `buildTree` já usa para os bytes, e o custo por spec entra na mesma contabilidade `used`/`allot` de `build()`.
- **Trade-offs:** "partes iguais" é um teto igual por spec, não uma redistribuição: uma spec com 3 tasks nunca perde nada e a sobra dela não vai para outra (mais simples; a diferença só aparece acima de 1900 itens). A cauda pode esconder a task `in_progress` ou `blocked` (risco aceito na spec, sem filtro por estado). Com mais de 100 specs abertas, as além da centésima não mostram tasks (limite do ADR-6, registrado como risco).

### ADR-4 — Ícones: tabela fixa de cinco, estado também em texto

- **Decisão:** `pending` → `more`, `in_progress` → `play`, `blocked` → `error`, `done` → `check`, `unknown` → `info`. A descrição de cada task é o estado em texto (`pending`, `in progress`, `blocked`, `done`, `unknown`). `TreeNode.icon` passa a ser um subconjunto literal desses cinco nomes (`TaskIcon`), e `scripts/orca-types.check.ts` continua atribuindo `buildTree(...).items` a `readonly TreeItem[]`, o que prova no compilador que cada nome é um `IconName`.
- **Razão:** `IconName` é fechado e o `Tree` não tem cor nem animação; os cinco nomes existem em `.orca/types/orca/index.d.ts` e são distintos entre si. O texto é a rede de segurança dos ícones que, sem cor, podem não se distinguir de relance.
- **Trade-offs:** a tabela é uma escolha de semântica sem cor; o `orca plugin shot` (T-evidência) é o que a valida na tela. Se um par se confundir no PNG, a troca é só da tabela (um arquivo e seus testes), sem mudar o protocolo.
- **Nota (T015, 2026-12-29):** o mantenedor dispensou o `shot` com uma spec aberta. A tabela fica como está, sem conferência visual no Orca real; ver *Complexity tracking*.

### ADR-5 — Abrir pela task reaproveita `artifact.open`

- **Decisão:** a folha de task mapeia, em `buildActions`, para o `NodeTarget` `{ kind: "artifact", artifact: "tasks" }` da própria spec; nenhum `NodeTarget` e nenhum request novo. A chave da folha é `<chave da spec>/t:<id escapado>` (`part()` do modelo escapa `/` e `%`); o prefixo `t:` que o modelo acrescenta nunca é igual aos nomes fixos dos artefatos (`spec`, `plan`, `tasks`), e `distinct()` separa ids repetidos. Task com título vazio mostra só o id como rótulo.
- **Razão:** o efeito de foco (`workspace.open`), o erro `missing` e a reconsulta já estão testados na 0037. Duas tasks de worktrees diferentes têm chaves diferentes porque a chave da spec leva o `workspaceId`.
- **Trade-offs:** o painel não sabe a linha da task e o Orca não aceita linha em `editor.open`; clicar abre o arquivo no topo (non-goal da spec).

### ADR-6 — Entrada não confiável em `open`

- **Decisão:** o handler de `specs.list` lê `open` uma vez. Se não for um array, a chamada se comporta como sem `open`. Do array, só as **100 primeiras entradas** são consideradas; cada uma precisa ter `workspaceId` e `specDirName` strings de até 1024 unidades e ser um par que existe nas linhas atuais, senão é ignorada. As ignoradas e as além da centésima ficam sem `tasks` (o painel as desenha só com artefatos, ver ADR-3). O painel envia no máximo 100 chaves, na ordem em que abriu as specs.
- **Razão:** o painel roda num frame que o worker não controla; a 0037 já trata `artifact.open` assim (`logOpenFailure` só registra nomes que são linhas conhecidas). Um corte por entrada, e não a rejeição do array inteiro, evita que abrir a 101ª spec apague todas as listas.
- **Trade-offs:** a cena da spec com 300 specs abertas só mostra tasks em 100 delas no worker; o teste do modelo alimenta as tasks diretamente (300 specs com tasks) e o teste do worker usa 100 specs abertas. O limite entra em *Open risks* da spec. O worker monta até 100 listas por chamada (cópia em memória), medido no T-medição.

## Project structure changes

```text
orca-plugin/src/protocol.ts                      (modified: TaskRow, OpenSpec, SpecsListRequest, SpecRow.tasks, comentário "no task list" corrigido)
orca-plugin/src/specs/snapshot.ts                (modified: buildWorktreeSnapshot devolve { rows, tasks }; toTaskRow (id 32, título 200); tasksSig; orçamento de tasks da resposta)
orca-plugin/src/specs/service.ts                 (modified: WorktreeState.tasks; snapshotKey inclui as tasks; list(open))
orca-plugin/src/worker.ts                        (modified: handler de specs.list lê e valida `open`)
orca-plugin/src/panelModel.ts                    (modified: TaskIcon, nós de task, taskCap, aviso de corte, NodeTarget das folhas)
orca-plugin/src/panelFixtures.ts                 (modified: cenas com tasks)
orca-plugin/src/panel.check.ts                   (modified: cenas `tasks`, `tasks clipped`)
orca-plugin/src/panel.tsx                        (modified: fetch com `open`; refresh ao abrir ou fechar; PluginRequests['specs.list'].input)
orca-plugin/src/panel.test.tsx                   (modified: cenários do kit com tasks; as contagens e sequências de `specs.list` (linhas ~149, 292, 328, 362-366, 495) mudam porque abrir ou fechar uma spec pede uma atualização)
orca-plugin/scripts/orca-types.check.ts          (modified: tipo de `specs.list` com input; ícones)
orca-plugin/test/unit/snapshotTasks.spec.ts      (new: DTO de tasks, cortes, fixtures da extensão, malformed-task-status)
orca-plugin/test/unit/serviceTasks.spec.ts       (new: `rev` anda com mudança de status; `open` validado; hostil < 100 ms)
orca-plugin/test/unit/panelModelTasks.spec.ts    (new: ícones, chaves, taskCap, 60 specs × 5 worktrees × 40 tasks)
orca-plugin/test/unit/panelCheck.spec.ts         (modified: cenas novas)
orca-plugin/test/unit/workerLogs.spec.ts         (modified: id e título de task hostis nunca chegam ao log)
orca-plugin/test/unit/snapshotWorktree.spec.ts   (modified: novo tipo de retorno de buildWorktreeSnapshot, ~12 chamadas)
orca-plugin/test/unit/currentFeature.spec.ts     (modified: idem)
orca-plugin/test/unit/panelModel.spec.ts         (modified: `TreeResult` com `hiddenTasks`, o `deep.equal` exato da linha ~316)
orca-plugin/test/unit/panelUi.spec.ts, panelStates.spec.ts  (modified: TreeResult e estados)
orca-plugin/test/unit/docs.spec.ts               (modified: o teste exige [Unreleased] vazio; passa a exigir só a ordem dos títulos, mantendo as asserções do bloco da release)
orca-plugin/test/unit/repoDocs.spec.ts           (conferir: o README raiz não pode ter `\d+ s|ms`, "instant" nem "real-time")
orca-plugin/README.md, orca-plugin/CHANGELOG.md  (modified: [Unreleased], a primeira entrada não vazia depois da 0.1.0)
README.md                                        (modified, se citar o painel sem tasks)
specs/0037-orca-spec-explorer/plan.md            (modified: nota no ADR-4 apontando para a 0039; sem reescrever)
specs/0039-orca-task-list/{plan.md,tasks.md,research.md,evidence/}  (new)
```

Não mudam: `orca-plugin.json` (capabilities), `.github/workflows/orca-plugin.yml`, `orca-catalog.json` (a release do catálogo é uma etapa à parte, com versão nova, tag e `release-entry`), `vscode-extension/`, o parser vendorizado.

## Phase breakdown

> Each phase is a checkpoint; order matters across phases, not within.

### Phase 1 — Worker: tasks no DTO e no `rev`

- Tipos do protocolo (`TaskRow`, `OpenSpec`, `SpecsListRequest`).
- `buildWorktreeSnapshot` devolve as tasks; teste sobre as fixtures da extensão (incluindo `malformed-task-status`).
- Estado do serviço e `rev` com tasks; mudança de status sem mudança de contagem move o `rev`.
- `list(open)` com validação de `open` (100 primeiras, pares conhecidos), corte por spec (200) e orçamento de tasks da resposta (ADR-3) antes do `capResponse`; teste com resposta base quase cheia.
- Leitura de `tasks.md` hostil: com `FileSystem` falso (linha entre 4096 e ~400 KiB, 5000 tasks, id e título longos), leitura < 100 ms; com o `NodeFileSystem` real, um `tasks.md` acima de 512 KiB deixa a spec sem tasks.
- Teste de log: título hostil nunca chega a `orca.log`.

### Phase 2 — Modelo da árvore: ícones, nós e limites

- Tabela de ícones e nós de task; chaves e `buildActions`.
- `taskCap` e o aviso de corte; cena `5 worktrees × 60 specs × 40 tasks`; cena hostil (rótulo ≤ 256).
- `scripts/orca-types.check.ts` compila com `icon`.

### Phase 3 — Painel: fiação e cenas

- `panel.tsx` envia `open` e pede atualização ao abrir ou fechar; o painel antigo e o worker antigo degradam sem erro.
- Cenários do kit `orca/testing` e cenas do `orca plugin check` com tasks.

### Phase 4 — Evidência e documentação

- Medição: bytes por task, no modelo (300 specs × 40 tasks alimentadas direto) e na resposta do worker com 100 specs abertas; latência do worker com tasks (`tasks.md` salvo até novo `rev`), registrada em `evidence/commands.txt`.
- `orca plugin shot` com tasks expandidas, num Orca real, com a aprovação do usuário para qualquer `dev load` ou `shot` (a regra da 0037: só eu rodo esses comandos).
- README, CHANGELOG `[Unreleased]` e a nota na 0037.

## Spec coverage

> Cada critério e cenário da spec, e onde é provado. `P1`..`P4` são as fases acima; os ids de task saem de `tasks.md`.

| Spec | Prova |
|---|---|
| Critério 1, Story 1 cen. 1 e 2 | P1: `snapshotTasks.spec.ts` sobre as fixtures da extensão (`canonical`, `malformed-task-status`) com o parser vendorizado; P2: `panelModelTasks.spec.ts` (cinco ícones, `new Set(icons).size === 5`; `unknown` nunca vira `pending`; a ordem é a do arquivo) |
| Critério 2 (estado em texto) | P2: descrição de cada folha traz o estado; cena `orca plugin check` `tasks` |
| Story 1 cen. 3 e 4 (sem `tasks.md`, contador igual) | P2: spec sem `tasks` ou com `tasks: []` e `tasksTotal` 0 não desenha folhas; contador `done/total` vem de `tasksDone`/`tasksTotal` e bate com as folhas |
| Critério 3, Story 3 cen. 1 a 3 | P1: `serviceTasks.spec.ts` (troca de status sem mudar o contador move o `rev`; task nova; `tasks.md` apagado); P3: kit `panel.test.tsx` (a spec continua aberta e a seleção não se move); P4: medição ≤ 2 s no worker |
| Critério 4, Story 4 cen. 1 e 3 | P1: orçamento (resposta base quase cheia); P2: cena 5 × 60 × 40 sem corte de specs e com `… N more tasks not shown`; spec colapsada não desenha tasks; base que já corta specs não desenha tasks; `hiddenTasks` e `TASKS_CLIPPED_NOTICE` |
| Critério 5 (bytes medidos) | P4: bytes por task e tamanho da resposta registrados em `evidence/commands.txt` |
| Critério 6, Story 4 cen. 2 (hostil) | P1: id 32 e título 200 no DTO; `FileSystem` falso (linha de 4096 a ~400 KiB, 5000 tasks) lido em < 100 ms; `NodeFileSystem` real com `tasks.md` > 512 KiB dá spec sem tasks; `workerLogs.spec.ts` sem conteúdo no log; P2: rótulo ≤ 256, linha > 4096 ignorada |
| Critério 7 (só leitura, sem rede, sem log de conteúdo) | P1: `workerLogs.spec.ts`; `orca-plugin.json` não muda (teste de manifesto existente); sem escrita no `FileSystem` falso |
| Critério 8, Story 2 cen. 1 a 4 | P2: folha de task → `NodeTarget` `artifact: "tasks"` da spec certa (`T001` repetida em dois worktrees dá chaves e alvos diferentes); P3: kit com `artifact.open` e erro `missing`; o efeito de foco (`workspace.open`) é o da 0037 (`openArtifact.ts`), reconferido por um caso com worktree fora de foco |
| Non-goal remoto fora de foco | P1: `open` com um par de worktree remoto devolve a linha sem `tasks`; P2: cena `remote out of focus` sem folhas |
| Evidência (Art. IV) | P4: `orca plugin validate/check/test`, `shot` com tasks expandidas, medições |

## Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| A assinatura de tasks no `rev` ou a chave de `changed()` fica cara com muitas tasks | Med | Med | ADR-2: assinatura por spec em vez da lista; medição no T-medição com a cena de 12 000 tasks; se passar de 50 ms por leitura, o plano é revisto antes de seguir (revisto no T013: ver a nota do ADR-2) |
| Os cinco ícones são difíceis de distinguir sem cor | Med | Low | ADR-4: estado também em texto; `plugin shot` valida; trocar a tabela é uma mudança de um arquivo |
| O painel antigo ou o worker antigo desencontrados (painel novo + worker novo recarregados em momentos diferentes) | Med | Low | ADR-1: `open` opcional; ausência vira lista sem tasks; teste dos dois sentidos |
| A cauda cortada esconde a task `in_progress` ou `blocked` | Med | Med | Limitação conhecida da spec (*Open risks*); `… N more tasks not shown` avisa; sem filtro nesta versão |
| `open` hostil faz o worker copiar muitas listas | Low | Low | ADR-6: as 100 primeiras entradas, ids só de linhas conhecidas; tempo medido |
| Mais de 100 specs abertas ao mesmo tempo: as além da centésima não mostram tasks | Low | Low | Aceito e registrado na spec (*Open risks*); a spec abre com os artefatos como na 0037 |
| Comportamento no Orca vivo diverge do kit (o "Loading specs…" da 0037) | Med | Med | A evidência é o `shot` no Orca real e o `plugin test`; a 0037 deixou o "Loading" sem causa e esta spec não o resolve nem o agrava de propósito: a primeira requisição do painel continua sem `open` |
| Mudança na API do `Tree` do Orca (Alpha) | Low | Med | `scripts/orca-types.check.ts` e o CI com o Orca fixado (`ORCA_REF`) já cobrem; nada novo |

## Complexity tracking

> Required when any row is `FAIL`.

| Article waived | Reason | Alternatives considered | Reviewer |
|---|---|---|---|
| none | Nenhuma linha `FAIL` | n/a | n/a |

**Exigência do plano dispensada (não é waiver do Artigo IV, que não admite).** Este plano pedia, além do que o artigo exige, um `shot` com tasks expandidas. O mantenedor a dispensou em 2026-12-29: a expansão por comando exige a janela do Orca escondida e as tentativas não a encontraram assim. A captura de tela que o artigo pede é `evidence/panel-live.png` (painel ao vivo, specs recolhidas); as folhas de task são provadas no modelo e no kit do Orca. Fica declarado como **não observado** no Orca real: as folhas na tela e se os cinco ícones se distinguem de relance.

## Hand-off to `tasks`

Next skill: `tasks`. Before hand-off: Constitution Check fully populated (no blank rows), Complexity tracking filled or justified empty, structure delta accurate. Pontos que o `tasks` deve preservar: (1) cada task registra o teste visto falhando; (2) `plugin dev load`, `plugin shot` e aprovação de capabilities são só do orquestrador, com autorização do usuário, nunca de subagente; (3) a release do plugin (versão 0.2.0, tag, entrada no catálogo) fica fora desta feature e só acontece se o usuário pedir.
