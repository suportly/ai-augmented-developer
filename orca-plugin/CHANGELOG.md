# Changelog

All notable changes to the **AI-Augmented Developer specs** Orca plugin are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.1.0] - 2026-12-12

First release. Manifest version: 0.1.0.

### Added

- A **Specs** panel that lists the `specs/NNNN-*` pipeline state of the focused project, grouped by worktree.
- Opening `spec.md`, `plan.md` or `tasks.md` from the panel in an Orca editor tab.
- Updates when spec files are saved, with a periodic rescan as a fallback.
- The spec status (`draft`, `approved`, `merged`, ...) closes the description of each spec: `implementing · 3/5 tasks · 2 open · approved`. The shared parser reads the `**Status:**` value that the repository's template and specs write, with an HTML comment or a ` — ` / ` - ` / ` (` suffix after it.
- Reading is bounded for repositories you did not write: files over 512 KiB are not read, the shared parsers scan lines in linear time and ignore lines over 4096 characters, and the tree is cut by size (400 KiB) as well as by item count, without splitting a surrogate pair in a key or label.
- Read-only operation: no network and no writes to the repository. Capabilities requested: `workspace:read` and `workspace:write`.
