"""Preset install / uninstall orchestration.

Sits on top of :mod:`placeholders` (substitution), :mod:`install_manifest`
(persistence), and the per-platform handlers in :mod:`aiadev.platforms`.

Responsibilities in one paragraph: load the preset's ``preset.yaml``,
walk every artifact the platform handler declares, substitute the user's
variables, decide (for each artifact) whether to write, skip, or flag a
conflict, update ``.aiadev/installed.yaml``, and return a structured
:class:`InstallReport`. Uninstall walks the manifest in reverse, removing
only files whose sha256 still matches what the installer recorded; a
re-install applies that same rule to files the framework stopped shipping.

The engine is pure-enough for tests: every side effect is a file write
inside ``project_root``, and the callers inject ``now=`` for
deterministic timestamps.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import os
import posixpath
from dataclasses import dataclass, field, replace
from enum import Enum
from pathlib import Path, PurePosixPath, PureWindowsPath

import yaml

from . import __version__
from .framework_artifacts import iter_framework_artifacts
from .install_manifest import (
    InstalledFile,
    InstalledPreset,
    Manifest,
    compute_sha256,
    load as load_manifest,
    save as save_manifest,
)
from .placeholders import find_unresolved, substitute
from .platforms import antigravity, claude_code, codex, cursor, gemini, opencode

# Stable order commands/agents/skills install in. Preserves the legacy
# agent_file→constitution→skill order for manifests that already exist,
# and slots the new command/agent roles between constitution and skill.
_ROLE_PRIORITY = {
    "agent_file": 0,
    "constitution": 1,
    "rule": 2,
    "command": 3,
    "agent": 4,
    "skill": 5,
    "mcp": 6,
}

MANIFEST_REL_PATH = Path(".aiadev") / "installed.yaml"

# Story 2 sc1 of specs/0014-bmad-inspired-evolutions: every project
# install emits an empty `_aiadev/team.toml` (commit-ready, header-only)
# and ensures `.gitignore` carries the lines for `_aiadev/user.toml` and
# the local review verdict (not all of `.aiadev/`: `installed.yaml` may be
# committed).
_AIADEV_DIR = Path("_aiadev")
_TEAM_TOML_REL = _AIADEV_DIR / "team.toml"
_GITIGNORE_LINES = ("_aiadev/user.toml", ".aiadev/review.yaml")
_TEAM_TOML_TEMPLATE_REL = Path("templates") / "_aiadev" / "team.toml"
_TEAM_TOML_FALLBACK = (
    "# _aiadev/team.toml — committed, project-level customization\n"
    "\n"
    "# This file overrides the base configuration shipped by skills.\n"
    "# Precedence: user.toml > team.toml > base (skill's customize.toml).\n"
    "# Tables deep-merge; arrays of tables match by `code` or `id`\n"
    "# (replace-or-append). Scalars: the rightmost layer wins.\n"
    "#\n"
    "# Place personal/local overrides in `_aiadev/user.toml` (gitignored).\n"
    "# See docs/customization.md for the full merge rules and examples.\n"
)

_PLATFORMS = {
    "claude_code": claude_code,
    "cursor": cursor,
    "codex": codex,
    "opencode": opencode,
    "gemini": gemini,
    "antigravity": antigravity,
}


class InstallMode(str, Enum):
    INSTALL = "install"
    DRY_RUN = "dry_run"
    UNINSTALL = "uninstall"


class InstallError(RuntimeError):
    """Raised when an install cannot proceed (missing preset, unresolved placeholders, …)."""


@dataclass
class InstallReport:
    """Structured outcome of one install / dry-run / uninstall call."""

    preset_name: str
    mode: InstallMode
    written: list[Path] = field(default_factory=list)
    skipped: list[Path] = field(default_factory=list)  # present, identical
    conflicts: list[Path] = field(default_factory=list)  # present, differs
    removed: list[Path] = field(default_factory=list)
    # Files the framework stopped shipping that the user had hand-edited
    # (spec 0030 Story 6 sc1): kept on disk, dropped from the manifest and
    # listed here. Also lists a manifest entry that points outside the
    # install root (see :func:`_inside_root`), which is never touched.
    # Deliberately not ``conflicts`` — nothing is wrong, so :attr:`ok`
    # ignores them and the exit code stays 0.
    preserved: list[Path] = field(default_factory=list)
    unresolved: list[str] = field(default_factory=list)
    # Artifacts the handler reports as not installable under the current
    # scope (user scope refuses agent_file and constitution). One entry
    # per skipped artifact, human-readable for CLI output.
    skipped_unsupported: list[str] = field(default_factory=list)
    # Limitations the handler declares through its optional
    # ``install_notes()`` (spec 0038 ADR-4), in the handler's order. The
    # CLI prints them; they never affect :attr:`ok`.
    notes: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.conflicts and not self.unresolved


def _utc_now_iso() -> str:
    return (
        dt.datetime.now(dt.timezone.utc)
        .isoformat(timespec="seconds")
        .replace("+00:00", "Z")
    )


def _load_preset_yaml(preset_path: Path) -> dict:
    manifest = preset_path / "preset.yaml"
    if not manifest.is_file():
        raise InstallError(f"preset.yaml not found at {manifest}")
    data = yaml.safe_load(manifest.read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict):
        raise InstallError(f"{manifest}: expected a mapping at the root")
    return data


def _manifest_path(install_root: Path) -> Path:
    return install_root / MANIFEST_REL_PATH


def _load_or_create_manifest(install_root: Path) -> Manifest:
    path = _manifest_path(install_root)
    if path.is_file():
        return load_manifest(path)
    return Manifest(aiadev_version=__version__)


def _to_rel(target: Path, install_root: Path) -> str:
    return str(target.relative_to(install_root)).replace("\\", "/")


def _normalize_rel(rel: str) -> str:
    """Spell a manifest path the way the engine writes one (:func:`_to_rel`).

    Forward slashes with ``.`` and ``..`` collapsed, lexically. It is the
    key every previous-record entry is compared by, so an alias of a
    shipped file (``./AGENTS.md``) in a hand-edited manifest is that file,
    not a second one.
    """
    return posixpath.normpath(rel.replace("\\", "/"))


def _inside_root(install_root: Path, rel: str) -> Path | None:
    """Return ``install_root / rel`` if the manifest entry stays inside the root.

    ``None`` for anything that would leave it — absolute paths, drive or
    root-anchored paths, ``..`` that climbs above the root, or the root
    itself — and the caller must then never stat, hash, delete or prune
    it. Install and uninstall delete whatever the (committable, hence
    untrusted) manifest names, so every path from it goes through here.
    The check is lexical on purpose: symlinks are not resolved, so a
    ``.claude/skills`` that points elsewhere keeps working.
    """
    windows = PureWindowsPath(rel)
    if windows.drive or windows.root:  # also catches POSIX "/abs"
        return None
    parts = PurePosixPath(_normalize_rel(rel)).parts
    if not parts or parts[0] == "..":
        return None
    return install_root.joinpath(*parts)


def _resolve_install_root(scope: str, project_root: Path) -> Path:
    """Return the root under which artifacts land for the given scope.

    Project scope -> the project directory (current behaviour).
    User scope    -> the user's home directory.
    """
    if scope == "user":
        return Path.home()
    if scope == "project":
        return project_root
    raise InstallError(f"unknown scope: {scope!r} (expected 'project' or 'user')")


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _write_one_target(
    target: Path,
    rendered: str,
    role: str,
    *,
    install_root: Path,
    mode: InstallMode,
    force: bool,
    previous_by_path: dict[str, InstalledFile],
    report: InstallReport,
    recorded_files: list[InstalledFile],
) -> None:
    """Decide write/skip/conflict for a single resolved ``target`` and act on it.

    Shared by the primary per-artifact target and the optional
    claude-code/gemini agent-file wrapper (spec 0016 Story 3, ADR-5) so
    both go through identical conflict-detection semantics: a file
    already on disk with a hash the manifest doesn't recognize (and that
    doesn't match what we're about to write) is a conflict, not a
    silent overwrite.
    """
    target_rel = _to_rel(target, install_root)
    rendered_sha = _sha256_text(rendered)

    if target.is_file():
        current_sha = compute_sha256(target)
        prev = previous_by_path.get(target_rel)
        recognized = prev is not None and prev.sha256 == current_sha
        if recognized and rendered_sha == current_sha:
            # Identical; nothing to do, but keep the record.
            report.skipped.append(target)
            recorded_files.append(InstalledFile(target_rel, rendered_sha, role))
            return
        if recognized or force:
            if mode is InstallMode.INSTALL:
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(rendered, encoding="utf-8")
            report.written.append(target)
            recorded_files.append(InstalledFile(target_rel, rendered_sha, role))
            return
        # Target is present, not tracked (or edited) → conflict.
        report.conflicts.append(target)
        if prev is not None:
            recorded_files.append(prev)
        return

    # Fresh file — write and record.
    if mode is InstallMode.INSTALL:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(rendered, encoding="utf-8")
    report.written.append(target)
    recorded_files.append(InstalledFile(target_rel, rendered_sha, role))


def install(
    preset_path: Path,
    project_root: Path,
    variables: dict[str, str],
    *,
    platform: str = "claude_code",
    mode: InstallMode = InstallMode.INSTALL,
    force: bool = False,
    allow_unresolved: bool = False,
    scope: str = "project",
    framework_root: Path | None = None,
    now: str | None = None,
    manifest: Manifest | None = None,
) -> InstallReport:
    """Install or re-install a preset into ``project_root`` (or ``$HOME``).

    ``scope='project'`` (default) writes into ``project_root``. ``scope='user'``
    writes into the current user's home directory, covering only the
    roles each platform reports via ``user_scope_supported``; agent files
    and constitutions are skipped and noted in
    :attr:`InstallReport.skipped_unsupported`. A handler may also define an
    optional ``role_supported(role) -> bool``; artifacts of a role it
    refuses are skipped and noted there too, in any scope. Another optional
    function, ``install_notes() -> tuple[str, ...]``, declares the target's
    limitations; they are copied, in order, to :attr:`InstallReport.notes`
    in every mode (``DRY_RUN`` included).

    Placeholders are validated for every artifact before the first write:
    an unresolved ``{{TOKEN}}`` raises :class:`InstallError` naming the
    offending file(s) with nothing written and the manifest untouched
    (unless ``allow_unresolved``, which writes the literal tokens and
    reports their keys).

    Files the previous install of this preset recorded but the framework no
    longer ships are retired by the same hash rule as uninstall: unedited
    ones are removed (:attr:`InstallReport.removed`), hand-edited ones are
    kept and listed in :attr:`InstallReport.preserved` — never a conflict,
    and ``force`` does not delete them. Only paths under this platform's
    managed roots (:func:`_managed_roots`) are candidates; the rest of the
    previous record, such as another platform's files, is carried over
    untouched and stays tracked. A role ``mcp`` file (``.mcp.json``, the
    one file every server of the project lives in) is never a candidate.
    A path another preset's record still lists is not this preset's to
    delete: it leaves this record, stays on disk and is not reported, so
    the last preset to stop shipping a shared file is the one that
    removes it.

    ``mode=InstallMode.DRY_RUN`` produces the same report without writing.
    ``mode=InstallMode.UNINSTALL`` removes the preset's files using the
    scope-appropriate manifest.

    ``manifest`` is the manifest to read and update instead of the one on
    disk. A caller that re-installs several presets in ``DRY_RUN`` (``aiadev
    sync --dry-run``) passes the same object to each call: nothing is
    saved, but this preset's new record is applied to it in memory, so the
    next preset decides about shared files from the records a real run
    would have saved. Without it the manifest is loaded from disk. In
    INSTALL it is the object saved (and UNINSTALL saves it too), so pass it
    only when it is the current record.

    ``framework_root`` points at the ``aiadev`` checkout whose top-level
    ``commands/``, ``agents/``, and ``skills/`` directories are always
    installed alongside the preset's own artifacts. When ``None`` (the
    default), only preset artifacts are installed — this keeps the
    narrow-scope tests from picking up the real framework's pipeline.
    The CLI always passes a concrete ``framework_root``.
    """
    platform_module = _PLATFORMS.get(platform)
    if platform_module is None:
        raise InstallError(f"unknown platform: {platform!r}")

    install_root = _resolve_install_root(scope, project_root)
    role_supported = getattr(platform_module, "role_supported", None)

    preset_data = _load_preset_yaml(preset_path)
    preset_name = preset_data.get("name", preset_path.name)
    preset_version = str(preset_data.get("version", "0.0.0"))

    if manifest is None:
        manifest = _load_or_create_manifest(install_root)
    existing = manifest.find_preset(preset_name)

    if mode is InstallMode.UNINSTALL:
        return _perform_uninstall(install_root, manifest, existing, preset_name, force)

    report = InstallReport(preset_name=preset_name, mode=mode)
    install_notes = getattr(platform_module, "install_notes", None)
    if install_notes is not None:
        report.notes.extend(install_notes())
    previous = (
        [replace(f, path=_normalize_rel(f.path)) for f in existing.files]
        if existing
        else []
    )
    previous_by_path = {f.path: f for f in previous}
    recorded_files: list[InstalledFile] = []

    artifacts = _collect_artifacts(framework_root, platform_module, preset_path)

    # Pass 1 — render every artifact and validate its placeholders before
    # the first write (spec 0030 Story 4 sc2): an unresolved-placeholder
    # failure must have no side effects, so nothing lands on disk and the
    # manifest is untouched. The re-run after fixing the variable is then a clean
    # install instead of a wall of conflicts on half-written files.
    prepared: list[tuple[str, str, str]] = []
    offenders: list[str] = []
    for role, name, source_path, verbatim in artifacts:
        # Under user scope, skip artifacts the handler says are not
        # installable there (agent_file, constitution). They stay
        # project-local.
        if scope == "user" and not platform_module.user_scope_supported(role):
            report.skipped_unsupported.append(
                f"role={role!r} skipped: not installable under --scope user"
            )
            continue
        # Optional handler veto (spec 0038 ADR-2): a target without a
        # place for this kind of artifact writes nothing for it.
        if role_supported is not None and not role_supported(role):
            report.skipped_unsupported.append(
                f"role={role!r} skipped: not supported by platform {platform!r}"
            )
            continue

        source_text = source_path.read_text(encoding="utf-8")
        if verbatim:
            # Framework-generic artifacts (commands, agents, skills
            # shipped by aiadev itself) are copied as-is: their
            # ``{{UPPER_SNAKE}}``-looking tokens are runtime markers the
            # AI fills in — not install-time variables.
            rendered = source_text
        else:
            rendered = substitute(source_text, variables)
            unresolved = find_unresolved(rendered)
            if unresolved:
                report.unresolved.extend(unresolved)
                # Cite the preset-relative file so the author knows where
                # the stray token lives, not just which key it is.
                offenders.append(
                    f"{_to_rel(source_path, preset_path)} ({', '.join(unresolved)})"
                )
        prepared.append((role, name, rendered))

    if offenders and not allow_unresolved:
        raise InstallError(
            "unresolved placeholders after substitution: " + "; ".join(offenders)
        )

    # Pass 2 — write.
    for role, name, rendered in prepared:
        # Platforms may transform rendered content per-role (Gemini
        # converts markdown commands to TOML, for example). The hook is
        # optional; default is a pass-through.
        render_hook = getattr(platform_module, "render_target", None)
        if render_hook is not None:
            rendered = render_hook(role, name, rendered)

        target = _resolve_artifact_target(
            platform_module, role, name, install_root, scope
        )
        _write_one_target(
            target,
            rendered,
            role,
            install_root=install_root,
            mode=mode,
            force=force,
            previous_by_path=previous_by_path,
            report=report,
            recorded_files=recorded_files,
        )

        # Spec 0016 Story 3 / ADR-5: claude-code and gemini additionally
        # emit a thin wrapper file (CLAUDE.md / GEMINI.md) pointing at the
        # canonical agent_file target resolved above. The hook is optional
        # — platforms that already share AGENTS.md as their one physical
        # agent file (cursor/codex/opencode) do not define it, so nothing
        # extra is written for them.
        wrapper_hook = getattr(platform_module, "wrapper_target", None)
        render_wrapper_hook = getattr(platform_module, "render_wrapper", None)
        if wrapper_hook is not None and render_wrapper_hook is not None:
            wrapper_path = wrapper_hook(role, name, install_root, scope=scope)
            if wrapper_path is not None:
                wrapper_text = render_wrapper_hook(role, target.name)
                if wrapper_text is not None:
                    _write_one_target(
                        wrapper_path,
                        wrapper_text,
                        role,
                        install_root=install_root,
                        mode=mode,
                        force=force,
                        previous_by_path=previous_by_path,
                        report=report,
                        recorded_files=recorded_files,
                    )

    # Files this preset used to ship but no longer does would otherwise
    # drop out of the manifest and stay on disk, silently orphaned. What
    # this platform does not manage is carried over instead, so the record
    # keeps tracking the other platforms' files. What another preset's
    # record still lists is that preset's file as well: not ours to delete.
    owned_elsewhere = {
        _normalize_rel(f.path)
        for other in manifest.installed_presets
        if other.name != preset_name
        for f in other.files
    }
    stale, carried = _split_previous(
        previous, recorded_files, install_root, scope, platform_module, owned_elsewhere
    )
    _retire_stale_files(stale, install_root=install_root, mode=mode, report=report)
    recorded_files.extend(carried)

    merged_vars: dict[str, str] = {}
    if existing is not None:
        merged_vars.update(existing.variables)
    merged_vars.update(variables)
    # Applied in memory in every mode, so a DRY_RUN over several presets
    # that share one manifest object sees each record a real run would
    # have saved. Only INSTALL persists it.
    manifest.upsert(
        InstalledPreset(
            name=preset_name,
            version=preset_version,
            installed_at=now or _utc_now_iso(),
            variables=merged_vars,
            files=recorded_files,
        )
    )

    if mode is InstallMode.INSTALL:
        save_manifest(manifest, _manifest_path(install_root))

        # Customization stubs land at the project root only — they are a
        # consumer-project concern, not a per-user-home one. The helpers
        # are idempotent: re-running install never overwrites a hand-edit
        # nor duplicates a .gitignore line.
        if scope == "project":
            _ensure_team_toml_stub(project_root, framework_root)
            _ensure_gitignore_entry(project_root)

    return report


def _split_previous(
    previous: list[InstalledFile],
    recorded_files: list[InstalledFile],
    install_root: Path,
    scope: str,
    platform_module,
    owned_elsewhere: set[str],
) -> tuple[list[InstalledFile], list[InstalledFile]]:
    """Split the previous record into ``(stale, carried)`` entries.

    ``previous`` has its paths in :func:`_normalize_rel` form, which is
    also the form of ``recorded_files`` and of ``owned_elsewhere`` (the
    paths every other preset's record lists), so one path is one entry:
    the entry this run recorded wins and a repeat of a path is dropped.
    Each entry the run did not handle is then:

    * stale when it points outside ``install_root`` (the retire step lists
      it as preserved and drops it from the manifest) or under a root the
      current platform manages (:func:`_managed_roots`): the framework
      stopped shipping it;
    * released when it would be stale under a managed root but
      ``owned_elsewhere`` has it: it leaves this record and is neither
      retired nor reported, because the file is still that preset's;
    * carried otherwise. Another platform's files, a project install's
      ``AGENTS.md`` seen from ``--scope user`` or any path the handler
      never writes are never this run's business: they stay on disk and in
      the record. A forged entry outside those roots is carried, never
      touched; inside them it is subject to the hash rule like any
      recorded file.
    """
    if not previous:
        return [], []
    seen = {f.path for f in recorded_files}
    managed = _managed_roots(platform_module, install_root, scope)
    stale: list[InstalledFile] = []
    carried: list[InstalledFile] = []
    for entry in previous:
        if entry.path in seen:
            continue
        seen.add(entry.path)
        path = PurePosixPath(entry.path)
        if _inside_root(install_root, entry.path) is None:
            stale.append(entry)
        elif any(path.is_relative_to(root) for root in managed):
            if entry.path not in owned_elsewhere:
                stale.append(entry)
        else:
            carried.append(entry)
    return stale, carried


# Two distinct names; only the shape of the resolved paths matters. They tell
# a layout that varies with the artifact name (a directory) from one that does
# not (a single file).
_PROBE_NAMES = ("aiadev-probe-a", "aiadev-probe-b")


def _managed_roots(
    platform_module, install_root: Path, scope: str
) -> list[PurePosixPath]:
    """Where ``platform_module`` installs artifacts, relative to ``install_root``.

    Derived from the handler, so the boundary of what an install may
    retire cannot drift from where it writes. Each role is resolved for
    two distinct names and the common ancestor of the two results is the
    root: the directory when the name is part of the path
    (``.claude/skills``, ``.claude/commands/aia``, whatever the file
    extension) and the file itself when it is not (``AGENTS.md``,
    ``constitution.md``). The handler's wrapper (``CLAUDE.md``) is a root too.
    A role the handler does not install under ``--scope user`` adds
    nothing there, mirroring the filter at the top of :func:`install`; a
    role its optional ``role_supported`` refuses adds nothing in any scope.
    Role ``mcp`` adds nothing either, in any scope: its single file
    (``.mcp.json``) holds every server of the project, hand-added ones
    included, so no preset's install may retire it.
    """
    wrapper_hook = getattr(platform_module, "wrapper_target", None)
    role_supported = getattr(platform_module, "role_supported", None)
    targets: set[Path] = set()
    for role in _ROLE_PRIORITY:
        if role == "mcp" or (
            scope == "user" and not platform_module.user_scope_supported(role)
        ):
            continue
        if role_supported is not None and not role_supported(role):
            continue
        first, second = (
            _resolve_artifact_target(platform_module, role, name, install_root, scope)
            for name in _PROBE_NAMES
        )
        targets.add(Path(os.path.commonpath([first, second])))
        if wrapper_hook is not None:
            wrapper = wrapper_hook(role, _PROBE_NAMES[0], install_root, scope=scope)
            if wrapper is not None:
                targets.add(wrapper)
    return [PurePosixPath(_to_rel(target, install_root)) for target in targets]


def _retire_stale_files(
    stale: list[InstalledFile],
    *,
    install_root: Path,
    mode: InstallMode,
    report: InstallReport,
) -> None:
    """Apply the uninstall hash rule to files the framework stopped shipping.

    Same hash is ours to delete; a different hash is the user's, so it is
    kept and listed in ``report.preserved``. ``--force`` deliberately has
    no say here: it overwrites what the framework still ships, it never
    deletes a hand-edit. A file already gone just drops out of the
    manifest. An entry outside the install root (:func:`_inside_root`)
    is not touched on disk either: it is listed in ``preserved`` and
    dropped from the manifest. ``DRY_RUN`` reports the same outcome and
    touches nothing.
    """
    for entry in stale:
        target = _inside_root(install_root, entry.path)
        if target is None:
            # Display only, never stat'ed.
            report.preserved.append(install_root / entry.path)
            continue
        if not target.is_file():
            continue
        if compute_sha256(target) != entry.sha256:
            report.preserved.append(target)
            continue
        if mode is InstallMode.INSTALL:
            target.unlink()
            _prune_empty_dirs(target.parent, install_root)
        report.removed.append(target)


def _prune_empty_dirs(directory: Path, install_root: Path) -> None:
    """``rmdir`` ``directory`` and its ancestors while empty, up to ``install_root``.

    Never removes a populated directory nor ``install_root`` itself.
    ``directory`` must come from :func:`_inside_root`: this loop climbs by
    equality with ``install_root`` and does no containment check of its own.
    """
    while directory.is_dir() and directory != install_root:
        try:
            directory.rmdir()
        except OSError:
            break  # directory not empty; stop climbing.
        directory = directory.parent


def _ensure_team_toml_stub(project_root: Path, framework_root: Path | None) -> None:
    """Create ``_aiadev/team.toml`` if missing; never overwrite a hand-edit."""
    target = project_root / _TEAM_TOML_REL
    if target.exists():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(_team_toml_template(framework_root), encoding="utf-8")


def _team_toml_template(framework_root: Path | None) -> str:
    """Resolve the stub body, preferring the on-disk template."""
    if framework_root is not None:
        candidate = framework_root / _TEAM_TOML_TEMPLATE_REL
        if candidate.is_file():
            return candidate.read_text(encoding="utf-8")
    return _TEAM_TOML_FALLBACK


def _ensure_gitignore_entry(project_root: Path) -> None:
    """Append each missing local-only path to ``.gitignore``, once."""
    gitignore = project_root / ".gitignore"
    existing = gitignore.read_text(encoding="utf-8") if gitignore.is_file() else ""
    present = existing.splitlines()
    missing = [line for line in _GITIGNORE_LINES if line not in present]
    if not missing:
        return
    suffix = "" if existing.endswith("\n") or not existing else "\n"
    # Append only: a rewrite would change the line endings of a CRLF file.
    with gitignore.open("a", encoding="utf-8", newline="\n") as handle:
        handle.write(suffix + "".join(f"{line}\n" for line in missing))


def _resolve_artifact_target(
    platform_module,
    role: str,
    name: str,
    install_root: Path,
    scope: str,
) -> Path:
    """Return the destination of one collected artifact.

    Everything goes through the platform handler's ``resolve_target``,
    except a skill's companion file (``references/`` per spec 0030, plan
    D1; ``LICENSE.txt`` per spec 0035): its name is ``<skill>/<rel>`` and
    it lands next to that skill's installed ``SKILL.md`` — the handler
    only knows where ``SKILL.md`` goes, so the file reuses its directory. No platform handler
    changes: each already maps role ``skill`` to ``.../<skill>/SKILL.md``.
    """
    if role == "skill" and "/" in name:
        skill, _, relative = name.partition("/")
        skill_file = platform_module.resolve_target(
            role, skill, install_root, scope=scope
        )
        return skill_file.parent / relative
    return platform_module.resolve_target(role, name, install_root, scope=scope)


def _collect_artifacts(
    framework_root: Path | None,
    platform_module,
    preset_path: Path,
) -> list[tuple[str, str, Path, bool]]:
    """Merge framework-generic and preset artifacts. Preset wins on collision.

    The dedupe key is ``(role, name)`` — a preset that ships a skill
    with the same name as a framework-generic skill overrides it, never
    duplicates it. Order is stable: legacy roles first (agent_file →
    constitution), then command → agent → skill; within each role,
    alphabetical.

    Each skill's ``references/**/*.md`` and ``LICENSE.txt`` (see
    :func:`_collect_skill_references`) travel as role ``skill`` entries
    named ``<skill>/references/<rel>`` and ``<skill>/LICENSE.txt``, so they
    share the skill's scope filter, manifest role and write/skip/conflict
    path.

    The trailing ``verbatim`` flag tells the engine whether to run
    variable substitution. Framework-generic artifacts are copied
    verbatim because their ``{{UPPER_SNAKE}}`` tokens are runtime
    markers, not install variables. Preset artifacts run through
    substitute()/find_unresolved() as before.
    """
    merged: dict[tuple[str, str], tuple[str, str, Path, bool]] = {}
    if framework_root is not None:
        for role, name, source_path in iter_framework_artifacts(framework_root):
            merged[(role, name)] = (role, name, source_path, True)
    for role, name, source_path in platform_module.iter_preset_artifacts(preset_path):
        merged[(role, name)] = (role, name, source_path, False)
    # Already resolved framework-vs-preset per key by the collector.
    for role, name, source_path, verbatim in _collect_skill_references(
        framework_root, preset_path
    ):
        merged[(role, name)] = (role, name, source_path, verbatim)
    return sorted(
        merged.values(),
        key=lambda t: (_ROLE_PRIORITY.get(t[0], 99), t[1]),
    )


def _collect_skill_references(
    framework_root: Path | None,
    preset_path: Path,
) -> list[tuple[str, str, Path, bool]]:
    """Collect every skill's ``references/**/*.md`` and ``LICENSE.txt``.

    Companion to :func:`_collect_artifacts`, which only yields each
    ``SKILL.md`` (spec 0030, plan D1). Entries are ``("skill",
    "<skill>/<relative-path>", source_path, verbatim)``: framework first
    (``verbatim=True``), then the preset's (``verbatim=False``), the
    preset winning on the same key; sorted by name.

    * A skill counts when ``SKILL.md`` exists for its name in the
      framework **or** the preset (the union ``_collect_artifacts``
      installs), and its ``references/`` is read from either root. So a
      preset can ship only ``skills/<n>/references/stack.md`` and extend
      the generic skill without replacing it; a ``references/`` whose
      skill has no ``SKILL.md`` anywhere is skipped, not installed as an
      orphan.
    * A skill's ``LICENSE.txt`` (spec 0035: Apache-2.0 text must travel
      with an attributed skill) is collected as ``<skill>/LICENSE.txt``
      under the same rules: skill must exist, same precedence.
    * A symlink whose target resolves outside the ``skills/`` tree is not
      followed.
    """
    roots: list[tuple[Path, bool]] = []
    for root, verbatim in ((framework_root, True), (preset_path, False)):
        if root is not None and (root / "skills").is_dir():
            roots.append((root / "skills", verbatim))
    installed = {
        skill_dir.name
        for skills_dir, _verbatim in roots
        for skill_dir in skills_dir.iterdir()
        if (skill_dir / "SKILL.md").is_file()
    }
    merged: dict[str, tuple[str, str, Path, bool]] = {}
    for skills_dir, verbatim in roots:
        boundary = skills_dir.resolve()
        for skill_dir in skills_dir.iterdir():
            if skill_dir.name not in installed:
                continue
            license_file = skill_dir / "LICENSE.txt"
            candidates = [license_file, *(skill_dir / "references").rglob("*")]
            for path in candidates:
                if path != license_file and path.suffix != ".md":
                    continue
                if not path.is_file():
                    continue
                if not path.resolve().is_relative_to(boundary):
                    continue
                name = f"{skill_dir.name}/{path.relative_to(skill_dir).as_posix()}"
                merged[name] = ("skill", name, path, verbatim)
    return sorted(merged.values(), key=lambda t: t[1])


def _perform_uninstall(
    install_root: Path,
    manifest: Manifest,
    existing: InstalledPreset | None,
    preset_name: str,
    force: bool,
) -> InstallReport:
    report = InstallReport(preset_name=preset_name, mode=InstallMode.UNINSTALL)
    if existing is None:
        return report

    for entry in list(existing.files):
        target = _inside_root(install_root, entry.path)
        if target is None or not target.is_file():
            continue
        current_sha = compute_sha256(target)
        if current_sha != entry.sha256 and not force:
            report.conflicts.append(target)
            continue
        target.unlink()
        report.removed.append(target)

    # Also clean up now-empty artifact directories we created, walking
    # up each file's path toward the project root so ancestor dirs like
    # `.cursor/commands/` and `.cursor/` disappear when empty.
    if report.conflicts:
        return report

    for entry in existing.files:
        if entry.role not in ("skill", "command", "agent", "rule", "mcp"):
            continue
        target = _inside_root(install_root, entry.path)
        if target is not None:
            _prune_empty_dirs(target.parent, install_root)

    manifest.remove(preset_name)
    manifest_path = _manifest_path(install_root)
    if manifest.installed_presets:
        save_manifest(manifest, manifest_path)
    elif manifest_path.is_file():
        manifest_path.unlink()
        # Clean up the .aiadev directory if it is now empty.
        parent = manifest_path.parent
        if parent.is_dir() and not any(parent.iterdir()):
            parent.rmdir()

    return report
