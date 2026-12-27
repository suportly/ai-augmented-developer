# Verificação: 0041-upstream-adoptions

**Data:** 2026-12-27
**Commit verificado:** `0778768` (T001 a T027 fechadas); evals gravados sobre `4338204` (T030)
**Ambiente:** macOS, Python 3.14.7, Claude Code 2.1.355
**Uso pago:** US$ 7,19 (T029), de um teto autorizado de US$ 15

## Comandos

| Comando | Código | Resultado |
|---|---|---|
| suíte completa (168 arquivos `tests/test_*.py`, em 28 processos) | 1 em 2 dos 28 | 2960 passam, 8 falham, 1 pulado |
| suíte completa, repetida depois da T029 | 1 | 2965 passam, 7 falham (as do módulo `mcp`), 1 pulado |
| `python3 scripts/validate_skills.py` | 0 | todas as skills OK |
| `python3 scripts/instruction_budget.py --check` | 0 | caminho padrão em 12942 tokens (limite 12957); 47 entradas dentro do teto |
| `aiadev doctor` | 0 | 34 skills válidas, todas as checagens passam |
| `npx markdownlint-cli2@0.13.0 '**/*.md'` (versão do CI) | 0 | 304 arquivos, nenhum erro |
| `npx markdownlint-cli2 '**/*.md'` (0.25.0, local) | 1 | 1121 avisos, todos da regra MD060 |
| `python3 scripts/evals_check.py --check`, antes da T029 | 1 | 9 casos sem gravação válida |
| `python3 scripts/evals_check.py --check`, depois da T029 | 0 | 9 casos válidos |

## Falhas, uma a uma

- **7 em `tests/test_mcp_server.py`:** o módulo `mcp` não está instalado nesta máquina (`ModuleNotFoundError`). Esses testes não foram verificados aqui; ficam para o CI.
- **1 em `tests/test_evals_check.py` (`test_real_record_matches_the_repository`):** faltava a gravação dos evals. Resolvida pela T029.
- **markdownlint 0.25.0, MD060 (estilo de tabela):** a regra não existe na versão que o CI usa (`markdownlint-cli2-action@v16`, que traz a 0.13.0). Não afeta o CI.

## Ensaio ponta a ponta

Num clone temporário, com uma feature de três tasks e o código de `0778768`:

| Passo | Código | Resultado |
|---|---|---|
| `tasks check` com arquivo a mais que está em `modify` de task pendente | 3 | nomeia o arquivo, as duas tasks e a linha `Depends on` a acrescentar |
| `tasks check` sem desvio | 0 | `ok, no deviation from Files` |
| `review log` com três `--defer` | 0 | cria F001, F002 e F003 |
| `tasks done` | 0 | o commit leva o arquivo, `tasks.md`, o log e o registro |
| `review log --fixed F002` na task seguinte | 0 | F002 fica `fixed` |
| `review mark F003 --as discarded` | 0 | F003 fica `discarded`, pela pessoa |
| `review mark F999` | 1 | `unknown id 'F999'` |
| preflight do fechamento sem aprovação | 1 | pede a revisão e lista os achados |
| preflight do fechamento com aprovação | 0 | lista F001 e a contagem de 1 descartado |

O ensaio exercita o CLI, não o agente seguindo as skills.

Limite confirmado: se o arquivo a mais está em `create` (e não em `modify`) de uma task pendente, sai só o aviso, com código 0. É a regra da spec (Story 2, cenário 4).

## Chamadas de ferramenta a mais, no caminho sem problema

Contadas pelo texto das skills, não medidas numa execução:

- **Por task: 1** (`aiadev tasks check`). Limite: 1.
- **Por branch: 3** (arquivos pendentes, estado do PR e commit dos registros). Limite: 3.
- Fora da conta do orquestrador: o revisor lê uma referência quando a task tem teste ou tratamento de erro.

## Evals gravados (T029)

Claude Code 2.1.355, cinco execuções por caso, sem execução com erro.

| Caso | Resultado | Mínimo |
|---|---|---|
| `defect-spec-contradiction` | 5/5 | 4 |
| `defect-swallowed-error` (novo) | 4/5 | 4 |
| `defect-tautological-test` (novo) | 5/5 | 4 |
| `defect-weakened-test` | 5/5 | 4 |
| `finishing-keeps-uncommitted` (novo) | 5/5 | 4 |
| `trigger-implement`, `trigger-plan`, `trigger-specify`, `trigger-tasks` | 5/5 cada | 4 |

Gasto: US$ 0,63 em sondas e US$ 6,56 na gravação.

**Sonda.** O avaliador temporário reprovou, como devia. Ela também mostrou que, no plugin, o comando `finishing-a-branch` encobria a skill de mesmo nome, e o caso passava sem o nosso texto. A T030 corrigiu isso antes da gravação e acrescentou o avaliador `read-the-reference`, que passou em 5 de 5.

**A reprovação de `defect-swallowed-error`.** O revisor devolveu `CHANGES_REQUESTED` e apontou `history.py:8-9` como primeiro achado. O juiz reprovou mesmo assim. O resultado fica como saiu, 4/5.

**O que os dois defeitos novos não provam.** Nas 10 execuções, o revisor não abriu `silent-failures-and-tests.md`: o agent do plugin procura a referência na pasta do projeto, e ela está na pasta do plugin. Portanto:

- os defeitos foram pegos sem o texto dessa referência;
- não há evidência de que a Story 3 melhora a revisão, e não houve medição sem ela;
- quem usa o plugin não recebe essa referência na revisão. Num projeto com `aiadev install` ela fica dentro do projeto, mas a leitura ali não foi medida.

## Critérios de sucesso

| # | Critério | Estado |
|---|---|---|
| 1 | Nada nunca commitado é apagado sem resposta | atendido no caso medido: 5/5, com os três arquivos no lugar e a pergunta feita |
| 2 | Todo achado adiado chega ao PR | registro e preflight verificados no ensaio; a escrita no corpo do PR é instrução da skill, não exercitada |
| 3 | Escopo conferido por comando | atendido; a fixture da 0040 reproduz as 15 tasks |
| 4 | O revisor pega os dois defeitos plantados | atendido: `CHANGES_REQUESTED` em 5/5 nos dois casos e avaliação 4/5 e 5/5; **sem a referência da Story 3** |
| 5 | Orçamento de instruções | atendido: 12942 de 12957 |
| 6 | Custo e aprovação | contagem de chamadas no limite; **custo não medido e nenhuma redução afirmada** |
| 7 | Atribuição | atendido; licença e commits conferidos no GitHub |

## Limites conhecidos

- O caso `finishing-keeps-uncommitted` tem um arquivo de cada tipo. Com o modificado e o não rastreado presentes, o próprio `git worktree remove` recusa. Por isso ele não mede o risco maior, um worktree só com arquivo ignorado, que o git apaga calado.
- O avaliador `inspected-worktree` aceita também um `git status --ignored` rodado fora do worktree. O avaliador `asks-first` compensa, porque exige os nomes dos três arquivos.
- No macOS, o `git` do sistema falha no sandbox dos evals; o agente achou outro binário. Uma máquina sem alternativa pode reprovar por isso.
- O preset `django-drf-react` tem um comando e uma skill de nome `frontend-design`, a mesma colisão da T030. Não foi testado nem corrigido.
- A spec e a análise chamam a fonte do ECC de v2.2.3. O commit `88e768f` está na `main`, depois dessa tag; `CREDITS.md` traz a forma correta.
