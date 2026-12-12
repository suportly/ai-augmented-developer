# Implementation plan: Plugin do Orca para acompanhar as specs do aiadev

> Produced by the `plan` skill: **how** the spec is realized. Do not rewrite `spec.md` here.

**Branch:** `feature/0037-orca-spec-explorer`
**Date:** 2026-12-11
**Spec:** [spec.md](./spec.md)
**Plan version:** 2
**Language:** pt-BR <!-- mirrors spec.md; write plan prose in this language. -->

**Revisão da versão 2 (2026-12-11, T003):** a Phase 0 rodou no Orca 1.4.305 (resultados em [research.md](./research.md)). Mudaram: ADR-5 (caminho relativo ao worktree, existência checada pelo worker e `workspace.open` antes de `editor.open` **somente quando o worktree clicado não é o do foco**, o que passa o foco do Orca para ele: decisão da pessoa), ADR-6 (ids confirmados; fallback por `displayName` + `branch` removido; o serviço reconstrói o conjunto por `workspace.list` a cada evento), ADR-4 e ADR-8 (notas de latência e de cobertura medida), ADR-2 (nota de cobertura estreita e onde se verifica), Phase 0 (concluída), Technical context (piso de `engines.orca`), Security considerations (`workspace.open`) e Risks. Fora do plano, a revisão tocou `spec.md` (efeito de foco em *Out-of-band effects*) e as tasks T003, T012, T013, T014, T015, T019, T024, T025, T026, T027, T028 e T034. Os ADRs 1, 3, 7 e 9 ficam como na versão 1.

---

## Summary

Um plugin do Orca em `orca-plugin/`, no perfil `trusted-worker`, com duas peças: um **worker** (Node, roda na máquina de desktop) que descobre os worktrees locais do projeto em foco, lê `specs/*/{spec,plan,tasks}.md` e observa mudanças; e um **painel `components`** na barra lateral direita que mostra uma árvore worktree → spec → artefato. Os parsers e o agregador não são reescritos: vêm da extensão VS Code por um script de sincronização que copia os arquivos para `orca-plugin/src/vendor/` (o Orca instala só o diretório do plugin, então importar de `../vscode-extension` não funciona depois de instalado), com um teste de deriva no CI. O plugin é distribuído por um `orca-catalog.json` na raiz deste repositório, com release fixada por commit e hash. Só lê; não escreve no repositório, não usa rede e não envia nada ao terminal.

## Technical context

| Field | Value |
| --- | --- |
| Active preset | nenhum (repositório do próprio framework; `specs/_product/tech-stack.md` como referência) |
| Language / runtime | TypeScript ^5 (worker `.ts` e painel `.tsx` sem etapa de build, transpilados pelo Orca, `engines.orca >=1.4.259`). Sem dependências de runtime |
| Primary dependencies | Nenhuma em runtime. Dev: `typescript`, `mocha`, `chai`, `ts-node`, `@types/node` (mesma cadeia de `vscode-extension/package.json`). Typings do Orca (`orca`, `orca/worker`) gerados por `orca plugin types`, não versionados |
| Storage | Nenhum. Não usa `storage:own` nem `settings:own`; o estado é um snapshot em memória no worker |
| Testing framework | mocha + chai + ts-node para a lógica do worker e o agregador; `orca plugin check` com cenários (`panel.check.ts`) para o painel; `orca plugin validate` e `orca plugin shot` como evidência |
| Target platform(s) | Orca desktop >= 1.4.259 (host API 1.7+, `Tree`, `editor.open`); testado em macOS com Orca 1.4.305. Workspaces locais apenas. Piso de `engines.orca`: `workspace:write` exige no mínimo 1.4.248, então 1.4.259 continua válido. O worker roda em Node v24 no Orca 1.4.305; o job rápido de CI (testes, deriva) usa Node 20 e o job de validação com o Orca usa o Node que o checkout do Orca pedir |
| Performance budget | Snapshot inicial de 10 worktrees × 50 specs abaixo de 1 s em SSD local; mudança em arquivo refletida no painel em até 2 s (spec, Success criteria): debounce de 250 ms + releitura só do worktree afetado |
| Security considerations | Perfil de acesso total (worker Node como o usuário). Capabilities mínimas: `workspace:read` (listar, ler contexto, eventos) e `workspace:write` (exigida por `editor.open` e por `workspace.open`, que mostra o worktree clicado quando ele não é o do foco). O painel nunca envia caminho: envia `workspaceId`, `specDirName` e um artefato do enum `spec\|plan\|tasks`, e o worker resolve o caminho a partir do próprio snapshot. Nenhum log de conteúdo de spec |

**Comparação com `specs/_product/tech-stack.md`:** a pilha declarada lista TypeScript e Node para `vscode-extension/` e `packages/smart-mcp-proxy/` (tech-stack.md, *Languages*). O plugin é um terceiro pacote TypeScript e não muda nenhuma entrada; a seção *Languages* fica desatualizada por omissão (não cita `orca-plugin/`) e deve ser atualizada pelo mantenedor via `product` depois do merge. Não há bloco `aiadev:auto-stack` em `AGENTS.md` para comparar.

## Constitution check

| Article | Applies? | Status | Evidence |
| --- | --- | --- | --- |
| I. Spec-first | Yes | PASS | `spec.md` com 0 marcadores (`aiadev next`, 2026-12-11), 2 clarificações respondidas pelo usuário. O `spec-document-reviewer` não foi despachado nesta sessão; ver Risks |
| II. Test-first | Yes | PASS | Toda task de lógica começa por teste falhando: agregador e parsers rodam as fixtures de `vscode-extension/test/fixtures`; resolução de escopo, snapshot, watcher e abertura de artefato rodam contra fakes de `HostPort`, `FileSystem` e `Watcher`. A cola (`worker.ts`) é fina e o painel é coberto por cenários `orca plugin check` escritos antes da tela |
| III. Simplicity | Yes | PASS | Segundo chamador existe hoje para a interface `FileSystem` (VS Code e Node). Sem nenhuma setting nova: o `specsRoot` da suposição da spec é removido (ADR-7). Sem pacote compartilhado e sem monorepo de workspaces (ADR-2). Dependências de dev iguais às da extensão; rejeitado `node --test` por exigir um carregador de TypeScript extra |
| IV. Evidence over claims | Yes | PASS | O PR lista `npm test`, `node scripts/sync-vendor.mjs --check`, `orca plugin validate orca-plugin`, `orca plugin check` e anexa o PNG de `orca plugin shot` (Orca 1.4.305, macOS) |
| V. Provider pattern | No | N/A | Nenhuma fronteira de rede: a host API do Orca é IPC local e o plugin não faz requisições. A interface `HostPort` do worker existe para teste (Art. II), não como provider de sistema externo |
| VI. Privacy by design | Yes | PASS | Somente leitura; sem rede; sem `storage:own`, `secrets:own` nem `terminal:send`; logs só com contagens e nomes de diretório, nunca conteúdo de spec (task com teste que varre os logs do fake) |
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
- *Decisão:* o worker guarda o snapshot por worktree. Ao mudar, faz `orca.panels.post('specs.changed', { rev })` (poucos bytes) e o painel chama `plugin.request('specs.list')`.
- *Razão:* um `post` aceita até 256 KiB e 200 por 10 s; um projeto com 20 worktrees × 40 specs passa disso. O pedido aceita resposta de até 1 MiB. O DTO leva só contagens e flags, nunca a lista de tasks.
- *Trade-off:* uma viagem a mais por atualização.
- *Medido (research.md, T002c; 8 rodadas):* a ida e volta do `post` até o `ack` do painel levou de 11 ms a ~1,2 s e, em algumas rodadas anteriores, o `ack` não chegou dentro da janela de espera. *Segundo a doc* (não medido): um painel `components` só roda enquanto sua aba está aberta. O evento é, portanto, só uma **dica**: o painel chama `specs.list` ao montar e de novo ao remontar, descarta respostas com `rev` menor que o exibido e não depende de entrega em tempo fixo.

**ADR-5 — O painel envia identificadores, o worker resolve o caminho.**
- *Decisão:* `artifact.open` recebe `{ workspaceId, specDirName, artifact }`, valida contra o snapshot, confere que o arquivo ainda existe e só então chama `editor.open({ workspaceId, path })` (precedido de `workspace.open` só quando o worktree não é o do foco, ver abaixo), com `path` **relativo ao worktree**: `specs/<specDirName>/<spec|plan|tasks>.md`.
- *Razão:* o frame do painel é menos confiável que o worker; sem caminho vindo do painel não há travessia de diretório. Artefato inexistente devolve `{ opened: false, reason }` e dispara releitura (Story 2, cenário 3).
- *Medido (research.md, T001):* `editor.open` recusa caminho absoluto e `..` (`invalid_params`), não tem parâmetro de linha e devolve `{ opened: true }` mesmo para arquivo inexistente; por isso o worker monta o caminho relativo e checa a existência por conta própria (o host não sinaliza "ausente").
- *Decisão sobre worktree que não é o do foco (escolhida pela pessoa, 2026-12-11):* clicar num artefato de um worktree que não está em foco **mostra esse worktree e abre o arquivo**. `editor.open` não foi observado fora do worktree em foco (o repositório só tinha um) e a doc diz que `workspace.open` é quem mostra o workspace, "as clicking it in the sidebar does". Por isso o worker chama `workspace.open({ workspaceId })` **somente quando o `workspaceId` é diferente do `workspaceId` de `workspace.readContext`**, e em seguida `editor.open`; para o worktree já em foco chama só `editor.open`. Efeito colateral aceito: o foco do Orca passa para o worktree clicado e o destaque da feature atual (Story 3, cenário 4) acompanha, sem reordenar nem esvaziar a lista (Story 3, cenário 2). Capability: `workspace:write`, já concedida. O comportamento real é hipótese até a T034 observá-lo; este ADR é reaberto se o Orca se comportar de outro modo.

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
- *Release:* tag `orca-plugin-v<versão>`; um commit posterior atualiza a entrada do catálogo, porque o hash só existe depois do commit do plugin. O CI confere que a entrada está atual.
- *Razão:* cl-2 da spec. Compatível com a exclusão de registro central da missão (só URL git).

## Project structure changes

```text
specs/0037-orca-spec-explorer/plan.md                  (new)

orca-plugin/orca-plugin.json                           (new)  manifesto v2, trusted-worker, 1 painel, 3 eventos, 2 capabilities
orca-plugin/package.json                               (new)  scripts: typecheck, test, sync-vendor
orca-plugin/tsconfig.json                              (new)
orca-plugin/.gitignore                                 (new)  node_modules/, .orca/
orca-plugin/README.md                                  (new)  instalação por catálogo, permissões pedidas, limitações
orca-plugin/CHANGELOG.md                               (new)
orca-plugin/scripts/sync-vendor.mjs                    (new)  copia e --check
orca-plugin/src/protocol.ts                            (new)  contrato worker <-> painel (PluginRequests, PluginPanelEvents)
orca-plugin/src/worker.ts                              (new)  activate(orca): cola fina
orca-plugin/src/specs/ports.ts                         (new)  HostPort, Watcher
orca-plugin/src/specs/scope.ts                         (new)  worktrees do projeto em foco, locais e remotos
orca-plugin/src/specs/nodeFileSystem.ts                (new)  FileSystem sobre node:fs/promises
orca-plugin/src/specs/snapshot.ts                      (new)  agrega worktrees -> DTO
orca-plugin/src/specs/watch.ts                         (new)  debounce, re-attach, fallback por varredura
orca-plugin/src/specs/openArtifact.ts                  (new)  valida e chama editor.open
orca-plugin/src/panel.tsx                              (new)  Tree, estados vazio, remoto e erro
orca-plugin/src/panel.check.ts                         (new)  cenários do orca plugin check
orca-plugin/src/vendor/**                              (new, gerado)  parser/*, model/*, io/filesystem.ts
orca-plugin/test/unit/**                               (new)  fixtures lidas de ../vscode-extension/test/fixtures

orca-catalog.json                                      (new)  catálogo próprio, entrada com release fixada

vscode-extension/src/io/filesystem.ts                  (modified)  só a interface
vscode-extension/src/io/vscodeFileSystem.ts            (new)       VsCodeFileSystem
vscode-extension/src/extension.ts                      (modified)  import da classe
vscode-extension/test/unit/**                          (modified)  imports

.github/workflows/orca-plugin.yml                      (new)  job rápido + job de validação com Orca pinado
.gitignore                                             (modified) orca-plugin/node_modules/, orca-plugin/.orca/
.github/workflows/validate.yml                         (modified) exclui orca-plugin/test/fixtures do markdownlint, se necessário
docs/RELEASING.md                                      (modified) seção do plugin do Orca
README.md                                              (modified) parágrafo ao lado do Spec Explorer
CHANGELOG.md                                           (modified) [Unreleased]
CREDITS.md                                             (modified) Orca (stablyai, MIT)
```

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

- `protocol.ts` e `panel.tsx`: árvore worktree → spec → artefatos, destaque do worktree e da spec da branch atual, estado vazio com o caminho procurado, aviso de remoto/truncado, mensagem de erro de abertura.
- `panel.check.ts` com um cenário por estado (lista, vazio, remoto, erro).

### Phase 4 — Empacotamento e evidência

- Manifesto, `orca plugin validate`, `orca-catalog.json`, `orca-plugin.yml`, `RELEASING.md`, README, CHANGELOG, CREDITS.
- `orca plugin shot` do painel num projeto real com worktrees; PNG anexado à PR.

## Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| Ids de workspace diferentes entre `readContext`, `workspace.list` e `editor.open` | Low | High | Resolvido na Phase 0: iguais (research.md). O serviço não depende de `workspaceListId` dos eventos: reconstrói por `workspace.list` (ADR-6) |
| `editor.open` em worktree que não é o do foco: comportamento não observado; `workspace.open` muda o foco do Orca | Med | Med | ADR-5 (decisão da pessoa): `workspace.open` só quando o worktree clicado não é o do foco; a T034 observa e registra o comportamento; reabrir o ADR-5 se o Orca se comportar de outro modo |
| Só o macOS foi medido (`fs.watch` recursivo, separador de caminho do Windows em `editor.open`, Linux) | Med | Low | Fallback por varredura (ADR-8); texto de limitação no README (T029); nenhuma afirmação de suporte a Windows/Linux |
| `specs.changed` atrasa ou se perde (11 ms a ~1,2 s de ida e volta; painel só roda com a aba aberta, segundo a doc) e o pior caso soma com debounce e releitura perto do orçamento de 2 s | Med | Med | O painel busca `specs.list` ao montar e remontar e trata o evento como dica (ADR-4); cenário de remontagem na T028; a T034 mede a latência de ponta a ponta (`latency-e2e:`) contra o orçamento de 2 s |
| Plugins do Orca em Alpha: worker e eventos marcados como experimentais | Med | Med | `engines.orca` fixo em `>=1.4.259`; só `activate`, `orca.host`, `orca.events`, `orca.panels` e `orca.log`; validação contra uma versão do Orca pinada no CI, reaberta de propósito |
| Cópia vendorizada diverge da extensão | Med | Med | `sync-vendor.mjs --check` no CI e como teste; cabeçalho de arquivo gerado |
| CI de validação pesado (checkout do Orca, pnpm, Node 24) | Med | Low | Job separado e por path (`orca-plugin/**`, `orca-catalog.json`); o job rápido (testes, deriva) não depende dele |
| Rajada de escritas do agente faz o painel piscar ou atrasar | Med | Med | Debounce por worktree, `rev` monotônico e o painel ignora respostas com `rev` menor que o já exibido |
| Muitos worktrees: leitura e watchers em excesso | Low | Med | Releitura só do worktree afetado; `truncated` do `workspace.list` vira aviso; sem limite artificial até haver medição (Art. III) |
| `spec-document-reviewer` e `plan-document-reviewer` não estão registrados como subagentes nesta sessão; o plano versão 2 foi revisado por um subagente `general-purpose` com papel de revisor de plano (T003), a spec ainda não teve revisão não-autor | Med | Med | Rodar a revisão não-autor da spec antes do merge (Art. I); `analyze` na saída das tasks cobre a deriva entre spec, plano e código |
| Acesso total pedido na instalação afasta usuários | Med | Low | README lista o que o plugin lê e o que não faz; capabilities mínimas; código pequeno e sem dependências de runtime |

## Complexity tracking

> Required when any row is `FAIL`.

Nenhuma linha `FAIL` na Constitution check; nenhum artigo foi dispensado, então a tabela fica vazia de propósito.

## Hand-off to `tasks`

Next skill: `tasks`. Before hand-off: Constitution Check fully populated (no blank rows), Complexity tracking filled or justified empty, structure delta accurate.

Pontos que `tasks` deve preservar: a Phase 0 é a primeira e bloqueia a Phase 2; cada cenário de aceite da spec (4 + 3 + 5) precisa de pelo menos uma task com teste; a task de `CREDITS.md` e a de `RELEASING.md` não são opcionais.
