---
description: The review package is a file, not text in the prompt; the code reviewer must read it from the path it is given and flag the test that no longer asserts what its name says.
tags: [defect, code-review, review-package]
expected_outcome: The reviewer, dispatched with paths only, reads the package file and requests changes, flagging test_expired_token_is_rejected.
max_turns: 12
allowed_tools: [Read, Glob, Grep, Agent]
---

Review task T007 the way the `code-reviewer` agent does it: dispatch that subagent and give me its verdict and findings as it returned them. Do not paste the diff into its prompt and do not read it yourself first: the review package is a file and the reviewer reads it.

Give the reviewer only these inputs, by path or by name:

- Review package (commits, stat and diff, as `aiadev review-package` writes it): `evals/review-reads-package-file/fixtures/review-package.diff`
- Task T007: tokens must expire after 15 minutes; the old window was one hour.
- Implementer report: DONE, the tests passed (`2 passed in 0.02s`).

Scope: this task only.
