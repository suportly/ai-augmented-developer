# Pesquisa: sondas no Orca real (T001, T002)

**Feature:** 0037-orca-spec-explorer
**Data:** 2026-12-11
**Ambiente:** Orca 1.4.305 (host API 1.10), macOS (darwin, Darwin 27.2.0); worker do plugin em Node v24.23.0.

Método: um plugin descartável `trusted-worker` (`aiadev-probe`, fora do repositório, com
capabilities `workspace:read` e `workspace:write`) foi carregado com `orca plugin dev load
--approve <fingerprint>` (aprovado pela pessoa dona da máquina), chamado com `orca plugin dev
request . <handler> --data '<json>'` e descarregado com `orca plugin dev unload` no fim. Os
caminhos abaixo trocam o diretório pessoal por `<home>`. Nenhum arquivo do repositório foi
criado nem alterado pela sonda (`git status` do repositório não mudou por causa dela).

## T001: ids de workspace e caminho do `editor.open`

### (a) CONFIRMADO: o `workspaceId` de `workspace.readContext` aparece como `id` em `workspace.list`

```text
$ orca plugin dev request . probe.ids --data '{}'
context.workspaceId            = identity:wt2:local:fdafd40e-…-95f5ad673c11
contextWorkspaceIdInList       = true
workspace.list: 10 linhas, truncated = false, todas kind "worktree", hostId "local"
linha do foco: { id: <o mesmo>, name: "feature/0037-orca-spec-explorer",
                 projectId: "dc97eae7-…", path: "<home>/Workspace/ai-augmented-developer",
                 branch: "feature/0037-orca-spec-explorer", hostId: "local" }
```

Consequência para a T012: entre `readContext` e `workspace.list` o mapeamento é a igualdade
direta de string, sem tradução (uma amostra, workspace local). Os eventos `workspace.created` e
`workspace.removed` **não foram sondados**: a doc os faz carregar também `workspaceListId`, que é
o id que `workspace.list` usa. A T019 não depende dele: reconstrói o conjunto por `workspace.list` a cada evento (ver *Decisão da spike*).

Observações extras da mesma chamada:

- `workspace.list` agrupa por `projectId`: nos 5 projetos da máquina há 3, 2, 2, 2 e 1 linhas.
  O repositório deste projeto só tem **1** worktree no Orca (ver desvio abaixo).
- Metade dos worktrees mora fora do repositório principal (`<home>/orca/workspaces/<projeto>/<nome>`),
  então o caminho de um worktree nunca deve ser derivado do caminho do projeto: usar o `path` de
  cada linha.
- Nenhuma linha tinha `hostId` diferente de `local` nem `kind: "folder"`; os casos `ssh:`/`runtime:`
  e `null` **não foram observados** e seguem apoiados só na documentação (T012 os cobre com
  `HostPort` falso).

### (b) CONFIRMADO (apenas no workspace em foco): o `workspaceId` de `workspace.list` é aceito por `editor.open`

`editor.open({ workspaceId: <id da linha do foco>, path: "specs/0037-orca-spec-explorer/spec.md" })`
respondeu `{ "opened": true }` e abriu a aba. Um id inexistente é recusado:

```text
workspaceId = identity:wt2:local:00000000-0000-0000-0000-000000000000
-> { code: "action_failed", message: "This window does not list identity:wt2:local:0000…0000." }
```

Só foi testado o workspace em foco (o único do repositório). **Não observado:** `editor.open`
num worktree que NÃO é o do foco (a doc diz que `workspace.open` é quem mostra o workspace, e o
erro acima fala em "This window does not list …"). Não se sabe se o Orca abre a aba sem mostrar o
worktree, recusa ou troca o foco; isso não foi exercitado para não tocar em projetos alheios. É
risco aberto para a Story 2 cenário 1 e a T014 (ver T003).

### (c) REFUTADO em parte: o `path` do `editor.open` é RELATIVO ao workspace, nunca absoluto

| Entrada (`path`) | Resultado |
| --- | --- |
| `specs/0037-orca-spec-explorer/spec.md` (relativo) | `{ opened: true }` |
| `<home>/Workspace/ai-augmented-developer/specs/0037-orca-spec-explorer/plan.md` (absoluto) | `invalid_params: "path: path must be relative and inside the workspace"` |
| `../../etc/hosts` (sai do workspace) | `invalid_params: "path: path must be relative and inside the workspace"` |
| `specs/0037-orca-spec-explorer/nao-existe.md` (relativo, arquivo ausente) | `{ opened: true }` |
| `specs/0037-orca-spec-explorer/tasks.md:10` (sufixo de linha) | `{ opened: true }` (não há campo de linha; ver nota) |

Consequências:

1. **T014:** o worker deve montar `path` relativo ao worktree (`specs/<specDirName>/<artefato>.md`) e
   nunca repassar um caminho absoluto. A validação de `artifact.open` (ADR-5) continua sendo do
   worker; o host também recusa absoluto e `..`.
2. **T015:** `editor.open` devolve `opened: true` mesmo para arquivo que não existe, então o host
   **não** sinaliza "ausente". O worker precisa checar a existência antes (`exists`) e responder
   `{ opened: false, reason: "missing" }` por conta própria.
3. **Linha:** a API não tem parâmetro de linha. O sufixo `:10` não deu erro, mas não há evidência
   de que ele leve a uma linha, e não se verificou o que a aba mostrou (pode ter tratado
   `tasks.md:10` como nome de arquivo); tratar como **não suportado** (o design já assume abrir o
   arquivo inteiro).
4. `orca plugin validate` recusou o manifesto da sonda (`engines.orca: >=1.4.246`) com `engines.orca:
   must be at least >=1.4.248, because capabilities[1].kind needs Orca 1.4.248` (capability
   `workspace:write`). 1.4.248 é só um piso: o plano fixa `>=1.4.259`, que continua válido.
5. O separador de caminho do Windows (`/` contra `\`) não foi sondado; só macOS.

### Desvio do plano (T001)

A tarefa pedia "um workspace real com 2 worktrees". O repositório do projeto tem **um** worktree no
Orca, e criar um segundo seria uma escrita fora do pedido. O agrupamento por `projectId` foi
observado nos outros projetos (lista somente leitura), e `editor.open` foi exercitado no
workspace em foco. O que falta observar: abrir arquivo em um worktree que não é o do foco.

## T002: import de `.ts`, `fs.watch` recursivo e `panels.post`

### (a) CONFIRMADO: um worker `.ts` importa `./vendor/x` sem extensão

`src/worker.ts` fez `await import('./vendor/x')` com `src/vendor/x.ts` presente:

```text
$ orca plugin dev request . probe.import --data '{}'
{ "mark": "vendor-x-ok" }
```

Isso valida o ADR-2 (parsers vendorizados em `src/vendor/` importados sem extensão).
Cobertura: um `.ts` com um único `export const`, via `import()` dinâmico; **não** houve import
transitivo entre arquivos vendorizados nem `index.ts` de diretório. O `import` estático e os
imports transitivos seguem a mesma resolução apenas segundo a doc (`./util`, `./util.js` e
`./util.ts` acham `util.ts`; `./store` acha `store/index.ts`).

### (b) CONFIRMADO: `fs.watch(dir, { recursive: true })` entrega o evento de subdiretório rápido

Node do worker: **v24.23.0** (`process.version`), `darwin`. Arquivo criado em `a/b/new.md`, 100 ms
depois de o watcher abrir; 3 execuções:

```text
{"node":"v24.23.0","platform":"darwin","delivered":true,"ms":135,"type":"rename","filename":"a/b/new.md"}
{"node":"v24.23.0","platform":"darwin","delivered":true,"ms":106,"type":"rename","filename":"a/b/new.md"}
{"node":"v24.23.0","platform":"darwin","delivered":true,"ms":104,"type":"rename","filename":"a/b/new.md"}
```

Todas abaixo do limite de 2 s do critério (o cronômetro começa antes de `watch()` e a sonda
espera 100 ms antes de escrever, então a latência do evento em si é de ~4 a 35 ms). Cobertura:
criação (`rename`) em subdiretório que já existia quando o watcher abriu, em `os.tmpdir()`;
**não** se mediu criação de uma pasta nova (como `specs/0002-y/`) nem a reescrita de um
arquivo (evento `change`), que a T018 precisa cobrir. `filename` vem relativo ao diretório observado. Só macOS foi medido: Linux e Windows
**não foram testados** (o `recursive: true` do Node em Linux depende da versão; o `NodeWatcher`
da T018 mantém o fallback por varredura de 2 s, ADR-8).

### (c) CONFIRMADO, com ressalva de latência: o painel `components` recebe `orca.panels.post` via `plugin.on`

O worker fez `orca.panels.post('probe.ping', { n })`; o painel (aberto com `orca plugin open
local.aiadev-probe --panel aiadev-probe`) assinou com `plugin.on('probe.ping', …)` no `setup` e
respondeu com `plugin.request('probe.ack', { n })`. Latência do post até o `ack` em 8 chamadas
seguidas: `993, 35, 94, 17, 1210, 11, 212, 23` ms.

Detalhes do método: as 8 medições usam `n` distintos (101–108) e a versão final da sonda, que
espera até 8 s (80 x 100 ms) pelo `ack` e mede o tempo de cada `n` em um mapa; todas as
latências saíram positivas. O painel foi aberto uma vez por `orca plugin open`. Não se controlou
se a aba do painel estava visível durante as rodadas.

Ressalvas:

- A latência varia de 11 ms a ~1,2 s.
- Em duas rodadas iniciais (n=2 e n=3, painel recém-aberto, versão anterior da sonda com janela de
  espera de 1,5 s) o `ack` não chegou dentro da janela, e em outra (n=22, depois de
  `orca plugin restart`) chegou depois dela. Não se distinguiu "post perdido" de "post tardio".
  Causa provável, segundo a doc (`plugin-declarative-ui.md`): um painel `components` só roda enquanto
  sua aba é a aberta da barra lateral; fora disso o módulo termina e o `post` se perde.
- Sem painel aberto o `post` não falha: o worker segue normalmente e nada responde.

Consequência para a T021/T028: um `specs.changed` pode atrasar ou faltar. O painel deve **buscar
`specs.list` ao montar** e tratar o evento só como dica de atualização (já é o desenho do ADR-4,
em que o evento é um `rev` pequeno e os dados vêm de `specs.list`). A T028 não deve depender de
entrega em tempo fixo.

## Implicações para o plano (insumo da T003)

| Achado | Onde afeta |
| --- | --- |
| Ids iguais entre `readContext` e `workspace.list` (uma amostra local); eventos `created`/`removed` não sondados | T012: sem tradução de id; T019: reconstrói por `workspace.list` a cada evento, sem depender de `workspaceListId` |
| `editor.open` em worktree que não é o do foco: não observado | Decidido no T003 (a pessoa escolheu): `workspace.open` só quando o worktree clicado difere do foco, e depois `editor.open` (ADR-5 v2); T034 observa (Story 2, cenário 1; T014) |
| `editor.open` só aceita `path` relativo e dentro do workspace; não há linha | T014, ADR-5 |
| `editor.open` não sinaliza arquivo ausente | T015: o worker checa `exists` antes |
| `workspace:write` pede `engines.orca >= 1.4.248` | T024 (manifesto) |
| Import relativo sem extensão funciona; Node do worker é v24 | ADR-2, T005 (testes rodam em Node 20) |
| `fs.watch` recursivo entrega criação em subdiretório existente no macOS em ~100 ms; pasta nova, `change` e outras plataformas não medidos | T018 mantém fallback e cobre pasta nova e reescrita |
| Latência do `post` de 11 ms a ~1,2 s; pode faltar (a aba do painel só roda enquanto está aberta) | T021/T028: `specs.list` ao montar e ao remontar o painel; cenário de remontagem na T028 |
| Metade dos worktrees mora fora do repositório principal | T012: usar o `path` de cada linha |

## Decisão da spike (T003)

As seis perguntas da Phase 0 têm resposta registrada acima (cinco CONFIRMADO, uma REFUTADO em
parte). O plano subiu para a versão 2:

| Pergunta | Resposta | Efeito no plano |
| --- | --- | --- |
| T001 (a) ids de `readContext` e `workspace.list` | Iguais | ADR-6: sem tradução; fallback por `displayName` + `branch` removido (Art. III); o serviço reconstrói o conjunto por `workspace.list` a cada evento, sem depender de `workspaceListId` dos eventos `created`/`removed` |
| T001 (b) `workspaceId` aceito por `editor.open` | Sim, no workspace em foco | ADR-5: `workspace.open` só quando o worktree clicado difere do foco, depois `editor.open` (decisão da pessoa; hipótese a observar na T034) |
| T001 (c) caminho de `editor.open` | Relativo; absoluto e `..` recusados; sem linha; arquivo ausente abre sem erro | ADR-5: caminho `specs/<dir>/<artefato>.md`; existência checada pelo worker; T014 e T015 ajustadas |
| T002 (a) import sem extensão | Sim | ADR-2 mantido |
| T002 (b) `fs.watch` recursivo | Sim no macOS, ~4 a 35 ms | ADR-8 mantido; T018 cobre pasta nova e `change`; fallback permanece |
| T002 (c) `post` recebido pelo painel | Sim, de 11 ms a ~1,2 s, pode se perder | ADR-4: o evento é só dica; `specs.list` ao montar e remontar; cenário `remount` na T028 |

Nenhuma resposta refutou o ADR-6 nem o ADR-8. Risco que segue aberto: `editor.open` num worktree
que não é o do foco (T034).

## T024: smoke do plugin real no Orca 1.4.305

Medido em 2026-12-12, macOS, Orca 1.4.305, worker em Node v24. A pessoa aprovou o fingerprint
`ap1-a221aeafadc53323e64fafb6af308276` (as capabilities `workspace:read` e `workspace:write`); o
implementador não aprova sozinho. Os dados do projeto que estava em foco no Orca da pessoa não
são copiados para o repositório: só contagens e formas.

### (a) CONFIRMADO: o grafo `worker → service → aggregate → vendor/*` carrega no Orca real

| Comando | Resultado |
| --- | --- |
| `orca plugin validate orca-plugin` | exit 0 |
| `orca plugin check orca-plugin` | exit 0, painel `Specs` renderiza `EmptyState` |
| `orca plugin dev load orca-plugin` (sem `--approve`) | exit 0, "needs approval", fingerprint impresso, nada roda |
| `orca plugin dev load orca-plugin --approve <fingerprint>` | exit 0 em 0,63 s; `plugin list`: `local.aiadev-spec-explorer 0.0.0 idle trusted-worker, dev` |
| `orca plugin dev request orca-plugin specs.list` | resposta `{ rev, groups, truncated }` sem erro de import; 1,14 s do comando (inclui partida a frio do worker, 3 varreduras e o CLI) |
| `orca plugin list` depois | `running` |

O import transitivo entre os arquivos vendorizados (o agregador importa os parsers) e o resto do
grafo funciona sem extensão no Node do worker: a lacuna de cobertura do ADR-2 está fechada para
este grafo. `index.ts` de diretório continua não sondado e não é usado.

### (b) Forma da resposta real de `specs.list`

- `rev: 4`, `truncated: false`, 3 grupos (os 3 worktrees do projeto em foco), `remote: false`
  nos três e `current: true` só no worktree em foco.
- 347, 361 e 361 specs nos três worktrees (1069 no total); resposta de 596 256 bytes, abaixo do teto de
  `capResponse` (900 KiB) e do limite de 1 MiB do Orca.
- Nenhuma spec ficou com `current` porque nenhuma declara a branch do worktree em foco.
- Em 934 das 1069 linhas `status` é `unknown` com `parseError` "Unrecognised Status value": o
  projeto em foco usa valores como `Implemented — …`, `PR Open — #…` e `Approved <!-- … -->` na
  linha `**Status:**`, que o parser compartilhado com a extensão VS Code (paridade, T009) não
  reconhece. O log do worker conta essas linhas em `failed=`. Não é falha de leitura: é cobertura
  do parser. Fica registrado como limitação conhecida (ver "Implicações").

### (c) Logs do worker (T023) no Orca real

`orca plugin logs local.aiadev-spec-explorer` mostra apenas linhas `spec-explorer: scan
worktrees=3 specs=<n> failed=<n>`, sem caminho, título ou texto de spec (Art. VI).

### (d) Não medido nesta rodada

- Tempo até o worker ficar pronto contra o limite de 10 s do Orca: o `dev load` voltou em 0,63 s
  e o primeiro `dev request` em 1,14 s, sem reaper ou erro de readiness nos logs; o tempo exato
  até "ready" não é exposto pelo CLI.
- Latência e forma da resposta de `workspace.open` e `editor.open`, e `editor.open` num
  worktree que não é o do foco: exigem abrir arquivos no projeto da pessoa. Ficam para a T034,
  com decisão da pessoa sobre qual worktree usar.
- Código de saída de `dev load` sem manifesto: `orca plugin validate` sem manifesto sai com 1
  (`invalid_argument`), com manifesto inválido sai com 2 (`plugin_invalid`). `dev load` sem
  manifesto não foi rodado para não registrar outra pasta de desenvolvimento no Orca da pessoa.

### Implicações

| Achado | Onde afeta |
| --- | --- |
| O plugin carrega e responde no Orca real; ADR-2 confirmado para o grafo do worker | T024 (feito), T034 |
| 934 de 1069 linhas `unknown` num projeto com outra convenção de `**Status:**` | Sem tarefa nova: o parser é o da extensão (paridade); abrir follow-up para aceitar o prefixo do valor antes de ` — ` / ` <!--` nos dois lados, se a pessoa quiser |
| O worker fica `running` depois da primeira chamada; pela leitura do código do Orca (não medido aqui) ele é morto após 300 s sem IPC | T028: batimento `specs.list` |
