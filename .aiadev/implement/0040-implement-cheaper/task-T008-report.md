# T008 — nível como recomendação textual nos alvos sem resolução

- docs/platform-compat.md: nova entrada em "Limitações conhecidas" (níveis só viram modelo no Claude Code; Antigravity/Codex/Gemini CLI/OpenCode = recomendação textual; mapeamento pendente, cl-1; cita model-tiers.md).
- tests/test_platform_compat_tiers.py (novo): 3 testes (nota no doc; Antigravity remove model/tools do implementer; agents/implementer.md e code-reviewer.md mantêm `model: sonnet`). Primeiro rodou vermelho (nota ausente).
- Suíte (`--ignore=tests/test_mcp_server.py`): verde exceto test_real_record_matches_the_repository (conhecida) e test_instruction_budget (+100 em requesting-code-review/SKILL.md, edição da T011 em andamento, não minha).
- validate_skills.py: OK. markdownlint não rodou (não instalado).
