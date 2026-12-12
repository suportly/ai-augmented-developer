#!/usr/bin/env python3
"""Deterministic check of the eval record (spec 0038, Story 3, ADR-13/14).

``evals/record.json`` states, per behaviour-eval case, how many of ``n`` runs
passed (``k``) and a hash of the text the case exercised. ``--check``
recomputes the hashes and compares; it never runs the agent, never spawns a
process and never touches the network. A recording made against text that
has since changed is stale, and so is one that no longer clears the minimum.

Sources of truth
----------------
- ``evals/coverage.yaml`` (versioned, hand-edited): per case ``covers`` (the
  repo-relative files whose text the case exercises) and ``min_k``.
- ``evals/<case>/`` (``prompt.md`` and ``graders/*.md``): the case itself.
- ``evals/record.json`` (written only by ``scripts/evals_record.py``).

``min_k`` is read from ``coverage.yaml`` at check time, not from the record:
raising a minimum without re-recording is caught. The ``min_k`` field in the
record only documents what was in force when the run was recorded.

Record schema (``evals/record.json``, version 1)::

    {
      "version": 1,
      "cases": {
        "<case-dir-name>": {
          "k": 4,                       # runs that passed (int, 0 <= k <= n)
          "n": 5,                       # runs made (int, n >= 5)
          "min_k": 3,                   # minimum in force at recording time
          "date": "2026-12-12",         # ISO date of the recording (string)
          "agent_version": "2.1.200",   # version string of the agent CLI
          "hash": "<64 hex chars>"      # sha256, see below
        }
      }
    }

Hash (``compute_hash``)
-----------------------
sha256 over one byte stream built from the *unique* union of the case's
``covers`` and every file under ``evals/<case>/`` (dotfiles skipped), in
ascending order of the repo-relative POSIX path (plain string order). Each
file contributes::

    <path> LF <byte-length> LF <content> LF

with the path in UTF-8 and ``<byte-length>`` the length of the content after
newline normalisation. The path in the stream makes a rename change the
hash, and the length prefix makes the file boundaries unambiguous.
Content is read as bytes; ``CRLF`` is normalised to ``LF`` first, so a
Windows checkout with ``core.autocrlf`` does not invalidate the record
(the repo has no ``.gitattributes``). A lone ``CR`` is left alone. The
normalisation assumes text files: it would also rewrite a ``CRLF`` pair
inside a binary file, so a case must cover text only.
``evals/results/`` (agent output, gitignored) is never part of a case.

Importable API (``scripts/evals_record.py`` uses it): ``MIN_N``,
``RECORD_REL``, ``EvalsError``, ``load_coverage``, ``list_case_dirs``,
``case_hash``, ``compute_hashes``, ``load_record``, ``check``.

Usage:
    scripts/evals_check.py --check [--root DIR]

Exit codes:
    0 - the record matches the content and clears every minimum
    1 - at least one problem; every ``FAIL`` line names the case (or the
        ``record`` / ``coverage`` file when the problem is not tied to one)
    2 - usage error or missing runtime dependency (pyyaml)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import posixpath
import sys
from pathlib import Path

try:
    import yaml
except ImportError:  # reported by main() with exit 2
    yaml = None  # type: ignore[assignment]

ROOT = Path(__file__).resolve().parent.parent

EVALS_REL = "evals"
COVERAGE_REL = "evals/coverage.yaml"
RECORD_REL = "evals/record.json"
RECORD_VERSION = 1
#: Fewest runs a recording may be made of (ADR-14).
MIN_N = 5
#: Directory under evals/ that holds agent output; never a case.
RESULTS_DIR = "results"
RECORD_FIELDS = ("k", "n", "min_k", "date", "agent_version", "hash")


class EvalsError(ValueError):
    """A structural problem with the coverage map or the record file."""


def _is_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def list_case_dirs(root: Path = ROOT) -> list[str]:
    """Names of the case directories under ``evals/`` (sorted)."""
    evals = Path(root) / EVALS_REL
    if not evals.is_dir():
        return []
    return sorted(p.name for p in evals.iterdir() if p.is_dir() and p.name != RESULTS_DIR)


def load_coverage(root: Path = ROOT) -> dict[str, dict]:
    """``cases`` mapping of ``evals/coverage.yaml``, validated.

    Each entry is ``{"covers": [<posix path>, ...], "min_k": int}``. Raises
    ``EvalsError`` for a missing/malformed file, a malformed entry, or a
    covered path that is not a normalised relative POSIX path to an existing
    file (the message names the case).
    """
    root = Path(root)
    path = root / COVERAGE_REL
    if yaml is None:
        raise EvalsError("pyyaml is required to read evals/coverage.yaml")
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError) as exc:
        raise EvalsError(f"{COVERAGE_REL} cannot be read: {exc}") from exc
    except yaml.YAMLError as exc:
        raise EvalsError(f"{COVERAGE_REL} is not valid YAML: {exc}") from exc
    cases = data.get("cases") if isinstance(data, dict) else None
    if not isinstance(cases, dict):
        raise EvalsError(f"{COVERAGE_REL} needs a top-level 'cases' mapping")
    out: dict[str, dict] = {}
    for name, entry in cases.items():
        name = str(name)
        if not isinstance(entry, dict):
            raise EvalsError(f"{name}: coverage entry must be a mapping")
        covers = entry.get("covers")
        if not isinstance(covers, list) or not covers or not all(isinstance(c, str) for c in covers):
            raise EvalsError(f"{name}: covers must be a non-empty list of paths")
        for rel in covers:
            if (
                not rel
                or posixpath.isabs(rel)
                or "\\" in rel
                or posixpath.normpath(rel) != rel
                or rel.startswith("../")
            ):
                raise EvalsError(f"{name}: covered path is not a normalised relative POSIX path: {rel}")
            if not (root / rel).is_file():
                raise EvalsError(f"{name}: covered path does not exist: {rel}")
        min_k = entry.get("min_k")
        if not _is_int(min_k) or min_k < 1:
            raise EvalsError(f"{name}: min_k must be a positive integer")
        out[name] = {"covers": list(covers), "min_k": min_k}
    return out


def _case_files(root: Path, case: str) -> list[str]:
    base = Path(root) / EVALS_REL / case
    return [
        p.relative_to(root).as_posix()
        for p in base.rglob("*")
        if p.is_file() and not any(part.startswith(".") for part in p.relative_to(base).parts)
    ]


def hashed_paths(case: str, covers: list[str], root: Path = ROOT) -> list[str]:
    """Repo-relative POSIX paths hashed for *case*, in hashing order."""
    return sorted(set(covers) | set(_case_files(Path(root), case)))


def case_hash(case: str, covers: list[str], root: Path = ROOT) -> str:
    """sha256 hex digest for *case* (see the module docstring for the format)."""
    root = Path(root)
    digest = hashlib.sha256()
    for rel in hashed_paths(case, covers, root):
        try:
            data = (root / rel).read_bytes()
        except OSError as exc:
            raise EvalsError(f"cannot read {rel}: {exc}") from exc
        data = data.replace(b"\r\n", b"\n")
        digest.update(f"{rel}\n{len(data)}\n".encode("utf-8"))
        digest.update(data)
        digest.update(b"\n")
    return digest.hexdigest()


def compute_hashes(coverage: dict[str, dict], root: Path = ROOT) -> dict[str, str]:
    """Hash of every case in *coverage* (a case dir must exist for each)."""
    hashes: dict[str, str] = {}
    for name, entry in coverage.items():
        if not (Path(root) / EVALS_REL / name).is_dir():
            raise EvalsError(f"{name}: case directory evals/{name}/ does not exist")
        try:
            hashes[name] = case_hash(name, entry["covers"], root)
        except EvalsError as exc:
            raise EvalsError(f"{name}: {exc}") from exc
    return hashes


def load_record(root: Path = ROOT) -> dict[str, dict]:
    """``cases`` mapping of ``evals/record.json``, shape-validated.

    Raises ``EvalsError`` when the file is missing, unreadable, not JSON, has
    the wrong version, or an entry lacks a field or has the wrong type.
    Whether the values are *good* (hash, k, n) is ``check``'s concern.
    """
    path = Path(root) / RECORD_REL
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError as exc:
        raise EvalsError(f"{RECORD_REL} is missing (record it with scripts/evals_record.py)") from exc
    except (OSError, UnicodeDecodeError) as exc:
        raise EvalsError(f"{RECORD_REL} cannot be read: {exc}") from exc
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise EvalsError(f"{RECORD_REL} is not valid JSON: {exc}") from exc
    except RecursionError as exc:
        raise EvalsError(f"{RECORD_REL} is nested too deeply to read") from exc
    if not isinstance(data, dict) or data.get("version") != RECORD_VERSION:
        raise EvalsError(f"{RECORD_REL} must be an object with \"version\": {RECORD_VERSION}")
    cases = data.get("cases")
    if not isinstance(cases, dict):
        raise EvalsError(f"{RECORD_REL} needs a \"cases\" object")
    for name, entry in cases.items():
        if not isinstance(entry, dict):
            raise EvalsError(f"{name}: record entry must be an object")
        for field in RECORD_FIELDS:
            if field not in entry:
                raise EvalsError(f"{name}: record entry lacks \"{field}\"")
        for field in ("k", "n", "min_k"):
            if not _is_int(entry[field]) or entry[field] < 0:
                raise EvalsError(f"{name}: record \"{field}\" must be a non-negative integer")
        for field in ("date", "agent_version", "hash"):
            if not isinstance(entry[field], str) or not entry[field]:
                raise EvalsError(f"{name}: record \"{field}\" must be a non-empty string")
    return cases


def check(root: Path = ROOT) -> list[str]:
    """Every problem found, one ``FAIL ...`` line each (empty when all good)."""
    root = Path(root)
    problems: list[str] = []
    try:
        coverage = load_coverage(root)
    except EvalsError as exc:
        return [f"FAIL coverage: {exc}"]

    dirs = set(list_case_dirs(root))
    for name in sorted(dirs - set(coverage)):
        problems.append(f"FAIL {name}: case directory has no entry in {COVERAGE_REL}")
    for name in sorted(set(coverage) - dirs):
        problems.append(f"FAIL {name}: entry in {COVERAGE_REL} has no case directory evals/{name}/")

    try:
        record = load_record(root)
    except EvalsError as exc:
        return [*problems, f"FAIL record: {exc}"]

    for name in sorted(set(record) - set(coverage)):
        problems.append(f"FAIL {name}: record entry for a case that no longer exists")
    for name in sorted(set(coverage) & dirs):
        entry = record.get(name)
        if entry is None:
            problems.append(f"FAIL {name}: no record entry (record it with scripts/evals_record.py)")
            continue
        k, n, min_k = entry["k"], entry["n"], coverage[name]["min_k"]
        if n < MIN_N:
            problems.append(f"FAIL {name}: recorded n={n} is below the minimum of {MIN_N} runs")
        if k > n:
            problems.append(f"FAIL {name}: recorded k={k} is greater than n={n}")
        if k < min_k:
            problems.append(f"FAIL {name}: k={k} of n={n} is below min_k={min_k} ({COVERAGE_REL})")
        try:
            current = case_hash(name, coverage[name]["covers"], root)
        except EvalsError as exc:
            problems.append(f"FAIL {name}: {exc}")  # case_hash's message omits the case name
            continue
        if current != entry["hash"]:
            problems.append(
                f"FAIL {name}: hash mismatch, a covered file or a case file changed "
                "since the recording (re-record with scripts/evals_record.py)"
            )
    return problems


def _parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="evals_check.py",
        description="Check evals/record.json against the content and the minimums "
        "(does not run the agent).",
    )
    parser.add_argument("--check", action="store_true", required=True, help="verify the record")
    parser.add_argument(
        "--root", type=Path, default=ROOT, metavar="DIR",
        help="repository root (default: this repository)",
    )
    return parser.parse_args(argv)


def main(argv: list[str]) -> int:
    args = _parse_args(argv)
    if yaml is None:
        print("error: pyyaml is required (pip install pyyaml)", file=sys.stderr)
        return 2
    problems = check(args.root)
    if problems:
        print("\n".join(problems))
        return 1
    cases = load_coverage(args.root)
    print(f"OK   evals record: {len(cases)} cases match their content and clear their minimum")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
