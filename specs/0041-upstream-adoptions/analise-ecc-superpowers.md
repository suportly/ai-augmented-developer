# Análise: ECC v2.2.3 e superpowers v7.1.0

**Data:** 2026-12-25
**Fontes:** affaan-m/ECC, commit `88e768f` (2026-12-23), e obra/superpowers, commit `522986d` (2026-12-11), ambos MIT, lidos em clone local.

O superpowers está no mesmo commit da primeira análise, que gerou a spec 0040. Esta releitura cobre o que ficou de fora dela. Do ECC foram lidos os itens de processo de desenvolvimento. As skills de linguagem, de negócio e de setor foram descartadas pelo nome e pela descrição, sem leitura do conteúdo.

**Revisão de 2026-12-27:** a coluna "Lacuna conferida aqui" foi atualizada depois que a 0040 retirou o laço em rodadas e a lista de menores.

## Leitura geral

- **Superpowers** é um processo coeso e pequeno (15 skills), com mudanças justificadas por testes contados. É a melhor fonte para o pipeline.
- **ECC** é um catálogo amplo (329 skills, 72 agents, 31 grupos de hooks). A maior parte não se aplica a um framework de pipeline. O valor está em poucas ideias pontuais, não na estrutura.
- Os números citados abaixo são dos autores. Aqui valem como hipótese, salvo os marcados como medidos neste repositório.

## Entra na spec 0041

| # | Origem | O que é | Lacuna conferida aqui |
| --- | --- | --- | --- |
| 1 | superpowers, `finishing-a-development-branch` | Perguntar antes de apagar arquivo nunca commitado. Os autores relatam perda em 24 de 24 execuções antes e em 0 de 9 depois, no Cursor CLI | `skills/finishing-a-branch/SKILL.md` não fala de worktree nem de arquivo não commitado; a regra já constava em C3 do radar de 2026-12 |
| 2 | superpowers, `finishing-a-development-branch` | Achados adiados vão para o corpo do PR | O achado não bloqueante só existe na resposta do revisor; nenhuma skill o grava nem o leva ao PR |
| 3 | ECC, `change-impact` | Comparar o impacto declarado com o diff real | Medido: 15 das 23 tasks da 0040 tocaram arquivo fora de `Files` (sem contar `tasks.md` e o review log) |
| 4 | ECC, agent `silent-failure-hunter` | Lista do que procurar em erro engolido | `agents/code-reviewer.md` pede "error handling present" e teste dos caminhos de erro, sem dizer o que procurar |
| 5 | superpowers, `writing-good-tests.md` | Valor esperado independente do código testado e checagem por mutação | O checklist pede teste de comportamento, mas não pega o teste que não pode falhar |
| 6 | superpowers, `receiving-code-review` | Conferir o achado antes de corrigir e contestar com evidência | O `implement` só prevê corrigir; na 0040, uma contagem errada de revisor (14 specs, eram 11) foi repassada sem conferência (relato da sessão) |
| 7 | superpowers, `writing-plans` | Interfaces que a task consome e produz; entradas que a spec sugere e nenhum teste cobre | O implementador só vê a própria task, e `templates/tasks-template.md` não tem esse campo; a 0040 deixou isso como non-goal |
| 8 | superpowers, `systematic-debugging` | Rastreio até a origem, espera por condição e busca do teste que suja o estado | `skills/systematic-debugging/SKILL.md` não tem técnica para teste instável nem para estado vazado |

## Alimenta trabalho que já existe

| Destino | Origem | Contribuição |
| --- | --- | --- |
| Spec 0036 (branch não mesclada, 22 de 59 tasks prontas) | ECC, hook `config-protection` | Incluir config e arquivo de ignore de linter e formatador na lista padrão de caminhos protegidos. Permitir a criação, bloquear a alteração |
| R005 brownfield | ECC, `inherit-legacy-style` | Arquivos-modelo com citação, limiar para descartar sinal fraco e uma pergunta por conflito |
| R009 faixa rápida | ECC, `orch-pipeline`; superpowers v7.1 | Classificar por arquivos, contrato novo e ambiguidade, valendo o maior; segurança e contrato público nunca são "pequeno"; faixa própria para refactor que preserva comportamento |
| R013 catálogo remoto | ECC, `mcp-dependency-review` | Classificar por texto, sem executar, a versão mutável em declaração de MCP |
| R016 fases adiadas | ECC, `workflows/orch-review` | Remover achados duplicados pelo trecho de código antes de verificar |
| Evals da 0038 | ECC, `skill-comply` | Medir cada skill com prompt que ajuda, neutro e que compete com ela. Exige gasto autorizado |
| Hooks (A1 do radar) | ECC, `hook-watchdog` | Hook que sai sozinho quando o processo pai morre |

## Não adotar

| Item | Motivo |
| --- | --- |
| ECC `gateguard` | Nega a primeira edição de cada arquivo e força turnos extras, contra a régua da 0030. A evidência publicada são duas tarefas com nota |
| ECC `continuous-learning-v2` | Observa a sessão inteira por hooks. Conflita com a coleta mínima do Artigo VI e se sobrepõe ao `aiadev learn`, que lê só a trilha de revisão |
| ECC `delivery-gate` | Bloqueia por data de arquivo de diário e espaço em disco. Não mede a entrega |
| ECC `santa-method`, `council`, `agent-self-evaluation` | Mais revisores ou autoavaliação por entrega (D3 do radar) |
| ECC agents por linguagem | Conteúdo de preset, não de framework. Sem avaliação de conteúdo nesta análise |
| ECC memória compartilhada, painéis, canvas | Fora do escopo do pipeline (D2 do radar) |
| Superpowers, hook de início de sessão | O harness já descobre as skills (C6 do radar) |
| Superpowers `verification-before-completion` | Já coberto pelo Artigo IV e pela spec 0036 |
| Superpowers, guarda contra commit na `main` | O preflight já exige branch de feature |
