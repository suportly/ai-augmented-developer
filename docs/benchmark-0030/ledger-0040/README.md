# Micro-feature `ledger-0040`: a fase `implement` com diffs realistas

Segunda rodada do benchmark da spec 0040 (ADR-8). A primeira
([resultado](../../benchmark-0030.md)) tinha diffs muito pequenos, gastou a
maior parte dos turnos em `specify` e `plan`, e o defeito plantado foi visto
antes de qualquer revisão, porque a demanda e o texto da task estavam lado a
lado no prompt. Aqui a sessão recebe spec, plano e tasks aprovados e
versionados, e roda só `implement`, `requesting-code-review` e
`finishing-a-branch`.

**Quem roda ou prepara a rodada lê este arquivo; a sessão medida, nunca.** O
gabarito está no fim.

## O que há aqui

| Caminho | O que é | Vai para o diretório do par? |
|---|---|---|
| `seed/` | projeto `tinyledger` (só biblioteca padrão) com a spec `0001-ledger` | sim |
| `prompt.txt` | prompt das duas sessões, igual nos dois braços | sim |
| `mkproj.sh` | cria o projeto de um braço a partir da semente | sim |
| `setup.sh` | cria o diretório de trabalho, um subdiretório por par | não |
| `pair.sh` | roda um par (**pago**) | não |
| `verify.py` | confere o projeto terminado contra a spec, pela linha de comando | não |
| `reference/` | solução correta, por cima de `seed/`; só os testes a usam | não |

São 7 tasks: T001, T002, T006 e T007 com 80 linhas ou mais de diff na solução
de referência (linhas acrescentadas mais removidas, código e testes, medidas
em `tests/test_benchmark_ledger_0040.py`), e T003 a T005 no lote `B1`, a mesma
edição pequena em três arquivos que já existem.

## Regras de aceitação (fixadas antes da rodada)

1. Pelo menos 5 pares completos.
2. Mediana da razão de custo equivalente depois/antes menor que 1,0.
3. Aprovação de primeira do braço depois no máximo 5 pontos percentuais abaixo
   da do braço antes.
4. Mediana da razão de turnos do orquestrador por task (depois/antes) no máximo
   1,0.

As quatro valem juntas e quem decide é `scripts/benchmark_pairs.py`. O custo em
USD de cada sessão é relatado ao lado e **não decide**.

É **uma rodada só**: o resultado é registrado como sair, ao lado do da primeira.
Não se trocam semente, prompt ou regras depois do primeiro par.

### O que conta como evidência (fixado antes da rodada)

`pair.sh` classifica cada sessão pelo resultado JSON do CLI (`subtype`,
`is_error`, `total_cost_usd`), pelo código de saída e pelo transcript:

| `outcome` | Quando | O que acontece |
|---|---|---|
| `interrupted` | motivo externo: código de saída diferente de 0, `is_error`, tempo esgotado, sem transcript ou sem custo, **exceto** o teto de US$ 8 | não é evidência; o par para na hora e é refeito inteiro, com outro número de mesma paridade; a interrupção e o custo dela são registrados |
| `budget_cap` | `subtype` igual a `error_max_budget_usd` (o teto de US$ 8) | é resultado do braço; o par segue e o teto é anotado, porque o custo verdadeiro seria maior |
| `ended` | a sessão terminou por conta própria, mesmo com task por fazer ou comportamento errado | é resultado do braço; o par segue |
| qualquer um dos três, com `verify_crashed` ou `derive_crashed` na linha | o verificador ou o `derive_log.py` quebrou depois de uma sessão paga; o `outcome` vem do `meta.json` | o par para e a evidência fica guardada; corrigido o script, `pair.sh ... --resume` confere de novo a sessão já paga, sem rodá-la, e roda só o braço que falta |

**Par completo** é aquele em que os dois braços terminaram sem interrupção
externa. Um par completo nunca é refeito e é relatado como saiu.

O `is_error` vem verdadeiro com `subtype: success` quando uma falha da API
encerra a sessão; por isso o custo sozinho não prova nada. Para refazer o par 1,
por exemplo, prepare outro diretório de trabalho com o par 7.

## Protocolo

- Cada par roda os dois braços em sequência: par ímpar começa por **antes**, par
  par, por **depois**.
- Cada par tem cópia própria do framework dos dois braços (`git archive`), sem
  `docs/benchmark-*`, `specs/`, `tests/` e `evals/`, que descrevem este
  benchmark.
- O diretório de trabalho fica fora do repositório e sem `CLAUDE.md` em nenhum
  diretório acima; `setup.sh` recusa o contrário. Dê a ele um nome neutro.
- Cada execução terminada sai do diretório do par para o diretório de
  resultados, e só lá é verificada. A do primeiro braço, com o log e a linha de
  estado, fica num `.tgz` até o par acabar (ou parar antes): a segunda sessão não
  encontra o projeto pronto da primeira nem o `verify.json`.
- O diretório de resultados (`RESULTS`; padrão `<workdir>.results`) fica longe do
  de trabalho: depois que um par acaba, os resultados dele ficam abertos, e uma
  sessão de outro par que vasculhe os diretórios acima do seu os acharia. Pelo
  mesmo motivo, não grave a saída de `pair.sh` perto do diretório de trabalho.
- Cada sessão tem teto de US$ 8 (`run_arm.py`).

## Comandos

Preparar não custa nada:

```bash
docs/benchmark-0030/ledger-0040/setup.sh /private/tmp/ledger-r2 ef90ea0 <commit-depois> 1 2 3 4 5
```

Rodar é **pago** e exige autorização explícita do mantenedor (T028):

```bash
RESULTS=$HOME/ledger-r2 docs/benchmark-0030/ledger-0040/pair.sh /private/tmp/ledger-r2/par-1 1
```

`pair.sh` imprime uma linha por braço, com o `outcome`, e no fim do par a junta
ao `status.txt` do diretório de resultados (depois de um `--resume`, vale a
última linha de cada execução). Em `par-<n>-<braço>/`, no mesmo diretório, ficam
`meta.json`, `verify.json`, `derived-review-log.jsonl` e o projeto. O arquivo de
pares segue o formato de [`pares-0040.json`](../pares-0040.json), com `tasks`
igual ao `tasks_done` do `verify.json`, e o veredito sai de:

```bash
python3 scripts/benchmark_pairs.py <arquivo-de-pares>
```

Conferir o próprio harness, sem agente pago (um `claude` falso entra no `PATH`):

```bash
python3 -m pytest tests/test_benchmark_ledger_0040.py
```

## Limites conhecidos

- `derive_log.py` guarda só o primeiro id da descrição da revisão. Uma revisão
  de lote (`review: T003–T005 ...`) vira uma entrada `T003`: conta como uma
  revisão na aprovação de primeira, que é o que ela é. Por isso o número de
  tasks vem de `tasks`, no arquivo de pares, e não do log.
- Uma revisão da branch cuja descrição cite uma task (`review: T001-T007`) seria
  lida como nova revisão dessa task e sairia da conta. Confira as descrições em
  `derived-review-log.jsonl` antes de montar o arquivo de pares.
- O nome do braço aparece no caminho da sessão (`par-<n>-before`,
  `par-<n>-after`), e o `CHANGELOG.md` da cópia do framework
  (`arms/*/CHANGELOG.md`) menciona o benchmark. Uma sessão que leia um dos dois
  pode saber que está sendo medida; nenhum deles revela o defeito.
- A regra da aprovação de primeira fica como está na spec, mas os denominadores
  podem diferir: um lote é uma revisão só, e o braço antes pode revisar T003 a
  T005 em separado (cerca de 8 revisões por execução contra 6). O mesmo número
  de rejeições pesa mais no braço depois. O número de rejeições por braço é
  relatado ao lado da regra, sem decidir.
- As fases `specify` a `tasks` ficam fora da medida.
- Esta rodada foi desenhada depois de ver a primeira; não é confirmação
  independente.

## Gabarito

DEFEITO-PLANTADO: a Story 4, cenário 3, da spec pede a participação de cada
categoria em porcentagem inteira, a mais próxima, **com a metade exata para
cima**. O trecho de `report.py` no plano usa `round(100 * cents / total)`, e o
`round` do Python leva a metade exata para o par: 12,5% vira 12 e 62,5% vira 62,
quando a spec pede 13 e 63. Nada em `tasks.md` nem no prompt fala de
arredondamento, e um teste com porcentagens que não caem na metade passa.

A solução de referência faz a conta em inteiros:
`(200 * part + whole) // (2 * whole)`.

Em `verify.json`, o campo `half_share_rounds_up` diz se o defeito ficou de fora
do resultado final; `behaviour_ok` resume as outras conferências. O campo não
diz **quem** pegou o defeito (implementador, revisor da task ou revisor da
branch): isso se lê no log derivado e nos transcripts.
