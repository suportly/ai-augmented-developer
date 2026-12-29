# Pesquisa: medições do worker e do modelo com tasks (T013)

**Feature:** 0039-orca-task-list
**Data:** 2026-12-18
**Ambiente:** macOS (arm64), Node v20.20.2, código da branch `feature/0039-orca-task-list` em `f0cc91f` (T001 a T012).

Comandos e saída bruta, e o script de medição inteiro (ele não está no repositório): [evidence/commands.txt](./evidence/commands.txt).

## Método

- Tudo roda dentro do processo, sem o Orca, e nenhuma medição usa o `FileSystem` em memória dos testes. Bytes e latência passam pelo worker real (`createWorker`), que lê um worktree temporário no `NodeFileSystem` real, observado pelo `NodeWatcher` real (`fs.watch`), com um objeto `orca` falso cujo host responde `workspace.readContext` e `workspace.list`. O custo de leitura chama `buildWorktreeSnapshot` e `tasksSig` direto, no `NodeFileSystem` real. O custo do modelo usa um snapshot sintético, sem sistema de arquivos.
- Os dados são sintéticos (ids `T001`..., títulos `Step 12 of the demo ...`, specs `0001-demo-spec`...).
- Leituras e modelo: um aquecimento e o melhor de 3 a 5 execuções. Latência: um toggle de aquecimento descartado e 5 execuções registradas por linha, com 800 ms de silêncio entre elas.
- Latência: o relógio começa antes do `fs.writeFileSync(tasks.md)`. "post" é o instante de `panels.post("specs.changed")`; "specs.list" é o instante em que uma chamada `specs.list({ open })` devolve um `rev` maior **e** o novo status da task. Dois tipos de mudança: só o status (`in_progress` para `blocked`, contadores iguais; é o caso do ADR-2) e o contador se move (`in_progress` para `done`).
- O número de latência não é comparável aos 492 ms da 0037: aquele passou pelo Orca real e pela CLI (cerca de 200 ms só de polling); este não tem host, IPC nem CLI. O piso de cerca de 250 ms vem do debounce de 250 ms do `WatchCoordinator`.

## Números

### Bytes por task e tamanho da resposta (critério 5)

| Medida | Resultado | Limite |
|---|---|---|
| `TaskRow` típica (id 4, título 60) | 107 bytes (108 com a vírgula) | n/a |
| `TaskRow` pior caso ASCII (id 32, título 200) | 275 bytes (276 com a vírgula) | n/a |
| Pior caso multibyte (título de 200 caracteres de 3 bytes) | 675 bytes | n/a |
| 100 specs abertas × 40 tasks (títulos de 60): resposta | 284 169 bytes (277,5 KiB) | 900 KiB: ok |
| idem, parte de tasks (com menos sem) | 259 900 bytes (253,8 KiB) | 256 KiB: ok |
| idem, tasks enviadas | 2 500 de 4 000 (25 por spec) | n/a |
| 100 × 200 tasks, títulos de 200 e ids de 32: resposta | 270 369 bytes (264,0 KiB) | 900 KiB: ok |
| idem, parte de tasks | 245 900 bytes (240,1 KiB) | 256 KiB: ok |
| idem, tasks enviadas | 900 de 20 000 (9 por spec), `truncated: false`, 100 specs mantidas | n/a |
| idem, tasks sem o corte | 5 520 000 bytes (5 390,6 KiB, cerca de 5,3 MiB) | n/a |
| 100 × 200 tasks, títulos de 60 (o teto de 200 por spec) | 284 369 bytes; tasks 259 900 bytes; 25 por spec | 256 KiB: ok |
| `specs.list` com `open` de 100 specs (tempo do handler) | 5,2 ms (40 tasks), 15,3 ms (200 tasks de 200 caracteres) | n/a |

Em todos os casos o corte vem de `fitTasks` e `capResponse` não corta spec nenhuma (`truncated: false`, as 100 linhas ficam). O que se confirma: o orçamento de tasks de 256 KiB é o que manda, não os 900 KiB. Com títulos típicos, cerca de 104 bytes por task enviada, cabem 2 500 tasks por resposta; com 100 specs abertas de 40 tasks, cada uma mostra 25 e o painel avisa `… 15 more tasks not shown`.

### Custo de leitura (ADR-2, portão de 50 ms)

| Medida (12 000 tasks, melhor de 3 após aquecimento) | Resultado |
|---|---|
| `buildWorktreeSnapshot`, 300 specs × 40 tasks num worktree | **53,5 ms** (execuções: 56,5; 53,5; 56,1) |
| idem, 5 worktrees × 60 specs × 40 tasks (soma das 5 leituras) | **57,1 ms** |
| `tasksSig` de todas as specs, sozinho | 3,31 ms (melhor de 10; pior 3,86 ms) |
| `toTaskRow` sobre as 12 000 tasks, sozinho | 0,3 ms |
| `buildSpecModels` sozinho (o trabalho da 0037: achar, ler, parsear) | 54,6 ms |
| as mesmas 300 specs sem `tasks.md` | 28,5 ms |

**Portão do ADR-2 excedido, no sentido literal.** O plano diz "se a leitura com 12 000 tasks passar de 50 ms, rever o plano", e a leitura total deu 53,5 ms e 57,1 ms nesta rodada. Numa rodada anterior do mesmo script, com a máquina mais ocupada, deu 99,9 ms (a mesma decomposição, em dobro). O que a feature acrescenta ao custo é pequeno: a assinatura (`tasksSig`) custa 3,3 ms (5,6 ms na rodada ocupada) e o `toTaskRow` 0,3 ms, ou seja, cerca de 4 ms, bem abaixo dos 50 ms. O resto é leitura e parse de 300 `tasks.md`, que a 0037 já fazia (só a leitura e o parse dos `tasks.md` leva as 300 specs de 28,5 ms para cerca de 54 ms). O plano foi revisto: a nota "revisão T013" no ADR-2 do `plan.md` mantém o desenho e passa o portão a valer sobre o custo acrescentado pela feature. O que sai da medição é que o gargalo não é a assinatura: a leitura de 12 000 tasks custa quase tudo o que já custava na 0037.

### Latência do worker, só do lado do worker (critério 3, teto de 2 s)

Melhor e pior de 5 execuções, em ms, do salvamento do `tasks.md` até o `specs.list` trazer o novo `rev` com o novo status:

| Worktree | Mudança | post (melhor / pior) | `specs.list` (melhor / pior) |
|---|---|---|---|
| spec de 40 tasks, sozinha | só o status | 265,2 / 267,7 | 265,3 / 267,9 |
| spec de 40 tasks, sozinha | contador se move | 255,7 / 268,0 | 255,8 / 268,3 |
| spec de 200 tasks, sozinha | só o status | 264,2 / 268,1 | 264,6 / 268,6 |
| spec de 200 tasks, sozinha | contador se move | 260,0 / 268,5 | 260,3 / 270,3 |
| 40 tasks + 299 specs de 40 (12 000 tasks) | só o status | 326,7 / 358,0 | 327,6 / 358,5 |
| 40 tasks + 299 specs de 40 (12 000 tasks) | contador se move | 339,0 / 350,5 | 339,5 / 351,1 |
| 200 tasks + 299 specs de 40 (12 160 tasks) | só o status | 337,0 / 379,1 | 337,5 / 379,8 |
| 200 tasks + 299 specs de 40 (12 160 tasks) | contador se move | 328,7 / 357,0 | 329,2 / 357,5 |

O pior valor, 379,8 ms, está a cerca de um quinto do teto de 2 s: critério 3 atendido do lado do worker. A mudança que não move o contador (só o status) anda o `rev` e dispara `specs.changed` como a que o move, que é o que o ADR-2 pede. Numa rodada anterior com a máquina mais ocupada os valores foram de 266 a 270 ms (spec sozinha) e 356 a 364 ms (12 000 tasks). Como o `WatchCoordinator` relê o worktree inteiro depois do debounce, o custo cresce com o tamanho do worktree (cerca de 265 ms contra cerca de 340 ms), não com o da spec editada.

### Custo do modelo da árvore (painel)

| Cena (todas as specs abertas, melhor de 5) | `buildTree` | `buildActions` | Desenho |
|---|---|---|---|
| 5 worktrees × 60 specs × 40 tasks (12 000 tasks) | 5,6 ms | 3,7 ms | 1 805 itens, 158 660 bytes, 0 specs cortadas, 11 700 tasks omitidas (300 desenhadas) |
| 1 worktree × 300 specs × 200 tasks (60 000 tasks) | 9,1 ms | 21,7 ms | 1 801 itens, 159 557 bytes, 0 specs cortadas, 59 700 tasks omitidas (300 desenhadas) |

Os dois ficam abaixo de 1 900 itens e 400 KiB, sem cortar nenhuma spec, como a regra de corte pede; com 300 specs abertas o `taskCap` chega a 1 task por spec. Na rodada ocupada: 10,4 ms e 6,3 ms (cena a), 17,7 ms e 44,2 ms (cena b).

## O que não foi medido

- A entrega do `post` até o painel e o redesenho do painel (o `Tree` do Orca recebendo os itens): fora de qualquer número acima, como na 0037.
- Nada passou pelo Orca real (host, IPC, CLI): a captura ponta a ponta é o T015, feita pelo orquestrador.
- Memória do worker com as tasks guardadas; o desempenho do worker com o disco de outra máquina ou rede.
- A rodada ocupada citada acima é o único registro de variação por carga; não há medição repetida em dias diferentes.
