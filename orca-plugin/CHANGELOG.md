# Changelog

All notable changes to the **AI-Augmented Developer specs** Orca plugin are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

Manifest version: 0.0.0 (nothing released yet).

### Added

- A **Specs** panel that lists the `specs/NNNN-*` pipeline state of the focused project, grouped by worktree.
- Opening `spec.md`, `plan.md` or `tasks.md` from the panel in an Orca editor tab.
- Updates when spec files are saved, with a periodic rescan as a fallback.
- The spec status (`draft`, `approved`, `merged`, ...) closes the description of each spec: `implementing · 3/5 tasks · 2 open · approved`. The shared parser reads the `**Status:**` value that the repository's template and specs write, with an HTML comment or a ` — ` / ` - ` / ` (` suffix after it.
- Read-only operation: no network and no writes to the repository. Capabilities requested: `workspace:read` and `workspace:write`.
