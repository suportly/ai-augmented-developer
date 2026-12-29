# Feature specification: Lista de tasks com ícone de status no plugin do Orca

> Produced by `specify`. **What** and **why** only; planning and code belong in `plan.md` and `tasks.md`.

**Branch:** `feature/0039-orca-task-list`
**Created:** 2026-12-18
**Status:** PR Open — #77 <!-- Draft | In review | Approved | Implemented -->
**Spec ID:** 0039 <!-- auto-incrementing integer -->
**Language:** pt-BR <!-- BCP-47 tag; downstream artifacts use it. -->
**UI:** yes <!-- yes if the feature adds or changes screens -->

---

<!-- section: Problem -->
## Problem

O painel do plugin do Orca (spec 0037) mostra, na linha de cada spec, só o contador de tasks (`3/5 tasks`). Quem supervisiona o agente vê que faltam duas tasks, mas não vê **quais** são, qual está em andamento nem qual está bloqueada; para saber, abre `tasks.md` e relê. A extensão VS Code (spec 0012) já resolve isso: sob cada spec ela lista as tasks, cada uma com um ícone de status (pendente, em andamento, bloqueada, concluída, desconhecida). No Orca, onde o agente de fato roda, essa lista não existe; a pessoa que usa o plugin percebeu a ausência ("a lista de tasks com o ícone do status não vi ainda").

A ausência é uma decisão da 0037, não um defeito: o plano manteve a lista de tasks fora da resposta do worker (`specs.list` leva "só contagens e flags") para caber nos limites de mensagem do Orca. Esta spec reabre essa decisão. Quem sente: o supervisor de feature e o tech lead que acompanham o agente no Orca.

<!-- section: Reconnaissance -->
## Reconnaissance

- **Painel e modelo de árvore do plugin** — entry: `orca-plugin/src/panel.tsx` · auth: none · integration: `orca-plugin/src/panelModel.ts` (`buildTree`, `buildActions`, `MAX_TREE_ITEMS` 1900, `MAX_TREE_BYTES` 400 KiB); hoje cada spec expande só em artefatos (`spec.md`, `plan.md`, `tasks.md`), e `TreeNode` não tem `icon` ("left out on purpose").
- **Contrato worker↔painel** — entry: `orca-plugin/src/protocol.ts` · auth: none · integration: `orca-plugin/src/specs/snapshot.ts` (`toSpecRow` calcula `tasksDone` e `tasksTotal` e descarta as tasks), `orca-plugin/src/specs/service.ts` (`MAX_RESPONSE_BYTES` 900 KiB, `capResponse`). `SpecRow` documenta "no task list and no file paths".
- **Modelo da task no parser vendorizado** — entry: `orca-plugin/src/vendor/parser/types.ts` · auth: none · integration: `vscode-extension/src/parser/tasks.ts`; cada `Task` tem `id`, `title`, `status` (`pending`, `in_progress`, `blocked`, `done`, `unknown`) e `line`.
- **Extensão VS Code (comportamento de referência)** — entry: `vscode-extension/src/views/specTreeProvider.ts` (`renderTask`: rótulo `T### — título`, tooltip com o status, clique abre `tasks.md`) · auth: none · integration: `vscode-extension/src/views/icons.ts` (`makeStatusIcon`: um ícone por status, com cor).
- **Abertura de arquivo** — entry: `orca-plugin/src/specs/openArtifact.ts` · auth: none · integration: `orca-plugin/src/protocol.ts` (`ARTIFACT_OPEN` aceita `spec`, `plan`, `tasks`); `editor.open` do Orca recebe só `workspaceId` e `path` (`orca-plugin/.orca/types/orca-host/index.d.ts`), sem linha.
- **Ícones do `Tree` do Orca (superfície externa, inspecionada nesta sessão)** — `orca plugin types` gera `IconName`, uma lista fechada (por exemplo `check`, `play`, `pause`, `stop`, `warning`, `error`, `info`, `flag`, `more`); não há ícone de círculo vazio nem de "girando", e `TreeItem` não aceita cor. Cada estado precisa de um ícone dessa lista.

<!-- section: Users and stakeholders -->
## Users and stakeholders

- **Supervisor da feature (primário):** acompanha o agente no Orca e quer ver, de relance, qual task está em andamento e qual travou.
- **Tech lead:** olha várias features em worktrees paralelos e quer abrir uma spec e ver o que falta nela.
- **Mantenedor do aiadev:** mantém dois clientes de leitura das specs (extensão VS Code e plugin do Orca) e quer que mostrem as tasks do mesmo jeito.

<!-- section: Success criteria -->
## Success criteria

- Ao expandir uma spec que tem `tasks.md`, o painel lista cada task na ordem do arquivo, com `id` e título e um ícone próprio para cada um dos cinco estados (`pending`, `in_progress`, `blocked`, `done`, `unknown`): cinco ícones distintos, nenhum compartilhado. Os testes rodam a cópia vendorizada do parser (`orca-plugin/src/vendor/parser`) sobre as mesmas fixtures da extensão (`vscode-extension/test/fixtures`, incluindo `malformed-task-status`) e dão o mesmo conjunto de tasks e estados que o parser da extensão.
- O estado de cada task também está em texto (descrição ou rótulo da linha), não só no ícone, para quem não distingue os ícones; o estado `unknown` aparece como tal, nunca como `pending`.
- Quando um agente muda uma task de `in_progress` para `done` em `tasks.md`, a lista expandida reflete a mudança pelo mesmo caminho de atualização da 0037, sem ação da pessoa. Teto: do salvamento de `tasks.md` até o `specs.list` trazer o novo `rev`, no máximo 2 s do lado do worker, medido com as tasks enviadas (a 0037 mediu 492 ms sem elas). Só o lado do worker é medido; o `post` e o redesenho do painel não são cronometrados, como na 0037 (ponta a ponta não medido).
- A lista respeita os limites do `Tree` do Orca (2000 itens, 512 KiB) e da resposta (1 MiB). Regra de corte: as tasks são cortadas antes das specs: grupos, specs e contadores `done/total` nunca são cortados por causa das tasks (o corte de specs que a 0037 já faz, quando só as linhas de spec e seus artefatos estouram o `Tree`, continua valendo e não é tratado aqui); quando as tasks não cabem, o corte tira as tasks do fim da lista, a spec mostra uma linha de aviso, desabilitada, com o número de tasks omitidas (no painel, em inglês como o resto: `… N more tasks not shown`) e o painel avisa que cortou. O corte é por spec (o fim da lista de cada spec expandida), e quando várias estão abertas elas perdem tasks em partes iguais até caber. Verificação: cena de teste com 5 worktrees × 60 specs por worktree × 40 tasks por spec (300 specs e 12 000 tasks, todas as specs expandidas: as linhas de spec e seus artefatos, cerca de 1 200 itens, cabem sozinhas, e as tasks não), no estilo da cena `huge long titles` da 0037, em que o `Tree` fica abaixo de 1900 itens e 400 KiB e o aviso aparece.
- A evidência do tamanho da mensagem é medida, não estimada: o plano registra os bytes por task enviados e o tamanho da resposta nessa cena (Art. IV).
- Dois casos de título longo, que não se misturam. (a) Linha de task com até 4096 unidades e título acima de 256: a task aparece com o título cortado, e o rótulo inteiro (`id — título`) fica em no máximo 256 unidades UTF-16 (o teto de rótulo do painel da 0037). (b) Linha de task acima de 4096 unidades (inclui um título de 1 MB): o parser a ignora (comportamento da 0037, `MAX_INTERPRETED_LINE`) e a task não aparece. Um `tasks.md` hostil com os dois casos e 5000 tasks é lido em menos de 100 ms no worker, e nenhum título, texto de spec ou caminho vai para log. Um `tasks.md` acima de 512 KiB deixa a spec ilegível (comportamento da 0037) e a spec não mostra tasks.
- O plugin continua só leitura e sem rede; as capabilities do manifesto não mudam (`workspace:read` e `workspace:write`); nenhum título de task, texto de spec nem caminho absoluto entra em log (Art. VI).
- Clicar em uma task abre `tasks.md` em uma aba do editor do Orca no workspace de origem (sem posicionar na linha: `editor.open` não tem linha), pelo mesmo caminho de `artifact.open`. Isso inclui o efeito de foco da 0037: abrir um arquivo de um worktree que não está em foco chama `workspace.open` e move o foco do Orca para esse worktree.

<!-- section: Non-goals -->
## Non-goals

- Não posicionar o cursor na linha da task: o Orca só recebe o caminho do arquivo.
- Não editar nem marcar tasks pelo painel, nem disparar agente (sem `terminal:*` nem `agent:*`).
- Não listar clarificações, critérios de aceite ou o corpo das tasks; só `id`, título e status.
- Não mudar o formato de `tasks.md` nem os parsers da extensão VS Code para o plugin; se o parser precisar mudar, a mudança vale para os dois clientes.
- Não mostrar cor nem animação nos ícones: o `Tree` do Orca não aceita `color` e `icon` é uma lista fechada.
- Não paginar nem filtrar tasks por estado nesta versão: quando não cabem, vale a regra de corte dos critérios de sucesso.
- Não ler tasks de worktree remoto (SSH, WSL) fora de foco: eles continuam com a nota "remote workspace, not read" da 0037 (cena `remote out of focus` de `orca-plugin/test/unit/panelCheck.spec.ts`), sem lista.

<!-- section: User stories -->
## User stories

### Story 1 — Ver as tasks de uma spec com o status (P1)

As a supervisor de feature, I want expandir uma spec no painel e ver cada task com um ícone de status so that eu saiba qual está em andamento, qual travou e o que falta sem abrir `tasks.md`.

**Acceptance scenarios** (≥ 3 per story):

1. Given uma spec com `tasks.md` de cinco tasks (`done`, `done`, `in_progress`, `blocked`, `pending`), When a pessoa expande a spec, Then o painel lista as cinco na ordem do arquivo, cada uma com `id`, título e um ícone, e os quatro estados presentes (`done`, `in_progress`, `blocked`, `pending`) têm ícones diferentes entre si, e o ícone de `unknown`, quando existir, é um quinto.
2. Given uma task cujo status não pôde ser lido, When a spec é expandida, Then a task aparece com o estado `unknown` (ícone e texto próprios), não como `pending` (fixture `malformed-task-status`).
3. Given uma spec sem `tasks.md` ou com `tasks.md` sem nenhuma task, When ela é expandida, Then não aparece lista de tasks e a linha da spec continua mostrando o estado do pipeline como hoje.
4. Given uma spec com 3 de 5 tasks `done`, When o painel é desenhado, Then o contador `3/5 tasks` da linha da spec continua igual e bate com a lista (3 tasks `done` entre 5).

### Story 2 — Abrir tasks.md pela task (P2)

As a supervisor de feature, I want clicar em uma task e abrir `tasks.md` so that eu leia o detalhe dela no editor.

**Acceptance scenarios**:

1. Given uma spec expandida com tasks, When a pessoa ativa uma task, Then `tasks.md` dessa spec abre em uma aba do editor do Orca, no workspace de origem.
2. Given `tasks.md` apagado depois da listagem, When a pessoa ativa uma task, Then o painel mostra a mesma mensagem de erro de `artifact.open` da 0037 e se atualiza, sem travar.
3. Given duas specs de worktrees diferentes com tasks de mesmo id (`T001`), When a pessoa ativa a `T001` de uma delas, Then abre o `tasks.md` daquela spec e daquele worktree, não da outra.
4. Given uma task de um worktree que não está em foco, When a pessoa a ativa, Then `tasks.md` abre e o foco do Orca passa para esse worktree (efeito herdado da 0037), sem erro.

### Story 3 — Ver a lista andando ao vivo (P2)

As a supervisor de feature, I want que a lista de tasks acompanhe o agente so that eu veja as tasks andando durante a feature sem recarregar.

**Acceptance scenarios**:

1. Given uma spec expandida e o agente que muda uma task de `in_progress` para `done`, When `tasks.md` é salvo, Then o ícone e o texto dessa task mudam e o contador da linha da spec muda junto, em até 2 s do lado do worker, sem recarregar.
2. Given uma spec expandida e um `tasks.md` que ganha uma task nova, When o arquivo é salvo, Then a task aparece no fim da lista sem recolher a spec nem mover a seleção.
3. Given uma spec expandida cujo `tasks.md` é apagado, When o worker relê, Then a lista de tasks some e a linha da spec volta ao estado sem `tasks.md`, sem erro.

### Story 4 — Continuar funcionando em projetos grandes e hostis (P2)

As a tech lead, I want que o painel continue desenhando com muitas specs e tasks, e com um `tasks.md` hostil, so that um repositório grande ou malicioso não quebre nem trave o painel.

**Acceptance scenarios**:

1. Given um projeto cujas specs somam tasks acima dos limites do `Tree` ou da resposta, When o painel é desenhado, Then ele continua desenhando, avisa que cortou a lista de tasks, e todos os grupos, specs e contadores continuam visíveis (exceto o corte de specs já existente na 0037, que não depende das tasks).
2. Given um `tasks.md` hostil com 5000 tasks, uma delas com título de 4000 unidades e outra com linha de 1 MB, When a spec é expandida, Then a primeira aparece com o rótulo cortado em 256, a segunda não aparece, o worker responde em menos de 100 ms e nada do conteúdo vai para log.
3. Given uma spec colapsada, When o painel é desenhado, Then as tasks dela não são desenhadas, de modo que o custo da lista só existe para o que a pessoa abriu.

<!-- section: Clarifications -->
## Clarifications

Nenhum marcador em aberto. As escolhas de ícone e de como as tasks chegam ao painel são decisões de plano, não de escopo.

<!-- section: Data touched -->
## Data touched

- Leitura de `tasks.md` (já lido pela 0037): passam a sair do worker o `id`, o título (encurtado) e o status de cada task, além do contador atual. Só leitura; nenhum arquivo do usuário é criado ou alterado.
- Nada persistido pelo plugin (`storage:own` continua fora das capabilities).

<!-- section: Out-of-band effects -->
## Out-of-band effects

- Sem rede, sem escrita e sem comando. Dois efeitos: (1) clicar numa task de um worktree fora de foco move o foco do Orca para ele, como `artifact.open` já faz na 0037 (`workspace.open`); (2) o tamanho das mensagens entre worker e painel cresce (ver *Open risks*).

<!-- section: Open risks -->
## Open risks

- **Contrato worker↔painel e limites de mensagem.** A 0037 decidiu não enviar tasks porque um `post` do Orca aceita 256 KiB e a resposta 1 MiB; uma estimativa grosseira de 20 worktrees × 40 specs × 30 tasks (24 000 tasks) já passa disso; o critério de sucesso exige a medição. A forma de entregar as tasks (junto da lista, sob demanda ao expandir, ou cortadas) muda o protocolo e o ADR-4 da 0037; é decisão do plano e precisa de medição, não de estimativa.
- **Ícones de leitura difícil.** `IconName` é fechado e sem cor: há candidatos para os cinco estados (por exemplo `check`, `play`, `pause`, `warning` ou `error`, `info` ou `more`), mas sem cor eles podem ser difíceis de distinguir de relance. O texto do estado (critério 2) é a rede de segurança; o plano escolhe a tabela de cinco ícones e a registra, e a evidência é o `orca plugin shot`.
- **Repositório não confiável.** `tasks.md` de qualquer repositório aberto passa a ter títulos que saem do worker em volume maior; os tetos de linha (`MAX_INTERPRETED_LINE`) e de arquivo (512 KiB) da 0037 continuam valendo, e o título é encurtado no worker.
- **Corte pode esconder a task que importa.** O corte tira o fim da lista da spec, e a task `in_progress` ou `blocked` pode estar nesse fim; sem filtro por estado (non-goal), é uma limitação conhecida desta versão, visível na linha `… N more tasks not shown`.
- **Teto de specs com tasks.** O painel pede tasks de no máximo 100 specs abertas por vez (decisão do plano, ADR-6); a partir da 101ª, a spec abre só com os artefatos. É um limite do worker para não copiar listas sem fim, não um corte das specs.
- **Observação não feita no Orca real.** Como a 0037 mostrou com o "Loading specs…" intermitente, comportamento no Orca vivo pode divergir dos testes do kit `orca/testing`; a evidência desta spec precisa de `orca plugin shot` com tasks expandidas. **Atualização (2026-12-29):** o mantenedor dispensou essa captura; o risco segue aberto para as folhas de task e a leitura dos ícones (o painel ao vivo só foi capturado com as specs recolhidas).

## Assumptions

- As tasks aparecem ao expandir a spec, como na extensão VS Code (a spec abre com artefatos e tasks sob ela, na ordem do arquivo). [impact: low]
- A ordem é a do arquivo (id crescente na prática), como na extensão VS Code, e não é reordenada por estado. [impact: low]
- O ícone do estado `in_progress` pode ser estático (sem animação), já que o `Tree` não anima. [impact: low]

<!-- section: Traceability -->
## Traceability

- Originating issue: pedido do usuário na conversa de 2026-12-18 ("a lista de tasks com o ícone do status não vi ainda na extensão"; o usuário confirmou que se trata do plugin do Orca). Sem issue no GitHub.
- Related specs: 0037-orca-spec-explorer (plugin que esta spec estende; reabre a decisão de não enviar tasks no `specs.list`); 0012 (extensão VS Code, comportamento de referência).
- Constitution articles invoked: I, II, III, IV, VI
