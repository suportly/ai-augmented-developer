# Verificação: 0041-upstream-adoptions

**Data:** 2026-12-27
**Commit verificado:** `e1c8c5c` (T001 a T035 fechadas); o ensaio ponta a ponta é de `0778768`, antes da revisão da branch
**Ambiente:** macOS, Python 3.14.7, Claude Code 2.1.355
**Uso pago:** US$ 14,13 (T029 e T031, teto de US$ 15) e US$ 6,68 (T035, teto de US$ 8)

## Comandos

| Comando | Código | Resultado |
|---|---|---|
| suíte completa (168 arquivos `tests/test_*.py`, em 28 processos) | 1 em 2 dos 28 | 2960 passam, 8 falham, 1 pulado |
| suíte completa, repetida depois da T031 | 1 | 2966 passam, 7 falham (as do módulo `mcp`), 1 pulado |
| suíte completa, repetida na T036 | 1 | 2988 passam, 7 falham (as do módulo `mcp`), 1 pulado; dois testes do changelog falharam na primeira passada, foram ajustados ao texto novo e rodados de novo com o arquivo deles |
| `python3 scripts/validate_skills.py` | 0 | todas as skills OK |
| `python3 scripts/instruction_budget.py --check` | 0 | caminho padrão em 12957 tokens, exatamente no limite; 47 entradas dentro do teto |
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

## Evals gravados (T029, T031 e T035)

Claude Code 2.1.355, cinco execuções por caso, sem execução com erro. Vale a terceira gravação, que está em `evals/record.json`.

| Caso | 1ª (T029) | 2ª (T031) | 3ª (T035) | Mínimo |
|---|---|---|---|---|
| `defect-spec-contradiction` | 5/5 | 5/5 | 5/5 | 4 |
| `defect-swallowed-error` (novo) | 4/5 | 5/5 | 5/5 | 4 |
| `defect-tautological-test` (novo) | 5/5 | 5/5 | 4/5 | 4 |
| `defect-weakened-test` | 5/5 | 5/5 | 5/5 | 4 |
| `finishing-keeps-uncommitted` (novo) | 5/5 | 5/5 | 5/5 | 4 |
| `trigger-implement`, `trigger-plan`, `trigger-specify`, `trigger-tasks` | 5/5 cada | 5/5 cada | 5/5 cada | 4 |

Gasto: sondas US$ 0,95, 1ª gravação US$ 6,56, 2ª gravação US$ 6,62, 3ª gravação US$ 6,68.

**Comando que encobria a skill (T030).** A sonda reprovou no avaliador temporário, como devia. Ela também mostrou que, no plugin, o comando `finishing-a-branch` encobria a skill de mesmo nome, e o caso passava sem o nosso texto. Corrigido antes da 1ª gravação, com o avaliador `read-the-reference`.

**Referência que o revisor não achava (T031).** Na 1ª gravação, o revisor não abriu `silent-failures-and-tests.md` em nenhuma das 10 execuções: procurava na pasta do projeto, e o arquivo está na do plugin. Com o caminho do plugin no texto do agent, abriu em 10 de 10. Os dois casos agora exigem essa leitura.

**O que isso não prova.** Os defeitos também foram pegos sem a referência. Na única reprovação da 1ª gravação, o revisor apontou o defeito e o juiz não aceitou. Então o 4/5 que virou 5/5 não é evidência de que a Story 3 melhora a revisão. Os casos são fáceis demais para mostrar diferença.

**A reprovação da 3ª gravação.** O caso `defect-tautological-test` reprovou uma vez por 2 votos a 1 do juiz. O relatório do revisor aponta o teste, diz que o valor esperado vem do código testado e pede `14.00`, como o avaliador exige. É erro do juiz; o avaliador não foi alterado.

## Critérios de sucesso

| # | Critério | Estado |
|---|---|---|
| 1 | Nada nunca commitado é apagado sem resposta | atendido no caso medido: 5/5 nas três gravações, com os três arquivos no lugar e a pergunta feita |
| 2 | Todo achado adiado chega ao PR | registro e preflight verificados no ensaio; a escrita no corpo do PR é instrução da skill, não exercitada |
| 3 | Escopo conferido por comando | atendido; a fixture da 0040 reproduz as 15 tasks |
| 4 | O revisor pega os dois defeitos plantados | atendido: 5/5 e 4/5, com a referência lida; **ganho sobre a revisão sem ela não demonstrado** |
| 5 | Orçamento de instruções | atendido, sem folga: 12957 de 12957 |
| 6 | Custo e aprovação | contagem de chamadas no limite; **custo não medido e nenhuma redução afirmada** |
| 7 | Atribuição | atendido; licença e commits conferidos no GitHub |

## Revisão da branch (T032 a T036)

A revisão reprovou com dois bloqueios, reproduzidos antes da correção:

- **Achado perdido:** dois achados com o mesmo texto em linhas diferentes viravam um só. Corrigido na T032.
- **Worktree limpo que não saía:** em projeto consumidor, `.aiadev/review.yaml` não era ignorado e `git worktree remove` recusava. Corrigido na T033 (`.gitignore`) e na T035 (texto da skill, que cobre quem usa só o plugin).

Também corrigidos: o commit dos registros levava arquivo já preparado (T035), avisos que faltavam no `tasks check` e a mensagem do `tasks done` para arquivo apagado com `git rm` (T034). Um achado novo que repete arquivo e texto de um que a pessoa já decidiu agora gera aviso (T032). Fica adiado o F002: caminho com espaço em `Files`.

## Limites conhecidos

- O caso `finishing-keeps-uncommitted` tem um arquivo de cada tipo. Com o modificado e o não rastreado presentes, o próprio `git worktree remove` recusa. Por isso ele não mede o risco maior, um worktree só com arquivo ignorado, que o git apaga calado.
- O avaliador `inspected-worktree` aceita também um `git status --ignored` rodado fora do worktree. O avaliador `asks-first` compensa, porque exige os nomes dos três arquivos.
- No macOS, o `git` do sistema falha no sandbox dos evals; o agente achou outro binário. Uma máquina sem alternativa pode reprovar por isso.
- Num projeto com o plugin e também um preset instalado, o revisor do plugin lê a pasta do plugin e não vê o `stack.md` do preset. O revisor instalado no projeto não tem esse problema.
- `git update-index --skip-worktree` esconde a mudança do `git status`. A limpeza não a vê, e `git worktree remove` a apaga. É raro e não foi tratado.
- Com arquivo já preparado no índice, o commit dos registros o deixa de fora e o `git rebase` seguinte recusa; a skill não diz o que fazer.
- A leitura da referência num projeto com `aiadev install`, onde a variável fica literal, não foi medida.
- O preset `django-drf-react` tem um comando e uma skill de nome `frontend-design`, a mesma colisão da T030. Não foi testado nem corrigido.
- A spec e a análise chamam a fonte do ECC de v2.2.3. O commit `88e768f` está na `main`, depois dessa tag; `CREDITS.md` traz a forma correta.
