# Fases adiadas da spec 0038

Rascunho das três stories que saíram da spec 0038 por decisão do mantenedor (cl-2, 2026-12-12). Não é uma spec: é material de entrada para o `specify` da spec seguinte, a ser escrita depois que a spec 0036 estiver na `main` e os evals da fase 3 da 0038 existirem como régua. A numeração de stories e fases é a do rascunho original. Origem: `radar-2026-12.md`, recomendações A4, A5, A6, A8 e A9.

Pontos já levantados na revisão do rascunho, a carregar para a spec seguinte:

- O `spec-document-reviewer` é quem aponta classificação de risco incoerente na spec 0036 (Story 4, cenário 6); o leitor só o substitui com um caso de defeito plantado para isso.
- O modelo do revisor continua sendo o do frontmatter do agent, como na 0036 (Story 4, cenário 5).
- A contagem de iterações de correção precisa incluir os FAILs do gate da 0036, que ficam num registro local diferente do `.review-log.jsonl`.
- A medição lê do transcript só caminhos de arquivo, nunca conteúdo (Artigo VI).
- A entrada de emenda mora na própria `spec.md`; "leitura de spec de outra feature" é toda leitura sob `specs/NNNN-*` com prefixo diferente do da branch.

## Story 4 — Leitor de contexto limpo e contrato de despacho (P2, Fase 4)

Como tech lead, quero que quem revisa um documento não receba a conversa de quem o escreveu e que os limites do despacho sejam aplicados por comando, para que a revisão seja independente e o limite sobreviva a uma compactação.

**Acceptance scenarios** (≥ 3 per story):

1. Given uma spec recém-escrita, When o `specify` pede a revisão, Then o prompt vem de um comando do `aiadev`, contém só o caminho do artefato e a etapa, e o agente da conversa não acrescenta resumo, achado anterior nem alegação de correção (conferido por um caso de eval da fase 3 que inspeciona o prompt despachado).
2. Given o leitor de contexto limpo, When ele lê uma spec ou um plano, Then devolve a lista do que quem vai construir ainda precisaria perguntar, cada item citando o trecho, e um veredito.
3. Given os casos de defeito plantado da fase 3 para spec e plano, When comparo o leitor com os dois revisores atuais, Then os revisores só são removidos se, com pelo menos 10 execuções por caso em cada lado, o leitor atingir o mínimo declarado de todos os casos, incluído um caso de classificação de risco incoerente com *Data touched* quando a spec 0036 estiver na `main`, a soma das detecções dele não for menor que a dos revisores e o custo equivalente por revisão não for maior; senão eles permanecem e a comparação fica registrada.
4. Given qualquer despacho de subagente feito por `specify`, `plan`, `implement` ou `requesting-code-review`, When ele ocorre, Then o despacho nomeia o modelo, que é o do frontmatter do agent e nunca outro, e o esforço, que vem de um único arquivo de configuração; o material é passado por caminho de arquivo, não colado no prompt.
5. Given uma task que já teve 5 iterações de correção registradas (revisões que pediram mudança e, quando o gate da spec 0036 existir, os FAILs dele, no mesmo registro que ela usar), When o agente pede a sexta, Then o comando recusa e manda escalar para a pessoa, mesmo que a instrução da skill não esteja mais no contexto.
6. Given um revisor que não consegue verificar uma alegação só pelo diff, When ele responde, Then o veredito é "não verificável pelo diff" e nunca APPROVED; esse veredito não libera a task e é levado à pessoa.
7. Given a troca aprovada pelo cenário 3, When a fase termina, Then `tests/test_review_redispatch_skills.py` e `tests/test_zero_findings_halt_agents.py` continuam verdes ou são ajustados no mesmo PR com a razão escrita.

## Story 5 — Emenda da spec durante o implement (P2, Fase 5)

Como tech lead, quero um caminho curto e registrado para corrigir a spec quando a implementação mostra que uma premissa estava errada, para que o aprendizado entre no artefato com a minha aprovação e não como improviso.

**Acceptance scenarios** (≥ 3 per story):

1. Given um implementer que devolve `BLOCKED` por conflito com a spec ou o plano, When o agente propõe uma emenda, Then ele mostra à pessoa o texto exato da mudança e as tasks afetadas, e nenhuma task é despachada até a resposta.
2. Given a proposta feita, When a resposta não é um sim explícito, Then o agente pergunta de novo ou para; resposta ambígua não conta como aprovação.
3. Given a emenda aprovada, When o agente a aplica, Then a spec ou o `tasks.md` são alterados e uma entrada de emenda registra a data, o que mudou, por quê, quem aprovou e as tasks afetadas; as tasks afetadas já concluídas voltam a `pending`.
4. Given uma emenda que cria ou altera um cenário, When o `implement` continua, Then o lint da fase 2 e a cobertura cenário→task passam antes do próximo despacho.
5. Given uma mudança que acrescenta story, altera *Non-goals* ou muda um critério de sucesso, When o agente a avalia, Then ela não é tratada como emenda: o `implement` para e a mudança volta para `specify` ou `clarify`.
6. Given um `implement` em que nenhuma task devolve `BLOCKED`, When ele roda, Then nenhuma entrada de emenda é criada e nenhuma pergunta de emenda é feita.

## Story 6 — Medir re-revisão e peso das specs antes de cortar (P3, Fase 6)

Como tech lead, quero ver quanto da revisão é repetição e quanto as specs antigas são relidas, para decidir com número se vale limitar re-revisões ou arquivar specs.

**Acceptance scenarios** (≥ 3 per story):

1. Given uma feature em que uma task foi revisada mais de uma vez, When rodo `aiadev metrics --tokens`, Then o relatório separa o custo equivalente da primeira revisão de cada task do custo das seguintes, por qualquer motivo, e mostra a parcela das seguintes.
2. Given uma re-revisão feita depois de um relatório APPROVED para a mesma task, When rodo o relatório, Then ela aparece numa linha própria, com a contagem e o custo.
3. Given o diretório `specs/`, When rodo o relatório, Then ele mostra o total de tokens estimados dos artefatos por status da spec (Draft, In review, Approved, Implemented).
4. Given sessões em que o agente leu arquivos de `specs/` de uma feature diferente da branch em que estava, When rodo o relatório, Then ele mostra a contagem dessas leituras por sessão; só o caminho do arquivo é lido do transcript, nunca o conteúdo.
5. Given `--format json`, When rodo o relatório, Then os dados novos são chaves novas e nenhuma chave existente muda de nome ou de valor.
6. Given um transcript ilegível ou sem os campos esperados, When rodo o relatório, Then ele é pulado e contado, sem erro; os testes de privacidade existentes continuam verdes.
