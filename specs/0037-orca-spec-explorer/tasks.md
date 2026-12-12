# Tasks: Plugin do Orca para acompanhar as specs do aiadev

**Branch:** `feature/0037-orca-spec-explorer`
**Plan:** [plan.md](./plan.md)
**Generated:** 2026-12-11
**Language:** pt-BR

---

## How to read this file

- Tasks run top-to-bottom, one commit each, message starting with the task id.
- `Status` (`pending`, `in_progress`, `blocked`, `done`) is owned by `implement`.
- Os caminhos `orca-plugin/…` e `vscode-extension/…` são relativos à raiz do repositório. Os testes do plugin rodam com `npm --prefix orca-plugin test`.
- **Caixas de Acceptance (revisão de 2026-12-12, depois do `analyze`):** `[x]` só onde há evidência verificável. "Commit message" é `[x]` quando o assunto de um commit em `git log` é exatamente o texto; "Minimum implementation makes the test pass" é `[x]` quando o commit da task existe e o teste nomeado em Files passa na suíte do plugin hoje (Node 20, `npx mocha`). "Failing test written and observed failing" e "No other existing test regresses" ficam `[ ]` em todas as tasks de propósito: o vermelho de cada task não foi gravado em nenhum arquivo (só a trilha de um commit por task e o `.review-log.jsonl` com os vereditos do revisor), e a suíte inteira só foi rodada no estado final, não commit a commit. Onde o texto da caixa não se sustenta, ela fica `[ ]` com uma *Nota (revisão)* dizendo por quê (T024, T025, T027, T028, T034).
- A Phase 0 é a primeira e bloqueia a Phase 2: se `research.md` contradisser um ADR do plano, o plano é revisado antes de seguir.

## Task list

**Phase 0 — Spike no Orca real**

### T001 — Sondar ids de workspace e o caminho de `editor.open`

- **Status:** done
- **Depends on:** —
- **Files:**
  - create: `specs/0037-orca-spec-explorer/research.md`
  - test: sonda descartável em pasta temporária fora do repositório, carregada com `orca plugin dev watch` no Orca 1.4.305
- **Spec scenarios:** Story 2 scenario 1; Success criterion #3
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: a sonda afirma, num workspace real com 2 worktrees, que (a) o `workspaceId` de `workspace.readContext` aparece como `id` em `workspace.list`, (b) o `workspaceId` de `workspace.list` é aceito por `editor.open`, (c) `editor.open` abre o `path` absoluto e/ou relativo a ele. Sai com erro enquanto a observação não existe.
  - [x] Minimum implementation makes the test pass: `research.md` registra cada observação com o comando e a saída reais, marcando (a), (b) e (c) como confirmado ou refutado.
  - [ ] No other existing test regresses.
  - [x] Commit message: `docs(orca-plugin): T001 sonda de ids e do caminho do editor.open`.
- **Notes:** a sonda não entra no repositório. Dois worktrees reais do próprio repositório servem de massa.

### T002 — Sondar import de `.ts`, `fs.watch` recursivo e `panels.post`

- **Status:** done
- **Depends on:** —
- **Files:**
  - modify: `specs/0037-orca-spec-explorer/research.md`
  - test: sonda descartável em pasta temporária fora do repositório
- **Spec scenarios:** Success criterion #2
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: a sonda afirma que (a) um worker `.ts` importa `./vendor/x` sem extensão, (b) `fs.watch(dir, { recursive: true })` entrega o evento de um arquivo criado em subdiretório em menos de 2 s no Node do worker, (c) um painel `components` recebe `orca.panels.post` via `plugin.on`.
  - [x] Minimum implementation makes the test pass: `research.md` ganha as três observações com a versão de Node do worker e a saída real.
  - [ ] No other existing test regresses.
  - [x] Commit message: `docs(orca-plugin): T002 sonda de import, watch recursivo e post`.

### T003 — Decisão da spike e revisão do plano

- **Status:** done
- **Depends on:** T001, T002
- **Files:**
  - modify: `specs/0037-orca-spec-explorer/research.md`
  - modify: `specs/0037-orca-spec-explorer/plan.md`
- **Spec scenarios:** Success criterion #3
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `grep -c "confirmado\|refutado" specs/0037-orca-spec-explorer/research.md` dá menos de 6 (as seis perguntas da Phase 0).
  - [x] Minimum implementation makes the test pass: seis respostas registradas; para cada refutada, o ADR afetado (ADR-6 e ADR-8 em especial) é reescrito no `plan.md` com o novo desenho, e a versão do plano sobe para 2.
  - [ ] No other existing test regresses (`aiadev next` continua sem marcadores).
  - [x] Commit message: `docs(orca-plugin): T003 decisão da spike`.
- **Notes:** Herdado da revisão do `research.md` (T001/T002): (1) o `grep` do teste falhando deve ser sem distinção de maiúsculas (`grep -ci`), porque o `research.md` usa `CONFIRMADO`/`REFUTADO`; (2) comportamento do `artifact.open` em worktree que não é o do foco: decidido (ADR-5 da versão 2, escolha da pessoa): `workspace.open` só quando difere do foco, depois `editor.open`; a T034 observa; (3) a T028 ganha um cenário de remontagem do painel (o módulo termina quando a aba fecha; `setup` assina de novo e busca `specs.list`); (4) pasta nova e `change` no `fs.watch` ficam para a T018; (5) o serviço da T019 reconstrói o conjunto por `workspace.list` a cada evento e identifica o worktree pelo `id` da linha; não depende de `workspaceListId`.

**Phase 1 — Base compartilhada**

### T004 — Extensão VS Code separa a interface `FileSystem`

- **Status:** done
- **Depends on:** —
- **Files:**
  - create: `vscode-extension/src/io/vscodeFileSystem.ts`
  - modify: `vscode-extension/src/io/filesystem.ts`
  - modify: `vscode-extension/src/extension.ts`
  - test: `vscode-extension/test/unit/io/filesystemInterface.spec.ts`
- **Spec scenarios:** Success criterion #1
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o teste lê `src/io/filesystem.ts` e afirma que não contém `from 'vscode'` e que exporta a interface `FileSystem`; falha porque hoje o arquivo importa `vscode` e declara `VsCodeFileSystem`.
  - [x] Minimum implementation makes the test pass: `filesystem.ts` guarda só a interface; `VsCodeFileSystem` vai, sem mudar de comportamento, para `vscodeFileSystem.ts`; `extension.ts` e os testes existentes ajustam o import.
  - [ ] No other existing test regresses (`npm --prefix vscode-extension run test:unit`, `typecheck` e `lint`).
  - [x] Commit message: `refactor(vscode-extension): T004 interface FileSystem separada do módulo vscode`.

### T005 — Esqueleto do pacote `orca-plugin`

- **Status:** done
- **Depends on:** —
- **Files:**
  - create: `orca-plugin/package.json`
  - create: `orca-plugin/tsconfig.json`
  - create: `orca-plugin/.mocharc.json`
  - create: `orca-plugin/.gitignore`
  - modify: `.gitignore`
  - test: `orca-plugin/test/unit/bootstrap.spec.ts`
- **Spec scenarios:** Success criterion #4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o teste afirma que `package.json` declara os scripts `typecheck`, `test` e `sync-vendor` e **não** declara `dependencies` (só `devDependencies`: `typescript`, `mocha`, `chai`, `ts-node`, `@types/node`, `@types/mocha`, `@types/chai`); falha porque o pacote não existe.
  - [x] Minimum implementation makes the test pass: arquivos criados; `tsconfig.json` cobre `src/specs`, `src/vendor`, `src/protocol.ts` e `test`, e exclui `src/worker.ts`, `src/panel.tsx` e `src/panel.check.ts` (dependem dos typings gerados por `orca plugin types`; a cola é verificada por `orca plugin validate` e `orca plugin check`); o `.gitignore` da raiz ignora `orca-plugin/node_modules/` e `orca-plugin/.orca/`.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T005 esqueleto do pacote`.

### T006 — `sync-vendor.mjs` copia e confere

- **Status:** done
- **Depends on:** T004, T005
- **Files:**
  - create: `orca-plugin/scripts/sync-vendor.mjs`
  - test: `orca-plugin/test/unit/syncVendor.spec.ts`
- **Spec scenarios:** Success criterion #1
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: com diretórios temporários de origem e destino, o script (a) copia `parser/*.ts`, `model/*.ts` e `io/filesystem.ts` preservando a estrutura e acrescentando o cabeçalho "arquivo gerado, não editar"; (b) `--check` sai com 0 quando a cópia está igual; (c) `--check` sai com 1 e nomeia o arquivo quando um arquivo do destino foi editado, falta ou sobra.
  - [x] Minimum implementation makes the test pass: script em Node sem dependências, origem e destino parametrizáveis (padrão `../vscode-extension/src` e `src/vendor`).
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T006 script sync-vendor com --check`.

### T007 — Cópia vendorizada versionada com teste de deriva

- **Status:** done
- **Depends on:** T006
- **Files:**
  - create: `orca-plugin/src/vendor/parser/clarifications.ts`
  - create: `orca-plugin/src/vendor/parser/spec.ts`
  - create: `orca-plugin/src/vendor/parser/tasks.ts`
  - create: `orca-plugin/src/vendor/parser/types.ts`
  - create: `orca-plugin/src/vendor/model/aggregate.ts`
  - create: `orca-plugin/src/vendor/model/pipelineState.ts`
  - create: `orca-plugin/src/vendor/io/filesystem.ts`
  - test: `orca-plugin/test/unit/vendorDrift.spec.ts`
- **Spec scenarios:** Success criterion #1
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o teste roda `node scripts/sync-vendor.mjs --check` sobre a árvore real e espera saída 0; falha porque `src/vendor/` ainda não existe.
  - [x] Minimum implementation makes the test pass: `node scripts/sync-vendor.mjs` gera a cópia, que é commitada; `npm --prefix orca-plugin run typecheck` passa sobre ela.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T007 parsers e agregador vendorizados`.

### T008 — `NodeFileSystem` somente leitura

- **Status:** done
- **Depends on:** T007
- **Nota (revisão do code review, 2026-12-12):** o teto de leitura de arquivo era 5 MiB e caiu para **512 KiB** (`MAX_FILE_BYTES` em `nodeFileSystem.ts`; o maior `.md` de `specs/` neste repositório tem 63 KB); um arquivo acima disso é recusado como antes e a spec aparece desconhecida, com o motivo. A Note herdada da T011 foi atualizada. Ver a T036.
- **Files:**
  - create: `orca-plugin/src/specs/nodeFileSystem.ts`
  - test: `orca-plugin/test/unit/nodeFileSystem.spec.ts`
- **Spec scenarios:** Story 1 scenario 3; Success criterion #4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: sobre uma cópia temporária de `vscode-extension/test/fixtures/specs`, `findFiles(raiz, 'specs/*/spec.md')` devolve os caminhos absolutos dos `spec.md`; devolve `[]` quando `specs/` não existe; `readFileText` lê o fixture `bom-crlf` sem o BOM; `exists` devolve `false` para arquivo ausente e propaga erro de permissão; a classe expõe apenas esses três métodos (nenhuma operação de escrita).
  - [x] Minimum implementation makes the test pass: `NodeFileSystem implements FileSystem` sobre `node:fs/promises`.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T008 NodeFileSystem somente leitura`.

### T009 — Paridade do agregador com as fixtures da extensão

- **Status:** done
- **Depends on:** T008
- **Files:**
  - test: `orca-plugin/test/unit/parity.spec.ts`
- **Spec scenarios:** Story 1 scenario 1, scenario 2, scenario 4; Success criterion #1
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `buildSpecModels` com `NodeFileSystem` sobre as fixtures `canonical`, `with-clarifications`, `malformed-task-status`, `missing-status` e `bom-crlf` dá, para cada uma, exatamente os valores que os testes de `vscode-extension/test/unit/model` e `parser` afirmam (estado do pipeline, tasks concluídas sobre o total, número de clarificações, `status: 'unknown'` com `parseError` quando o cabeçalho não é lido) e ordem de id decrescente. O teste é escrito antes de qualquer ajuste e primeiro falha por import ausente se `T007` não estiver aplicado; registrar a razão real.
  - [x] Minimum implementation makes the test pass: nenhum código novo esperado; se algum valor diverge, o defeito está na cópia (corrigir na extensão e sincronizar, nunca editar `vendor/`).
  - [ ] No other existing test regresses.
  - [x] Commit message: `test(orca-plugin): T009 paridade do agregador com a extensão VS Code`.

**Phase 2 — Worker**

### T010 — Contrato do protocolo e linha da spec (DTO)

- **Status:** done
- **Depends on:** T009
- **Files:**
  - create: `orca-plugin/src/protocol.ts`
  - create: `orca-plugin/src/specs/snapshot.ts`
  - test: `orca-plugin/test/unit/snapshotRow.spec.ts`
- **Spec scenarios:** Story 1 scenario 1, scenario 2, scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `toSpecRow(model)` devolve `{ specDirName, specId, title, status, pipelineState, tasksDone, tasksTotal, openClarifications, hasPlan, hasTasks, parseError? }`: uma spec com 3 de 5 tasks `done` e uma `in_progress` dá `implementing`, `3` e `5`; uma com 2 clarificações dá `openClarifications: 2`; uma com `parseError` mantém `status: 'unknown'` e o motivo; o DTO não carrega a lista de tasks nem caminhos de arquivo (limite de 1 MiB por resposta, ADR-4).
  - [x] Minimum implementation makes the test pass: tipos em `protocol.ts` (`PluginRequests` `specs.list` e `artifact.open`, `PluginPanelEvents` `specs.changed`) e `toSpecRow`.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T010 contrato do protocolo e DTO da spec`.

### T011 — Snapshot por worktree

- **Status:** done
- **Depends on:** T010
- **Files:**
  - modify: `orca-plugin/src/specs/snapshot.ts`
  - test: `orca-plugin/test/unit/snapshotWorktree.spec.ts`
- **Spec scenarios:** Story 1 scenario 1, scenario 3, scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `buildWorktreeSnapshot(fs, worktree)` lista `0013-y` antes de `0012-x`; devolve `specs: []` sem lançar quando o worktree não tem `specs/` nem nenhum `spec.md`; quando o `FileSystem` falso lança ao ler um `spec.md`, essa spec aparece com `status: 'unknown'` e o motivo e as demais continuam listadas.
  - [x] Minimum implementation makes the test pass: função que chama `buildSpecModels` com a raiz `specs` (constante, ADR-7), isola o erro por spec e mapeia com `toSpecRow`.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T011 snapshot por worktree`.
- **Notes:** Herdado da revisão da T010: `title`, `parseError` e `branch` não têm teto de tamanho e vêm de uma linha do arquivo do usuário; um `title` de 1 MB estoura o limite de 1 MiB da resposta `specs.list` (provado por probe). Truncar a ~200–500 caracteres no `toSpecRow` ou no snapshot, com teste.
  Herdado da revisão da T008: `NodeFileSystem` propaga erros (arquivo acima do teto, que era 5 MiB e hoje é 512 KiB; ver a T008, EACCES, symlink recusado); com `spec.md`/`tasks.md` ilegível, `buildSpecModels` rejeita a lista inteira, e um diretório de spec com chmod 000 faz o `findFiles` inteiro lançar. Para isolar o erro por spec, a T011 precisa tratar o erro do `findFiles` e/ou ler por spec, não só chamar `buildSpecModels` uma vez; incluir teste com `FileSystem` falso que lança.

### T012 — Escopo: worktrees locais do projeto em foco

- **Status:** done
- **Depends on:** T003, T005
- **Files:**
  - create: `orca-plugin/src/specs/ports.ts`
  - create: `orca-plugin/src/specs/scope.ts`
  - test: `orca-plugin/test/unit/scope.spec.ts`
- **Spec scenarios:** Story 3 scenario 2, scenario 5
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: com um `HostPort` falso, `resolveScope(host)` devolve apenas as linhas de `workspace.list` do mesmo `projectId` do workspace em foco, marcando o em foco; `hostId` `ssh:…`, `runtime:…` e caminhos que começam por `\\wsl.localhost\`, `\\wsl$\` ou `//wsl.localhost/` (sem diferenciar maiúsculas) saem como `remote: true`, sem leitura de disco; `hostId` `null` e `local` entram; `truncated: true` vira `truncated` no resultado; sem workspace em foco devolve escopo vazio; o mapeamento entre o id de `readContext` e o de `workspace.list` segue o que `research.md` (T001) confirmou.
  - [x] Minimum implementation makes the test pass: `HostPort` (`call(method, params)`) e `resolveScope`.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T012 escopo dos worktrees do projeto em foco`.

### T013 — Destaque da feature atual

- **Status:** done
- **Depends on:** T011, T012
- **Files:**
  - modify: `orca-plugin/src/specs/snapshot.ts`
  - test: `orca-plugin/test/unit/currentFeature.spec.ts`
- **Spec scenarios:** Story 3 scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `markCurrent` marca `current: true` na spec cujo `**Branch:**` é igual à branch do worktree em foco e marca o grupo do worktree em foco; nenhuma spec é marcada quando nenhuma branch coincide ou quando a spec não declara branch; a comparação ignora o prefixo `refs/heads/`.
  - [x] Minimum implementation makes the test pass: função pura sobre o snapshot e o escopo.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T013 destaque da feature atual`.
- **Notes:** Herdado da revisão da T010: `SpecRow` não tem `current`; acrescentar `current?: boolean` ao tipo em `src/protocol.ts` (ou marcar no grupo) com a função `markCurrent`.
  Herdado da revisão da T011 (não bloqueantes): (1) o teto de 1 MiB por resposta não é garantido por row no pior caso (caracteres de controle viram 6 bytes no JSON; ~4,4 KB por row), então a camada que monta `SpecsListResponse` deve calcular o tamanho serializado e marcar `truncated: true`; (2) o fallback por diretório de `buildWorktreeSnapshot` pode listar um diretório irmão que não é spec (ex.: `_product` com chmod 000) como linha `unknown`; considerar filtrar entradas que começam por `_`; (3) `errorCode` em `snapshot.ts` lê `err.code` sem try/catch (getter hostil faria `buildWorktreeSnapshot` rejeitar); robustez opcional; (4) o `baseName` do fallback aceita `\` e `/`; um diretório POSIX `x\..\y` poderia duplicar a spec `y`.

### T014 — Abrir artefato: validação e `editor.open`

- **Status:** done
- **Depends on:** T003, T011
- **Files:**
  - create: `orca-plugin/src/specs/openArtifact.ts`
  - test: `orca-plugin/test/unit/openArtifact.spec.ts`
- **Spec scenarios:** Story 2 scenario 1
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `openArtifact(host, snapshot, { workspaceId, specDirName, artifact: 'plan' })` com o worktree clicado igual ao do foco (`readContext`), chama só `editor.open` uma vez, com o `workspaceId` e o caminho RELATIVO ao worktree `specs/<specDirName>/plan.md` (o host recusa caminho absoluto e `..`, `research.md` T001c); com o worktree clicado diferente do do foco, chama `workspace.open({ workspaceId })` e depois `editor.open`, nessa ordem (ADR-5 da versão 2, decisão da pessoa); se `workspace.open` falha, `editor.open` não é chamado; `artifact` fora de `spec|plan|tasks`, `specDirName` ausente do snapshot e `specDirName` com `..` ou `/` são recusados sem chamar o host.
  - [x] Minimum implementation makes the test pass: caminho resolvido só a partir do snapshot (ADR-5); o painel nunca passa um caminho.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T014 abrir artefato com validação`.

### T015 — Abrir artefato: ausente ou apagado depois da listagem

- **Status:** done
- **Depends on:** T014
- **Files:**
  - modify: `orca-plugin/src/specs/openArtifact.ts`
  - test: `orca-plugin/test/unit/openArtifactMissing.spec.ts`
- **Spec scenarios:** Story 2 scenario 2, scenario 3
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: pedir `plan` de uma spec com `hasPlan: false` devolve `{ opened: false, reason: 'missing' }` sem chamar `editor.open`, e `spec.md` da mesma spec continua abrindo; quando o arquivo existe no snapshot mas `exists` dá `false` na hora do pedido, devolve `{ opened: false, reason: 'missing' }` e chama o callback de releitura do worktree; um erro do host (em `workspace.open` ou em `editor.open`) vira `{ opened: false, reason: 'host' }` sem derrubar o worker; o host NÃO sinaliza arquivo ausente (`editor.open` devolve `opened: true`), então a existência é sempre checada pelo worker antes da chamada.
  - [x] Minimum implementation makes the test pass: checagem de existência e callback `onStale(worktreeId)` injetados.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T015 abrir artefato ausente ou apagado`.

### T016 — Observação: debounce por worktree

- **Status:** done
- **Depends on:** T005
- **Files:**
  - create: `orca-plugin/src/specs/watch.ts`
  - modify: `orca-plugin/src/specs/ports.ts`
  - test: `orca-plugin/test/unit/watchDebounce.spec.ts`
- **Spec scenarios:** Story 3 scenario 1
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: com um `Watcher` falso e relógio falso, 10 eventos em 100 ms no mesmo worktree geram uma única releitura 250 ms depois do último; eventos de dois worktrees geram duas releituras independentes; `dispose` cancela timers pendentes e fecha o watcher.
  - [x] Minimum implementation makes the test pass: interface `Watcher` em `ports.ts` e `WatchCoordinator` com debounce de 250 ms por worktree.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T016 debounce da observação por worktree`.

### T017 — Observação: falha do watcher e `specs/` ausente

- **Status:** done
- **Depends on:** T016
- **Files:**
  - modify: `orca-plugin/src/specs/watch.ts`
  - test: `orca-plugin/test/unit/watchFallback.spec.ts`
- **Spec scenarios:** Success criterion #2
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: quando o `Watcher` falso lança no `watch` ou emite `error`, o coordenador passa a reler o worktree por varredura a cada 2 s, só enquanto há assinante, e para ao desassinar; quando `specs/` não existe, observa a raiz do worktree sem recursão e liga o watcher recursivo no primeiro evento que cria `specs`; nenhuma varredura roda quando o watcher funciona.
  - [x] Minimum implementation makes the test pass: caminho de falha do ADR-8, ajustado ao que `research.md` (T002) confirmou sobre `fs.watch` recursivo.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T017 fallback da observação`.
- **Notes:** Herdado da revisão de T016: `WatchCoordinator.reread` protege `onError` síncrono, mas não um `onError` `async` que rejeita (`unhandledRejection`); tratar com `Promise.resolve(...).catch(() => {})` ou documentar que `onError` é síncrono. Se `close()` de um handle lançar, `dispose()` aborta e deixa os demais abertos: fechar cada um em try/catch.

### T018 — `NodeWatcher` com `fs.watch` e tempo real

- **Status:** done
- **Depends on:** T003, T017
- **Files:**
  - create: `orca-plugin/src/specs/nodeWatcher.ts`
  - test: `orca-plugin/test/unit/nodeWatcher.spec.ts`
- **Spec scenarios:** Story 3 scenario 1; Success criterion #2
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: num diretório temporário com `specs/0001-x/tasks.md`, reescrever o arquivo dispara a releitura em menos de 2000 ms contados do `writeFile` até o callback (debounce incluso); criar `specs/0002-y/spec.md` também dispara; `dispose` não deixa handle aberto (o processo de teste termina).
  - [x] Minimum implementation makes the test pass: `NodeWatcher implements Watcher` sobre `fs.watch(dir, { recursive: true })`.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T018 NodeWatcher com fs.watch recursivo`.
- **Notes:** Premissa herdada de T016: o `Watcher` nunca chama `onEvent` antes de `watch()` retornar (senão `handle` está em TDZ em `WatchCoordinator.watch`). `fs.watch` cumpre; registrar a premissa no JSDoc de `Watcher.watch` em `ports.ts` e cobrir com teste. **Movido para a T035 (revisão da T018):** os itens (1) do coordenador, (2), (3) e (4) abaixo são do `WatchCoordinator` (`watch.ts`) e ficam com a T035; a T018 cobre o lado do `NodeWatcher` (try/catch do handler, rejeições assíncronas). Herdado da revisão da T017: (1) envolver o corpo do callback `onEvent` de `open()` em try/catch que chama `report`, para o handler de `fs.watch` nunca gerar `uncaughtException` (hoje só um bug do próprio coordenador, como um relógio que lança, escapa); (2) criar e remover `specs` rapidamente cai no fallback permanente (o `watch` recursivo lança depois do probe ver `specs`) e o coordenador nunca volta ao watcher: decidir uma política de retomada (p.ex. tentar religar a cada N varreduras); (3) `onReread` que devolve uma promessa que nunca resolve deixa `inFlight` preso e pula todos os ticks da varredura: documentar no comentário de `inFlight` ou limitar os ticks pulados em sequência; (4) `specs` apagado depois de observado não volta para a observação da raiz.

### T035 — Endurecer o `WatchCoordinator` (itens herdados da T016–T018)

- **Status:** done
- **Depends on:** T018
- **Files:**
  - modify: `orca-plugin/src/specs/watch.ts`
  - test: `orca-plugin/test/unit/watchHardening.spec.ts`
- **Spec scenarios:** Story 3 scenario 1; Success criterion #2
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: com `Watcher` e relógio falsos, (a) um `onEvent` do watcher que lança, ou um relógio que lança, dentro do callback de `open()` não escapa do coordenador: vai para `onError` e o worktree cai no fallback; (b) depois de cair no fallback permanente (por exemplo `specs` criado e removido rápido), o coordenador tenta religar o watcher recursivo a cada N varreduras e, se conseguir, para a varredura; (c) um `onReread` cuja promessa nunca resolve não impede a varredura para sempre: depois de um limite de ticks pulados em sequência, uma nova releitura é disparada; (d) `specs` apagado depois de observado volta à observação da raiz sem recursão e religa o recursivo quando `specs` reaparecer; (e) `dispose` fecha cada handle em try/catch mesmo quando o `close()` de um deles lança, e o `onError` assíncrono que rejeita não gera `unhandledRejection`.
  - [x] Minimum implementation makes the test pass: ajustes em `WatchCoordinator`, sem mudar a interface pública de `Watcher`.
  - [ ] No other existing test regresses (`watchDebounce`, `watchFallback`, `nodeWatcher`).
  - [x] Commit message: `feat(orca-plugin): T035 endurecer o coordenador de observação`.
- **Notes:** Criada na revisão da T018: os itens (2), (3) e (4) das Notes da T018 e as Notes herdadas da T016/T017 são do `WatchCoordinator`, não do `NodeWatcher`. A T019 usa o coordenador e depende desta tarefa. O item (1) da T018 (try/catch do handler) está coberto também no `NodeWatcher`; aqui cobre o próprio coordenador.

### T019 — Serviço: worktrees criados e removidos

- **Status:** done
- **Depends on:** T012, T013, T016, T035
- **Files:**
  - create: `orca-plugin/src/specs/service.ts`
  - test: `orca-plugin/test/unit/serviceWorktrees.spec.ts`
- **Spec scenarios:** Story 3 scenario 3
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: com host, `FileSystem` e `Watcher` falsos, um evento `workspace.created` de um worktree do projeto em foco faz o grupo aparecer no snapshot e liga um watcher; `workspace.removed` faz o grupo sumir e fecha o watcher correspondente; evento de worktree de outro projeto não muda o snapshot.
  - [x] Minimum implementation makes the test pass: `SpecsService` que reconstrói o conjunto de worktrees a partir de `resolveScope` a cada evento.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T019 serviço sincroniza worktrees por evento`.
- **Notes:** Herdado das revisões da T035/T013: (1) passar `dirExists` ao `WatchCoordinator`; sem ele a volta para a raiz quando `specs` é apagado fica desligada; (2) `dirExists` precisa de tempo-limite curto: uma sonda que nunca resolve deixa `reopening` preso (retomada para) e acumula sondas; (3) `onReread` pode se sobrepor ao anterior se demorar mais de ~12 s (releitura forçada após 5 ticks pulados): o serviço tolera releituras concorrentes do mesmo worktree (a última a terminar não pode sobrescrever uma mais nova: usar contador por worktree); (4) `capResponse(response, maxBytes)` (T013) existe mas ninguém a chama: a montagem de `SpecsListResponse` no serviço deve usá-la com teto ~900 KiB.

### T020 — Serviço: troca de foco e de projeto

- **Status:** done
- **Depends on:** T019
- **Files:**
  - modify: `orca-plugin/src/specs/service.ts`
  - test: `orca-plugin/test/unit/serviceFocus.spec.ts`
- **Spec scenarios:** Story 3 scenario 2
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `workspace.changed` para um workspace de outro projeto substitui os grupos pelos do novo projeto e fecha os watchers antigos; para outro worktree do mesmo projeto, o conjunto e a ordem dos grupos ficam idênticos (sem releitura de disco) e só muda o grupo marcado como em foco.
  - [x] Minimum implementation makes the test pass: comparação do `projectId` antes de reconstruir.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T020 serviço acompanha a troca de foco`.
- **Notes:** Herdado da revisão da T019: (1) `removed` do worktree em foco quando o foco já está em outro projeto (ou em nada): hoje `created`/`removed` ignoram projeto diferente e escopo irresolúvel mantém o estado, então o grupo fantasma e o watcher ficam abertos até o próximo `workspace.changed`; acrescentar cenário e implementação (poda dos grupos que não aparecem mais em `workspace.list`, sem exigir foco resolvível), com teste. (2) `reconcile` não aplica mudança de `path`/`remote` de um id estável: decidir (religar) ou documentar. (3) `name`/`branch` do grupo não têm teto de tamanho (só as linhas); truncar como `toSpecRow`. (4) A leitura inicial antes de abrir o watcher deixa uma janela mínima; aceitável, documentar. (5) Um `sync` que estoura `HOST_TIMEOUT_MS` perde o evento sem nova tentativa; o grupo só aparece no próximo evento: documentar ou repetir uma vez. (6) Teste de `unwatch` do coordenador: `unwatch`, depois `setSubscribed(true)`, `clock.pending() === 0` (mutantes de `states.delete`/`stopScan` sobreviveram na T019).

### T021 — Serviço: `rev` monotônico e `specs.changed`

- **Status:** done
- **Depends on:** T019
- **Files:**
  - modify: `orca-plugin/src/specs/service.ts`
  - test: `orca-plugin/test/unit/serviceRev.spec.ts`
- **Spec scenarios:** Story 3 scenario 1
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: uma mudança que altera o snapshot (task `in_progress` → `done`) incrementa `rev` em 1 e chama `onChanged({ rev })` uma vez; uma releitura que dá snapshot idêntico não incrementa nem notifica; rajada de 20 eventos em 50 ms notifica uma vez (debounce de T016); o `rev` nunca decresce.
  - [x] Minimum implementation makes the test pass: comparação estrutural do snapshot e contador.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T021 rev monotônico e aviso specs.changed`.
- **Notes:** Herdado da revisão da T019: `changed()` e `onChanged` chamados em `read()`/`reconcile` precisam de try/catch (um `onChanged` que lança hoje geraria rejeições não tratadas), e `settled()` deve tolerar uma leitura que rejeita (hoje a entrada de `reads` nunca sai e vira laço de microtasks); `onChanged` entra em `SpecsServiceDeps`.

### T022 — Cola do worker: `activate`

- **Status:** done
- **Depends on:** T015, T018, T020, T021
- **Files:**
  - create: `orca-plugin/src/worker.ts`
  - test: `orca-plugin/test/unit/worker.spec.ts`
- **Spec scenarios:** Success criterion #4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: com um objeto `orca` falso, `activate(orca)` registra os handlers `specs.list` e `artifact.open`, assina `workspace.created`, `workspace.removed` e `workspace.changed`, e repassa `onChanged` como `orca.panels.post('specs.changed', { rev })`; `deactivate` fecha watchers e timers; uma sessão completa sobre as fixtures não faz nenhuma chamada de escrita do `FileSystem`, nenhuma chamada a `terminal.*` e nenhuma a `secrets.*`/`storage.*` do host.
  - [x] Minimum implementation makes the test pass: `export default async function activate(orca)` fino, que só liga as peças já testadas; sem `export function activate` nomeado.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T022 worker liga serviço, handlers e eventos`.
- **Notes (serviço):** a T019 expõe `pathOf(workspaceId)` (caminho absoluto, só dentro do worker, nunca em DTO), `refreshWorktree(workspaceId)` (para `onStale`) e `withTimeout`; o `exists` do `artifact.open` usa `pathOf` + `FileSystem.exists` com `withTimeout` de 2 s. `start()` resolve quando o escopo está aplicado (as leituras iniciais seguem em voo; `settled()` só para testes). A T022 modifica `orca-plugin/src/specs/service.ts` apenas se faltar algo; se modificar, listar o arquivo em Files.
  Primeira listagem: `start()` resolve antes das leituras iniciais, então `service.list()` logo após a ativação pode vir com `specs: []`; o handler `specs.list` deve esperar as leituras em voo com tempo-limite curto, por uma API não de teste (`settled()` hoje é só de teste), e a T022 ou a T028 ganha o cenário "primeira listagem após a ativação traz as linhas".
- **Notes:** Herdado da revisão da T015: (1) `artifact.open` deve chamar `openArtifact` com `deps.exists` ligado ao `FileSystem` do worktree (id do grupo + caminho relativo `specs/<dir>/<artifact>.md` → caminho absoluto só dentro do worker) e `deps.onStale` disparando a releitura do worktree; sem `exists`, um `spec.md` apagado depois da listagem "abre" (o host não sinaliza arquivo ausente). Teste: `artifact.open` de um `spec.md` apagado devolve `missing` e dispara a releitura. (2) `exists` precisa de tempo-limite curto (p.ex. 2 s): uma promessa pendurada (montagem de rede) deixaria o clique sem resposta; estourar o tempo devolve `reason: 'host'` sem `onStale`. (3) O `exists` do `NodeFileSystem` propaga erro de permissão, que vira `reason: 'host'`. (4) Um `plan.md` criado depois da listagem (`hasPlan: false`) devolve `missing` sem releitura; quem corrige é o watcher (T018).

### T023 — Logs sem conteúdo de spec

- **Status:** done
- **Depends on:** T022
- **Files:**
  - create: `orca-plugin/src/log.ts`
  - modify: `orca-plugin/src/worker.ts`
  - modify: `orca-plugin/src/specs/service.ts`
  - modify: `orca-plugin/src/specs/snapshot.ts`
  - test: `orca-plugin/test/unit/workerLogs.spec.ts`
- **Spec scenarios:** Success criterion #4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: com uma fixture cujo `spec.md` contém a sequência `SEGREDO-NAO-LOGAR` no título e no corpo, e com falhas forçadas de leitura e de abertura, nenhuma linha passada a `orca.log` contém essa sequência nem o texto do arquivo; as linhas de log contêm só contagens, `specDirName` e códigos de erro.
  - [x] Minimum implementation makes the test pass: função `logSafe` única que recebe os campos permitidos.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T023 logs do worker sem conteúdo de spec`.
- **Notes (T022):** o `SpecsService` engole erros de leitura (`onError` vazio) e `openArtifact` não loga nada; para testar "falhas forçadas de leitura e de abertura" o serviço precisa de um callback de erro (p.ex. `onError?(code)` em `SpecsServiceDeps`, só código errno) e o worker o liga a `logSafe`; então esta tarefa modifica também `orca-plugin/src/specs/service.ts` (listar em Files) e o teste dele. O `orca.log` do `start()` com texto fixo (T022) passa a usar `logSafe`.
- **Notes (fora do escopo, revisão da T023):** falhas do `workspace.list` do host que não são tempo-limite (o `resolveScope` engole e devolve escopo vazio) e falhas do `exists` do `openArtifact` continuam sem log; reportá-las exigiria mudar `scope.ts`/`openArtifact.ts`. `specDirName` é nome de diretório escolhido pela pessoa: é logado apenas quando existe no snapshot (decisão da revisão).

**Phase 3 — Manifesto e painel**

### T024 — Manifesto v2 e painel de esqueleto

- **Status:** done
- **Depends on:** T005, T022
- **Files:**
  - create: `orca-plugin/orca-plugin.json`
  - create: `orca-plugin/src/panel.tsx`
  - test: `orca-plugin/test/unit/manifest.spec.ts`
- **Spec scenarios:** Success criterion #4; Success criterion #5
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o teste afirma `manifestVersion: 2`, `execution: "trusted-worker"`, `id: "aiadev-spec-explorer"` (sem prefixo `orca-`), ausência de `publisher`, `engines.orca` `>=1.4.259`, `pluginApi: 1`, `main: "src/worker.ts"`, um painel `ui: "components"` com `entry: "src/panel.tsx"`, três eventos (`workspace.created`, `workspace.removed`, `workspace.changed`) e capabilities **exatamente** `workspace:read` e `workspace:write` (nenhuma de `terminal:*`, `agent:*`, `storage:own`, `secrets:own`, `settings:own`); e que `orca plugin validate orca-plugin` sai com 0 (antes do manifesto sai com 1, `invalid_argument`; com manifesto inválido, 2, `plugin_invalid`; medido na revisão).
  - [x] Minimum implementation makes the test pass: manifesto e um `panel.tsx` mínimo com `EmptyState` (a tela real vem em T027).
  - [ ] Smoke no Orca real (verifica o ADR-2: import transitivo e `index.ts` não foram sondados): com o manifesto e o `main` apontando para o `worker.ts` real (T022 pronta), `orca plugin dev load orca-plugin` e `orca plugin dev request orca-plugin specs.list` devolvem a lista sem erro de import, com o grafo `worker → service → aggregate → vendor/*`; antes do manifesto, `orca plugin dev load` falha (o código exato, 1 ou 2, é registrado no smoke). A saída entra em `research.md`. **A aprovação das capabilities (`--approve <fingerprint>`) é da pessoa; o implementer pede e não aprova sozinho.**
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T024 manifesto v2 e painel de esqueleto`.
- **Nota (revisão, 2026-12-12):** a caixa do smoke fica `[ ]`: `research.md` (seção T024) registra `dev load` com aprovação, `dev request specs.list` sem erro de import e o grafo vendorizado carregando, mas **não** registra a saída de `dev load` sem manifesto (o código 1 ou 2) que a caixa pede, nem o tempo até o worker ficar pronto (< 10 s) nem a forma real da resposta de `workspace.open` (Notes da T022).
- **Notes (T022):** (1) no smoke, medir o tempo de `dev load` até o worker ficar pronto: o Orca mata o worker que não fica pronto em 10 000 ms e `activate` pode gastar até `START_TIMEOUT_MS` (3 s) mais a transpilação a frio do grafo `vendor`; registrar o valor no `research.md`. (2) Registrar a latência de `workspace.open`/`editor.open` e a forma real da resposta de `workspace.open` (hoje só o `.d.ts`). (3) Acrescentar uma checagem de tipo contra o `OrcaWorkerApi` real gerado por `orca plugin types` (`const a: Activate = activate`); hoje o typecheck do repositório não vê esses tipos. (4) Worker ocioso: o gerenciador do Orca mata o worker sem chamadas pendentes e sem IPC por 300 000 ms (`reapIdle`); o `keepWarm` só vale com hooks ou itens de barra de status no manifesto. Decidir com a T028: ou o painel envia um `specs.list` periódico (batimento ~60 s; um pedido também reinicia um worker morto) ou o manifesto declara algo que mantenha o worker vivo; sem isso, 5 minutos sem eventos matam os watchers e o painel fica velho.

### T025 — Modelo de vista do painel

- **Status:** done
- **Depends on:** T013, T024
- **Files:**
  - create: `orca-plugin/src/panelModel.ts`
  - test: `orca-plugin/test/unit/panelModel.spec.ts`
- **Spec scenarios:** Story 1 scenario 1, scenario 2; Story 2 scenario 2; Story 3 scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `buildTree(snapshot)` devolve grupos por worktree (`label` com nome e branch) com uma folha por spec cuja `description` é, por exemplo, `implementing · 3/5 tasks · 2 open`; os filhos de cada spec são `spec.md`, e `plan.md` e `tasks.md` só quando existem (`hasPlan`/`hasTasks`); a spec `current` e o grupo em foco recebem o marcador `●` na `label`; as chaves são únicas em toda a árvore (`<workspaceId>/<specDirName>[/<artefato>]`).
  - [x] Minimum implementation makes the test pass: função pura, sem importar `orca`.
  - [ ] No other existing test regresses.
  - [ ] Commit message: `feat(orca-plugin): T025 modelo de vista da árvore`.
- **Nota (revisão, 2026-12-12):** a caixa do commit fica `[ ]` porque o assunto real é `feat(orca-plugin): T025 modelo da árvore do painel` (id e escopo certos, redação diferente).

### T026 — Modelo de vista: estados vazio, remoto, truncado e erro

- **Status:** done
- **Depends on:** T025
- **Files:**
  - modify: `orca-plugin/src/panelModel.ts`
  - test: `orca-plugin/test/unit/panelStates.spec.ts`
- **Spec scenarios:** Story 1 scenario 3; Story 2 scenario 3; Story 3 scenario 5
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: `viewState(snapshot, openError)` devolve `empty` com o texto "No specs found under `specs/`" quando nenhum grupo tem spec; `remote` com o aviso "Only local workspaces are read" quando o worktree em foco é remoto, em vez de uma lista vazia; `truncated` com o aviso quando o host cortou a lista; `error` com a mensagem da razão (`missing`, `host`) quando a última abertura falhou; `tree` caso contrário.
  - [x] Minimum implementation makes the test pass: união discriminada e função pura.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T026 estados vazio, remoto, truncado e erro`.
- **Notes (T025):** o `Tree` do Orca aceita no máximo 2000 itens (16 níveis, 512 KiB por árvore); o smoke real da T024 (3 worktrees × ~360 specs) daria 4279 itens se tudo viesse expandido. A T025 emite specs com `hasChildren` sem `children` (carga preguiçosa) e corta em `MAX_TREE_ITEMS` com nós `… N more specs not shown`; `viewState` ganha um aviso (`clipped`) quando a árvore foi cortada por esse limite, além do `truncated` do host (que é o teto de 1 MiB da resposta). Teste: snapshot com 3×360 specs sintéticas → estado `tree` com aviso de corte.

### T027 — Painel: árvore, abertura e estados

- **Status:** done
- **Depends on:** T026
- **Files:**
  - modify: `orca-plugin/src/panel.tsx`
  - create: `orca-plugin/src/panel.check.ts`
  - create: `orca-plugin/src/panel.test.tsx`
  - create: `orca-plugin/src/panelFixtures.ts`
  - create: `orca-plugin/test/unit/panelUi.spec.ts`, `panelCheck.spec.ts`, `panelKit.spec.ts`
  - modify: `orca-plugin/tsconfig.orca.json`, `orca-plugin/src/panelModel.ts`
- **Spec scenarios:** Story 1 scenario 1, scenario 3; Story 2 scenario 1; Story 3 scenario 4, scenario 5
- **Acceptance:** *(emendada em 2026-12-12: o texto original punha o cenário `open` em `panel.check.ts` e dizia que `orca plugin check` falhava com o painel esqueleto; ver Nota (revisão))*
  - [ ] Failing test written and observed failing for the stated reason: `panel.check.ts` define os cenários de **desenho** `list` (dois worktrees, três specs), `empty` e `remote` para `orca plugin check`, que só renderiza (a T027 entregou 7 cenários: esses três mais `remote out of focus`, `truncated`, `huge` e `unavailable`); o cenário `open` (`onAction` numa folha de artefato dispara `plugin.request('artifact.open', { workspaceId, specDirName, artifact })`) vive em `panel.test.tsx` (kit `orca/testing`, `orca plugin test`) e o mocha o executa por `panelKit.spec.ts`.
  - [x] Minimum implementation makes the test pass: `panel.tsx` pede `specs.list` ao montar e desenha `Tree` ou `EmptyState` conforme `viewState`; `onAction` numa spec expande, numa folha abre o artefato.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T027 painel com árvore, abertura e estados`.
- **Notes (T025):** (1) o painel guarda as chaves abertas (`onToggle({ key, expanded })`) e passa `expanded` ao `Tree` e a `buildTree(snapshot, expanded)`; o registro do Orca termina ao desmontar (troca de aba), então a lista de chaves abertas vive no estado do painel (e some junto com ele, o que é aceitável). (2) `onAction` numa spec expande (adiciona a chave a `expanded`), numa folha abre o artefato; num grupo, não faz nada (ou expande/recolhe). (3) `.orca/types` + `scripts/orca-types.check.ts` fazem o `tsc` conferir `buildTree` contra `TreeItem` do Orca real; a T027 acrescenta o `Tree`/props do `panel.tsx` a essa checagem se os tipos permitirem.
- **Notes (T025, revisão):** (4) uma spec aberta que não cabe no teto de 1900 itens volta como `hasChildren` sem `children` mas continua em `expanded`: o Orca mostraria carregamento permanente. Resolver na T027: o modelo devolve o conjunto efetivamente aberto e o painel o passa como `expanded` (ou corta a cauda e mostra a nota). (5) chaves cortadas a 300 caracteres usam hash FNV de 32 bits: colisão só com ids adversariais > 300 caracteres; aceitar e documentar, ou acrescentar passada de unicidade. (6) lacunas de teste não bloqueantes: singular "1 more spec", redistribuição da sobra entre grupos, spec aberta que não cabe aparecendo recolhida.
- **Notes (T026, revisão):** (7) um grupo remoto FORA de foco (plan.md:78 "os demais viram um aviso por grupo") hoje aparece como grupo sem filhos, igual a "sem specs": a T027 deve dar a ele um aviso próprio (descrição do grupo "remote workspace, not read"). (8) falha do próprio `plugin.request` (rejeição, tempo-limite) deve virar `openError` com razão desconhecida (`unknown`) na T028; `expanded` que não é `Set` faz o snapshot virar `error/unavailable` — o painel sempre passa um `Set`.
- **Nota (revisão, 2026-12-12):** o texto original desta Acceptance não bate com o entregue. (1) `orca plugin check` só renderiza, então o cenário `open` não pode estar em `panel.check.ts`: está em `panel.test.tsx`. (2) `orca plugin check` **não** ficou vermelho com o painel esqueleto (o esqueleto já desenhava um `EmptyState`); o vermelho desta task vem de `panel.test.tsx` e `panelUi.spec.ts`, e nenhum arquivo registra tê-lo visto, por isso a primeira caixa fica `[ ]`. O plano v3 explica as três camadas de teste do painel (ADR-11).
- **Notes (T027, entrega):** arquivos além da lista: `src/panelFixtures.ts`, `src/panel.test.tsx` (kit `orca/testing`, roda por `orca plugin test`), `test/unit/panelUi.spec.ts`, `panelCheck.spec.ts`, `panelKit.spec.ts`, `tsconfig.orca.json`, `panelModel.ts` (open/settle/marcador `%resetN`, `distinct`). `orca plugin check` só renderiza (não pressiona nada): o cenário `open` vive em `panel.test.tsx`; o mocha o executa via `panelKit.spec.ts` (pula sem o Orca; no CI só rodam `panelModel`/`panelStates`/`panelUi`). `orca plugin shot` exige a janela do Orca oculta/minimizada: fica para a T034. Para a T028: corrida entre duas aberturas em voo (resposta antiga sobrescreve `openError`; usar guarda de `rev`), refazer `specs.list` após `missing`/`invalid`, e a prova ao vivo do marcador `%resetN` (só provado no kit).

### T028 — Painel: atualização ao vivo e erro de abertura

- **Status:** done
- **Depends on:** T027
- **Files:**
  - modify: `orca-plugin/src/panel.tsx`, `orca-plugin/src/panel.check.ts`, `orca-plugin/src/panelModel.ts`, `orca-plugin/src/panelFixtures.ts`, `orca-plugin/src/protocol.ts`, `orca-plugin/src/specs/service.ts` (o `epoch` em `specs.list`)
  - create: `orca-plugin/src/panelSync.ts`, `orca-plugin/src/panelTimers.ts`
  - modify: `orca-plugin/src/panel.test.tsx`
  - create: `orca-plugin/test/unit/panelSync.spec.ts`, `orca-plugin/test/unit/panelTimers.spec.ts`
- **Spec scenarios:** Story 2 scenario 3; Story 3 scenario 1
- **Acceptance:** *(emendada em 2026-12-12: os cenários vivem em `panel.test.tsx`, não em `panel.check.ts`; ver Nota (revisão))*
  - [ ] Failing test written and observed failing for the stated reason: os testes `live` (um `specs.changed` com `rev` 2 faz o painel pedir `specs.list` de novo e redesenhar), `remount` (um painel recém-montado pede `specs.list` sem esperar nenhum evento, porque o `post` pode atrasar ou se perder, ADR-4 e `research.md` T002c), `stale` (uma resposta com `rev` menor que o já exibido é descartada) e `open-error` (`artifact.open` devolvendo `{ opened: false, reason: 'missing' }` mostra a mensagem e pede a lista de novo) estão em `src/panel.test.tsx` (executados por `orca plugin test`, via `panelKit.spec.ts`) e a lógica pura em `panelSync.spec.ts`; `panel.check.ts` só ganhou dois cenários de desenho (`list after an Orca event` e `restarted worker`).
  - [x] Minimum implementation makes the test pass: `plugin.on('specs.changed')` com guarda de `rev` e átomo de erro de abertura.
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T028 painel atualiza ao vivo e mostra erro de abertura`.
- **Nota (revisão, 2026-12-12):** o texto original punha os cenários `live`, `remount`, `stale` e `open-error` em `panel.check.ts` e dizia que `orca plugin check` falhava antes da mudança. `orca plugin check` não consegue expressá-los (não pressiona nada e os `events` de um cenário são eventos do Orca, não `post`s do worker); eles vivem em `panel.test.tsx`. O que foi entregue além do Files original (`epoch`, batimento de 60 s, recuo, `panelSync.ts`, `panelTimers.ts`, `panelFixtures.ts`) está justificado no plano v3 (ADR-4, ADR-10, Complexity tracking). A caixa do teste visto falhando segue `[ ]` (nenhum arquivo o registra).
- **Notes (T022):** (1) worker ocioso é morto após 300 s (N1 da revisão): o painel faz um batimento `specs.list` a cada ~60 s (ou a T024 acha outra saída), com teste; (2) o `rev` também recomeça em 0 quando o Orca mata o worker por ociosidade, não só na recarga: o `epoch`/regra de descarte do painel deve cobrir; (3) o tempo-limite de `plugin.request` do painel precisa ficar bem acima de `LIST_WAIT_MS` (1,5 s) + partida a frio do worker (padrão do Orca 30 s: não baixar); (4) limitação conhecida: o `setSubscribed(true)` do primeiro `specs.list` nunca é desligado (o Orca não avisa o fechamento do painel; só `ctx.signal` por pedido), custo = varredura de 2 s só para worktree com watcher falho.
- **Notes (T021):** o `rev` do serviço recomeça em 0 a cada ativação do worker; o painel descarta respostas com `rev` menor que o exibido (ADR-4), então um painel que sobrevive a um reinício do worker ignoraria os dados novos até o `rev` passar o antigo. Cenário: reativação/remontagem zera o `rev` exibido (ou o painel só descarta `rev` menor dentro da mesma sessão do worker, p.ex. com um `epoch` no `specs.list`).

**Phase 4 — Empacotamento e evidência**

### T029 — README e CHANGELOG do plugin

- **Status:** done
- **Depends on:** T024
- **Files:**
  - create: `orca-plugin/README.md`
  - create: `orca-plugin/CHANGELOG.md`
  - test: `orca-plugin/test/unit/docs.spec.ts`
- **Spec scenarios:** Success criterion #4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o teste lê `orca-plugin.json` e afirma que o README cita cada capability do manifesto pelo nome, descreve a instalação por Settings > Plugins > Catalog sources com a URL deste repositório, e declara as limitações (só workspaces locais, sem salto de linha, só leitura); o `CHANGELOG.md` tem a versão do manifesto.
  - [x] Minimum implementation makes the test pass: os dois arquivos.
  - [ ] No other existing test regresses (`npx markdownlint-cli2 'orca-plugin/**/*.md'`).
  - [ ] Commit message: `docs(orca-plugin): T029 README e CHANGELOG`.
- **Nota (revisão, 2026-12-12):** a caixa do commit fica `[ ]` porque o assunto real é `feat(orca-plugin): T029 README e CHANGELOG` (tipo `feat`, não `docs`; id e escopo certos).
- **Notes:** Herdado da revisão da T008: Windows não é alvo testado (plano: macOS). O `aggregate.ts` vendorizado divide caminhos só por `/`, então no win32 o nome do diretório da spec sairia errado; declarar a limitação no README ou normalizar os caminhos devolvidos por `NodeFileSystem` para `/`.

### T030 — Catálogo `orca-catalog.json`

- **Status:** done
- **Depends on:** T024
- **Files:**
  - create: `orca-catalog.json`
  - test: `orca-plugin/test/unit/catalog.spec.ts`
- **Spec scenarios:** Success criterion #5
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o teste afirma que o catálogo lista `suportly.aiadev-spec-explorer` (`<dono do repositório>.<id do manifesto>`), com `source.kind: "git"`, a URL deste repositório, `ref: "main"` e `source.path: "orca-plugin"` existente em disco contendo `orca-plugin.json` cujo `id` bate; e que `orca plugin validate .` na raiz acusa exatamente uma reclamação, `plugins[0]: releases: is required` (o validador do Orca exige ao menos uma release; medido na T030), isto é, o catálogo está correto em todo o resto.
  - [x] Minimum implementation makes the test pass: catálogo com a entrada sem `releases` (a release fixada nasce na T032, porque exige um commit já publicado; por isso o `validate` da raiz só passa a sair com 0 depois dela).
  - [ ] No other existing test regresses.
  - [x] Commit message: `feat(orca-plugin): T030 catálogo próprio`.

### T031 — Workflow de CI

- **Status:** done
- **Depends on:** T030
- **Files:**
  - create: `.github/workflows/orca-plugin.yml`
  - test: `orca-plugin/test/unit/ciWorkflow.spec.ts`
- **Spec scenarios:** Success criterion #5
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o teste lê o YAML e afirma o gatilho por `orca-plugin/**`, `orca-catalog.json` e o próprio arquivo, um job rápido (`npm ci`, `typecheck`, `test`, `node scripts/sync-vendor.mjs --check`) e um job de validação com `ORCA_REF` de 40 caracteres hexadecimais, checkout de `stablyai/orca` nesse commit, `pnpm install --frozen-lockfile --ignore-scripts` e `validate:plugin` sobre `orca-plugin` e sobre a raiz do catálogo.
  - [x] Minimum implementation makes the test pass: workflow seguindo o padrão do `validate-catalog.yml` do catálogo oficial do Orca (atribuição na task de CREDITS).
  - [ ] No other existing test regresses.
  - [x] Commit message: `ci(orca-plugin): T031 workflow de testes e validação`.
- **Notes (T030):** `orca plugin validate` na raiz sai com 2 até a T032 acrescentar a entrada de release (`plugins[0]: releases: is required`); o job de CI que valida o catálogo só pode exigir exit 0 depois dela, e o `catalog.spec.ts` (como `manifest.spec.ts` e `orcaTypes.spec.ts`) pula sozinho sem o binário do Orca: o job de validação precisa instalar o Orca. Nenhum merge para `main` antes da T032, para o catálogo público não ficar inválido.
- **Notes (T024):** `manifest.spec.ts` e `orcaTypes.spec.ts` pulam sozinhos sem o binário do Orca em `/Applications/Orca.app/...` e sem `.orca/types`; no CI o job de validação precisa instalar o Orca e rodar `orca plugin types` (e o caminho do binário vir de variável de ambiente), senão esses testes nunca protegem nada.
- **Notes:** Observado na T017: os testes que lançam subprocessos (`syncVendor`, `vendorDrift`) levam 300–840 ms cada e deram timeout de 2000 ms de forma intermitente com a máquina carregada; definir `timeout` maior (p.ex. 10000) em `orca-plugin/.mocharc.cjs` junto com o workflow, para o CI não ficar instável.

### T032 — Seção de release no `RELEASING.md`

- **Status:** done
- **Depends on:** T031
- **Files:**
  - modify: `docs/RELEASING.md`
  - modify: `.github/workflows/validate.yml`
  - test: `orca-plugin/test/unit/releasing.spec.ts`
- **Spec scenarios:** Success criterion #5
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o teste afirma que `docs/RELEASING.md` tem uma seção do plugin do Orca com a tag `orca-plugin-v<versão>`, o comando `orca plugin release-entry orca-plugin`, o passo "commit posterior atualiza a entrada do catálogo" e a regra "commit completo de 40 caracteres, nunca tag ou branch"; e que a exclusão de fixtures do markdownlint em `validate.yml` cobre `orca-plugin/test/fixtures` se esse diretório existir; e que, depois de acrescentar a entrada de release ao `orca-catalog.json` (`orca plugin release-entry orca-plugin` sobre um commit já publicado), `orca plugin validate .` na raiz sai com 0 (o teste `catalog.spec.ts` da T030 passa a exigir exit 0 e é atualizado nesta tarefa; se o commit ainda não foi publicado, a entrada fica para o passo manual do `RELEASING.md` e o teste mantém a expectativa da T030).
  - [x] Minimum implementation makes the test pass: seção escrita e exclusão ajustada.
  - [ ] No other existing test regresses.
  - [x] Commit message: `docs(release): T032 release do plugin do Orca`.
- **Notes (T031):** o passo do catálogo em `.github/workflows/orca-plugin.yml` tem `continue-on-error: true` (o catálogo ainda não tem `releases`). Quando a entrada de release existir em `main`, remover a flag e inverter a asserção em `orca-plugin/test/unit/ciWorkflow.spec.ts` (acrescentar esses dois arquivos a Files); se a release ficar como passo manual pós-merge, registrar no `RELEASING.md` que o gate do catálogo continua informativo.
- **Notes (T030):** a entrada de release (`orca plugin release-entry orca-plugin`) precisa de um commit já presente no `ref` do catálogo (`main`): com squash merge, o commit da branch não existe em `main`; gere a entrada DEPOIS do merge, sobre um commit de `main`, num commit posterior (o próprio `RELEASING.md` descreve). Até lá `orca-catalog.json` em `main` é inválido para o Orca (sem `releases`); a PR deve deixar isso explícito e a pessoa decide quando publicar. Ao acrescentar a release, `catalog.spec.ts` passa a exigir exit 0 e lista de reclamações vazia (hoje espera exit 2 e a mensagem do Orca 1.4.305).

### T033 — README raiz, CHANGELOG raiz e CREDITS

- **Status:** done
- **Depends on:** T031
- **Files:**
  - modify: `README.md`
  - modify: `CHANGELOG.md`
  - modify: `CREDITS.md`
  - test: `orca-plugin/test/unit/repoDocs.spec.ts`
- **Spec scenarios:** Success criterion #5
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o teste afirma que `CREDITS.md` tem entrada para `stablyai/orca` (scaffold `orca plugin create` / `examples/plugins/hello-worker-panel` e `validate-catalog.yml` do `stablyai/orca-plugins`) com licença MIT e o titular "Lovecast Inc."; que `CHANGELOG.md` em `[Unreleased]` cita a spec 0037; e que `README.md` tem um parágrafo sobre o plugin do Orca ao lado do Spec Explorer (Art. VII).
  - [x] Minimum implementation makes the test pass: as três edições.
  - [ ] No other existing test regresses (`python3 scripts/validate_skills.py`, `npx markdownlint-cli2 '**/*.md'`).
  - [x] Commit message: `docs: T033 plugin do Orca no README, CHANGELOG e CREDITS`.

### T034 — Evidência no Orca real

- **Status:** done
- **Depends on:** T028, T032, T033
- **Files:**
  - create: `specs/0037-orca-spec-explorer/evidence/panel.png`
  - create: `specs/0037-orca-spec-explorer/evidence/commands.txt`
  - test: `orca-plugin/test/unit/evidence.spec.ts`
- **Spec scenarios:** Success criterion #2; Success criterion #5; Story 2 scenario 1; Story 3 scenario 2, scenario 4
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o teste afirma que `evidence/panel.png` existe, é um PNG não vazio, e que `evidence/commands.txt` registra, com a saída, `orca plugin validate orca-plugin` (exit 0), `orca plugin check orca-plugin` (exit 0) e `orca plugin shot` do painel, com a versão do Orca e o sistema operacional (Art. IV), mais uma linha `open-nonfocused:` com o que o Orca fez ao abrir um artefato de um worktree que não estava em foco e se a lista reordenou ou esvaziou depois da troca de foco (Story 3, cenário 2) e uma linha `latency-e2e: <n> ms` com valor numérico, medido de salvar um `tasks.md` até o painel mudar; acima de 2000 ms, a linha traz uma justificativa (orçamento de 2 s da spec).
  - [ ] Minimum implementation makes the test pass: `orca plugin dev load orca-plugin` num projeto com pelo menos 2 worktrees; **a aprovação das capabilities (`--approve <fingerprint>`) é da pessoa, o implementer pede e não aprova sozinho**; gerar o PNG com `orca plugin shot` e salvar as saídas.
  - [ ] No other existing test regresses.
  - [x] Commit message: `docs(orca-plugin): T034 evidência do painel no Orca real`.
- **Nota (revisão, 2026-12-12):** a caixa "Minimum implementation" fica `[ ]`: `evidence/panel.png` e `evidence/commands.txt` existem e `evidence.spec.ts` passa, mas a linha `latency-e2e:` mede só o lado do worker (salvar `tasks.md` até `specs.list` trazer novo `rev`, 492 ms no pior de 3, com ~200 ms de espera do CLI), não "até o painel mudar" como a Acceptance pede; o `post` e o redesenho não foram cronometrados, e o nome `latency-e2e` supera o medido (`evidence.spec.ts` só confere que há um número). `commands.txt` também não registra os cenários do `orca plugin check` (9 na data desta nota, 10 hoje, com `huge long titles`; só 5 no arquivo), nem `orca plugin test`. Além disso, o `open-nonfocused` está provado pela resposta e pela mudança de `current`, sem captura da aba.
- **Nota (revisão do code review, 2026-12-12):** `evidence/panel.png` e `evidence/commands.txt` são **anteriores** à correção do parser (T036): no PNG, 24 das 36 specs do repositório aparecem com `unknown` (por exemplo `0029` a `0024`), e a descrição de cada linha termina com o status no meio do corte do painel de ~258 px. Não foram regenerados nesta revisão; serão refeitos (PNG e saídas de `orca plugin dev load`, `check`, `test` e `shot`) se o foco permitir, e até lá a evidência descreve o painel de antes da T036.
- **Nota (evidência refeita, 2026-12-12):** `evidence/panel.png` foi recapturado depois da T036 e das correções do review (worktree em foco via `orca worktree activate`, `settled: true`, sem erros, 36 specs sem `unknown`), e o final de `commands.txt` anexa `orca plugin validate`, `check` e `test` (exit 0). Continuam valendo as ressalvas das notas anteriores: a descrição é cortada pelo painel de ~258 px, a latência é só do worker, `open-nonfocused` e o cenário de `spec.md` apagado são anteriores (medidos com o worktree temporário, já removido) e a captura da aba nunca foi feita.
- **Notes (T015):** acrescentar a `commands.txt` o cenário "apagar `spec.md` depois da listagem e clicar": o painel deve mostrar o aviso de arquivo ausente e a lista deve atualizar.
- **Notes:** Herdado do T003: com 2 worktrees reais, abrir um artefato de um worktree que NÃO está em foco e registrar em `commands.txt` o que o Orca faz (mostra o worktree, abre a aba, recusa); o ADR-5 da versão 2 do plano assume `workspace.open` antes de `editor.open` e é reaberto se o comportamento for outro. O repositório deste projeto tinha 1 worktree no Orca na T001, então esse passo exige criar um segundo worktree por decisão da pessoa.

### T036 — Ler `**Status:**` com sufixo e comentário, e mostrar o status no painel (registro posterior)

- **Status:** done
- **Depends on:** T034
- **Files:**
  - modify: `vscode-extension/src/parser/spec.ts`, `vscode-extension/src/parser/types.ts`, `vscode-extension/src/views/specTreeProvider.ts`, `vscode-extension/CHANGELOG.md`
  - modify (correção de arquivo hostil): `vscode-extension/src/parser/{tasks,clarifications}.ts`; create: `vscode-extension/src/parser/limits.ts`
  - modify: `orca-plugin/src/vendor/parser/{spec,types,tasks,clarifications}.ts` e create `orca-plugin/src/vendor/parser/limits.ts` (cópias geradas por `sync-vendor.mjs`), `orca-plugin/src/panelModel.ts`, `orca-plugin/src/panelFixtures.ts`, `orca-plugin/src/panel.check.ts`, `orca-plugin/src/specs/nodeFileSystem.ts`, `orca-plugin/CHANGELOG.md`, `orca-plugin/README.md`
  - test: `vscode-extension/test/unit/parser/{spec,tasks,clarifications}.spec.ts`, `vscode-extension/test/unit/types.spec.ts`, `vscode-extension/test/unit/views/specTreeProvider.spec.ts`, `orca-plugin/test/unit/panelModel.spec.ts`, `orca-plugin/test/unit/panelStates.spec.ts`, `orca-plugin/test/unit/panelCheck.spec.ts`, `orca-plugin/test/unit/nodeFileSystem.spec.ts`, `orca-plugin/test/unit/snapshotWorktree.spec.ts`, `orca-plugin/test/unit/workerLogs.spec.ts`
- **Spec scenarios:** Story 1 scenario 4; Success criterion #1
- **Acceptance:**
  - [ ] Failing test written and observed failing for the stated reason: o parser lê `Draft <!-- ... -->` como `draft`, `PR Open — #34` como `pr open`, `Merged` como `merged`, e continua dando `unknown` para `Approved by legal` e `Drafting`; a descrição de cada spec no painel termina no status.
  - [x] Minimum implementation makes the test pass: a regra de sufixo e comentário em `normaliseStatus`, o valor `merged`, e o status movido para o fim da descrição.
  - [ ] No other existing test regresses.
  - [x] Commit message: `fix(parser): status com sufixo/comentário e status no painel do Orca`.
- **Notes:** tarefa **registrada depois do código** (Art. I): o commit `5cab852` foi feito antes de existir tarefa, emenda na spec ou ADR; a emenda de 2026-12-12 da spec e o ADR-12 do plano o descrevem. Motivo medido: 24 das 36 specs do repositório eram `unknown`. Toca a extensão VS Code (fora do plugin), então depende de um release dela para a paridade entre os dois clientes. A **correção de arquivo hostil** (abaixo) é uma segunda mudança da mesma tarefa, feita depois do `5cab852`: ver a Nota seguinte.
- **Nota (correção do ReDoS e do orçamento de bytes, feita no código):** registrada sem hash de commit. (1) Os parsers da extensão e a cópia vendorizada ficaram sem regex quadrático: varredura linear em clarificações, `**Status:**`, título, caixa de tarefa e linha de tabela; `limits.ts` define `MAX_INTERPRETED_LINE = 4096`, e uma linha maior **não é interpretada** como chave, título, caixa, item de Status ou linha de tabela (é ignorada, não cortada); uma linha de `**Status:**` acima disso vira `unknown` com `Missing **Status:** header`, por decisão. (2) `MAX_FILE_BYTES` do worker: 512 KiB (era 5 MiB). (3) O `Tree` ganhou orçamento de bytes, `MAX_TREE_BYTES` = 400 KiB, medido como o Orca mede (512 KiB do parser em UTF-16, 640 KiB em UTF-8 no host), com a cena `huge long titles` no `orca plugin check`; o corte de `key` e `label` não parte mais pares substitutos. (4) **Não coberto:** acima de ~950 worktrees só as linhas de grupo estouram o limite do `Tree`; a leitura de specs por worktree não tem teto; um arquivo acima de 512 KiB deixa a spec ilegível; uma tarefa numa linha acima de 4096 unidades não é contada. Os tempos dos parsers (de 1 a 15 s para menos de 10 ms numa linha de 1 MB) vêm do changelog da extensão e não foram remedidos nesta revisão de texto. As caixas de vermelho seguem `[ ]`.

## Parallelization hints

- Parallel group A: T001, T002 (sondas independentes, mas ambas mexem em `research.md`; consolidar em T003)
- Parallel group B: T004, T005 (diretórios disjuntos)
- Parallel group C: T012, T016 (arquivos disjuntos)
- Parallel group D: T029, T030 (arquivos disjuntos)
- O resto é serial.

## Post-task checklist

After every task: commit references the task id; status updated.

After all tasks:

- [ ] Full test suite passes (`npm --prefix orca-plugin test && npm --prefix vscode-extension run test:unit && python3 -m pytest -q`).
- [ ] `node orca-plugin/scripts/sync-vendor.mjs --check` e `orca plugin validate orca-plugin` saem com 0.
- [ ] `analyze` skill runs and reports no drift vs spec / plan.
- [ ] Hand off to `requesting-code-review` to open the PR.
