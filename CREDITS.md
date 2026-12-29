# Credits

AI-Augmented Developer stands on the shoulders of several open-source projects and internal playbooks. This file records each debt explicitly.

## Direct inspirations

### [obra/superpowers](https://github.com/obra/superpowers)

The original source for the "skill-first, opinionated workflow" structure. Early versions of this repository were a fork; commits `ea7a5d6` ("add multi-platform support") and `d3a3470` ("parity with superpowers structure") acknowledge that lineage. Several skill names, the brainstorming → plan → subagent pipeline idea, and the overall README voice trace back to superpowers.

Feature `0040-implement-cheaper` adapts one mechanism from superpowers v7.1.0 (MIT, commit `522986d`): the conflict scan before the first task, here a check in `aiadev preflight implement`. It is written for the `aiadev` CLI; no upstream script or text was copied. Four other mechanisms (review package in a file, round-based fix loop, model tier per role, batches of small tasks) were adapted, measured in our benchmark, failed its acceptance rules as a set, and were withdrawn before release; the credit for the ideas stays.

Feature `0041-upstream-adoptions` adapts more from the same version (MIT, commit `522986d`): from `finishing-a-development-branch`, asking before deleting never-committed files and taking deferred findings to the PR body; from `writing-good-tests.md`, an expected value independent of the code under test and the mutation check; from `receiving-code-review`, verifying a finding and contesting it with evidence; from `writing-plans`, the interfaces a task consumes and produces and the inputs no test covers; from `systematic-debugging`, tracing to the origin, waiting on a condition and isolating the test that leaves state. Each was rewritten for this framework; no upstream script or text was copied.

### [affaan-m/ECC](https://github.com/affaan-m/ECC)

Feature `0041-upstream-adoptions` adapts two ideas from ECC at commit `88e768f` (MIT; on `main` after the v2.2.3 tag): from `change-impact`, comparing the declared impact with the real diff, here `aiadev tasks check`; from the `silent-failure-hunter` agent, listing what to look for in a swallowed error, here in the reviewer criteria. Each was rewritten for this framework; no upstream script or text was copied.

### [juliusbrussee/caveman](https://github.com/JuliusBrussee/caveman)

The terse-output contract for reviewer subagents (feature `0009`) was adapted from caveman's one-line-per-finding output style — originally a Claude Code skill that compresses model output by roughly 22–87 % (MIT license at time of adaptation). We never bundled caveman itself. The contract was removed in spec 0030 (lean pipeline) for lack of evidence; the credit stays for the lineage. The meme/caveman-voice aesthetic and the companion `cavemem` / `cavekit` tools are out of scope for this framework.

### [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify)

Feature `0017-knowledge-graph-context-provider` adapts ideas from graphify,
a tool that maps a codebase into a queryable knowledge graph. We borrow the
*shape* of three concepts — the provider query contract (impact / drift /
provenance), the per-edge confidence tags (`EXTRACTED` / `INFERRED` /
`AMBIGUOUS`, which we map to our own `explicit` / `inferred` / `ambiguous`
vocabulary), and blast-radius as first-class output — to let the `analyze`
skill ground its gaps in a knowledge graph instead of inference alone. We do
not bundle or copy graphify; it is one reference implementation behind the
provider contract in `specs/0017-.../contracts/graph-provider.schema.json`.
License per the upstream repository at time of adaptation.

### [headroomlabs-ai/headroom](https://github.com/headroomlabs-ai/headroom)

Feature `0018-aiadev-learn` adapts the idea behind headroom's `headroom
learn` command — mining an agent's own failed sessions and turning them into
durable local guidance. We apply the *shape* of that loop to the aiadev
pipeline: `aiadev learn` mines the structured audit trail
(`.review-log.jsonl`, task rework, clarification churn) for recurring failure
patterns and proposes reviewable guidance edits. We do not bundle or copy
headroom (which is a broader context-compression layer); we borrow the
failure-mining-into-guidance concept. License per the upstream repository at
time of adaptation.

### [Piebald-AI/claude-code-lsps](https://github.com/Piebald-AI/claude-code-lsps)

Feature `0019-lsp-graph-provider` adapts the idea behind claude-code-lsps —
giving an AI coding agent deterministic, always-fresh code intelligence via
Language Server Protocol (`references`, `call-hierarchy`, `definition`,
workspace symbols) across 40+ languages. We use it to prove the spec-0017
knowledge-graph provider contract is provider-agnostic: an LSP-backed provider
satisfies the same `impact`/`drift`/`provenance` queries (see
`specs/0019-lsp-graph-provider/contracts/lsp-provider-mapping.md`). We do not
bundle or copy claude-code-lsps (a Claude Code plugin marketplace of language
servers); we borrow the LSP-as-code-intelligence idea. License per the upstream
repository at time of adaptation.

### [rtk-ai/rtk](https://github.com/rtk-ai/rtk) and [headroomlabs-ai/headroom](https://github.com/headroomlabs-ai/headroom)

Feature `0020-token-economy-checklist` adapts the token-economy idea behind
these two tools — `rtk` filters/compresses command output before it reaches the
model (via a `PreToolUse` hook), and `headroom` is a content-aware compression
layer (library / proxy / MCP). We borrow the *idea* (treat context bloat from
tool output as a first-class concern) as a new `token-economy` checklist
category plus a documented **optional** integration path
(`docs/token-economy.md`). We do **not** bundle, copy, or reimplement either
tool — reimplementing a compressor would violate Article III; the framework
stays compressor-agnostic. Licenses per the upstream repositories at time of
adaptation (`rtk`: Apache-2.0).

### [vercel-labs/skills](https://github.com/vercel-labs/skills)

The `find-skills` skill (feature `0032-find-skills`) is adapted from that repository's `find-skills` skill (MIT license): the idea of searching the open skills ecosystem with the `npx skills` CLI and presenting vetted candidates. We rewrote it much shorter and changed its contract: it only recommends (never installs, never `-y`), reads the candidate's `SKILL.md` before any install, and keeps the query free of project data. We do not bundle the original skill or the CLI; `find-skills` only refers to the CLI as an external tool.

### [github/spec-kit](https://github.com/github/spec-kit)

Starting in v0.2, this project adopts spec-kit's architecture for spec-driven development: the `constitution.md` contract, the command taxonomy (`specify`/`clarify`/`plan`/`tasks`/`analyze`/`checklist`/`implement`), the `[NEEDS CLARIFICATION]` marker convention, the per-branch `specs/<branch>/` artifact layout, and the template-based gate checks are all derived from spec-kit (MIT).

Where we copy verbatim (for example markdownlint config or template scaffolds), the original license notice is preserved alongside the file.

Feature `0030-lean-pipeline` adapts four mechanisms observed in spec-kit (MIT at time of adaptation); no code is copied, each was rewritten for the Markdown-skill architecture and the `aiadev` CLI: context pre-computation by script (`aiadev preflight --format json` hands the skill resolved paths and state instead of the model rediscovering them), scenario-to-task coverage (every spec scenario must be cited by at least one task), a ceiling on `[NEEDS CLARIFICATION]` markers and clarification questions, and a checklist gate before `implement`.

### [bmad-code-org/BMAD-METHOD](https://github.com/bmad-code-org/BMAD-METHOD)

A comparative analysis of BMAD-METHOD v6.6.0 (MIT license at time of adaptation) inspired the feature `0014-bmad-inspired-evolutions`, which introduces the `task-context` skill (Story 1) for per-task context composition before each implementer dispatch, the 3-tier customization resolver (Story 2) layering skill `customize.toml` (base) → `_aiadev/team.toml` (committed) → `_aiadev/user.toml` (gitignored), the zero-findings-halt review pattern (Story 3) requiring an explicit `### Why no issues` block + re-dispatch gate when reviewer subagents return APPROVED on a non-trivial diff, and the state-aware `help` skill (Story 4) via the new `pipeline_state` module. No code is copied verbatim; the framework adapts BMAD's design ideas to the existing Markdown-skill architecture.

### [Agent Skills open standard](https://agentskills.io) ([agentskills/agentskills](https://github.com/agentskills/agentskills))

Starting with feature `0016-agent-skills-interop`, every `SKILL.md`
frontmatter in this repo conforms at the top level to the open Agent
Skills standard published at agentskills.io (governed by the Agentic
AI Foundation) — `name`, `description`, `license`, `compatibility`,
`metadata`, `allowed-tools`, plus the two documented Claude Code
runtime extensions `disable-model-invocation` and `argument-hint`
(spec 0016 cl-7). The five proprietary aiadev pipeline fields
(`version`, `inputs`, `outputs`, `requires`, `handoffs`) that used to
live at the top level now nest under the single namespaced key
`metadata.aiadev`, so they no longer collide with the open standard or
with other frameworks' metadata.

We vendor a snapshot of the standard's conformance schema at
`schemas/agent-skills.schema.json` (snapshot dated 2025-12-18,
re-verified against the published spec and the `skills-ref` reference
validator on 2026-07-08 — see the `$comment` in that file for the
exact deviations recorded). No code from the reference implementation
is bundled; we only vendor the schema shape and validate against it in
`aiadev validate`. The `agentskills/agentskills` repository (verified
via the GitHub API at the time of this adaptation) licenses its code
under **Apache License 2.0** and its documentation under **CC-BY-4.0**;
we cite both here per Article VII rather than re-publish the license
text.

### ["Spec-Driven Development with Coding Agents"](https://www.deeplearning.ai/courses/spec-driven-development-with-coding-agents) (DeepLearning.AI, in partnership with JetBrains; instructor Paul Everitt)

Feature `0023-product-context` adapts the course's idea of keeping product
context — mission, tech stack, roadmap — as durable artifacts the agent
reads before specifying and planning, rather than re-deriving it from
conversation every time. We apply that idea with our own `product` skill
and our own `mission-template.md`, `tech-stack-template.md`, and
`roadmap-template.md`, written from scratch for this framework's
Markdown-skill architecture; no text or code from the course was copied
(the course material is not openly licensed).

### [anthropics/skills](https://github.com/anthropics/skills) — `frontend-design`

The `frontend-design` skill of `presets/django-drf-react/` is adapted from the
`frontend-design` skill in `anthropics/skills`, licensed under the Apache License 2.0
(text in `presets/django-drf-react/skills/frontend-design/LICENSE.txt`, identical to
the upstream file checked on 2026-11-06). This project modified the file: it was
rewritten for MUI, React Native and TanStack Query, and gained a direction record,
a browser check and an audit of generic-interface signals (specs 0034 and 0035).
The `license` field of the skill's frontmatter carries the same modification notice
(Apache-2.0 section 4). Earlier versions of this repository labelled the skill
"Adapted from Strivex"; that label was wrong (no such source was found, and the
text matches the upstream skill) and was corrected in spec 0035.

### [stablyai/orca](https://github.com/stablyai/orca) — Orca plugin scaffold

The Orca plugin in `orca-plugin/` (feature `0037-orca-spec-explorer`) started from the scaffold that `orca plugin create` generates and from the example `examples/plugins/hello-worker-panel` in that repository: the manifest (`orca-plugin.json`, manifest v2). stablyai/orca is licensed under the MIT License, `Copyright (c) 2026 Lovecast Inc.` (checked through the GitHub API on 2026-12-12). The code under `orca-plugin/` was written for this project and reuses the parsers of `vscode-extension/`; we do not bundle Orca or its example, and the plugin is not an official Orca plugin.

The CI workflow `.github/workflows/orca-plugin.yml` was modelled on `validate-catalog.yml` in [stablyai/orca-plugins](https://github.com/stablyai/orca-plugins), the official plugin catalog. Its `validate` job has the same shape: check out Orca at a pinned commit, set up pnpm and Node 24, install with `pnpm install --frozen-lockfile --ignore-scripts` and `pnpm run build:packages`, then run Orca's validator. Those actions and commands are functional and coincide with the original; the step names and comments were rewritten, and the steps that run this project's own tests and checks are our own. We do not claim to have written the shared structure from scratch. The `orca-plugins` repository shows no top-level license file at the time of this adaptation (2026-12-12), and its README says each plugin has "its own manifest and licence", so we state no license for the workflow's original and credit it for the structure and commands only. If its owners prefer that this be removed or reworded, open an issue.

## Bundled catalogs

### [contains-studio/agents](https://github.com/contains-studio/agents) — not bundled

A widely-referenced community catalog of multi-discipline subagents (design, engineering, marketing, studio-operations, testing, project-management, product). We **do not bundle** it: the upstream has no visible license at the time of writing, and Article VII (Attribution) requires a citable license before redistribution. The catalog is documented in [`agents/README.md`](./agents/README.md) as an opt-in external catalog; a future extension (phase 7) will make it installable from a licensed fork.

### `presets/mobile-ops/` runbooks

The 11 operational skills in `presets/mobile-ops/` (deploy-backend,
deploy-admin, build-ios, build-android, submit-ios, submit-android,
ota-update, release-notes, bump-version, start-dev, run-tests) are
generic runbooks for the "Cloud Run backend + Expo mobile on EAS +
React admin" shape. They ship with placeholders (`{{BACKEND_DIR}}`,
`{{MOBILE_DIR}}`, `{{ADMIN_DIR}}`, `{{GCP_PROJECT}}`, `{{GCP_REGION}}`,
`{{ARTIFACT_REPO}}`, `{{BACKEND_SERVICE}}`, `{{ADMIN_SERVICE}}`,
`{{CLOUD_SQL_INSTANCE}}`, `{{BACKEND_ASGI_MODULE}}`, `{{CELERY_APP}}`,
`{{APP_NAME}}`, `{{PROD_API_URL}}`, `{{PROD_ADMIN_URL}}`) to be
substituted at `aiadev install --preset mobile-ops --interactive` time.
No project-specific domain, identifier, or path survives in the preset.

### Vendored MCP schemas (`schemas/vendor/`)

JSON Schemas extracted from the [`mcp`](https://pypi.org/project/mcp/) Python
SDK v1.26.0 (Anthropic, MIT license) via `pydantic` `model_json_schema()`.
Used for offline validation of aiadev's `tools/list` and `prompts/list`
responses in CI. See `schemas/vendor/README.md` for extraction details.

## Reporting attribution gaps

If you recognize material in this repository that should be credited here and isn't, open an issue — we will correct it.
