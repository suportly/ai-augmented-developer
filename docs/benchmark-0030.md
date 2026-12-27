# Benchmark 0030: custo por feature, antes e depois

Critério de sucesso #8 da spec `specs/0030-lean-pipeline/spec.md`: o efeito do
pipeline enxuto é aceito por **custo por feature concluída**, não por tokens
economizados.

## Regra de aceitação

- Pelo menos 5 pares.
- Mediana da razão de custo depois/antes menor que 1,0.
- A aprovação de primeira agregada (aprovados na 1ª tentativa sobre reviews,
  todos os reviewers) não cai mais de 5 pontos percentuais.

Se a regra reprovar, o resultado é registrado sem mascarar e a reversão
sugerida é manter os dois reviewers separados (ver T058).

## Protocolo

1. **Micro-feature.** Sempre a mesma, com spec fixa em
   [`docs/benchmark-0030/microfeature.md`](./benchmark-0030/microfeature.md)
   (3 tasks pequenas). Cada execução parte de um projeto de exemplo limpo.
2. **Braços.** `antes` = commit `cc072ef` (pré-0030); `depois` = `HEAD` da
   branch `feature/0030-lean-pipeline`. Instale o framework do checkout
   correspondente em cada braço (`git checkout <commit>` num worktree
   separado, `aiadev install` no projeto de exemplo).
3. **Pares e ordem.** Um par é a mesma micro-feature nos dois braços. Alterne a
   ordem entre pares (par 1: antes primeiro; par 2: depois primeiro; ...) para
   não confundir braço com cache aquecido ou cansaço.
4. **Execução.** No Claude Code, pipeline completo do `specify` ao
   `finishing-a-branch`, mesmo modelo nos dois braços. Uma feature pode usar
   várias sessões: registre todas, entre o primeiro e o último commit.
5. **Registro por par.** Ids das sessões
   (`~/.claude/projects/<projeto>/<id>.jsonl`) e o `.review-log.jsonl` da
   feature, copiado para fora do projeto de exemplo.
6. **Custo.** Soma do custo equivalente (`aiadev.token_metrics`: sessão
   principal e subagentes) de todas as sessões do braço. O número é uma
   aproximação relativa, não faturamento.

## Arquivo de pares

JSON ou YAML; caminhos relativos resolvem a partir da pasta do arquivo, `~` e
caminhos absolutos são aceitos:

```json
[
  {
    "feature": "par-1",
    "before": {
      "sessions": ["~/.claude/projects/-tmp-exemplo/aaaa.jsonl"],
      "review_log": "runs/par-1-antes.review-log.jsonl"
    },
    "after": {
      "sessions": ["~/.claude/projects/-tmp-exemplo/bbbb.jsonl"],
      "review_log": "runs/par-1-depois.review-log.jsonl"
    }
  }
]
```

## Comandos

```bash
python3 scripts/benchmark_pairs.py pares.json            # texto
python3 scripts/benchmark_pairs.py pares.json --format json
python3 scripts/benchmark_pairs.py pares.json --allow-fewer   # exploratório
```

Saída: custo por feature, razão por par, mediana, aprovação de primeira por
braço, variação em pontos percentuais e o veredito. Código de saída: 0
`PASS`, 1 `FAIL`, 2 entrada inválida (inclui menos de 5 pares:
"insufficient pairs").

## Limites

- Uma micro-feature de 3 tasks pode subestimar o ganho de contexto acumulado
  em sessões longas (a reentrega de saída idêntica só aparece nelas); custo
  por feature e turnos são as métricas, nunca tokens salvos.
- Só Claude Code; Gemini, Codex, Cursor e OpenCode não são medidos.

## Resultado

Executado em 2026-10-14, no Claude Code 2.1.291 (modelo `sonnet`, que resolveu
para `claude-sonnet-5-5` nos dois braços), com `claude -p` real: 20 sessões,
10 pares, 2 rodadas. Braço **antes** = framework em `cc072ef` (pré-0030);
braço **depois** = `03bf8b1`. Projeto de exemplo `hello-cli` limpo por
execução, preset `lean`, mesma demanda ([`microfeature.md`](./benchmark-0030/microfeature.md)),
sessões com `--setting-sources project,local` e `--strict-mcp-config` (sem
plugins nem MCP do usuário), `--max-budget-usd 8` por sessão.

### Veredito pela regra da spec

| Rodada | Pares | Mediana depois/antes (regra < 1,0) | Aprovação de 1ª antes → depois (regra ≥ −5 pp) | Veredito |
|---|---|---|---|---|
| 1 — decomposição livre | 1–5 | **1,1704** | 85,7% → 100% (+14,3 pp) | **FAIL** |
| 2 — decomposição fixa em 3 tasks | 6–10 | **0,8510** | 80,0% → 100% (+20,0 pp) | **PASS** |

Os dois veredictos valem como foram: a regra foi fixada antes da execução,
cada rodada é avaliada isoladamente e nenhuma foi descartada. A rodada 2 foi
feita **depois** de ver a rodada 1 e existe por causa dela, então não é
confirmação independente.

### Por que há duas rodadas

Na rodada 1 o prompt deixava o agente decidir quantas tasks criar. Isso virou
a variável dominante: o par 2 (depois) fez 4 tasks contra 2 do antes, e o par 5
(depois) fez 2 contra 4 do antes, com razões 2,03 e 0,26. A razão por par
variou de 0,26 a 2,03, e o custo médio em USD ficou praticamente igual entre os
braços (1,17 antes, 1,19 depois). Para isolar o efeito das instruções, a
rodada 2 repetiu o protocolo com a decomposição fixa no prompt (as 3 tasks da
micro-feature). A mediana pooled das 10 razões é 0,865, descritiva apenas.

### Dados por par

| Rodada | Par | 1º braço | Antes (eq.) | Depois (eq.) | Razão | USD antes | USD depois | Sessão antes | Sessão depois |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 1 | antes | 939,992.45 | 554,448.45 | 0.5898 | 1.66 | 1.11 | `e2ac711b` | `811559db` |
| 1 | 2 | depois | 355,057.70 | 719,661.80 | 2.0269 | 0.71 | 1.44 | `8d7fa50b` | `3dd90944` |
| 1 | 3 | antes | 493,139.40 | 707,606.35 | 1.4349 | 0.99 | 1.42 | `4323b113` | `08a3aff2` |
| 1 | 4 | depois | 684,254.05 | 800,830.45 | 1.1704 | 1.19 | 1.60 | `7a8c37fa` | `b455c368` |
| 1 | 5 | antes | 755,955.95 | 197,642.25 | 0.2614 | 1.29 | 0.40 | `c721edb9` | `b0f37519` |
| 2 | 6 | depois | 718,572.90 | 691,464.30 | 0.9623 | 1.44 | 1.38 | `12c2b463` | `4fe5c0d9` |
| 2 | 7 | antes | 617,935.95 | 454,237.50 | 0.7351 | 1.24 | 0.91 | `b716dbf2` | `f04573f4` |
| 2 | 8 | depois | 569,191.70 | 484,356.50 | 0.8510 | 1.14 | 0.97 | `41c33d86` | `00c14a15` |
| 2 | 9 | antes | 757,050.90 | 368,449.05 | 0.4867 | 1.52 | 0.74 | `7f7f3d84` | `743c2b15` |
| 2 | 10 | depois | 417,591.50 | 368,025.75 | 0.8813 | 0.84 | 0.74 | `607613c6` | `72f00b55` |

"Eq." é o custo equivalente de `aiadev.token_metrics` (sessão principal e
subagentes, pesos documentados); USD é o `total_cost_usd` reportado pelo
próprio `claude -p`. Pares ímpares rodaram com o braço **antes** primeiro, os
pares pares com **depois** primeiro; dois pares rodaram em paralelo por rodada.
Arquivos por execução em [`benchmark-0030/runs/`](./benchmark-0030/runs/) (meta,
verificação e review-log derivado); pares em `benchmark-0030/pares-r1.json` e
`pares-r2.json`; prompts em `prompt-r1.txt` e `prompt-r2.txt`.

### Verificação funcional (testes reais)

Nas 20 execuções: `pytest` do projeto verde, `greet World` imprime
`Hello, World!`, `--shout` imprime `HELLO, WORLD!`, `greet` sem NAME sai com
2 e a mensagem de uso, `review.yaml` aprovado, árvore limpa, branch
`feature/greet` com a linha de specs, plano, tasks e um commit por task. Os
dois braços chegaram ao fim do pipeline sem intervenção.

### Comandos usados

```bash
# por execução (docs/benchmark-0030/run_arm.py, mkproj.sh, verify.py)
python3 run_arm.py <before|after> <par>
python3 verify.py runs/par-<n>-<arm>
python3 derive_log.py runs/par-<n>-<arm>
# veredito
python3 scripts/benchmark_pairs.py docs/benchmark-0030/pares-r1.json
python3 scripts/benchmark_pairs.py docs/benchmark-0030/pares-r2.json
```

### Limites e ressalvas (leia antes de citar o número)

- **O review-log real quase não foi escrito em nenhum braço** (no máximo uma
  entrada por execução, quase sempre a do review de branch). A aprovação de
  primeira acima vem de um review-log **derivado** dos transcripts dos
  subagentes `code-reviewer` (veredito da última mensagem de cada um, `task_id`
  pela descrição do dispatch), pelo mesmo método nos dois braços. É um proxy
  da métrica de `aiadev metrics`, não a métrica gravada. Achado à parte: o
  passo que grava o review-log por task não é seguido de forma confiável.
- **Aprovação de primeira em 100% no braço depois** significa que nenhum
  reviewer pediu mudanças nas 5+5 execuções do braço, o que também é
  compatível com um reviewer mais permissivo: este benchmark não separa as
  duas hipóteses (não há defeitos plantados).
- n = 5 por rodada, uma micro-feature de 3 tasks, um modelo, uma máquina.
  A variância entre pares é grande (razão de 0,26 a 2,03 na rodada 1). A
  mediana da rodada 2 é menor que 1,0, mas o intervalo entre pares (0,49 a
  0,96) não permite cravar a magnitude.
- Em sessões curtas o texto de instrução é ~1–3% do contexto; o ganho de
  turnos de sessões longas (`aiadev tasks done`, preflight JSON) aparece pouco
  aqui. Custo por feature é a métrica; "tokens economizados" não é afirmado.
- Só Claude Code. Nada foi medido em Gemini, Codex, Cursor ou OpenCode.
- Reversão para dois reviewers: **não recomendada** — nenhuma das duas rodadas
  mostrou queda de aprovação de primeira, e dois reviewers aumentariam o custo.

## Resultado da spec 0040 (`implement` mais barato)

Executado em 2026-12-26, no Claude Code 2.1.355 (sessão principal em `sonnet`,
que resolveu para `claude-sonnet-5-6`), com `claude -p` real: 10 sessões, 5
pares. Braço **antes** = `ef90ea0` (0.31.0); braço **depois** = `a1342cb`.
Micro-feature de 7 tasks
([`microfeature-0040.md`](./benchmark-0030/microfeature-0040.md)), prompt
`prompt-0040.txt`, `--max-budget-usd 8` por sessão. Gasto total: US$ 14,54.

### Veredito: FAIL

| Regra | Resultado | Situação |
|---|---|---|
| Mediana da razão de custo depois/antes < 1,0 | **1,1416** | reprova |
| Aprovação de 1ª não cai mais de 5 pp | 100% (30/30) → 86,67% (26/30), −13,33 pp | reprova (corrigido, ver abaixo) |
| Mediana de turnos do orquestrador por task ≤ 1,0 | **1,2000** | reprova |

| Par | 1º braço | Antes (eq.) | Depois (eq.) | Razão | Turnos/task | USD antes | USD depois | Razão USD |
|---|---|---|---|---|---|---|---|---|
| 1 | antes | 843,769.45 | 1,129,852.20 | 1.3391 | 1.2000 | 1.40 | 1.69 | 1.205 |
| 2 | depois | 833,651.85 | 951,675.00 | 1.1416 | 1.3235 | 1.26 | 1.57 | 1.240 |
| 3 | antes | 849,624.45 | 903,234.20 | 1.0631 | 1.0526 | 1.41 | 1.14 | 0.808 |
| 4 | depois | 966,858.50 | 858,174.45 | 0.8876 | 1.0698 | 1.60 | 1.39 | 0.869 |
| 5 | antes | 782,777.55 | 1,036,523.30 | 1.3242 | 1.3421 | 1.31 | 1.76 | 1.344 |

O custo em USD, que considera o preço de cada modelo, aponta para o mesmo lado:
mediana 1,205, soma de 6,99 (antes) contra 7,55 (depois). Nas 10 execuções as 7
tasks terminaram, o `pytest` do projeto passou e o comportamento pedido foi
conferido por `verify_0040.py`, incluindo 40 caracteres aceitos e 41 recusados.

### Limites e ressalvas

- **Correção de 2026-12-27.** Este registro dizia 96,67% (29/30) e "passa". O
  `derive_log.py` guardava só o último veredito de cada revisor; quando o mesmo
  revisor era retomado, a reprovação inicial sumia. Isso escondeu três
  reprovações da T001 no braço depois, todas por um trailer `Co-Authored-By`
  proibido no commit. O veredito geral já era FAIL e não muda.
- **O laço de correção não foi exercitado.** O orquestrador percebeu a
  contradição plantada na T007 e a corrigiu antes da revisão, nos dois braços.
  Houve quatro `CHANGES_REQUESTED` em 10 execuções, três deles só
  pela mensagem do commit.
- **O lote não diferencia os braços.** O prompt fixa `Batch: B1`, e o braço
  antes também despachou T003–T005 juntas.
- n = 5, uma micro-feature com diffs muito pequenos, uma máquina. A razão varia
  de 0,89 a 1,34; o resultado não diz o que acontece com diffs grandes.
- Aprovação de primeira vem do review-log derivado dos transcripts, como na 0030.
- Os pares 1 e 2 rodaram em paralelo e dividiram uma cópia do framework; os pares
  3, 4 e 5 também rodaram em paralelo, cada um com cópia própria. A separação veio
  porque `aiadev init` gravou a spec dentro da cópia do framework e não no projeto
  (visto nos dois braços).
- A micro-feature de 3 tasks da 0030 não foi repetida com a 0040: o critério #2
  da spec, que pede as duas lado a lado, está atendido só em parte.

Reproduzir o veredito: `python3 scripts/benchmark_pairs.py
docs/benchmark-0030/pares-0040.json` (precisa dos transcripts
locais em `benchmark-0030/transcripts/`, fora do git). Dados por
execução em `benchmark-0030/runs-0040/`.

## Segunda rodada da spec 0040 (`implement` ajustado)

Executada em 2026-12-27 (UTC), no Claude Code 2.1.355, sessão principal em
`sonnet`, com `claude -p` real: 10 sessões, 5 pares em paralelo, cada um com
cópia própria do framework. Braço **antes** = `ef90ea0` (0.31.0); braço
**depois** = `93e4a73` (com o ajuste da T026). Projeto, protocolo e regras,
fixados antes da rodada, em
[`ledger-0040/`](./benchmark-0030/ledger-0040/README.md). Gasto: US$ 22,63.
Nenhuma sessão foi interrompida, bateu no teto ou foi refeita.

### Veredito: FAIL

| Regra | Resultado | Situação |
|---|---|---|
| Mediana da razão de custo depois/antes < 1,0 | **1,0451** | reprova |
| Aprovação de 1ª não cai mais de 5 pp | 87,5% (35/40) → 63,33% (19/30), **−24,17 pp** | reprova |
| Mediana de turnos do orquestrador por task ≤ 1,0 | **1,1515** | reprova |

| Par | 1º braço | Antes (eq.) | Depois (eq.) | Razão | Turnos/task | USD antes | USD depois | Razão USD |
|---|---|---|---|---|---|---|---|---|
| 1 | antes | 1,288,450.60 | 1,481,555.15 | 1.1499 | 1.2647 | 2.24 | 2.54 | 1.132 |
| 2 | depois | 1,257,942.80 | 1,384,867.60 | 1.1009 | 1.1515 | 2.18 | 2.20 | 1.009 |
| 3 | antes | 1,533,677.85 | 1,352,005.50 | 0.8815 | 0.8810 | 2.65 | 2.34 | 0.881 |
| 4 | depois | 1,272,342.75 | 1,329,739.25 | 1.0451 | 1.3462 | 2.25 | 2.17 | 0.964 |
| 5 | antes | 1,262,266.35 | 1,064,978.65 | 0.8437 | 0.9118 | 2.19 | 1.86 | 0.848 |

Ao lado, sem decidir: em USD a mediana é 0,964 e a soma vai de 11,52 para 11,11.
A soma do custo equivalente é praticamente igual nos dois braços. O tempo médio
por sessão subiu de 471 s para 564 s.

Nas 10 execuções as 7 tasks terminaram, o `pytest` do projeto passou,
`verify.py` aprovou o comportamento e o defeito plantado ficou de fora.

### De onde vêm as reprovações de primeira

| Revisão | Antes | Depois |
|---|---|---|
| Revisão da branch | 1 de 5 | 5 de 5 |
| T007 | 2 de 5 | 4 de 5 |
| Demais tasks e lote | 2 de 30 | 2 de 20 |

Quase todas citam um defeito que o revisor reproduziu; o mais comum é a gravação não
atômica do livro, que o código da semente já tinha. Uma das 11 do braço depois
(par 3, T001) é só pelo trailer `Co-Authored-By`, proibido pelas regras do projeto.
O braço antes deixou 22 desses trailers nos commits (pares 1, 4 e 5) sem nenhuma
reprovação por isso; o braço depois terminou sem nenhum.

Depois da rodada, fora das regras, `ledger-0040/probe_defects.py` testou cinco
defeitos nos dez projetos entregues:

| Defeito ausente em | Antes | Depois |
|---|---|---|
| `categorise` com categoria impossível de gravar esvazia o livro | 5 de 5 | 5 de 5 |
| Livro só de leitura é sobrescrito | 5 de 5 | 5 de 5 |
| Regras muito aninhadas terminam em traceback | 2 de 5 | 2 de 5 |
| Campo enorme no extrato termina em traceback | 5 de 5 | 4 de 5 |
| Valor partido pelo separador é importado errado | 0 de 5 | 1 de 5 |

Fora os trailers, não há sinal de que o rigor extra do braço depois tenha entregado
código melhor.

### Limites e ressalvas

- O denominador da aprovação de primeira difere (40 contra 30) porque o braço
  depois revisa T003 a T005 num lote. Em número absoluto são 5 reprovações
  contra 11, então o lote não explica a queda.
- O `derive_log.py` foi corrigido **depois** da rodada (ver a correção acima).
  Antes disso o braço antes aparecia com 90% (36/40) e a queda era de −26,67 pp;
  a correção favorece o braço depois e não muda o veredito.
- O defeito plantado foi corrigido antes da revisão em todas as execuções do
  braço depois, no plano; o braço antes corrigiu só o `report.py` e deixou o
  arredondamento errado no `plan.md`. Ele não serviu para testar a revisão; o laço de
  correção foi exercitado por outros defeitos.
- n = 5, uma micro-feature, uma máquina; a razão varia de 0,84 a 1,15. A rodada
  foi desenhada depois de ver a primeira.
- A micro-feature de 3 tasks da 0030 continua sem ser repetida com a 0040.

Reproduzir o veredito: `python3 scripts/benchmark_pairs.py
docs/benchmark-0030/pares-0040-r2.json` (precisa dos transcripts locais). Dados
por execução em `benchmark-0030/runs-0040-r2/`.

### Decisão

Em 2026-12-27 o mantenedor decidiu não entregar o fluxo medido. O `implement` volta ao da
0.31.0; ficam a checagem de conflitos no preflight, a proibição do trailer
`Co-Authored-By` e este benchmark. O código medido está no histórico do PR #78, nos commits
`a1342cb` e `93e4a73`. As rodadas mediram o conjunto, não cada mecanismo.
