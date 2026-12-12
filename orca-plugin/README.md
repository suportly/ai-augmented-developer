# AI-Augmented Developer specs (Orca plugin)

A panel for [Orca](https://github.com/stablyai/orca) that shows the state of the [AI-Augmented Developer](https://github.com/suportly/ai-augmented-developer) pipeline for the project in focus. It is the Orca counterpart of the VS Code Spec Explorer extension and reads the same `specs/NNNN-*` folders with the same parsers.

## What it does

- Groups the specs by worktree of the focused project, with the worktree name and branch.
- Lists each `specs/*/spec.md` with its title, status, pipeline state, tasks done over total, and open clarifications, newest id first.
- Opens `spec.md`, `plan.md` or `tasks.md` in an Orca editor tab when you click it.
- Updates when files are saved, with a periodic rescan as a fallback when file watching is not available. It does not promise a fixed latency.

## Install

There is no release yet: the manifest version is `0.0.0` (Unreleased), and the catalog entry in this repository has no pinned release. Installing from the catalog becomes available once the first release is published.

Until then, load the plugin for local development from a clone of the repository with `orca plugin dev load orca-plugin`. Orca shows the requested capabilities and you approve them (see Access below). This is the route the panel was verified with (together with `orca plugin validate`, `check`, `test` and `shot`); installing from the catalog has not been exercised, and the release entry the catalog needs is added by hand after the merge (`docs/RELEASING.md`, "Releasing the Orca plugin").

Once a release exists, the catalog route is Settings > Plugins > Add plugin > Catalog sources, with Git URL `https://github.com/suportly/ai-augmented-developer` and Git ref `main` (per the Orca UI strings, not yet exercised end to end).

The plugin lives in the `orca-plugin` folder of that repository. It needs Orca 1.4.259 or newer.

## Access

The plugin runs as a trusted worker: a Node process that runs as your user and reads files on your disk, so Orca asks for full-access approval at install time. It requests exactly these capabilities:

- `workspace:read`: to list the worktrees of the focused project and read which one is in focus (the workspace context).
- `workspace:write`: because Orca requires it for opening a file in the editor and for showing the worktree you clicked. Orca's approval prompt describes this access much more broadly, as "Open and rename your workspaces, hide projects from the sidebar or show them again, focus their terminals, open their files in Orca, and run its built-in commands". The plugin only calls Orca's open-workspace and open-file-in-editor methods; it does not rename or hide anything, focus a terminal or run a command, but the permission itself would allow it.

It uses no network and never writes to your repository. It does not send anything to a terminal or launch agents. It does not log the content of your specs. The one piece of spec text that is not a log line is the value of a `**Status:**` line the parser could not read: it travels in the data sent to the panel and is shown there (cut at 120 characters) as `unknown status (...)`, on your machine only.

## Limitations

- Local workspaces only. Worktrees on SSH, WSL or another host show a warning instead of a list.
- Read-only: the panel does not edit specs or run skills.
- Opening a file does not jump to a line: Orca's editor API takes only a path.
- Windows is not tested; it was developed and measured on macOS. Path handling on Windows and file watching on Linux are unverified.
- A spec whose `**Status:**` value is outside the known vocabulary (`draft`, `in review`, `approved`, `implemented`, `pr open`, `merged`) is shown with the status `unknown`. A known value followed by an HTML comment or by a suffix after ` — `, ` - ` or ` (` (for example `PR Open — #34`) counts as that value. This follows the VS Code extension's parser on purpose, but the two clients agree only once the extension is released with the same fix: it is still under Unreleased in the extension changelog, so until then the extension published today shows `Unknown` for these values where this plugin shows the status.
- Specs are read from files you may not have written, so the reader is bounded: a file over 512 KiB is not read (the spec is listed as unknown, with the reason), and a line over 4096 characters is ignored by the parsers instead of being cut, so a task on such a line is not counted and a `**Status:**` line that long reads as `unknown`. The panel also keeps the tree under Orca's limits (item count and size of the data, 400 KiB here) by cutting the tail of each worktree, which ends in a note such as `… 12 more specs not shown`. Not covered: with more than about 950 worktrees the worktree rows alone exceed Orca's limit, and the number of specs read per worktree has no cap (only what is drawn is cut).
- The panel is about 258 px wide (see `specs/0037-orca-spec-explorer/evidence/panel.png`, taken on Orca 1.4.305), and Orca cuts text that does not fit: for specs with tasks the title and the tail of the description are cut, and the status, which comes last in the description, is the part most often lost. The capture predates the status parsing fix, so it still shows `unknown` for many specs.

## Side effect to know about

When you open an artifact of a worktree that is not the focused one, the plugin asks Orca to show that worktree before opening the file. This was observed on Orca 1.4.305 with a second worktree of the same project: the focus moved to that worktree, as if you had clicked it in the sidebar, and the list neither reordered nor lost any group. What was not captured is the editor tab itself; the evidence is Orca's answer to the open request and the change of the "current" mark (`specs/0037-orca-spec-explorer/evidence/commands.txt`). Opening an artifact of the focused worktree only opens the editor tab.

## Development

```bash
cd orca-plugin
npm install
npm test
npm run typecheck
```

With Orca installed, two more checks run the panel in Orca's own renderer, offline and without opening the app: `orca plugin check .` draws it in every scenario of `src/panel.check.ts`, and `orca plugin test .` runs `src/panel.test.tsx`, which presses real Tree items. `npm test` runs both through `test/unit/panelCheck.spec.ts` and `test/unit/panelKit.spec.ts`, and skips them when the Orca CLI is missing.

The parsers under `src/vendor` are copies of the extension's; `npm run sync-vendor` refreshes them and a test fails if they drift.

## License

See the repository [LICENSE](https://github.com/suportly/ai-augmented-developer/blob/main/LICENSE).
