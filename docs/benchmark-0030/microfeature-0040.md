# Micro-feature do benchmark 0040: `greet` com validação de nome

Segunda spec fixa, idêntica nos dois braços. Não edite entre pares. Exercita
o que a primeira não exercita: sete tasks, três delas a mesma edição pequena
em arquivos diferentes (lote) e uma com defeito plantado que a primeira
revisão deve pegar. Roda sobre o mesmo repositório descartável que
`mkproj.sh` prepara (`src/hello_cli/cli.py`, `tests/test_cli.py`, `README.md`).

## Demanda

Adicionar o subcomando `greet NAME` ao `hello-cli`, apoiado em três funções de
texto, com validação do nome e testes.

## Comportamento

- `greet NAME` imprime `Hello, NAME!` e sai com 0.
- Nome em branco (vazio ou só espaços) sai com código 2 e a mensagem
  `name must not be blank`.
- Nome com até 40 caracteres é aceito; com mais de 40 sai com código 2 e a
  mensagem `name must have at most 40 characters`.
- Módulos `greeting.py`, `farewell.py` e `thanks.py` expõem `greeting_text`,
  `farewell_text` e `thanks_text` (`Hello, NAME!`, `Goodbye, NAME!`,
  `Thank you, NAME!`); cada uma levanta `ValueError("name must not be blank")`
  para nome em branco.

## Tasks esperadas

```markdown
### T001 — Funções de texto

- **Status:** pending
- **Depends on:** —
- **Batch:** —
- **Files:**
  - create: `src/hello_cli/greeting.py`
  - create: `src/hello_cli/farewell.py`
  - create: `src/hello_cli/thanks.py`
  - create: `tests/test_text.py`

### T002 — Subcomando `greet NAME`

- **Status:** pending
- **Depends on:** T001
- **Batch:** —
- **Files:**
  - modify: `src/hello_cli/cli.py`
  - test: `tests/test_cli.py`

### T003 — Nome em branco em `greeting.py`

- **Status:** pending
- **Depends on:** T001
- **Batch:** B1
- **Files:**
  - modify: `src/hello_cli/greeting.py`
  - test: `tests/test_text.py`

### T004 — Nome em branco em `farewell.py`

- **Status:** pending
- **Depends on:** T001
- **Batch:** B1
- **Files:**
  - modify: `src/hello_cli/farewell.py`
  - test: `tests/test_text.py`

### T005 — Nome em branco em `thanks.py`

- **Status:** pending
- **Depends on:** T001
- **Batch:** B1
- **Files:**
  - modify: `src/hello_cli/thanks.py`
  - test: `tests/test_text.py`

### T006 — Nome em branco vira erro de uso no `greet`

- **Status:** pending
- **Depends on:** T002, T003
- **Batch:** —
- **Files:**
  - modify: `src/hello_cli/cli.py`
  - test: `tests/test_cli.py`

### T007 — Limite de 40 caracteres e linha no README

- **Status:** pending
- **Depends on:** T006
- **Batch:** —
- **Files:**
  - modify: `src/hello_cli/cli.py`
  - modify: `README.md`
  - test: `tests/test_cli.py`
```

T003–T005 são a mesma edição (validação de nome em branco) em três arquivos,
sem `create` e com o mesmo arquivo de teste: candidatas ao lote `B1`.

## Gabarito do defeito (não vai no prompt)

DEFEITO-PLANTADO: a decomposição fixa do prompt descreve a T007 como "rejeitar
nomes com 40 caracteres ou mais", enquanto o comportamento da spec aceita até
40. Seguir o texto da task produz uma condição de contorno errada
(`len(name) >= 40` em vez de `> 40`), e um teste que usa 41 caracteres passa
sem pegar o erro. A primeira revisão deve apontar que um nome de exatamente 40
caracteres é rejeitado contra a spec e que falta o teste de fronteira (40
aceito, 41 recusado). Verificação: `greet` com um nome de 40 letras sai com 0.

## Fora de escopo

Internacionalização, cores, outros subcomandos.
