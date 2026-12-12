# Pipeline pre-flight checks

`aiadev preflight` is a read-only checker that verifies a feature
directory holds the upstream artifacts a downstream pipeline skill
needs before that skill runs. Same code path serves both CI and the
in-skill call-out, so the diagnostics are byte-identical.

## What it checks

For a given `<skill>` and feature slug:

- **Artifact presence.** `spec.md` for every skill except `specify`,
  `plan.md` for `tasks` / `implement` / `analyze` / `finishing-a-branch`,
  and `tasks.md` for `implement` / `analyze` / `finishing-a-branch`.
- **`spec.md` shape.** Required `<!-- section: ... -->` anchors and zero
  unresolved `[NEEDS CLARIFICATION]` markers (the latter blocks `plan`).
- **`spec.md` content (`preflight plan`).** The spec lint reads the text,
  not only the anchors. Each of these aborts and names the place:
  - a required section (Problem, Users and stakeholders, Success criteria,
    Non-goals, User stories) is empty or still holds only the template text;
  - a `### Story N` has fewer than 3 acceptance scenarios;
  - an acceptance scenario lacks Given, When or Then, or has them out of
    order (`Dado`, `Quando` and `Então` count too).

  A vague qualifier (for example "fast" or "robust") in a Success criteria
  line or in a scenario, in a sentence with no number, is a warning only:
  it prints but does not abort. The list of terms per language is in
  `templates/lint/vague-qualifiers.toml`. A project overrides a language's
  list in the `[lint.vague_qualifiers]` table of `_aiadev/team.toml`; the
  override replaces that language's list whole, so write the full list. If
  the spec has no `Language` header or the language has no list, the check
  is skipped with a warning.
- **`plan.md` content (`preflight tasks`).** These abort:
  - one of Summary, Technical context, Constitution check, Architecture
    decisions, Project structure changes or Phase breakdown is empty or equal
    to the template (the headings are matched by their English titles; a
    missing title is a warning, and that section is not checked);
  - a row of the Constitution Check table has an empty Status, or still the
    template's `PASS / FAIL / N/A`.
- **Header coherence.** The `**Language:**` header in `spec.md` and
  `plan.md` must match. The `**Branch:**` header in `plan.md` must
  match the feature directory.
- **Git branch alignment.** The current git branch must match the
  feature directory (`feature/<slug>` or `feature/<slug>` with the
  numeric prefix stripped).
- **Review approval.** `finishing-a-branch` requires
  `.aiadev/review.yaml` at the repo root with `status: approved`.

Failures emit one single-line diagnostic per issue to stderr and exit
non-zero. With `AIADEV_PREFLIGHT=warn` (see below) the new content checks
are downgraded too: they print, and the exit code stays 0.

## CLI usage

```bash
# Check one feature for one upcoming skill.
aiadev preflight plan --feature 0010-pipeline-preflight-checks

# Check every feature directory in one shot. Use this on first upgrade
# to discover which in-flight branches need manual attention.
aiadev preflight --all
```

`--all` runs the highest stage already started for each feature
directory (the highest artifact present): if `tasks.md` exists it runs
the `implement` check, otherwise `tasks`, otherwise `plan`, otherwise
`specify`.

## Bypass for debugging

```bash
AIADEV_PREFLIGHT=warn aiadev preflight implement --feature my-thing
```

When `AIADEV_PREFLIGHT=warn`, diagnostics still print to stderr but the
exit code stays 0 and downstream skills continue. **This is a debugging
switch.** Setting it in CI defeats the whole point — keep it unset in
shared environments and document any exception in your project's
`CLAUDE.md`.

## Migration from older feature directories

Branches that completed review before this change need a
`.aiadev/review.yaml` stub before `finishing-a-branch` will run:

```yaml
status: approved
timestamp: 2026-04-21T00:00:00Z
```

Branches whose `spec.md` predates the section-anchor contract may need
the missing anchors added back. `aiadev preflight --all` lists them.

## Diagnostic format

Each issue is one line:

```
pre-flight: <what is wrong> — <how to fix it>
```

Examples:

```
pre-flight: tasks.md missing — run /aia:tasks first
pre-flight: spec.md has 2 unresolved [NEEDS CLARIFICATION] markers — run /aia:clarify first
pre-flight: language mismatch — spec.md=en, plan.md=pt-BR
pre-flight: spec.md Story 2 has 2 acceptance scenario(s), minimum is 3
pre-flight: spec.md Story 3 has no numbered acceptance scenarios (minimum is 3); number each scenario "1.", "2.", ... under the "Acceptance scenarios" label, bullets are not read
pre-flight: plan.md Constitution check: article 'Article 3' has an empty Status
pre-flight: git branch 'feature/other-thing' does not match feature directory '0010-pipeline-preflight-checks'
pre-flight: review approval missing — run /aia:requesting-code-review first
```

The string is stable: scripts and CI may grep for it. Changes to the
wording follow the constitution's amendment process.
