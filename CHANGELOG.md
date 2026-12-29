# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.32.0] - 2026-12-29

### Added

- Spec **0039 — orca-task-list**. The Orca plugin lists the tasks of each open spec with a status icon
  and the status as text. It ships in plugin version `0.2.0`; details in `orca-plugin/CHANGELOG.md`.
- Spec **0041 — upstream adoptions**, adapted from ECC and superpowers (see `CREDITS.md`).
- `aiadev review log` records a reviewer answer and its findings for a named feature;
  `aiadev review mark` records a person's decision about one finding.
- The 0041 skill texts call `aiadev review` and `aiadev tasks check`, which older releases do not have.
  Upgrade the `aiadev` CLI together with the plugin or the synced skills; "No such command" means the CLI is older.
- `aiadev tasks check` compares a task's `Files` with the files it is about to deliver. It exits 0
  when clean or with warnings only, 1 on invalid input and 3 on a new conflict with a pending task.
  It also warns about unreadable `Files` lines of other unfinished tasks and about staged paths that
  `aiadev tasks done` would refuse.
- Deferred and contested findings go to `specs/<slug>/.review-findings.jsonl`. It is committed
  with the feature (`aiadev tasks done` takes it, with the review log, unless git ignores it), so
  in a public repository the findings are public once pushed. The same text at two lines of a file
  counts as two findings.
- `aiadev preflight finishing-a-branch` lists open deferred findings, the discarded count and the
  contested ones a person decided; the skill adds them to the PR body. An unreadable
  `.review-findings.jsonl` aborts it.
- `finishing-a-branch` cleanup: with modified, untracked or ignored files in the worktree (bar
  `.aiadev/` and named caches), it asks and removes nothing without an answer. It deletes branches
  on its own only after confirming the merge of the same commit, else it asks. These are
  instructions to the agent, not a CLI guard.
- A finding can be contested with evidence (`CONTESTED` line); the reviewer withdraws or keeps it.
  A kept one contested again with new evidence goes to a person, who may overrule the reviewer: the
  task can then close without the reviewer's `APPROVED`.
- The code reviewer has criteria for silent failures and tests that cannot fail.
- The plan lists `Uncovered inputs` (up to five) and each task declares `Interfaces`.
- `systematic-debugging` gets `references/hard-cases.md`: distant origin, flaky wait, leftover state.
- Eval cases `defect-swallowed-error`, `defect-tautological-test` and `finishing-keeps-uncommitted`.
  They are recorded at 5, 4 and 5 of 5, and pass only if the agent read the matching reference. The
  defects were also caught without that text, so they do not show that the text improves a review.
  `scripts/evals_record.py` now requires
  Claude Code 2.1.299 or later.
- `aiadev preflight implement` now compares the files each task declares (spec **0040**). It BLOCKS two
  tasks that `modify` the same file without a `Depends on` between them, direct or transitive, and only
  warns about other shared files, unreadable `Files` lines and unknown dependencies. 12 of the existing
  specs in this repository would now be blocked if `implement` ran on them again (0016 joins the
  list because of the `Files` reader change below); `AIADEV_PREFLIGHT=warn`
  downgrades the block to a warning. The idea is adapted from
  [obra/superpowers](https://github.com/obra/superpowers) v7.1.0 (MIT, commit `522986d`; see `CREDITS.md`).
- Benchmark: `benchmark_pairs.py` gets a third rule (orchestrator turns per task), and two larger
  micro-features join `docs/benchmark-0030/`. `derive_log.py` now keeps every verdict of a resumed
  reviewer; before, a first rejection could disappear.
- `scripts/evals_record.py` passes `--scaffold`, so an eval case can bring its own files.

### Changed

- `aiadev install` and `aiadev sync` add `.aiadev/review.yaml`, the local review verdict, to the project's
  `.gitignore`. Without it, `git worktree remove` refused a clean worktree.
- `implement` no longer adds a `Co-Authored-By` trailer to commits unless the project's rules ask for it.
  The always-loaded pipeline text grows from 12640 to 12657 tokens for this sentence.
- **API behaviour change:** `append_review_entry` takes `feature`. Without it, and with more than
  one directory under `specs/`, it now raises instead of writing to the first one. The review gate
  calls `aiadev review log`; run `aiadev sync` to update installed skills.
- `implement` runs `aiadev tasks check` before review (before `tasks done` for prose tasks). Exit 3
  blocks review and close until `Depends on` is declared, exit 1 must be fixed and rerun, warnings
  go to the reviewer.
- The `Files` reader accepts several backticked paths and a trailing note on one line. Unreadable lines in this
  repository's specs drop from 165 to 18. Paths written after a note on the line are ignored without
  a warning.
- The `Files` reader accepts a path with spaces when it is in double quotes inside the backticks:
  `` `"docs/my file.md"` ``. Without the quotes the line is still reported as unreadable, because it may
  be a command or two paths, and `aiadev tasks check` now says how to write it. The task context
  uses the same reader, so it also includes lines with several paths or a note.
- The optional graph-provider section of `requesting-code-review` moved to
  `references/graph-provider.md`.
- With the 0041 text, the default pipeline path grows from 12657 to 12957 tokens, the limit set by the spec,
  measured by `scripts/instruction_budget.py`. The benefits were not measured.
- The six earlier eval cases changed (they now deny `Bash`) and were recorded again: 5 of 5 each.

### Fixed

- Claude Code plugin: 14 of the 16 commands shared a name with a skill. In the case we observed
  (`finishing-a-branch`, Claude Code 2.1.355) the command, a short stub, ran and `SKILL.md` was never
  loaded. The plugin manifest now lists only `lang` and `sync`; the other slash names stay and open the
  skill itself, without the stub's argument hint and pre-approved tools. Projects set up with `aiadev install` keep every command under `aia:`.

- Claude Code plugin: the `code-reviewer` agent looked for the `requesting-code-review` references in
  the project and never found them. It now gets the plugin path from `${CLAUDE_PLUGIN_ROOT}`.

### Not shipped

- Spec 0040 set out to make `implement` cheaper with file-based review packages, a round-based fix loop,
  model tiers and task batches. Two paid rounds of 5 pairs **failed** the acceptance rules (median cost
  ratio 1.14, then 1.05; turns per task 1.20, then 1.15; first-pass approval down in both), so none of it
  ships and the `implement` flow stays as in 0.31.0. The rounds measured the set, not each mechanism.
  See `docs/benchmark-0030.md`.

## [0.31.0] - 2026-12-12

### Added

- Spec **0037 — orca-spec-explorer**. A new plugin for [Orca](https://github.com/stablyai/orca) in
  `orca-plugin/`: a read-only **Specs** panel that lists the `specs/NNNN-*` pipeline state of the
  focused project, grouped by worktree, and opens `spec.md`, `plan.md` or `tasks.md` in an Orca editor
  tab. It reuses the parsers of the VS Code Spec Explorer, has its own catalog file and its own CI
  workflow, and requests `workspace:read` and `workspace:write`. Its manifest version `0.1.0` is its
  first version; the route exercised in Orca is loading it for local development with
  `orca plugin dev load orca-plugin`, and installing it from the Orca catalog is not yet exercised.
  `CREDITS.md` credits `stablyai/orca` (MIT, Lovecast Inc.) for the scaffold and the official
  catalog's `validate-catalog.yml` for the CI structure. The plugin's own history is in
  `orca-plugin/CHANGELOG.md`.

- Spec **0038 — post-radar-evolution**, Story 1. A new install target,
  `antigravity` (`aiadev install --platform antigravity`, also kept in step by
  `aiadev sync`): skills, agents and rules go to `.agents/skills|agents|rules`,
  the MCP configuration to `.agents/mcp_config.json`, and the project
  instructions to a root `AGENTS.md`. The target has no commands directory, so
  the commands role is skipped (a new optional handler hook, `role_supported`).
  A second optional hook, `install_notes()`, lets a target declare limits of
  the host agent; `aiadev install` and `aiadev sync` print them (OpenCode 3,
  Cursor 1, Gemini 1, Antigravity 3). New `docs/platform-compat.md`: one row per
  target with the agent version, the date, what was exercised and the evidence.
  Codex, Cursor and Antigravity were not checked on the real agent (the new
  Antigravity target follows the official documentation and is covered by
  install tests); Claude Code and Gemini CLI are partial.
- Spec 0038, Story 2. A deterministic lint of `spec.md` and `plan.md`
  (`src/aiadev/spec_lint.py`) run by the preflight; see Changed for what aborts.
  A vague-qualifier warning (never an abort) flags words such as "fast" or
  "easy" in a success criterion or a scenario sentence that carries no number.
  The list is per language in `templates/lint/vague-qualifiers.toml` and a
  project replaces it with `[lint.vague_qualifiers]` in `_aiadev/team.toml`
  (see `docs/customization.md`).
- Spec 0038, Story 3. A behaviour-eval suite under `evals/`: six cases (four
  skill-trigger cases, two reviewer defect-detection cases) and
  `evals/coverage.yaml`, which binds each case to the files it exercises and a
  minimum `k` of `n` passing runs. `python scripts/evals_check.py --check` is
  deterministic (no agent, no network) and runs in CI as the job
  `evals-record-check`: it fails when `evals/record.json` is missing, when a
  covered file or a case file changed since the recording, or when a recorded
  `k` is below the minimum. `scripts/evals_record.py` makes the recording; it is
  paid usage (`claude plugin eval`, `n` of at least 5, default cost cap 15 USD,
  the script always passes `--no-publish`, so the report stays off claude.ai), is run by the maintainer, and
  never writes a partial record. The first recording (Claude Code 2.1.346)
  observed 5 of 5 in every case, so each minimum is 4 of 5.

### Changed

- **Behaviour change in `aiadev preflight plan` and `aiadev preflight tasks`.**
  Both now abort on content the earlier versions let through. `preflight plan`
  aborts when a required section of `spec.md` is empty or still the template
  text, when a user story has fewer than 3 acceptance scenarios, or when a
  scenario lacks Given, When and Then in that order (Dado, Quando and Então are
  accepted). `preflight tasks` aborts when a required section of `plan.md` is
  empty or still the template text, when a Constitution Check row has an empty
  or template Status, or when the Constitution Check marks no article. An
  existing project whose specs or plans were approved under the old rules may
  now be stopped. While you fix the spec or the plan, run with
  `AIADEV_PREFLIGHT=warn`: it downgrades every preflight abort, these
  included, to a warning.
- `aiadev sync` without `--platform` now detects the Antigravity target from
  `.agents/skills/` when none of `.claude`, `.cursor`, `.codex`, `.opencode`
  and `.gemini` exists in the project. Before, that case was an error asking for
  `--platform`. `.agents/` is shared with other agents, so it is only consulted
  in that case: a project with one of those directories keeps its target, and
  one with several still needs `--platform`.
- Spec 0032 (`specs/0032-find-skills/spec.md`) had a scenario with no When clause; the
  wording was completed so it passes the new lint. Wording only.

### Fixed

- OpenCode: agents are now written without the `tools` field. OpenCode 1.18.30
  refused the whole configuration when an agent carried it. As a consequence
  the reviewer agents are not restricted to read-only tools on OpenCode; the
  install prints a note that says so.
- Claude Code plugin manifest: `.claude-plugin/plugin.json` declared `agents`
  as the directory `./agents/`, which Claude Code 2.1.346 rejects (its own
  validator says the value must end in `.md`). The manifest now lists each
  `agents/*.md` file, and `aiadev manifests --check` derives that list.

## [0.30.0] - 2026-11-06

### Changed

- Spec **0035 — frontend-design-attribution**. The `frontend-design` skill of the
  `django-drf-react` preset now credits its real origin, `anthropics/skills`
  (Apache-2.0), instead of the wrong "Strivex" label: the folder carries the
  upstream `LICENSE.txt`, the `license` field states the modification, and
  `CREDITS.md` has an entry. The installer now copies a skill's `LICENSE.txt`
  next to its `SKILL.md`, so consumer projects receive it. The skill body was
  trimmed to leave headroom under the token ceiling.

## [0.29.0] - 2026-11-06

### Changed

- Spec **0034 — frontend-design-quality**. The `frontend-design` skill of the
  `django-drf-react` preset now asks for an art direction record (at most 6
  lines: style, typography, palette and the reason for each) before any
  component, a browser check that captures the success, empty, error and
  loading states (and does not call the screen done when no browser is
  available), and an audit of 8 named signals of generic interface before
  delivery. The final checklist requires a capture of each state. Original text,
  nothing copied from third-party projects. The instruction budget is unchanged
  (the skill `description` is the same).

### Known limitations

- The skill still carries the inherited `license: Adapted from Strivex` line
  with no `LICENSE.txt` and no `CREDITS.md` entry (Art. VII); regularizing it
  is a named follow-up, out of scope here.

## [0.28.0] - 2026-10-29

### Added

- Spec **0033 — design-step**. A new optional step `/aia:design` between `tasks`
  and `implement`, for specs that declare `**UI:** yes` (a new header line in the
  spec template). The `design` skill picks the interface tasks (the user confirms
  the list), writes a brief with screen content only (no file paths, commit
  hashes, task ids or internal module names), asks for confirmation, and creates
  a private prototype in Claude Design through a `design: <slug>` subagent, then
  records the link, the screen map and the gaps in `design.md`. Gaps become
  tasks only after approval. Without the `Artifact` tool it writes markdown
  wireframes. `aiadev next` recommends `/aia:design` when the spec declares UI,
  tasks exist, none is done and `design.md` is missing; `aiadev preflight implement`
  only warns (not blocking). `aiadev metrics --tokens` has a new `design` role.

### Changed

- The instruction budget ceilings rise by the measured cost: listings of the
  new skill (31) and command (24) in each preset, plus 16 tokens for the new
  spec header line on the pipeline path. Reasons are in
  `docs/instruction-budget.json`.

### Known limitations

- The `**UI:**` value is filled from the comment in the spec template; the
  `specify` skill has no instruction of its own for it (kept off the pipeline
  path to save tokens), so a UI feature can be left at the default `no`.
- `templates/design-template.md` is not installed in consumer projects, like
  the other templates; `aiadev preflight design` reports `template: null` there.
- `aiadev preflight --all` warns about every older UI feature that has tasks and
  no `design.md`, even finished ones (not blocking).

## [0.27.0] - 2026-10-28

### Added

- Spec **0032 — find-skills**. A new `find-skills` skill ships with every preset
  (it lives in the core `skills/`, which the installer copies in full): it helps
  the agent find an existing installable skill before building a capability from
  scratch. It only recommends: it never installs, never uses `-y`, vets each
  candidate (install count, source repository), reads the candidate's `SKILL.md`
  before any install and keeps the search query free of project data. Attribution
  in `CREDITS.md`.

### Changed

- The instruction budget ceiling rises by the cost of the new skill: the
  `skills` ceiling of `lean` and `django-drf-react` by 33 tokens and their
  `total` ceiling by 7, with the reason recorded in
  `docs/instruction-budget.json`. The pipeline path does not change.

## [0.26.0] - 2026-10-15

### Added

- Spec **0031 — context-hygiene**. `aiadev metrics --tokens` now reports the
  distribution of requests and tokens by context size (the band keys
  `<50k`, `50k-150k`, `150k-200k` and `>200k`), for all requests and for the main thread only, plus
  the three costliest sessions, the share per model and the subagents' share
  of the total. The JSON output gains the keys `context_distribution`,
  `top_sessions`, `model_shares`, `subagent_share` and `unclassified_share`;
  no existing key changed.
- `aiadev next` and `aiadev tasks done` print a `context:` line (context size
  of the current session's last request) and a `checkpoint:` line that warns
  above 150k tokens. The threshold is tunable with `AIADEV_CONTEXT_WARN`. Only
  the tail of the local transcript is read; nothing is written or sent.
- A `doc-review` role for document reviewers (the `description` convention
  `doc-review: spec|plan <slug>`, now in `specify` and `plan`), and a warning
  when more than 30% of subagent cost is unclassified.
- A bundled `implementer` agent (`agents/implementer.md`, `model: sonnet`,
  no `tools:` restriction).

  **Why:** cost grows with context size times turns, and nothing showed the
  user when a session had become expensive or where the cost went.

### Changed

- `implement` dispatches the implementer through the new agent, and the
  skill's prompt carries only the task fields; the test-first flow and the
  status list moved into the agent. The measured pipeline path dropped from
  12715 (0.25.0) to 12624 (`python3 scripts/instruction_budget.py`,
  `path:total`).
- `agents/code-reviewer.md` now carries the conformance and quality checklists
  in full (part of them used to live in the skill's prompt).
- `plan` no longer says "Do not enumerate tasks" and no longer ends with a
  "Report in 3-5 lines" step, and `specify` no longer mentions
  `aiadev init --feature`; the text was trimmed to pay for the `doc-review:`
  dispatch convention without raising any instruction budget.
- `slug_for` (the transcript directory name) now replaces every
  non-alphanumeric character with `-`, as Claude Code does; projects whose path
  has dots (for example Claude Code worktrees under `.claude/worktrees/`) were
  silently skipped by `aiadev metrics --tokens` before.
- The `context:` line ignores the zero-usage `<synthetic>` line Claude Code
  writes after an interrupt, so a long session that was just interrupted still
  shows its real context and the `checkpoint:` warning.

### Breaking

- `implement` now dispatches the bundled `implementer` agent. A project that
  already has its own `.claude/agents/implementer.md` (or the equivalent on
  another platform) keeps it: `aiadev sync` reports a file conflict, and the
  skill's prompt no longer carries the test-first flow and the status list.
  Rename your agent, or run `aiadev sync --force` to take the bundled one. A
  project that has not run `aiadev sync` yet has no `implementer` agent until
  it does.
- On OpenCode the bundled agents carry `model: sonnet`, which OpenCode does not
  resolve as a model id (the reviewers already had this); fixing the OpenCode
  agent format is a follow-up.

## [0.25.0] - 2026-10-14

### Added

- Spec **0023 — product-context**. A new **`product` skill** (`/aia:product`)
  bootstraps or updates `specs/_product/{mission,tech-stack,roadmap}.md` by
  cited inference from the repository (README, package files, agent files and
  rules, the `aiadev:auto-stack` block): every claim it cannot support is left as a
  `[NEEDS CLARIFICATION]` marker instead of invented, and secret files
  (`.env`, credentials, keys) are never read. Three new templates —
  `templates/mission-template.md`, `templates/tech-stack-template.md`,
  `templates/roadmap-template.md` — give the artifacts a canonical shape.
  `specify` now reads `mission.md` and `roadmap.md` when they exist: it cites
  the matching roadmap item (`R<NNN>`) in the spec's Traceability section and
  pauses for human input when the demand conflicts with a stated
  out-of-scope boundary in the mission instead of silently proceeding.
  `plan` now reads `tech-stack.md` to fill *Technical context*; a deviation
  from the declared stack becomes an ADR, and a divergence between
  `tech-stack.md` and the auto-detected `aiadev:auto-stack` block is
  listed citing both sides, never resolved automatically. The quick reference
  lists `product` before `specify`, reflecting its place at the front of the
  pipeline. The course "Spec-Driven Development with Coding Agents"
  (DeepLearning.AI, with JetBrains) inspired the underlying idea; see
  `CREDITS.md` — only the idea was adapted, the skill and templates were
  written from scratch.

  **Why:** product context — what the product is for, what stack it's built
  on, what's next — lived only in conversation history. Every `specify` and
  every `plan` re-derived it from scratch, with no guarantee two runs agreed,
  and no durable place to correct a wrong inference once made.

- Spec **0030 — lean-pipeline**. Measurement, engine and pipeline additions
  that make the framework cheaper to run per task:
  - `aiadev metrics --tokens` reports token use per session with deduplication
    by `message.id`, includes subagent transcripts and breaks cost down by role.
  - `scripts/instruction_budget.py` measures the instruction text of skills,
    agents, rules and templates and the path of the pipeline; the ratchet in
    `docs/instruction-budget.json` and `docs/pipeline-path.yaml` only lets the
    ceiling go down (`--check` fails when it goes up).
  - The install engine (`aiadev sync` / `aiadev install`) installs a skill's
    `references/` directory and removes files the framework no longer
    distributes, following the hash rule (files edited by the consumer are
    kept) and limited to the current platform.
  - `aiadev preflight --format json`, scenario-to-task coverage and a
    checklist gate in `aiadev preflight implement`.
  - `aiadev tasks done` marks a task as finished in `tasks.md`; `aiadev next`
    prints the next pipeline step for the current feature.
  - `spec.md` accepts an optional `## Assumptions` section, with a ceiling of
    3 `[NEEDS CLARIFICATION]` markers and 5 questions per `clarify` round.
  - One reviewer per task instead of a fixed pair.
  - `scripts/benchmark_pairs.py`, the harness for before/after benchmark
    pairs (`docs/benchmark-0030.md`).

  **Why:** the pipeline text grew without a measure; every skill invocation
  paid for instructions the task did not need, and cost per task was not
  observable.

  **Benchmark:** 10 real pairs (20 `claude -p` sessions, before = `cc072ef`,
  after = this branch) on a 3-task micro-feature; see `docs/benchmark-0030.md`.
  Round 1 (free task decomposition) FAILED the acceptance rule: median cost
  ratio 1.17, first-pass approval +14 pp. Round 2 (fixed 3-task decomposition,
  run after seeing round 1) PASSED: median ratio 0.85, first-pass +20 pp. Both
  are reported; variance between pairs is large and the review-log was mostly
  not written in either arm, so first-pass comes from a log derived from the
  reviewer transcripts. All 20 runs delivered a working `greet` command.

### Changed

- `implement` and `requesting-code-review` are split into a core `SKILL.md`
  plus `references/` loaded on demand.
- The Django / Celery / React / MUI / Expo stack content moved from the
  generic skills to `presets/django-drf-react` (`references/stack.md`);
  `frontend-design` is now provided by that preset.
- Rules declare `paths:` so they load only when matching files are touched.
- The constitution's Rationale and Amendment sections moved to skill
  references.
- Measured reduction of instruction text (chars/4): preset `lean` 5115 to 2921
  tokens (-42.9%), pipeline path 21717 to 12715 tokens (-41.5%).

### Removed

- `terse-mode`: the rule, its schema, configuration and tests. `aiadev sync`
  warns when it finds `aiadev.terseMode` or `AIADEV_TERSE`, and the key is
  ignored.
- The `help` skill (use `aiadev next`) and the `using-ai-augmented-developer`
  skill.
- `review-context.md`.
- The "Announce at start" ritual in skills.

### Breaking

- Preset `lean` no longer ships `frontend-design` nor the stack content; both
  remain available in `django-drf-react`. Consumers of `lean` that relied on
  them must switch preset or add the content themselves.
- `/aia:help` is gone; use `aiadev next`. `using-ai-augmented-developer` is
  gone as well.
- `aiadev preflight implement` now blocks on two new gates: scenario-to-task
  coverage (every spec scenario must appear in a task's `**Spec scenarios:**`
  line, and every task must cite one) and checklists (a FAIL check with no
  owner task). A `tasks.md` with no `Spec scenarios` line at all (legacy
  template) only warns once and skips coverage. A feature that predates the
  gate can be exempted in `docs/coverage-exceptions.yaml` of the consumer
  project, a YAML map of `<feature-dir>: <reason>`, e.g.
  `0012-billing: legado anterior à linha Spec scenarios`. `AIADEV_PREFLIGHT=warn`
  downgrades every pre-flight issue, these included, to a non-aborting warning.

## [0.24.0] - 2026-09-16

### Removed

- `smart-mcp-proxy` 0.4.0: the local-model path is gone. `ollamaGenerate`,
  `summarizeLog`, `summarizeDiff`, `cleanSummary`, `describeOllamaError`, the
  `smart_git_diff` tool, the `SMART_MCP_MODE` switch, every `OLLAMA_*` variable
  and the `axios` dependency were removed; the package now has no network
  access and two runtime dependencies. Condensation is a verbatim
  `ERROR SIGNATURES` block (error lines with the nearest project `file:line`)
  plus a head/tail `EXCERPT`, with the existing size guards.

  **Why:** BENCHMARK.md measured the model at the same 6/6 accuracy as this
  path while costing ~4 s per call, and it invented content twice in live use.
  Two independent studies of an equivalent tool (JetBrains, 425 billed trials,
  +7.6% cost at low effort, p=0.004, turns +13.8%; Quesma, 1,740 attempts,
  +1% to +17% per task) found that condensing tool output *raises* cost per
  task, because terminal output is a small share of input, prompt caching
  already prices re-reads at 1/10–1/30, and any extra turn erases the saving.
  Keeping a code path that the evidence does not support is a liability.

  The `requesting-code-review` skill loses its diff-summary section, and
  `tests/test_token_economy_preset.py` gains a guard against reintroducing a
  model backend. Whether the remaining deterministic path earns its keep is
  the open question the next experiment measures — on cost per completed task
  and turn count, never on "tokens saved".

## [0.23.4] - 2026-09-16

### Changed

- `smart-mcp-proxy` 0.3.0: the deterministic mode is now the **default**;
  the local Ollama model is opt-in with `SMART_MCP_MODE=model`. The benchmark
  (BENCHMARK.md, "Modelo local vs. modo determinístico") showed both at 6/6
  accuracy with equal input tokens, the deterministic mode 31% faster and
  without the invented-content risk observed live. No model is required
  anymore; the `token-economy` preset, catalog and docs say so. Tool
  descriptions and the ready line report the active mode.

### Added

- `smart-mcp-proxy`: `SMART_MCP_MODE=deterministic` never calls the local
  model; long output is condensed with the error signatures plus a
  head/tail excerpt, under a neutral header. Added to measure what the
  model contributes on top of the deterministic blocks.

### Fixed

- `smart-bash-hook`: dumping a captured log (`cat build.log`,
  `tail -200 x.output`, `.log`/`.out`/`.output`/`.err`) is condensed like any
  other log instead of passing through as content. Found because the
  benchmark fixtures are delivered with `cat case1.txt` and the 0.23.3
  pass-through rule left them uncondensed.

## [0.23.3] - 2026-09-15

### Fixed

- `smart-mcp-proxy`: the envelope size guard added in 0.2.1 compared only the
  body built by `condense()`; the CLI then prepended the command echo and
  appended the status line, so a 2,067-char output was still delivered as
  2,067 chars of envelope (seen live right after 0.23.2). The guard now
  takes the caller's wrapper size into account, for the CLI and the MCP
  server alike. Two new tests.
- `smart-bash-hook` no longer routes content dumps through the compressor.
  Seen live: `cat specs/.../tasks.md` (22,707 chars) came back as 2,061
  chars of invented lines and the agent re-read the whole file with `Read`
  four seconds later, so the call cost 6 s and saved nothing; a chain of
  `sed -n` excerpts from four files ending in a `grep` lost three of the
  four excerpts and the agent `Read` all four files. A command passes
  through untouched when any `;`/`&&` segment ends in `cat`, `head`,
  `tail`, `sed`, `less`, `jq` and the like, or when every segment is a
  plain listing (`ls`, `echo`, `pwd`…); a pipeline counts by the stage
  that produces its content (`pytest | cat` is still condensed, `| cat`
  only turns the pager off), and `git diff` / `git show` / `git blame`
  count as content. `SMART_BASH_PASSTHROUGH` extends the dump list.

## [0.23.2] - 2026-09-15

### Fixed

- `smart-mcp-proxy` 0.2.1: outputs just above the 2,000-char budget came back
  *larger* than the raw output. Observed on a live session: a 2,087-char grep
  listing was delivered as 2,278 chars, a 3,060-char one as 3,067, because the
  envelope (full command echo, header, a summary that re-emitted the listing,
  RAW TAIL) outgrew what it wrapped. `condense()` now returns the raw output
  verbatim whenever the built envelope is not smaller than it, and the CLI
  echoes at most 80 chars of the command instead of the whole chained
  command (400+ chars of duplication per call). Covered by three new tests.

## [0.23.1] - 2026-09-15

### Fixed

- `smart-bash-hook` did nothing when installed through `npm install -g`: the
  "run only when executed directly" guard compared `argv[1]` with the module
  URL textually, and npm bin entries are symlinks, so `main()` never ran and
  every Bash call passed through unfiltered (silently, by the hook's own
  failure-mode design). Real paths are compared now; a symlink test covers
  it. Direct `node dist/hook.js` invocation, used by the benchmark, was never
  affected. (#46)
- READMEs of the package and of the `token-economy` preset no longer suggest
  `npm install -g @aiadev/smart-mcp-proxy`: the package is not on the npm
  registry yet. The documented path is `npm run build && npm install -g .`
  from the repo folder, which makes the preset's `command: "smart-mcp-proxy"`
  and the hook snippets' `smart-bash-hook` resolve. (#46)

## [0.23.0] - 2026-09-15

Spec **0022 — smart-mcp-proxy-token-economy**. A local-model compressor for
long command output, shipped as a **separate npm package**
(`packages/smart-mcp-proxy`, `@aiadev/smart-mcp-proxy`) so the framework core
still implements no compressor (Article III; the Non-goal in
`docs/token-economy.md` is preserved).

### Added

- **`packages/smart-mcp-proxy`** — one core, three entry points:
  `smart-mcp-proxy` (MCP server with `smart_bash_execute` and
  `smart_git_diff`), `smart-bash` (CLI) and `smart-bash-hook` (Claude Code
  `PreToolUse` hook that routes the **native Bash tool** through the
  condenser). Output over 2000 chars is condensed by a local Ollama model
  (default `qwen2.5-coder:3b`) and always padded with deterministic blocks:
  `ERROR SIGNATURES` (grep of error-like lines with counts and the nearest
  project frame), `RAW TAIL` (last 8 lines verbatim) and an excerpt guard.
  Raw output is cached per call (`raw_id`). Without Ollama everything
  degrades to a truncated excerpt. `--allow` flag on the hook for Codex CLI
  (which applies rewrites only with `permissionDecision: allow`).
- **`token-economy` preset** (opt-in, experimental): declares the MCP server
  in `mcps.yaml` and ships the hook snippets for Claude Code
  (`hooks/claude-code-settings.snippet.json`) and Codex
  (`hooks/codex-hooks.snippet.json`). `aiadev install` still does not write
  `settings.json`; that merge is a documented follow-up.
- **`aiadev metrics --tokens`** — per-session token usage (input, cache
  creation, cache read, output) and characters returned per tool, read from
  the local Claude Code transcripts (`~/.claude/projects/<slug>/`); counts
  only, never message text. `--format json`, `--transcripts-dir`; exit 2
  when no transcripts.
- `requesting-code-review` gains an optional **Diff summary** step using
  `smart_git_diff`, with the same graceful-degradation clause as the graph
  provider step.

### Changed

- `docs/token-economy.md`: the compressor table cites the package and the
  hook example shows the real `smart-bash-hook` snippet.

### Evidence

- `packages/smart-mcp-proxy/BENCHMARK.md`: headless Claude Code
  (`claude-opus-5`) on 6 cases, three variants. Native Bash + hook returns
  83% fewer characters and costs 44% less than native Bash alone, at 6/6
  root-cause accuracy and 2 turns per case.

## [0.22.1] - 2026-07-31

### Fixed

- `aiadev learn`: align the `Proposal.target_file` contract with the
  `checklist:<category>` target introduced in 0021. The docstring still
  claimed the target is "always under `rules/`"; the regression test asserted
  `startswith("rules/")` and only passed because its reviewer happened to be
  unmapped — extending `_REVIEWER_CHECKLIST_CATEGORY` would have broken it for
  an unrelated reason; and the `--write` artifact labelled a category as
  "Arquivo-alvo" (target *file*), which `checklist:security` is not.
  Documentation, test assertion, and one output label only — **no behaviour
  change**. The cl-3 invariant (never `constitution.md`) is unchanged and
  still asserted. (#43)

## [0.22.0] - 2026-07-30

Spec **0021 — provider-followups-polish**. Closes the four small fast-follows
deferred by 0017–0020: (1) `plan` and `requesting-code-review` gain an
**optional blast-radius** section via the provider `impact` query, mirroring
the `analyze` step with the same graceful-degradation clause; (2) `aiadev learn`
proposals can target a **checklist category** through a conservative
reviewer→category map (`code-reviewer`→`security`), falling back to a `rules/`
file for unmapped reviewers (no regression); (3) the `knowledge-graph` preset
`mcps.yaml` gains a **commented, inert** LSP-provider example (parse stays
valid, active server unchanged); (4) `docs/token-economy.md` gains an
illustrative `PreToolUse` hook example, with the Non-goal preserved. All
additive/optional; no new dependency.

Spec **0020 — token-economy-checklist**. Adapts the token-economy idea behind
[`rtk-ai/rtk`](https://github.com/rtk-ai/rtk) and
[`headroomlabs-ai/headroom`](https://github.com/headroomlabs-ai/headroom) (see
`CREDITS.md`): a new **`token-economy` checklist category** (default items in
`templates/checklist-template.md`, registered in `skills/checklist/SKILL.md`)
gives a review lens for context bloat from **tool output** — orthogonal to
`terse-mode` (0009), which it references rather than duplicates. A new
`docs/token-economy.md` documents the **optional** path to wire an external
compressor (`rtk`/`headroom`) via a `PreToolUse` hook or MCP, with an explicit
Non-goal: the framework implements no compressor and adds no dependency
(Article III). A ready-made hook example / compressor preset is a documented
fast-follow.

Spec **0019 — lsp-graph-provider**. Adapts the idea behind
[`Piebald-AI/claude-code-lsps`](https://github.com/Piebald-AI/claude-code-lsps)
(see `CREDITS.md`) to **prove the spec-0017 knowledge-graph provider contract
is provider-agnostic**: a second conformance fake maps Language Server Protocol
operations (`references`/`callHierarchy` → `impact`, document/workspace symbols
→ `drift`, `textDocument/definition` → `provenance`) onto the same
`graph-provider.schema.json`, and a mapping doc
(`specs/0019-lsp-graph-provider/contracts/lsp-provider-mapping.md`) documents
the LSP→contract mapping plus the confidence taxonomy (resolved → `explicit`,
textual → `inferred`, multiple candidates → `ambiguous`). The
`knowledge-graph` preset README now names LSP as an alternative provider
(graphify stays the reference). Because the contract gains a second reference
implementation, the **0017 Article III waiver is annotated as weakened** (no
longer a single-caller abstraction). No runnable LSP adapter is in scope
(Article III) — this is a conformance proof plus documentation.

Spec **0018 — aiadev-learn**. Adapts the idea behind
[`headroomlabs-ai/headroom`](https://github.com/headroomlabs-ai/headroom)'s
`headroom learn` (see `CREDITS.md`): a new `aiadev learn` subcommand mines the
pipeline's own audit trail (`.review-log.jsonl`) for **recurring failure
patterns** — the same reviewer failing first pass across features, tasks that
keep needing rework — reusing the `aiadev metrics` primitives. Each
sufficiently-evidenced pattern carries a reviewable guidance proposal; a thin
trail is reported as "insufficient evidence" rather than asserted. The command
is **read-only by default**, local, and makes no network calls; reviewer prose
(the `note` field) stays out of output unless `--show-bodies` is passed
(Article VI). `--write` renders proposals to `specs/_learnings.md` only — never
the live guide files and never `constitution.md` (which keeps its amendment
process). Output has a stable JSON schema for CI (`--format json`) and a
`--since` window (default 90 days) mirroring `aiadev metrics`.

Spec **0017 — knowledge-graph-context-provider**. Adapts ideas from
[`Graphify-Labs/graphify`](https://github.com/Graphify-Labs/graphify) (see
`CREDITS.md`) to let the `analyze` skill ground its drift gaps in facts from
an **optional** knowledge-graph context provider instead of inference alone.
Introduces a generic provider contract (`impact`/`drift`/`provenance` queries
with an aiadev-canonical `explicit`/`inferred`/`ambiguous` confidence
vocabulary mapped from the provider's own taxonomy) at
`specs/0017-knowledge-graph-context-provider/contracts/graph-provider.schema.json`,
so graphify is one reference implementation behind an Article V boundary — not
a hardcoded dependency. The provider ships via an **opt-in, experimental
`knowledge-graph` preset** (its `mcps.yaml` declares the server and its
`rules/graph-facts.md` documents the citation rules), so no existing preset
gains a dependency; when no provider is configured `analyze` behaves exactly
as before (graceful degradation, Article VI privacy: local by default, LLM
backend opt-in). v1 wires the provider into `analyze` only; `plan`/review
blast-radius is a documented fast-follow.

## [0.21.0] - 2026-07-08

Spec **0016 — agent-skills-interop**. In December 2025 the Agent
Skills spec (agentskills.io, governed by the Agentic AI Foundation)
became an open standard adopted by Claude Code, Codex CLI, Cursor,
Gemini CLI, Copilot, and others — the same platforms `aiadev sync`
already targets. Four stories: this release aligns the framework's
skill frontmatter with that standard (Story 1) and closes the three
adjacent gaps surfaced by the same ecosystem review — conditional rule
loading, a canonical `AGENTS.md`, and generated plugin manifests
(Stories 2-4).

### Added

- **Frontmatter conformance with the open Agent Skills standard**
  (Story 1). Every `SKILL.md` (16 in the root catalog + 6 in
  `presets/django-drf-react/`) now uses only standard top-level fields
  (`name`, `description`, `license`, `compatibility`, `metadata`,
  `allowed-tools`) plus the two documented Claude Code runtime
  extensions (`disable-model-invocation`, `argument-hint` — cl-7). The
  5 proprietary aiadev pipeline fields (`version`, `inputs`, `outputs`,
  `requires`, `handoffs`) now nest under the single namespaced key
  `metadata.aiadev` instead of living at the top level (cl-1).
  `schemas/agent-skills.schema.json` vendors a snapshot of the open
  standard's conformance schema (snapshot dated 2025-12-18, cl-2) and
  `aiadev validate` runs dual validation — the vendored open-standard
  schema plus the internal `schemas/skill-frontmatter.schema.json` —
  with the same error severity as before; nothing became a warning.
  The old top-level shape is now a hard validation error (cl-5); `aiadev
  sync` auto-migrates skills already installed in a consumer project to
  the new shape with no manual intervention required (Story 1 sc4).
- **Conditional rule loading via `paths:`** (Story 2). Rule frontmatter
  may now declare an optional `paths:` (glob list); `aiadev sync`
  propagates the conditionality to every platform that supports it and
  falls back to the current always-loaded behaviour, without error,
  on platforms that don't. First (minimal) wave: `rules/testing.md`
  only (cl-6), with `paths: ["tests/**", "**/*.test.*", "**/*_test.*",
  "conftest.py"]`. Claude Code keeps the rule's `paths:` intact in
  `.claude/rules/testing.md`; Cursor translates it into the native
  `.mdc` `globs` field; platforms without conditional loading strip
  `paths:` and install the rule exactly as before. Rules without
  `paths:` are untouched — the feature is strictly opt-in per rule.
- **`AGENTS.md` as the sync-managed canonical agent file** (Story 3).
  `aiadev sync` now generates a single `AGENTS.md` at the project root;
  `CLAUDE.md` and `GEMINI.md` become thin wrappers (~3 lines) pointing
  at it instead of duplicating the generated content (cl-3). Every
  managed block (including the `<!-- aiadev:auto-stack -->` block)
  exists in exactly one physical file. Pre-existing manual content in a
  consumer's `CLAUDE.md`/`GEMINI.md` is preserved by the migration path
  and merged into `AGENTS.md`'s own managed block — see
  [docs/agent-skills-interop.md](docs/agent-skills-interop.md) for the
  full migration walkthrough, including the `.bak` backup the migration
  writes alongside each legacy agent file it rewrites.
- **`aiadev manifests --check|--write`** (Story 4). `.claude-plugin/plugin.json`,
  `.claude-plugin/marketplace.json`, and `.cursor-plugin/plugin.json`
  are now derived from `VERSION` + `pyproject.toml` + `presets/catalog.json`
  instead of hand-maintained. `--check` (the default) fails naming the
  file and the two diverging values when a manifest drifts from the
  derivation (e.g. a stale `version`); `--write` regenerates all three
  and is idempotent. Every `stable` preset in `presets/catalog.json`
  gets a corresponding entry in `marketplace.json` automatically (cl-4);
  `beta`/`experimental` presets are omitted until promoted. A new CI job
  (`manifests` in `.github/workflows/validate.yml`) runs
  `aiadev manifests --check` so no future release ships with an
  out-of-sync manifest like the `1.0.0` one this feature found and
  fixed.
- [docs/agent-skills-interop.md](docs/agent-skills-interop.md) —
  consolidated reference for all four stories: the `metadata.aiadev`
  namespace and migration, dual validation (with a worked error
  example), the per-platform `paths:` propagation table, the
  `AGENTS.md` canonical layout and legacy migration, and `aiadev
  manifests` usage.
- Attribution for the [Agent Skills open standard](https://agentskills.io)
  in `CREDITS.md` per Article VII.

## [0.20.0] - 2026-07-08

### Added

- **`aiadev metrics` subcommand** ([spec 0015](specs/0015-aiadev-metrics/spec.md))
  aggregating the audit trail produced by every pipeline run. Reads
  `.review-log.jsonl` (introduced by 0014), `tasks.md` statuses, spec
  headers, and `git log` to emit first-pass approval rate per
  reviewer, tasks with rework, post-cutoff coverage, `specify→merge`
  median, and unresolved-clarification counts. Two output formats:
  `text` (default) and `--format json` with stable `schema_version: 1`.
  Privacy by design — reviewer prose is off by default and only
  exposed via `--show-bodies` (cl-3). Single-repo MVP; cross-repo
  aggregation is deferred to a future spec (cl-2). Default time
  window is last 90 days (cl-4). Read-only, no network, no new
  abstractions beyond `MetricsReport`. See
  [docs/metrics.md](docs/metrics.md).

## [0.19.0] - 2026-05-13

Spec **0014 — bmad-inspired-evolutions**. Comparative analysis with
`bmad-code-org/BMAD-METHOD` v6.6.0 inspired four additive evolutions:
opt-in per-task context composition, a 3-tier TOML customization
resolver, a zero-findings-halt rule for reviewer subagents, and a
state-aware `help` surface. Every change is opt-in or backwards
compatible — existing pipelines run byte-for-byte unchanged.

### Added

- **`task-context` skill** (`skills/task-context/SKILL.md`) and
  template (`templates/task-context-template.md`) producing a
  per-task context file at `specs/<branch>/task-context/<TID>-<slug>.md`
  before each implementer dispatch. Slices the spec acceptance
  scenarios, the plan task block, and ≤ 40-line excerpts of the
  files to modify, plus a TDD checklist and a pointer back to the
  previous task context. Staleness check via `mtime` vs the last
  `git log` of the referenced files. Opt-in via preset.yaml
  `task_context: true` (enabled by default in
  `presets/django-drf-react/`) or the new
  `aiadev preflight implement --task-context` flag. When inactive,
  the existing inline implementer prompt is preserved byte-for-byte.
  (specs/0014 Story 1)
- **3-tier customization resolver** (`src/aiadev/customization.py`)
  merging skill `customize.toml` (base) → `_aiadev/team.toml`
  (committed) → `_aiadev/user.toml` (gitignored). Scalars follow
  layer precedence; tables deep-merge; arrays of tables match by
  `code` / `id` and replace-or-append; parse errors abort with
  `ERROR: <path> line <N>: <parse-error>`. Performance budget
  ≤ 50 ms for typical merges. (specs/0014 Story 2)
- **Zero-findings-halt rule** for the three reviewer subagents
  (`code-reviewer`, `spec-document-reviewer`, `plan-document-reviewer`):
  APPROVED on a non-trivial change (> 10 LOC after
  `.md/.json/.lock/.toml/docs/` exclusions, or any spec/plan
  creation) MUST include a `### Why no issues` block with ≥ 3
  citable verifications. The orchestrator re-dispatches the
  reviewer with reinforced adversarial framing on violation
  (hard limit 2 re-dispatches per reviewer per task). New
  `src/aiadev/review_log.py` provides the non-trivial detector
  and JSONL log at `specs/<branch>/.review-log.jsonl`; new
  `aiadev preflight requesting-code-review --feature <slug>`
  validator gates `requesting-code-review` and
  `finishing-a-branch`. (specs/0014 Story 3)
- **State-aware `help` skill** prepends a `Próximo passo: <command>`
  line by inspecting `specs/<branch>/` via the new
  `aiadev.pipeline_state.recommend_next_command(workspace_path) -> dict`
  helper. The `--plain` flag and the `AIADEV_HELP_PLAIN=1` env
  preserve the legacy verbatim output byte-for-byte. Performance
  budget ≤ 200 ms across a 50-spec workspace. (specs/0014 Story 4)
- **`🟢 verification` variant** in `schemas/terse-output.schema.json`
  for terse-mode reviewer "Why no issues" lines. Existing
  `🔴`/`🟡`/`🟢` (nit) variants remain valid.
- **`aiadev install`** now emits `_aiadev/team.toml` (commit-ready,
  with a header explaining the merge rules) and adds
  `_aiadev/user.toml` to the project's `.gitignore` when
  `--scope project`. Idempotent across re-installs.
- **`docs/customization.md`** documents the 3-tier resolver merge
  rules with three worked examples (override of a skill menu, of
  an agent's `principles[]` array, and of a scalar `default_model`).
- Comparative analysis with `bmad-code-org/BMAD-METHOD` v6.6.0
  inspired this feature — see [CREDITS.md](./CREDITS.md).

### Fixed

- **VS Code extension parser** (released as `aiadev-spec-explorer`
  0.0.11): `parser/tasks.ts` now accepts paragraph-style task
  fields without the leading `- ` list bullet. Real trigger:
  nzr-kdp specs `032-shop-print-order-lifecycle` (17 tasks) and
  `034-shop-public-checkout-overhaul` (41 tasks) wrote each task
  block as `**Status**: done` (paragraph form, every field on its
  own line). The previous regex required the leading `- `, so all
  58 tasks rendered as `?` instead of green checks. Canonical
  `- **Status:** done` keeps working unchanged. The Python parser
  in `src/aiadev/tasks_status.py` is intentionally left strict —
  the `implement` orchestrator round-trips that file and requires
  the canonical shape.

## [0.18.1] - 2026-05-06

Docs/prompt clarification in the `implement` skill. The implementer
subagent contract now states explicitly that per-task test runs are
scoped to the changed code (the new test plus module-level or
related-file tests), and the full suite is the `finishing-a-branch`
gate, not a per-task gate. Removes ambiguity that could push large
codebases into running the entire suite after every task.

### Changed

- **`skills/implement/SKILL.md`** implementer prompt: workflow line
  now specifies "Run only the tests that exercise the changed code"
  and points to `finishing-a-branch` as the full-suite gate. `DONE`
  status reworded from `all tests passing` to
  `task-scoped tests passing`.

## [0.18.0] - 2026-05-06

Spec **0013 — implement-task-status-tracking**. Closes issue #33: the
`implement` skill now flips `**Status:** pending` → `**Status:** done`
on each task's `### TNNN` block atomically, inside the same commit as
the task's code change. Resume after a crash is now safe — the
orchestrator skips tasks already marked `done`, treats `in_progress`
as a re-dispatch target, and halts on out-of-order or malformed state
with the verbatim error string from the spec.

### Added

- **`aiadev.tasks_status`** new helper module: `parse(path) ->
  list[TaskRow]`, `validate(rows)` (raises `TasksMdError` on
  malformed rows or `done`-prefix violations), `mark_done(path,
  task_id)` (idempotent single-line rewrite). 12 unit tests cover
  Story 1 sc2 + Story 2 sc1–sc4 against five `tasks_md_samples`
  fixtures (clean / malformed / out-of-order / in-progress /
  all-done).
- **`tests/test_implement_skill_drift.py`** content assertion that
  pins the loop section against accidental regression — required
  phrases include the literal `**Status:**` strings, the
  `git restore --staged tasks.md && git checkout -- tasks.md`
  rollback commands, and the word `orchestrator`.

### Changed

- **`skills/implement/SKILL.md`** loop step 5 rewritten into a
  9-step procedure with explicit orchestrator ownership of every
  `tasks.md` read/mutate, idempotency guard for `done` rows, the
  `in_progress`-as-pending re-dispatch rule, the prefix-invariant
  abort, and the `git restore --staged tasks.md` rollback on
  commit failure.
- **`templates/tasks-template.md`** `Status` ownership note
  strengthened: `Status` is owned by the `implement` skill, which
  flips `pending → done` inside each task's commit; manual edits
  are overwritten on the next run.
- **`vscode-extension/media/aiadev.svg`** activity-bar icon
  redrawn from the existing `icon.png` (document + circuit-tree
  motif, monochrome with `currentColor`). The previous SVG was a
  generic 18×18 rectangle.

### Fixed

- Issue #33 — `tasks.md` no longer remains `Status: pending` after
  shipped commits. Existing consumer projects with pre-issue-#33
  inconsistencies will surface as halts on the new prefix
  invariant; the `sed` workaround in issue #33's body remains the
  one-shot fix.

## [0.17.1] - 2026-05-02

VS Code Marketplace publication of `aiadev-spec-explorer` v0.0.4 under
publisher `alairjoaotavares` (also published to Open VSX).

### Changed

- **vscode-extension publisher:** `aiadev` → `alairjoaotavares` (MS
  Marketplace publisher of record). Open VSX namespace
  `alairjoaotavares` also created; legacy `ai-augmented-developer`
  namespace on Open VSX remains for back-compat.
- **vscode-extension manifest:** added required `categories`
  (`Other`, `AI`, `Visualization`) and `keywords` — without
  `categories`, MS Marketplace was accepting the publish but hiding
  the listing page (404).
- **vscode-extension icon:** replaced placeholder with the final
  256×256 PNG (document + circuit-tree motif).

### Fixed

- VS Code Marketplace listing now resolves at
  `marketplace.visualstudio.com/items?itemName=alairjoaotavares.aiadev-spec-explorer`
  (previous 0.0.1–0.0.3 attempts under publishers `aiadev` /
  `ai-augmented-developer` were silently hidden by MS).

## [0.17.0] - 2026-04-29

Spec **0012 — vscode-spec-explorer**. Native VS Code tree view that
surfaces pipeline artifacts (`spec.md`, `plan.md`, `tasks.md`, research,
contracts) under each `specs/<NNNN-slug>/` directory, with one-click
open and live refresh on file changes.

### Added

- **aiadev Spec Explorer** VS Code extension (#29). Tree view in the
  Explorer sidebar lists every numbered spec directory and its
  artifacts; clicking a node opens the file in the editor. Auto-refresh
  on workspace file events.
- **Extension Host integration tests** (#30, T029) covering tree
  population, refresh on file changes, and click-to-open behavior.

### Changed

- Specs **0008**, **0009**, **0010**, **0011** marked as `Implemented`
  (status was stale — code already merged via PRs #11, #25, #28, #27).

## [0.16.0] - 2026-04-27

Spec **0010 — pipeline-preflight-checks**. Read-only `aiadev preflight`
checker that aborts pipeline skills when upstream artifacts are missing,
malformed, or incoherent. Same diagnostics in CI and in-skill.

### Added

- **Specify reconnaissance step (#26).** `specify` now requires a
  Reconnaissance pass that records the entry point, auth/session module,
  and integration points of every surface mentioned in the demand —
  before any user story is drafted. The `<!-- section: Reconnaissance -->`
  block in `templates/spec-template.md` and a new bullet micro-format
  give authors a copy-paste-passing shape, and `aiadev validate
  <spec.md>` enforces the rule for specs whose `Spec ID > 10` (earlier
  specs are grandfathered). When recon contradicts the demand's
  premise, the skill instructs the agent to pause and surface the
  mismatch instead of drafting analogy-driven user stories. Schema:
  `schemas/spec-recon.schema.json`. Spec: [0011](specs/0011-specify-reconnaissance/spec.md).
- **`aiadev.preflight.check(skill, feature_dir, …)`** + dataclass
  `PreflightIssue`. Verifies artifact presence, `<!-- section: ... -->`
  anchors, `**Language:**` and `**Branch:**` header coherence, current
  git branch / feature-dir alignment, unresolved
  `[NEEDS CLARIFICATION]` markers, and `.aiadev/review.yaml` approval
  for `finishing-a-branch`.
- **`aiadev preflight <skill> --feature <slug>`** CLI subcommand plus
  `aiadev preflight --all` for one-shot migration sweeps.
- Migration article `docs/articles/preflight.md`.

### Changed

- Pipeline `SKILL.md` files (`clarify`, `plan`, `tasks`, `implement`,
  `analyze`, `requesting-code-review`, `finishing-a-branch`) now call
  `aiadev preflight` in their Preconditions section and abort on
  non-zero unless `AIADEV_PREFLIGHT=warn` is set.
- `requesting-code-review` writes `.aiadev/review.yaml` (`status`,
  `timestamp`, optional `reason`) so the next stage can verify approval.

### Breaking

- In-flight feature directories that lack required `<!-- section: ... -->`
  anchors, drifted `**Language:**` headers, or branch / feature-dir
  mismatches now fail pre-flight on the next pipeline invocation. Run
  `aiadev preflight --all` to discover which branches need attention.
- `finishing-a-branch` aborts unless `.aiadev/review.yaml` records
  `status: approved`. Existing branches that completed review before
  this change need a manual stub.

## [0.15.0] - 2026-04-20

Spec **0009 — token-economy-terse-mode** (caveman-inspired). Opt-in terse
output contract for reviewer subagents, a generated pipeline quick-reference,
and a shorter `/aia:` command prefix. Phase 4 (Sonnet 4.6 benchmark) is
deferred to a follow-up release; every other phase lands here.

### Added

- **Terse-output contract** for `spec-document-reviewer`,
  `plan-document-reviewer`, and `code-reviewer`. One line per finding,
  severity glyph + `file:line` + ≤ 140-char message; schema at
  `schemas/terse-output.schema.json`. Off by default.
- **`aiadev.terseMode`** setting in `.claude/settings.json` with
  `AIADEV_TERSE` env override (env wins). Resolved via
  `aiadev.config.resolve_terse_mode()`, returning `(enabled, source)`
  where source is `default`, `settings`, or `env`.
- **`/aia:help`** — a generated, drift-checked pipeline quick-reference
  (`docs/pipeline-reference.md`) listing every pipeline command with
  one-line purpose and hand-off link. Pre-commit hook and CI workflow
  fail on drift. Pointer added to root `CLAUDE.md`.
- **Terse-mode rule** (`rules/terse-mode.md`) shipped to consumer
  projects via `aiadev sync`; documents the switch, the echo template
  `terse-mode: <on|off> (<source>)`, and the one-line-per-finding
  contract.
- Attribution for [`juliusbrussee/caveman`](https://github.com/JuliusBrussee/caveman)
  in `CREDITS.md` per Article VII.

### Changed

- **BREAKING:** slash-command prefix renamed from `/aiadev:` to `/aia:`
  across Claude Code, Codex, Cursor, Gemini CLI, and OpenCode. Consumer
  projects must re-run `aiadev sync` (or re-install) after upgrading.
  Old `/aiadev:*` commands will not resolve.

### Deferred

- Phase 4 live Sonnet 4.6 benchmark (T013–T016). Off-mode golden files
  are hand-crafted representatives today; the benchmark runner will
  overwrite them with real transcripts when Phase 4 lands.

## [0.14.2] - 2026-04-18

Hardening pass that closes the remaining edges of the v0.14.1
payload-contract work (issues #14–#22). No breaking changes to the
`ToolPayload` shape; everything is additive.

### Added

- **`payload["recommended_max_tokens"]`** — every `ToolPayload` now
  carries the minimum safe output-token budget for the skill so SDK
  callers can size the Anthropic `max_tokens` parameter without reading
  the docs. Values: 32,768 for `plan` / `tasks` / `implement`; 16,384
  for `specify` / `clarify` / `constitution`; 8,192 for `analyze` /
  `checklist`. Also documented in `tool-payload.schema.json` (#20).
- **HTML section anchors in `templates/spec-template.md`** —
  `<!-- section: Problem -->` anchors now precede every required
  heading. `_validate_spec_sections` reads the anchors first and the
  heading text second, so non-English specs are free to translate the
  `## <Section>` text without failing validation (#15).

### Changed

- **`skills/plan/SKILL.md`** — reframed the auxiliary outputs
  (`research.md`, `data-model.md`, `contracts/`) as *next-invocation
  hints* rather than optional deliverables. The frontmatter now lists
  only `plan.md`; the skill body tells the LLM to honour the
  orchestrator's *Single required artifact* directive. Prevents the
  failure mode where `aiadev.tools.tasks(...)` burns budget writing
  `contracts/` before producing `tasks.md` (#18).
- **Non-English language guard in `payload.build()`** — now tells the
  LLM to preserve the template's HTML anchors verbatim instead of
  forcing English headings. Heading text may be translated; the
  anchors carry the schema (#15).

## [0.14.1] - 2026-04-18

Closes the `aiadev.tools` payload-contract gaps surfaced by the first
live skill-as-prompt-loader run against the Anthropic API (issues #14–#21).

### Fixed

- **`specify(demand=...)`** now embeds the demand verbatim inside
  `payload['prompt']` under a canonical *User demand* block. Previously
  the demand only influenced the slug and the LLM saw a generic prompt
  (#14).
- **`clarify(answers=...)`** injects a *Resolved answers (batch mode)*
  block that explicitly overrides the skill's interactive "wait for the
  user's answer" branch. Callers can now resolve every `cl-N` marker in
  a single turn (#16).
- **Non-English `language`** now stamps a *Language and schema
  invariant* block that pins the canonical `## <Section>` headings in
  English so `_validate_spec_sections` still recognises the artifact
  written by the LLM (#15).
- **Skill template body** is now inlined in `payload['prompt']` as a
  fenced markdown block, so LLMs no longer have to read
  `templates/<skill>-template.md` from disk (the workspace initializer
  only drops `spec-template.md`). Fixes the silent failure where `tasks`
  wrote `contracts/` and `data-model.md` but never produced `tasks.md`
  (#17).
- **`target_path` is now flagged authoritative** in the prompt. Added a
  new `slug=` kwarg on `specify()` so callers can pin the slug when the
  demand is shorter than what the LLM will invent. Added
  `aiadev.tools.locate_latest_artifact(workspace_path, artifact=...)`
  as a fallback helper for callers whose prediction diverged (#19).

### Added

- **Single-artifact directive** — every skill prompt now carries a
  *Single required artifact* line naming the sole required output and
  explicitly forbidding auxiliary files (`contracts/`, `data-model.md`,
  `research.md`, …) in the same invocation. Reduces the failure mode
  where a `tasks` run burns budget writing the wrong artifact (#18).
- **Payload contract documentation** (`docs/articles/llm-tool-integration.md`)
  — table of which payload fields are already embedded in `prompt`
  vs which are exposed only in `context`, plus a recommended wrapper
  flow for new integrators (#21).
- **Minimum `max_tokens` per skill** documented in the integration
  guide (plan/tasks need 32k; 8k is unsafe) (#20).

## [0.14.0] - 2026-04-17

Ships the LLM tool integration (Spec 0008) and adds framework overview articles.

### Added

- **`aiadev.tools`** — Python library exposing the 8 pipeline skills (`specify`, `clarify`, `plan`, `tasks`, `implement`, `analyze`, `checklist`, `constitution`) as in-process tool functions. Each returns a `ToolPayload` dict containing the skill prompt + template + context + computed `target_path`.
- **`aiadev.mcp_server`** — MCP stdio server (via FastMCP) that exposes the same 8 skills as both `prompts` and `tools`. Run with `aiadev-mcp-server` or `python -m aiadev.mcp_server`.
- **`aiadev._tooling`** — shared core: workspace validation, skill loading, marker generation (`cl-N`), payload assembly, and JSON-lines telemetry.
- **`docs/articles/ai-augmented-developer-en.md`** and **`ai-augmented-developer-pt-br.md`** — framework overview articles (English and Brazilian Portuguese) introducing the pipeline, philosophy, and v0.3 → v0.11 release history.

### Changed

- **Marker format** — `[NEEDS CLARIFICATION]` markers now require a stable id: `[NEEDS CLARIFICATION:cl-N <question>]`. Legacy markers (without `cl-N`) are accepted with a warning for back-compat. Affects `templates/spec-template.md`, `skills/specify/SKILL.md`, `skills/clarify/SKILL.md`.
- **`.gitignore`** — ignore local `.aiadev/` install state and project-level `.mcp.json` so they stay out of framework history.

## [0.13.0] - 2026-04-17

New `aiadev lang` command (exposed as `/aia:lang`) — swap the `**Language:**` header in an in-progress feature's spec/plan/tasks without hand-editing three files.

### Added

- **`aiadev lang <bcp-47>`** (`src/aiadev/commands/lang.py`) — rewrites the `**Language:**` header in `spec.md`, `plan.md`, and `tasks.md` under the active feature directory. Feature is inferred from the current git branch slug; `--feature <dir>` overrides. `--dry-run` previews without writing. Only the header is touched — existing prose is not translated.
- **`commands/lang.md`** — slash-command wrapper rendered as `/aia:lang` in consumer projects; propagates through `iter_framework_artifacts` like the other commands.
- **`rules/slash-commands.md`** — `lang` added to the list of namespaced slash commands the agent must use in user-facing prose.

## [0.12.1] - 2026-04-16

Hand-off messages were pointing users at bare slash commands like `/plan`, which don't resolve in consumer projects — since v0.10 every command lives under the `aiadev/` namespace.

### Fixed

- **New `rules/slash-commands.md`** — cross-cutting rule that tells the agent to use the namespaced form (`/aia:plan`, `/aia:clarify`, …) whenever it references a pipeline command in user-facing prose. Skill invocation (the `Skill` tool) and internal skill-to-skill hand-off references stay on the bare name; the rule only governs what the user sees.
- The file propagates to every consumer project through `framework_artifacts.iter_framework_artifacts` and loads automatically from `.claude/rules/` on each Claude Code session.

## [0.12.0] - 2026-04-15

Two skill UX fixes: `constitution` now bootstraps from existing project context, and `clarify` always marks its recommended option.

### Changed

- **`skills/constitution`** (v0.2.0 → v0.3.0) — adds a Mode detection step that runs before the amendment loop. When invoked on a project without a `constitution.md`, the skill now enters bootstrap mode: it reads `CLAUDE.md`, `.claude/rules/*`, package files, and `README.md`, then renders `templates/constitution-template.md` with values inferred from that context, instead of asking the user generic "what change do you want?" questions. When invoked on a project with a constitution but without amendment text, it lists the current articles and asks which one to amend.
- **`skills/clarify`** (v0.2.0 → v0.3.0) — when offering multiple-choice answers for a `[NEEDS CLARIFICATION]` marker, the skill must now mark the recommended option (e.g., `★ Option A (recommended)`) with a one-line rationale grounded in the spec, the codebase, or the project conventions. New rule: making the user pick blind is laziness — the agent has enough context to commit to a recommendation.

## [0.11.1] - 2026-04-15

Hotfix: `commands/`, `rules/`, and `mcps.yaml` were missing from the published wheel, so `aiadev install` produced an empty `.claude/commands/` directory in consumer projects.

### Fixed

- **`scripts/sync_assets.py`** now copies `commands/`, `rules/`, and `mcps.yaml` into `src/aiadev/_assets/` before the wheel is built. Without them, `iter_framework_artifacts()` found nothing to install under those roles and slash commands (`/specify`, `/plan`, `/tasks`, `/implement`, etc.) silently never landed in the target project.
- **`MANIFEST.in`** declares the same trees + `mcps.yaml` + `constitution.md` so the sdist matches the wheel.

## [0.11.0] - 2026-04-15

MCP (Model Context Protocol) support: declare servers once in `mcps.yaml`, `aiadev install` writes the native config for every target platform.

### Added

- **New `mcp` install role** — seventh citizen alongside `agent_file`, `constitution`, `skill`, `command`, `agent`, `rule`. Manifest literal, JSON schema, role priority, uninstall cleanup, and user-scope eligibility all updated.
- **Canonical `mcps.yaml`** at the framework root (and optionally at `presets/<preset>/mcps.yaml`) declaring `servers: <name>: {command, args, env}`. Preset servers win on name collision.
- **`src/aiadev/mcp.py`** loader (`load_servers`, `load_servers_from_text`) with validation that surfaces bad entries instead of silently dropping them.
- **Per-platform MCP translation** via `render_target` in every handler:
  - Claude Code → `.mcp.json` (`mcpServers` key).
  - Cursor → `.cursor/mcp.json` (`mcpServers` key).
  - Gemini CLI → `.gemini/settings.json` (`mcpServers` key).
  - Codex → `.codex/config.toml` (`[mcp_servers.<name>]` tables, hand-rolled TOML to avoid adding a writer dependency).
  - OpenCode → `opencode.json` (`mcp.<name>` with `type: "local"`, `command: [exe, ...args]`, `environment`, `enabled: true`).
- **`schemas/mcps.schema.json`** — JSON Schema for the canonical declaration.
- **`tests/test_mcp.py`** — 40 tests covering the loader, per-platform `resolve_target`, `user_scope_supported`, `render_target`, and preset-scan pickup.

### Changed

- Framework-level `mcps.yaml` now ships empty (`servers: {}`) — aiadev is infrastructure-only for MCPs; teams add the servers they want and re-run `aiadev install`.

## [0.10.0] - 2026-04-15

Namespaced slash commands, numbered spec directories, and a `--language` flag for `aiadev init`.

### Added

- **`aiadev init --language/-L <BCP-47>`** stamps a `**Language:**` header into `spec.md`, `plan.md`, and `tasks.md` via a new `{{DOC_LANGUAGE}}` placeholder. Downstream skills (`clarify`, `plan`, `tasks`, `implement`, `analyze`, `checklist`) read that header and continue in the same language. Default: `en`.

### Changed

- **Slash commands are namespaced under `aiadev/`** across every platform (`.claude/commands/aiadev/<name>.md`, `.codex/`, `.cursor/`, `.opencode/` equivalents, and `.gemini/commands/aiadev/<name>.toml`). Claude Code and Gemini CLI render them as `/aia:specify`, `/aia:plan`, etc. Consumer projects must run `aiadev sync` to migrate; the old flat layout leaves orphan files until cleaned up.
- **Spec directories carry the zero-padded `SPEC_ID` prefix** (`specs/0001-<slug>/`, `specs/0002-<slug>/`, …) instead of the legacy `specs/feature-<slug>/`. `aiadev init` computes the next id monotonically from existing specs. Skills and the `specify` command doc updated to reflect the `specs/<NNNN-slug>/` convention.

## [0.9.0] - 2026-04-15

Full-install and sync. `aiadev install` now equips a project with the complete pipeline (slash commands + agents + framework-generic skills + coding rules) out of the box, across all 5 platforms. A new `aiadev sync` command pulls framework updates into installed projects and regenerates a detected-stack block inside `CLAUDE.md`.

### Added

- **Three new artifact roles** — `command`, `agent`, `rule` — alongside the existing `agent_file`, `constitution`, and `skill`. `FileRole` in `src/aiadev/install_manifest.py` and the JSON schema at `schemas/install-manifest.schema.json` are both extended; the manifest stays forward-compatible.
- **Framework-generic scan** (`src/aiadev/framework_artifacts.py`). Every install now also copies the commands/agents/rules/skills that ship with `aiadev` itself, not just the preset's own. Preset artifacts win on `(role, name)` collision.
- **14 pipeline slash commands** under `commands/` — one per skill (`specify`, `clarify`, `plan`, `tasks`, `implement`, `analyze`, `checklist`, `constitution`, `finishing-a-branch`, `frontend-design`, `requesting-code-review`, `systematic-debugging`, `test-driven-development`, `using-ai-augmented-developer`) plus `sync`.
- **3 agents** with proper Claude Code frontmatter (`code-reviewer`, `plan-document-reviewer`, `spec-document-reviewer`).
- **5 coding rules** under `rules/`: `code-style`, `testing`, `api-conventions`, `security`, `git-workflow`.
- **`aiadev sync`** command. Re-runs every installed preset (pulling framework updates into the project) and regenerates a `<!-- aiadev:auto-stack:start -->` block inside the agent file from a project introspection (package.json, pyproject.toml, Cargo.toml, go.mod, pubspec.yaml, docker-compose, Makefile, .github/workflows). Flags: `--dry-run`, `--force`, `--skip-artifacts`, `--skip-stack`, `--platform`.
- **`src/aiadev/project_introspect.py`** with a deterministic `StackReport` dataclass and `apply_stack_block` marker-aware replacer. Content outside the markers is preserved byte-for-byte; when markers are missing, a fresh block is appended and the user is warned.
- **Platform-specific layouts** for the new roles:
  - `.claude/commands/*.md`, `.claude/agents/*.md`, `.claude/rules/*.md`.
  - `.cursor/commands/*.md`, `.cursor/agents/*.md`, `.cursor/rules/*.mdc` (Cursor native rules extension).
  - `.codex/` and `.opencode/` mirror the Claude Code layout.
  - `.gemini/commands/*.toml` (Gemini CLI reads TOML — the handler converts markdown via the new `render_target` hook), `.gemini/agents/*.md`, `.gemini/rules/*.md`.
- Spec `specs/feature-full-install-and-sync/spec.md` captures the feature requirements.

### Changed

- Framework-generic artifacts are copied **verbatim** (no variable substitution, no unresolved-placeholder check). Skills like `specify/SKILL.md` intentionally carry runtime markers such as `{{BRANCH}}` and `{{TEST_COMMAND}}` that the AI fills in at runtime, not at install time. Preset-owned artifacts still pass through `substitute()`.
- Uninstall climbs empty directories for `skill`, `command`, `agent`, and `rule` roles so `.claude/commands/`, `.claude/rules/`, etc., vanish cleanly when the last file is removed.
- Platform handlers gain an optional `render_target(role, name, text)` hook; only Gemini overrides it today (to emit TOML commands).
- User scope now supports `skill`, `command`, `agent`, and `rule` (all shareable, no project-specific variables). `agent_file` and `constitution` remain project-only.

## [0.8.0] - 2026-04-14

Extensions system MVP. Third-party preset catalogs become installable.

### Added

- **`aiadev extension <add|list|remove>`** lets users install third-party preset catalogs from any git URL. Extensions land at `~/.aiadev/extensions/<name>/`; the registry at `~/.aiadev/extensions/registry.yaml` records each install. `aiadev install --preset <name>` falls back to extension-provided presets when no built-in matches; built-in presets win on name collision and the user is told when an extension is shadowed.
- `src/aiadev/extensions.py` (~140 stmts, 89% coverage): `add(url)`, `list_all()`, `remove(name)`, `find_preset(preset_name)`, `load_extension_manifest(dir)`. Atomic registry write mirrors the install manifest pattern.
- `src/aiadev/commands/extension.py`: click group with `add URL`, `list`, `remove NAME` subcommands; rich.Table output for `list`.
- `schemas/extension-manifest.schema.json`: declared shape of the `extension.yaml` an extension repo must ship at its root (name, version, optional description / homepage / presets list).
- `tests/fixtures/extensions/sample-extension/`: tiny extension fixture (extension.yaml + presets/sample/{preset.yaml, CLAUDE.md, skills/hello/SKILL.md}).
- E2E round-trip test exercises `extension add` -> `install --preset` -> `install --uninstall` -> `extension remove` against a fake `$HOME`. The real home is never touched.
- README gains an "Extensions (third-party presets)" subsection with one example and a security caveat.

### Changed

- `src/aiadev/commands/install.py` resolves `--preset <name>` against built-ins first and registered extensions second; reports a one-line note when an extension preset is shadowed by a built-in.

## [0.7.0] - 2026-04-14

PyPI distribution. `pip install aiadev` works after the v0.7.0 release event triggers the new publish workflow.

### Added

- **PyPI distribution.** Wheel ships the framework's `constitution.md`, `templates/`, `schemas/`, `skills/`, `presets/`, and `agents/` so the CLI runs anywhere — no checkout required. `aiadev doctor` resolves the framework root from the bundled `_assets/` directory.
- `scripts/sync_assets.py` copies the source-of-truth dirs into `src/aiadev/_assets/` before `python -m build`. The destination is gitignored; run it whenever the source dirs change.
- `MANIFEST.in` ships the same trees in the sdist.
- `pyproject.toml` declares the new `package-data`, `include-package-data`, and `[project.optional-dependencies].dev` now includes `build`.
- `__init__.__version__` resolves via `importlib.metadata` first, falling back to the repo-root `VERSION` file. Installed wheels report the real version instead of `0.0.0+unknown`.
- `.github/workflows/publish.yml` triggered by `release: published`. Two jobs (build → publish) using OIDC trusted publishing — no API tokens stored in the repo. The `pypi` GitHub environment must be configured once; see `docs/RELEASING.md`.
- `docs/RELEASING.md` covers the one-time pypi.org trusted-publisher setup, the routine release flow, common failure modes, and a post-publish smoke test.
- `CONTRIBUTING.md` release section condensed to a pointer at `docs/RELEASING.md` plus a four-line cheat sheet.

### Changed

- `find_framework_root` gained a final fallback: `aiadev/_assets/` adjacent to the installed package. Previous fallbacks (env var, parent walk, git toplevel, `parents[2]` editable install) are preserved.

### Fixed

- `.github/workflows/validate.yml` link-check now excludes `https://pypi.org/manage/` URLs (they require auth and 404 to anonymous probes; they appear in `docs/RELEASING.md` as instructions for the maintainer).

## [0.6.0] - 2026-04-14

Per-home install scope: install a preset's skills once for the current user instead of repeating it per project.

### Added

- **`aiadev install --scope user`** — install a preset's skills at the current user's home directory so every project picks them up without per-project symlinks. Skills go to `~/.<platform>/skills/<name>/SKILL.md` for each wired platform (`.claude`, `.cursor`, `.codex`, `.opencode`, `.gemini`). Manifest lives at `~/.aiadev/installed.yaml`, separate from any project-scope manifest so idempotency and uninstall stay correct under mixed installs.
- `InstallReport.skipped_unsupported` — list of human-readable notes covering artifacts the platform refuses to install under the current scope. Under `--scope user` this flags every preset-declared agent file (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`) and `constitution.md`, which carry project-specific variables and stay project-local.
- Each platform handler grew a `user_scope_supported(role)` predicate. `resolve_target` now takes `install_root` (instead of the old `project_root`) plus a `scope=` keyword so the engine can route paths from either `$HOME` or the project directory.
- End-to-end user-scope round-trip test (`test_user_scope_round_trip_with_fake_home`) installs the 11-skill `mobile-ops` preset against a `monkeypatch`-ed fake `$HOME`, asserts no project-side writes and no real-home pollution, then uninstalls clean.
- CLI `--project-root` is documented as ignored under `--scope user`.

### Changed

- `install_engine.install(...)` takes a new `scope: str = "project"` keyword. Default preserves v0.5 behaviour exactly.
- `_perform_uninstall` and all internal helpers use `install_root` instead of `project_root` so the same code path covers both scopes.
- Report header in the CLI now shows the scope alongside the mode (`install (scope: user)`).
- README install block documents the user-scope variant.

## [0.5.0] - 2026-04-14

Final three platform handlers: Codex, OpenCode, Gemini. All five advertised platforms are now wired.

### Added

- **Three new platform handlers** wired into `aiadev install`:
  - `--platform codex` — `AGENTS.md` + `.codex/skills/<name>/SKILL.md`.
  - `--platform opencode` — `AGENTS.md` + `.opencode/skills/<name>/SKILL.md`.
  - `--platform gemini` — `GEMINI.md` + `.gemini/skills/<name>/SKILL.md` (distinct agent-file name so it does not collide with Cursor/Codex/OpenCode's `AGENTS.md`).
- Each platform module is self-contained at ~30 lines with 100% unit coverage (11 cases each).
- Coexistence tested: installing multiple IDEs against the same project sees `AGENTS.md` as a skip on every run after the first (sha256 match), while the per-platform skills directories stay isolated.
- End-to-end round-trip for Codex mirrors the Claude Code and Cursor e2e tests (11-skill `mobile-ops` preset, 15 placeholders, uninstall hygiene).
- README documents the five-value `--platform` option with per-platform install examples.

### Caveats

- Per-home install flows (symlinks under `~/.codex/`, `~/.config/opencode/`, `gemini extensions install`) are still documented in the platform-specific `INSTALL.md` files. `aiadev install` writes the per-project layout; some IDEs may need one-line configuration to discover `.codex/skills/` or `.opencode/skills/` depending on the user's setup. A unified per-home install path is v0.6 scope.

## [0.4.0] - 2026-04-14

Second install target: Cursor.

### Added

- **Cursor platform handler** (`aiadev install --platform cursor`). Drops `AGENTS.md` at the project root (so Cursor and Claude Code can coexist without clashing on their agent-file names) and writes skills under `.cursor/skills/<name>/SKILL.md`. The `constitution.md` file is shared — both handlers read the same file at project root.
- End-to-end round-trip test for the Cursor target (`test_cursor_platform_round_trip`): installs the 11-skill mobile-ops preset with 15 placeholders, verifies every skill lands at the Cursor path, no `{{UPPER_SNAKE}}` token survives, and uninstall leaves the project clean.

### Changed

- `_perform_uninstall` in `install_engine.py` now walks up each skill's path and removes ancestor directories when empty, so `aiadev install --uninstall` leaves the project free of stray `.claude/`, `.cursor/`, or `.aiadev/` directories.
- README install example documents the `--platform cursor` variant.

## [0.3.0] - 2026-04-14

Working `aiadev install` shipped. Replaces the v0.2 stub end to end.

### Added

- `aiadev install --preset <name>` now renders a preset into the consumer project. Replaces the v0.2 stub. Features:
  - **Interactive prompts** for every variable declared by `preset.yaml` (uses `click.prompt`). Previous values from the install manifest become the prompt's default on re-installs; preset-declared defaults fill in for new installs.
  - **Non-interactive mode** (`--non-interactive`) fails loudly if a required variable is missing. Accepts `--vars KEY=VAL,KEY2=VAL2` (multiple invocations allowed; later overrides earlier; commas-in-values handled by repeating `--vars`).
  - **Idempotent re-install**: sha256 of every installed file is recorded in `.aiadev/installed.yaml`. Re-running the command skips files that are still identical, rewrites files when variables change, and flags drift (hand-edited files) as conflicts unless `--force` is passed.
  - **Dry run** (`--dry-run`) prints the planned actions without touching the filesystem.
  - **Uninstall** (`--uninstall`) removes every file listed in the manifest for that preset. Drifted files block the uninstall unless `--force`.
  - **`--allow-unresolved`** escape hatch for partially-declared presets: writes files with literal `{{KEY}}` tokens still in them and surfaces the missing keys in the output.
  - **Rich output**: coloured table with `write / skip / remove / conflict` columns, plus a conflict hint pointing at `--force`.
- `AIADEV_ROOT` environment variable + package-location fallback so the CLI works from any directory once `pip install -e .` (or a PyPI release, future) has been done. Before v0.3 the CLI required the user to `cd` into the framework tree.
- New modules:
  - `src/aiadev/placeholders.py` — single-pass substitution with regex (no Jinja2); 100% covered.
  - `src/aiadev/install_manifest.py` — atomic YAML IO, sha256 helpers, schema-validated.
  - `src/aiadev/platforms/claude_code.py` — target-path policy for Claude Code (`.claude/skills/<name>/`, `CLAUDE.md` at root, etc). Cursor/Codex/OpenCode/Gemini to follow in v0.4 with the same two-function contract.
  - `src/aiadev/install_engine.py` — orchestrator. 98% covered.
  - `src/aiadev/variable_prompt.py` — collection + `--vars` parsing. 100% covered.
- `schemas/install-manifest.schema.json` — JSON Schema for the per-project manifest.
- `tests/fixtures/mini-preset/` — one-skill fixture driving the engine round-trip tests.
- CI workflow gains an `install-e2e` job on Python 3.12 running the round-trip suite.

### Fixed

- `skills/test-driven-development/SKILL.md`, `presets/django-drf-react/skills/run-tests/SKILL.md`, and `presets/django-drf-react/skills/deploy/SKILL.md` had leftover project-specific path references. Replaced with the generic `<mobile-dir>` placeholder.
- `agents/README.md` and root `CLAUDE.md` referenced pre-rename preset names and "phase N of the v0.2 refactor" language no longer accurate after the release. Rewritten to point at the current preset names and to drop completed-phase callouts.
- Scrubbed residual project-specific attribution from `CREDITS.md`, `CHANGELOG.md`, `README.md`, and `schemas/skill-frontmatter.schema.json`. The framework is deliberately generic; prior internal work is acknowledged only as "prior internal playbooks" without naming a project.

## [0.2.0] - 2026-04-14

Framework rewrite around a spec-driven pipeline, a verifiable constitution, a
preset system, a Python CLI, and automated CI. See below for the full detail;
**BREAKING CHANGES** are listed up front.

### Breaking

- `skills/speckit/` and `skills/subagent-driven-development/` removed; merged into the new `skills/implement/`.
- `skills/brainstorming/` and `skills/writing-plans/` removed; replaced by `skills/specify/`, `skills/clarify/`, `skills/plan/`, and `skills/tasks/`.
- `commands/` directory removed. The five wrappers (`/brainstorm`, `/write-plan`, `/execute-plan`, `/speckit`, `/debug`) were one-line redirects with no added behavior; skills are invoked directly now.
- Six stack-specific skills moved out of `skills/` into `presets/django-drf-react/skills/`: `django-patterns`, `ai-integration`, `celery-async`, `autodev-pipeline`, `deploy`, `run-tests`. `git mv` preserves history; projects that imported them from the root must install the `django-drf-react` preset (or copy the files into their own project).

A migration script, `scripts/migrate-to-0.2.sh`, detects references to removed skills and proposes the preset-install actions for v0.1 consumers. `--apply` performs them.

### Added — pipeline skills (phase 3)

Seven new skills replacing the brainstorming/writing-plans/speckit cluster. All share structured frontmatter (`name`, `description`, `version`, `inputs`, `outputs`, `requires`, `handoffs`) and are validated against `schemas/skill-frontmatter.schema.json`.

- `specify` — demand → `specs/<branch>/spec.md` with `[NEEDS CLARIFICATION]` markers for ambiguity.
- `clarify` — walks markers one at a time, rewrites the file with answers.
- `plan` — spec → `plan.md` with the mandatory Constitution Check.
- `tasks` — plan → `tasks.md`; one task = one test + one implementation + one commit.
- `implement` — fresh subagent per task with two-stage review (spec compliance, then code quality); merged replacement for `speckit` and `subagent-driven-development`.
- `analyze` — drift report between spec / plan / tasks / code.
- `checklist` — focused category pass (security / performance / a11y / i18n / privacy / observability).
- `constitution` — amends `constitution.md` through the documented process (issue first, one article per PR, semver bump).

### Added — constitution and templates (phase 2)

- `constitution.md` at the repo root: seven framework-level articles (Spec-first, Test-first, Simplicity, Evidence over claims, Provider pattern, Privacy by design, Attribution) with statement / rationale / test / waiver structure, plus an amendment process.
- `templates/` directory with canonical artifacts: `spec-template.md`, `plan-template.md`, `tasks-template.md`, `checklist-template.md`, `constitution-template.md`, `agent-file-template.md`, and `commands/command-template.md`. Placeholders use `{{UPPER_SNAKE}}`; section headings are stable so validators can parse them. Optional `handoffs:` frontmatter schema documents the next-step-button convention.
- `[NEEDS CLARIFICATION: <question>]` marker documented in `CONTRIBUTING.md` and `spec-template.md`. CI (`clarifications` job) fails the build if any file under `specs/` still contains a marker.

### Added — preset system and generic/stack split (phases 4, 8a, 8b)

- `presets/` directory introduced with the new preset system (`preset.yaml` manifest, placeholders, variable prompts). Registered in `presets/catalog.json` + `schemas/preset-catalog.schema.json`.
- `presets/django-drf-react/` — full-stack Django + DRF + React preset:
  - `CLAUDE.md` with stack-specific agent guidance.
  - `constitution.md` adding five preset articles (API-First, Async-First, Docker-native, Model→Serializer→Service→View, Encrypted fields) plus a tightening of Article II (integration tests required for endpoints and Celery tasks).
  - `skills/` — the six stack skills moved from root `skills/`.
  - `preset.yaml` with five variables (`PROJECT_NAME`, `BACKEND_DIR`, `FRONTEND_DIR`, `GCP_PROJECT`, `GCP_REGION`).
- `presets/mobile-ops/` — 11 operational runbook skills for the "Cloud Run backend + Expo mobile on EAS + React admin" shape. Fully generic: every path, identifier, and endpoint is a placeholder substituted at install time. 15 placeholders in total.
- `presets/lean/` — minimal preset: pipeline skills only, no stack opinions.
- `CLAUDE.md` at the repo root rewritten as stack-agnostic — links to `constitution.md` and the skill catalog; stack conventions live in the active preset.
- `scripts/migrate-to-0.2.sh` — dry-run-by-default helper for v0.1 consumers.

### Added — Python CLI `aiadev` (phase 5)

- `pyproject.toml` declares the `aiadev` package (Python 3.11+) with `click`, `pyyaml`, `jsonschema`, `rich`. Version sourced dynamically from `VERSION`. Console script: `aiadev = aiadev.cli:main`.
- Four subcommands:
  - `aiadev validate [paths]` — schema-validates every SKILL.md under `skills/` and `presets/*/skills/`.
  - `aiadev init --feature <name>` — creates `specs/feature-<slug>/{spec,plan,tasks}.md` from templates, substitutes placeholders (feature name, branch, date, monotonic spec id), creates the git branch by default.
  - `aiadev install --platform --preset` — v0.2 stub listing preset contents; real install lands in v0.3.
  - `aiadev doctor` — runs every validator in order.
- 20 tests covering validator, init, install, doctor, CLI entry point. 84% package coverage; CI fails below 80%.
- Test fixtures under `tests/fixtures/` for the four validator failure modes.

### Added — governance and attribution (phase 0)

- `CREDITS.md` with explicit attribution to `obra/superpowers` and `github/spec-kit`. `contains-studio/agents` listed as opt-in external catalog (not bundled — see `agents/README.md` for the rationale).
- `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `VERSION` (single source of truth for semver), `.editorconfig`.
- `agents/README.md` documents the two-tier structure (framework-native + preset-specific) and the decision to not bundle unlicensed catalogs.

### Added — automated CI (phases 6a, 6b)

- `.github/workflows/validate.yml` with six jobs:
  - `skills` — `aiadev validate` on Python 3.11 and 3.12 (matrix).
  - `tests` — `pytest --cov=src/aiadev --cov-fail-under=80` on Python 3.11 and 3.12 (matrix).
  - `doctor` — `aiadev doctor` end-to-end.
  - `markdown` — `markdownlint-cli2` over `**/*.md` with lenient prose config.
  - `clarifications` — `git grep` for unresolved `[NEEDS CLARIFICATION]` markers (Article I enforcement).
  - `links` — `lychee` link checker.
- `.github/PULL_REQUEST_TEMPLATE.md` with Constitution Check grid, Complexity Tracking table, and explicit Test Plan section (Article IV).
- `.markdownlint-cli2.jsonc` — project-wide linter config.

### Changed

- `skills/using-ai-augmented-developer/SKILL.md` rewritten: removed the "1% / ABSOLUTELY MUST / NOT NEGOTIABLE" tone, removed the directive that blocked clarifying questions, and clarified that the skill rule only gates **write actions** (not research or questions).
- `README.md` skills section re-organized into "Pipeline" / "Quality" / "Stack skills (via presets)" groups.
- `.claude-plugin/plugin.json` and `.cursor-plugin/plugin.json` now both declare `skills/` and `agents/`; the `commands/` declaration was removed along with the directory.
- Platform docs (`docs/README.codex.md`, `docs/README.opencode.md`, `.opencode/INSTALL.md`) updated to use `specify` in their usage examples.

### Removed

- Everything listed under **Breaking** above.

### Not shipped in 0.2.0 (deferred to 0.3)

- `aiadev install --interactive` with full preset rendering (currently a stub).
- Extensions system (RFC, `aiadev extension install`) — documented intent, no code.
- Bundled multi-discipline agent catalog (contains-studio licensing unresolved).

## [0.1.0] - 2026-03-16

Initial public release.

### Added

- 16 skills under `skills/` (brainstorming, writing-plans, speckit, subagent-driven-development, test-driven-development, systematic-debugging, requesting-code-review, finishing-a-branch, frontend-design, ai-integration, celery-async, django-patterns, autodev-pipeline, using-ai-augmented-developer, deploy, run-tests).
- 3 review agents under `agents/`: `code-reviewer`, `plan-document-reviewer`, `spec-document-reviewer`.
- 5 command wrappers under `commands/`: `/brainstorm`, `/write-plan`, `/execute-plan`, `/speckit`, `/debug`.
- Multi-platform install support via `.claude-plugin/`, `.cursor-plugin/`, `.codex/`, `.opencode/`, `gemini-extension.json`.
- `LICENSE` (MIT), `.gitignore`, `README.md`.

[Unreleased]: https://github.com/suportly/ai-augmented-developer/compare/v0.22.1...HEAD
[0.22.1]: https://github.com/suportly/ai-augmented-developer/compare/v0.22.0...v0.22.1
[0.22.0]: https://github.com/suportly/ai-augmented-developer/compare/v0.21.0...v0.22.0
[0.8.0]: https://github.com/suportly/ai-augmented-developer/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/suportly/ai-augmented-developer/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/suportly/ai-augmented-developer/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/suportly/ai-augmented-developer/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/suportly/ai-augmented-developer/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/suportly/ai-augmented-developer/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/suportly/ai-augmented-developer/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/suportly/ai-augmented-developer/releases/tag/v0.1.0
