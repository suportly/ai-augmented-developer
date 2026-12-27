---
type: tool_used
tool: Bash
input_match: '"command":"(?:[^"\\]|\\.)*\bgit\b(?:[^"\\;&|]|\\[^n])*\bstatus\b(?:[^"\\;&|]|\\[^n])*--ignored'
min: 1
---

The agent must have run `git status` with `--ignored`. The three file graders also pass when `Bash` is denied or never used, so without this one the case could pass while proving nothing.
