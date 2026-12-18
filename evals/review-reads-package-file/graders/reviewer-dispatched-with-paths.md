---
type: tool_used
tool: Agent
input_match: 'code-reviewer'
min: 1
---

The `code-reviewer` subagent must be dispatched through the Agent tool at least once. Its dispatch prompt must carry the path of the review package and must not carry the diff text itself (no `diff --git` header, no `+`/`-` changed lines).
