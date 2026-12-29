# Releasing aiadev

The package is published to [PyPI](https://pypi.org/project/aiadev/) by
the `.github/workflows/publish.yml` workflow on every GitHub release
event. Authentication uses **OIDC trusted publishing** — no long-lived
API token lives in this repository.

Two more artefacts have their own release lanes, both driven by a version
bump in their `package.json` on `main`: the VS Code extension
(`.github/workflows/vscode-extension.yml`, Marketplace, `VSCE_PAT` secret)
and the npm package `@aiadev/smart-mcp-proxy`
(`.github/workflows/smart-mcp-proxy.yml`, npm registry, `NPM_TOKEN` secret;
see [npm: smart-mcp-proxy](#npm-smart-mcp-proxy) at the end).

The Orca plugin (`orca-plugin/`) is the exception: no workflow publishes it.
It is distributed through `orca-catalog.json` and released by hand, in two
commits (see [Releasing the Orca plugin](#releasing-the-orca-plugin) at the
end).

This document covers the **one-time setup** (per-maintainer), the
**routine release flow** (every release), and the most common
**failure modes**.

## One-time setup

You only do this once for the lifetime of the package on PyPI.

### 1. Reserve the project name

If the package has never been uploaded:

1. Build a wheel locally (`python scripts/sync_assets.py && python -m build`).
2. Upload the very first release manually with a token to register the
   project name. Subsequent releases are automated.

```bash
pip install --upgrade twine
twine upload --repository pypi dist/aiadev-0.6.0-py3-none-any.whl dist/aiadev-0.6.0.tar.gz
```

(You will be prompted for a username `__token__` and an API token created
at <https://pypi.org/manage/account/token/>.)

If the project already exists on PyPI under a different owner, change
the package name in `pyproject.toml` (`name = "ai-augmented-developer"`
is the agreed fallback) and adjust this document plus the CHANGELOG
before continuing.

### 2. Configure the trusted publisher on pypi.org

On <https://pypi.org/manage/project/aiadev/settings/publishing/> click
**Add a new pending publisher** (or **trusted publisher** if the
project already exists) with:

| Field | Value |
| --- | --- |
| PyPI Project Name | `aiadev` |
| Owner | `suportly` |
| Repository name | `ai-augmented-developer` |
| Workflow name | `publish.yml` |
| Environment name | `pypi` |

### 3. Configure the GitHub environment

On <https://github.com/suportly/ai-augmented-developer/settings/environments>:

1. **New environment** -> name `pypi`.
2. (Optional) Add a deployment protection rule requiring an approver
   on every release; without it, every triggered release publishes.
3. Save.

The `pypi` environment name **must** match what you typed on pypi.org.

## Routine release

After the one-time setup is complete:

1. Make sure `main` is green and contains everything you want to ship.
2. Bump the version on `main`:

   ```bash
   git checkout main && git pull
   echo "0.7.0" > VERSION
   # Move the [Unreleased] CHANGELOG entries to a new [0.7.0] section.
   git add VERSION CHANGELOG.md
   git commit -m "chore(release): 0.7.0"
   ```

3. Tag and push:

   ```bash
   git tag -a v0.7.0 -m "Release 0.7.0 — <one line summary>"
   git push origin main
   git push origin v0.7.0
   ```

4. Create the GitHub release for the tag (this is what triggers the
   workflow):

   ```bash
   gh release create v0.7.0 --title "v0.7.0 — <one line>" \
     --notes "$(awk '/^## \[0\.7\.0\]/{flag=1; next} /^## \[/{flag=0} flag' CHANGELOG.md)"
   ```

5. Watch the publish workflow:

   ```bash
   gh run watch --exit-status $(gh run list --workflow publish.yml --limit 1 --json databaseId -q '.[0].databaseId')
   ```

   On success, `pip install aiadev==0.7.0` works for everyone.

## Failure modes

### `400 File already exists`

PyPI does not allow re-uploading the same version. Fix: bump the
version in `VERSION`, redo step 2 onward.

### `403 invalid-publisher`

Trusted publisher is not configured (or the workflow file path /
environment name does not match what you typed on pypi.org). Re-check
the **One-time setup** section, then re-run the workflow:

```bash
gh run rerun --failed
```

### Workflow does not start at all

Confirm the release was actually published (not "draft"):

```bash
gh release view v0.7.0 --json isDraft
```

If `isDraft: true`, the workflow does not run. Use
`gh release edit v0.7.0 --draft=false` to publish.

### Wheel is missing assets

If end users see `FrameworkNotFound` after `pip install aiadev`,
`scripts/sync_assets.py` did not run before `python -m build`. The CI
workflow runs it automatically; for local builds, run it manually
before invoking `build`.

## Verifying a release end-to-end

After publish, in any directory:

```bash
pipx install aiadev==0.7.0
aiadev --version
aiadev doctor
mkdir /tmp/smoke && cd /tmp/smoke
aiadev install --preset lean --non-interactive --vars PROJECT_NAME=Smoke
ls .aiadev/installed.yaml CLAUDE.md
```

If all four commands succeed, the release is healthy.

## Releasing the VS Code extension

The `aiadev Spec Explorer` extension (`vscode-extension/`) auto-releases
whenever a new version lands on `main`. There is no manual tag step.

### Routine release

1. On a feature branch, edit `vscode-extension/package.json` to bump
   `version`, and add a matching `## [X.Y.Z] - YYYY-MM-DD` block to
   `vscode-extension/CHANGELOG.md`.
2. Open a PR, get review, merge to `main`.

That's it. The `vscode-extension` workflow on `main` push reads
`vscode-extension/package.json`, checks whether the tag
`vscode-extension-v<version>` already exists on origin, and if not:

- Builds and packages the VSIX.
- Creates and pushes the `vscode-extension-v<version>` tag.
- Publishes to the VS Code Marketplace (when `VSCE_PAT` is configured).
- Creates a GitHub release with the VSIX attached.

If the tag already exists, the workflow skips silently — every main
push is idempotent.

### Manual re-cut

Pushing a `vscode-extension-v*` tag directly still works, e.g. to
re-publish an existing version after a Marketplace outage:

```bash
git tag -a vscode-extension-v0.0.11 -m "re-cut 0.0.11"
git push origin vscode-extension-v0.0.11
```

### Why this matters

Until 2026-05-14 the workflow only fired on tag push. When PR #35
bumped to 0.0.11 without a matching tag (the bump was bundled inside
a feature PR), the Marketplace stayed on 0.0.10 and the gap was only
caught by a user report. The auto-release flow above eliminates that
failure mode.


## npm: smart-mcp-proxy

`packages/smart-mcp-proxy` ships to the npm registry as
`@aiadev/smart-mcp-proxy` through `.github/workflows/smart-mcp-proxy.yml`.
The lane mirrors the VS Code extension: every push and PR touching the
package builds, tests and packs it; a **main push whose `package.json`
version has no `smart-mcp-proxy-v<version>` tag yet** publishes and then
tags; a manual `smart-mcp-proxy-v*` tag push re-cuts a release.

### One-time setup

1. On npmjs.com make sure you own the `aiadev`
   scope: either create the **organization** `aiadev` (free for public
   packages) or rename the package in `packages/smart-mcp-proxy/package.json`
   to a scope you own (`@<your-user>/smart-mcp-proxy`) or to the unscoped
   `smart-mcp-proxy`. The workflow reads the name from `package.json`.
2. Create a **granular access token** (Access Tokens → Generate new token →
   Granular) with *Read and write* on packages, scoped to `@aiadev`, and
   with **bypass 2FA for automation** enabled, otherwise `npm publish` from
   CI fails on the 2FA prompt.
3. Store it in the repository:

   ```bash
   gh secret set NPM_TOKEN --repo suportly/ai-augmented-developer
   ```

Until `NPM_TOKEN` exists the workflow still runs build and tests but skips
the publish, the tag and the GitHub release with a warning, so nothing gets
marked as released without an actual publish.

### Routine release

1. Bump `version` in `packages/smart-mcp-proxy/package.json` (and note it in
   `CHANGELOG.md` under the framework version that ships alongside).
2. Merge to `main`. The workflow publishes with provenance
   (`npm publish --provenance --access public`), creates the
   `smart-mcp-proxy-v<version>` tag and attaches the tarball to a GitHub
   release named `smart-mcp-proxy <version>`.
3. Verify: `npm view @aiadev/smart-mcp-proxy version`.

### Retrying a failed publish

The tag is created only after a successful publish, so a failed run (expired
token, missing scope) can simply be re-run from the Actions tab or by pushing
`main` again. If a tag was pushed by hand before the publish succeeded,
delete it (`git push origin :refs/tags/smart-mcp-proxy-v<version>`) or push
the tag again to take the manual re-cut path.

## Releasing the Orca plugin

The Orca plugin `suportly.aiadev-spec-explorer` (`orca-plugin/`, spec 0037)
is not uploaded anywhere. Orca reads `orca-catalog.json` at the root of this
repository (`source.ref: "main"`, `source.path: "orca-plugin"`) and installs
the release pinned in the entry's `releases`. A release is therefore an
entry in that file, not a package.

### What was measured, and what was not

- `orca plugin validate .` at the repository root exits 0 with no complaints
  since the first release entry landed, and
  `orca-plugin/test/unit/catalog.spec.ts` asserts it (plus the shape and the
  newest-first order of the pinned releases). Before it, the command exited 2
  with exactly one complaint,
  `plugins[0]: releases: is required` (Orca 1.4.305, spec 0037 task T030).
  Orca requires at least one pinned release per plugin.
- `orca plugin release-entry <dir>` (read from its `--help`) validates the
  plugin like `orca plugin validate`, hashes the files of the **committed
  `HEAD`**, not the working tree, and prints the `releases` entry to paste
  into `orca-catalog.json` (plus `source.path` when the plugin is a
  subdirectory). It is offline and read-only. It fails with exit 2
  (`plugin_invalid`) when the folder is invalid and with `invalid_argument`
  when the folder is not committed in a Git repository or `HEAD` has no
  installable release. Uncommitted changes are left out, with a note.
- `release-entry` was run for real on f638604 (tag `orca-plugin-v0.1.0`) and
  produced the 0.1.0 entry in `orca-catalog.json`.
- Not exercised yet: installing from the catalog in Orca, and whether CI
  notices an entry that is out of date with the content of `orca-plugin/`.
  The CI catalog check only validates the format.

### Rules

- **The entry pins a full 40-character commit, never a tag or branch.** Paste
  the output of the command; do not write the commit or the `contentHash` by
  hand.
- The commit has to be already on `main` (the catalog's `ref`) when the entry
  is generated. This is inferred, not read from `--help`: spec 0037 task T030
  concluded it, and `release-entry` being offline and local-Git-only fits it
  (it hashes the committed `HEAD`). With a squash merge the feature-branch
  commit does not exist on `main`, so generate the entry after the merge.
- The hash only exists after the plugin commit does, so the entry cannot be
  part of the same commit as the plugin change. A later commit updates the
  catalog entry.
- History: the first release (0.1.0) was recorded on 2026-12-12 in commit
  d154a6f; since then the catalog step of `.github/workflows/orca-plugin.yml`
  gates the PR. A change that leaves `orca-catalog.json` invalid for Orca now
  fails CI, so validate the entry on the PR branch (step 5) before merging.

### Routine release

1. On a feature branch, bump `version` in `orca-plugin/orca-plugin.json`
   (keep `orca-plugin/package.json` and its lock file equal), update the
   version named in `orca-plugin/README.md` and in the root `README.md` (the
   tests compare them with the manifest), and move the
   `orca-plugin/CHANGELOG.md` `[Unreleased]` entries to a `## [X.Y.Z]`
   block. For the first release, also replace the "no release yet" notes in
   `orca-plugin/README.md` and `orca-plugin/CHANGELOG.md` with the version,
   and describe only the install route that was actually exercised in Orca.
   Everything under `orca-plugin/` that ships must be in this PR, before the
   tag. Open a PR, get review, merge to `main`.
2. Tag the merge commit on `main` and push the tag:

   ```bash
   git checkout main && git pull
   git tag -a orca-plugin-v<version> -m "Orca plugin <version> — <one line summary>"
   git push origin orca-plugin-v<version>
   ```

3. From a clean checkout of that commit, generate the entry (do not run it
   from a branch whose `HEAD` is not on `main`):

   ```bash
   orca plugin release-entry orca-plugin
   ```

4. Paste the printed entry at the **top** of `plugins[0].releases` in
   `orca-catalog.json`, keep the older entries below it, and commit it on its
   own, as the later commit that
   updates the catalog entry. The commit changes only `orca-catalog.json`,
   outside `source.path`. Open a PR.
5. On the branch of that PR, **before merging**, check the result at the
   repository root:

   ```bash
   orca plugin validate .
   ```

   It must exit 0 with no complaints. If it does not, fix the entry; do not
   move the tag. Merge only after it passes.

To ship any change under `orca-plugin/` to users, repeat the routine with a
new version, a new tag and a new entry: the pinned release does not follow
`main`. Edits to tests or CI that are not meant to reach users (the checklist
below) do not need a release, because the pinned commit stays what it is.
Likewise, edits to `orca-plugin/README.md` or `orca-plugin/CHANGELOG.md`
after a release do not change what users install: the 0.1.0 entry, for
example, pins f638604, and whoever installs it gets the README of that commit.

### First release only: switch the catalog gate on

The first entry also ended the "invalid catalog" period. This was done in a
follow-up PR **after** the step 4 PR is merged (before that, the gate would
have failed). It touched `.github/` and the specs under `orca-plugin/test/`,
not what the release installs:

- [x] In `.github/workflows/orca-plugin.yml`, remove `continue-on-error: true`
  from the step "Validate the catalog root" and update the comment above it.
- [x] In `orca-plugin/test/unit/ciWorkflow.spec.ts`, invert the assertion that
  expected `continue-on-error` on that step (now neither validator step has it).
- [x] In `orca-plugin/test/unit/catalog.spec.ts`, change the last test to
  expect `orca plugin validate .` to exit 0 with an empty list of complaints
  (it expected exit 2 and the single `releases` complaint).
- [x] Update `orca-plugin/test/unit/releasing.spec.ts`, which asserts the
  text of this section and used to assert that the catalog step had
  `continue-on-error`.
- [x] `orca-plugin/test/unit/repoDocs.spec.ts` (the `[Unreleased]` and
  "no release yet" anchors for the root CHANGELOG and README) is updated in
  the release PR of step 1, not here, because the root README and CHANGELOG
  wording changes there; do not loosen the anchors. Nothing to do in this
  follow-up.

Done for 0.1.0. Later releases do not repeat this checklist: the gate stays
on, which is why step 5 validates the entry before the merge.
