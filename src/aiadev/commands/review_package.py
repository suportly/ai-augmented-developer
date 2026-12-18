"""``aiadev review-package`` — write (or clean) the review package of a range.

Spec: ``specs/0040-implement-cheaper`` (Story 1 scenarios 1-2, ADR-2).
Thin wrapper over :mod:`aiadev.review_package`; all validation lives there.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import click

from ..review_package import ReviewPackageError, clean_workspace, write_review_package


def _fail(message: str) -> None:
    click.echo(f"ERROR: {message}", err=True)
    sys.exit(1)


def _repo_root() -> Path:
    proc = subprocess.run(
        ["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True, check=False
    )
    if proc.returncode != 0 or not proc.stdout.strip():
        _fail("not inside a git repository")
    return Path(proc.stdout.strip())


@click.command(
    "review-package",
    context_settings={"ignore_unknown_options": True},
    help=(
        "Write commits + stat + diff of BASE..HEAD to .aiadev/implement/<slug>/.\n\n"
        "Prints one line: PATH<TAB>BYTES. With --clean, deletes that workspace "
        "instead (idempotent; BASE/HEAD not needed)."
    ),
)
@click.option("--feature", required=True, help="Feature slug under specs/.")
@click.option("--clean", is_flag=True, help="Delete the workspace for the feature.")
@click.argument("base", required=False)
@click.argument("head", required=False)
def review_package_command(feature: str, clean: bool, base: str | None, head: str | None) -> None:
    repo = _repo_root()
    try:
        if clean:
            clean_workspace(repo, feature)
            return
        if base is None or head is None:
            _fail("BASE and HEAD are required (unless --clean)")
        path, size = write_review_package(repo, feature, base, head)  # type: ignore[arg-type]
    except ReviewPackageError as exc:
        _fail(str(exc))
        return
    click.echo(f"{path}\t{size}")
