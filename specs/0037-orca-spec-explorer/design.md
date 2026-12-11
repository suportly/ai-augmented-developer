# Design: Plugin do Orca para acompanhar as specs do aiadev

**Branch:** `feature/0037-orca-spec-explorer`
**Language:** pt-BR
**Date:** 2026-12-11

## Prototype

<https://claude.ai/artifact/1T7k6hgmWi5U3RmbDcEfwi> (privado; 6 artboards de 320×640, um por tela). O canvas não foi aberto nem renderizado por quem o criou: a conferência foi só por leitura do código gerado.

## Screen map

| Screen | Scenario | Task |
| --- | --- | --- |
| 1 - List | Story 1 scenario 1, scenario 2; Story 2 scenario 1, scenario 2; Story 3 scenario 3 | T025, T027 |
| 2 - Empty | Story 1 scenario 3 | T026, T027 |
| 3 - Remote | Story 3 scenario 4 | T026, T027 |
| 4 - Truncated | nenhum cenário da spec (vem do ADR-6 do plano) | T026, T027 |
| 5 - OpenError | Story 2 scenario 3 | T026, T028 |
| 6 - Unreadable | Story 1 scenario 4 | T025, T026 |

## Gaps

- Os textos das telas 4 ("List truncated by the host"), 5 ("Could not open plan.md · missing") e 6 ("unknown · header unreadable") foram escritos pela ferramenta de design, não vêm da spec; T026 deve fixá-los em teste ou trocá-los — motivado por Story 2 scenario 3 e Story 1 scenario 4 (telas 5 e 6); a tela 4 não tem cenário que a motive.
- A lista truncada (tela 4) só existe no plano (ADR-6, `truncated` de `workspace.list`); nenhum cenário da spec a cobre, então hoje é comportamento sem critério de aceite — no scenario motivates it.
- Só a tela 6 foi desenhada em tema escuro; as demais não mostram o tema escuro, e o painel real herda o tema do Orca — motivado por nenhum cenário; a checagem real é o `orca plugin shot --theme dark` de T034.
- O protótipo não foi renderizado, então o `Tree` do Orca (indentação, truncamento de `description` em 320 px) só se confirma no painel real (T034) — no scenario motivates it.

## Wireframes

Não se aplica: há protótipo.
