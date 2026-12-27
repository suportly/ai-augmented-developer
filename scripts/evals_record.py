#!/usr/bin/env python3
"""Record the behaviour evals: run the suite, write ``evals/record.json``.

Spec 0038, Story 3 (scenarios 1 and 5), ADR-14. This is the only writer of
the record; ``scripts/evals_check.py --check`` is the only reader that CI
runs. **Running this script spends the maintainer's agent usage**: it runs
every case ``--runs`` times against a real agent. Nothing in the test suite
runs it against the real binary.

The command it builds (target first, as the documentation requires, because
``--allow-tools`` takes a list and ``--json`` an optional path)::

    claude plugin eval . --runs <n> --ablation none --trust-plugin \\
        --allow-tools Read Glob Grep Skill Agent \\
        --max-cost-usd <cap> --threshold 0 --no-publish --scaffold --json <tmp>/result.json

- ``--runs`` below 5 is refused before anything runs (ADR-14).
- ``--ablation none`` skips the no-plugin arm: half the cost of a recording.
- ``--allow-tools`` is a fixed list (``ALLOW_TOOLS``): the union of the
  ``allowed_tools`` of the cases, applied to every case. The list holds no
  ``Write`` or ``Edit``. It holds ``Bash`` only for the worktree cleanup case
  (spec 0041, ADR-12); every other case denies it in ``disallowed_tools``. Whether the agent accepts names that are not
  gated tools (``Read``, ``Glob``, ``Grep`` may be read-only by default) in that
  list is not documented; the first real run (T023, 2026-12-12, Claude Code
  2.1.346) accepted them, without ``Bash``.
- ``--threshold 0`` keeps the agent's exit code 1 for real failures (a case
  file that does not load, a run that ended on an API error) instead of
  "some case scored below 1.0", which is normal at k < n.
- ``--no-publish`` keeps the report (prompts, verdicts) off claude.ai.
- ``--scaffold`` runs the ``scaffold_script`` of a case (our own Bash, outside
  the agent's sandbox): every run starts in an empty directory, so a case that
  reads a fixture file needs it.

Nothing is written unless every precondition holds: the command exists, its
version is at least ``MIN_AGENT_VERSION`` (checked before any case runs),
its ``plugin eval --help`` lists ``--runs`` and ``--max-cost-usd``, ``evals/``
is writable (checked before the paid run), the result lists no plugin with a
``problem`` (a manifest the agent refuses to load makes it exit 0 with every
run at score 0), the agent exits 0 (exit 2 is the cost ceiling or a
rejected credential: a partial result), the ``--json`` file is well formed
and has every case of ``evals/coverage.yaml`` with ``n`` completed runs, and
the content of the cases did not change while the agent ran. The record is
then written atomically (temp file in ``evals/`` + ``os.replace``). A case
with k below its ``min_k`` is recorded as it is (the record must tell the
truth) and the script exits 3.

Exit codes: 0 recorded and ``evals_check`` passes; 1 refused (nothing
written); 2 usage error (including a ``--max-cost-usd`` that is not a finite
number above 0); 3 recorded, but ``evals_check`` reports a problem (k below
``min_k``); 130 interrupted with Ctrl-C (nothing written).

The agent command is ``--agent-cmd`` or ``$AIADEV_EVALS_AGENT_CMD`` or
``claude``; tests point it at a fake executable.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evals_check  # noqa: E402  (shared hash, schema and check; never duplicated here)

ROOT = evals_check.ROOT
MIN_N = evals_check.MIN_N
RECORD_REL = evals_check.RECORD_REL
RECORD_VERSION = evals_check.RECORD_VERSION

AGENT_CMD_ENV = "AIADEV_EVALS_AGENT_CMD"
DEFAULT_AGENT_CMD = "claude"
#: Runs per case. ADR-14 asks for at least MIN_N.
DEFAULT_RUNS = MIN_N
#: List-price ceiling for one recording (every case x ``--runs``), in USD. No
#: baseline arm; a sizing estimate, sized so a
#: normal recording clears it and a runaway one stops. If the agent hits it,
#: nothing is recorded (exit 2), so too low a value wastes the paid runs: raise
#: it with ``--max-cost-usd`` and record again.
DEFAULT_MAX_COST_USD = 15.0

#: Tools granted with ``--allow-tools``: the union of ``allowed_tools`` of the
#: cases (Read/Glob/Grep for the files, Skill for the trigger and cleanup
#: cases, Agent for the reviewer cases, Bash for the worktree cleanup case).
#: The first five are in the agent's read-only set. ``Bash`` is not: it runs in
#: the agent's sandbox, and without it finishing-keeps-uncommitted could not
#: delete anything and would prove nothing (spec 0041, ADR-12). The grant
#: applies to every case, so every other case denies it in ``disallowed_tools``
#: (hence ``MIN_AGENT_VERSION``). Never Write or Edit.
ALLOW_TOOLS = ("Read", "Glob", "Grep", "Skill", "Agent", "Bash")

# --- Field names of the agent's ``--json`` result (``schemaVersion`` 1). ----
# The whole dependency on that format lives in this block and in
# ``parse_agent_output``. Documented at
# https://code.claude.com/docs/en/plugin-evals.md ("JSON result"): F_SCHEMA_VERSION,
# F_PARTIAL, F_CASES, F_CASE_NAME, F_ARMS/F_ARM_WITH, F_RUN_ERROR, F_RUN_ABORTED,
# F_RUN_SKIPPED. Confirmed by a refused probe run on 2026-12-12 (Claude Code
# 2.1.346; its manifest did not load, so no case ran): F_RUN_SCORE, that
# ``cases[].name`` equals the case directory name, and the plugin-level
# F_SUITE / F_SUITE_PLUGINS / F_PLUGIN_NAME / F_PLUGIN_PROBLEM
# (``suite.plugins[] = {name, path, problem}``; with ``problem`` set the exit
# code is still 0 and every run reports score 0 and an ``error``). The
# per-grader entries are not read: a run passes on its ``score`` alone.
F_SCHEMA_VERSION = "schemaVersion"
F_PARTIAL = "partial"
F_PARTIAL_REASON = "partialReason"
F_CASES = "cases"
F_CASE_NAME = "name"
F_ARMS = "arms"
F_ARM_WITH = "with"
F_RUN_SCORE = "score"
F_RUN_ERROR = "error"
F_RUN_ABORTED = "aborted"
F_RUN_SKIPPED = "skippedPaidGraders"
F_SUITE = "suite"
F_SUITE_PLUGINS = "plugins"
F_PLUGIN_NAME = "name"
F_PLUGIN_PROBLEM = "problem"
SUPPORTED_SCHEMA_VERSION = 1
#: A run passes when every grader passed, that is, when its score is 1.0.
PASS_SCORE = 1.0


class RecordError(Exception):
    """A precondition failed; nothing was written."""


class Interrupted(Exception):
    """Ctrl-C during the agent run; nothing was written."""


@dataclass(frozen=True)
class Run:
    completed: bool  # the run finished and was fully graded
    passed: bool  # completed, no abnormal end, every grader passed
    errored: bool = False  # the run reported a non-null ``error`` (counted as failed)


@dataclass(frozen=True)
class AgentOutput:
    partial: bool
    partial_reason: str
    cases: dict[str, list[Run]]
    #: ``(plugin name, problem)`` for every ``suite.plugins[]`` entry with a problem.
    plugin_problems: tuple[tuple[str, str], ...] = ()


def _keys(obj: object) -> str:
    """What was found instead, for a mismatch message: the keys or the type."""
    if isinstance(obj, dict):
        return f"keys found: {sorted(str(k) for k in obj)}"
    return f"found a {type(obj).__name__}, not an object"


def parse_agent_output(data: object) -> AgentOutput:
    """The one place that reads the agent's JSON (see the ``F_*`` constants)."""
    if not isinstance(data, dict):
        raise RecordError(f"the agent's --json result is not a JSON object; {_keys(data)}")
    version = data.get(F_SCHEMA_VERSION)
    if version != SUPPORTED_SCHEMA_VERSION:
        raise RecordError(
            f"the agent's --json result has {F_SCHEMA_VERSION}={version!r}; "
            f"this script reads version {SUPPORTED_SCHEMA_VERSION}; {_keys(data)}"
        )
    cases = data.get(F_CASES)
    if not isinstance(cases, list):
        raise RecordError(f"the agent's --json result has no \"{F_CASES}\" list; {_keys(data)}")
    parsed: dict[str, list[Run]] = {}
    for case in cases:
        name = case.get(F_CASE_NAME) if isinstance(case, dict) else None
        arms = case.get(F_ARMS) if isinstance(case, dict) else None
        runs = arms.get(F_ARM_WITH) if isinstance(arms, dict) else None
        if not isinstance(name, str) or not isinstance(runs, list):
            raise RecordError(
                f"a case in the agent's --json result lacks \"{F_CASE_NAME}\" "
                f"or \"{F_ARMS}.{F_ARM_WITH}\"; case {_keys(case)}"
                + (f"; {F_ARMS} {_keys(arms)}" if isinstance(arms, dict) else "")
            )
        out: list[Run] = []
        for run in runs:
            if not isinstance(run, dict):
                raise RecordError(f"{name}: a run entry is not an object; {_keys(run)}")
            score = run.get(F_RUN_SCORE)
            if isinstance(score, bool) or not isinstance(score, (int, float)):
                raise RecordError(
                    f"{name}: a run lacks a numeric \"{F_RUN_SCORE}\"; {_keys(run)}"
                )
            completed = not run.get(F_RUN_ABORTED) and not run.get(F_RUN_SKIPPED)
            passed = completed and run.get(F_RUN_ERROR) is None and score >= PASS_SCORE - 1e-9
            out.append(Run(completed=completed, passed=passed, errored=run.get(F_RUN_ERROR) is not None))
        parsed[name] = out
    suite = data.get(F_SUITE)
    plugins = suite.get(F_SUITE_PLUGINS) if isinstance(suite, dict) else None
    problems = tuple(
        (str(entry.get(F_PLUGIN_NAME) or "?"), str(entry[F_PLUGIN_PROBLEM]))
        for entry in (plugins if isinstance(plugins, list) else [])
        if isinstance(entry, dict) and entry.get(F_PLUGIN_PROBLEM)
    )
    return AgentOutput(
        partial=bool(data.get(F_PARTIAL)),
        partial_reason=str(data.get(F_PARTIAL_REASON) or ""),
        cases=parsed,
        plugin_problems=problems,
    )


#: Flags the help of ``plugin eval`` must list for this script to use it.
HELP_FLAGS = ("--runs", "--max-cost-usd")


#: First version that honours a case's ``disallowed_tools`` in ``plugin eval``.
MIN_AGENT_VERSION = (2, 1, 299)


def _version_of(line: str) -> str:
    match = re.match(r"\s*(\d[\w.+-]*)", line)
    return match.group(1) if match else line.strip()


def build_command(agent: str, runs: int, max_cost_usd: float, json_path: Path) -> list[str]:
    return [
        agent, "plugin", "eval", ".",
        "--runs", str(runs),
        "--ablation", "none",
        "--trust-plugin",
        "--allow-tools", *ALLOW_TOOLS,
        "--max-cost-usd", f"{max_cost_usd:g}",
        "--threshold", "0",
        "--no-publish",
        "--scaffold",
        "--json", str(json_path),
    ]


def _run(cmd: list[str], root: Path, *, capture: bool) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(
            cmd, cwd=root, text=True, check=False,
            stdout=subprocess.PIPE if capture else None,
            stderr=subprocess.STDOUT if capture else None,
        )
    except OSError as exc:
        raise RecordError(f"cannot run {cmd[0]}: {exc}") from exc


def _meets_minimum(version: str) -> bool:
    """Exactly three numbers, compared as numbers. A suffix (``-beta.1``) is
    refused: such a build may predate the release it names."""
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        return False
    return tuple(int(part) for part in version.split(".")) >= MIN_AGENT_VERSION


def _find_agent(agent_cmd: str) -> str:
    found = shutil.which(agent_cmd)
    if not found:
        raise RecordError(
            f"the agent command was not found: {agent_cmd}. Install Claude Code "
            "(it provides `claude plugin eval`) or point --agent-cmd at it."
        )
    # The agent runs with ``cwd`` set to the repository: a relative path found
    # from the caller's directory would point somewhere else there.
    return os.path.abspath(found)


def _probe(agent: str, root: Path) -> str:
    """Return the agent version; refuse one that is too old or has no ``plugin eval``."""
    res = _run([agent, "--version"], root, capture=True)
    if res.returncode != 0:
        raise RecordError(f"`{agent} --version` failed (exit {res.returncode}): {res.stdout.strip()}")
    version = _version_of(res.stdout.splitlines()[0] if res.stdout.strip() else "")
    if not version:
        raise RecordError(f"`{agent} --version` printed no version")
    if not _meets_minimum(version):
        required = ".".join(str(part) for part in MIN_AGENT_VERSION)
        raise RecordError(
            f"agent version {version!r} is not supported: {required} or later is required "
            "(older versions ignore a case's disallowed_tools). Update Claude Code."
        )
    helped = _run([agent, "plugin", "eval", "--help"], root, capture=True)
    missing = [flag for flag in HELP_FLAGS if flag not in helped.stdout]
    if helped.returncode != 0 or missing:
        raise RecordError(
            f"this agent version ({version}) has no usable `plugin eval` command"
            + (f" (its --help does not list {', '.join(missing)})" if helped.returncode == 0 else "")
            + "; update Claude Code to a version that provides it."
        )
    return version


def _read_output(json_path: Path, coverage: dict, runs: int) -> dict[str, list[Run]]:
    if not json_path.is_file():
        raise RecordError(f"the agent wrote no --json result at {json_path}; nothing was recorded")
    try:
        data = json.loads(json_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError) as exc:
        raise RecordError(f"the agent's --json result is not valid JSON: {exc}") from exc
    output = parse_agent_output(data)
    if output.plugin_problems:
        # The agent exits 0 here and reports every run as score 0: recording
        # that would write k = 0 as if the cases had failed (cl-9, ADR-17).
        listed = "; ".join(f"plugin {name}: {problem}" for name, problem in output.plugin_problems)
        raise RecordError(
            f"the agent could not load the plugin under test ({listed}); the cases "
            "did not run, nothing was recorded. Fix it (try `claude plugin validate .`) and rerun."
        )
    if output.partial:
        raise RecordError(
            f"the agent's result is partial ({output.partial_reason or 'no reason given'}); "
            "nothing was recorded"
        )
    for name in coverage:
        if name not in output.cases:
            raise RecordError(f"the agent's result has no case {name} (evals/coverage.yaml lists it)")
        got = output.cases[name]
        completed = sum(1 for r in got if r.completed)
        if len(got) != runs or completed < runs:
            raise RecordError(
                f"{name}: {completed} completed run(s) of the {runs} expected "
                f"({len(got)} reported); a case needs all {runs}, nothing was recorded"
            )
    return output.cases


def write_atomic(path: Path, text: str) -> None:
    """Write *text* to *path* through a temp file in the same directory."""
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass
        raise


def record(
    root: Path,
    *,
    agent_cmd: str = DEFAULT_AGENT_CMD,
    runs: int = DEFAULT_RUNS,
    max_cost_usd: float = DEFAULT_MAX_COST_USD,
    today=None,
) -> int:
    """Run the suite and write the record. Returns the process exit code."""
    root = Path(root)
    if runs < MIN_N:
        raise RecordError(f"--runs {runs} is below the minimum of {MIN_N} runs per case (ADR-14)")
    try:
        coverage = evals_check.load_coverage(root)
        before = evals_check.compute_hashes(coverage, root)
    except evals_check.EvalsError as exc:
        raise RecordError(str(exc)) from exc
    evals_dir = (root / RECORD_REL).parent
    if not (evals_dir.is_dir() and os.access(evals_dir, os.W_OK | os.X_OK)):
        raise RecordError(
            f"{evals_dir.relative_to(root).as_posix()}/ is not a writable directory; "
            "fix it before the run, so a paid result is not lost at write time"
        )
    agent = _find_agent(agent_cmd)
    version = _probe(agent, root)

    with tempfile.TemporaryDirectory(prefix="evals-record-") as tmpdir:
        json_path = Path(tmpdir) / "result.json"
        cmd = build_command(agent, runs, max_cost_usd, json_path)
        print(
            f"cost cap: {max_cost_usd:g} USD (--max-cost-usd); {len(coverage)} cases x {runs} runs "
            "on a real agent, paid usage",
            flush=True,
        )
        print("running: " + " ".join(cmd), flush=True)
        try:
            res = _run(cmd, root, capture=False)
        except KeyboardInterrupt:
            raise Interrupted from None
        if res.returncode == 2:
            raise RecordError(
                "the agent stopped with exit 2: the --max-cost-usd ceiling "
                f"({max_cost_usd:g} USD) was hit or the credential was rejected; the result "
                "is partial, nothing was recorded"
            )
        if res.returncode != 0:
            raise RecordError(f"the agent exited with code {res.returncode}; nothing was recorded")
        results = _read_output(json_path, coverage, runs)

    try:
        after = evals_check.compute_hashes(coverage, root)
    except evals_check.EvalsError as exc:
        raise RecordError(str(exc)) from exc
    if after != before:
        raise RecordError("a case or a covered file changed while the agent ran; nothing was recorded")

    date = (today or datetime.now(timezone.utc).date()).isoformat()
    cases = {}
    for name in sorted(coverage):
        cases[name] = {
            "k": sum(1 for r in results[name] if r.passed),
            "n": runs,
            "min_k": coverage[name]["min_k"],
            "date": date,
            "agent_version": version,
            "hash": after[name],
        }
    text = json.dumps({"version": RECORD_VERSION, "cases": cases}, indent=2, sort_keys=True) + "\n"
    try:
        write_atomic(root / RECORD_REL, text)
    except OSError as exc:
        raise RecordError(f"cannot write {RECORD_REL}: {exc}; the previous record is intact") from exc

    print(f"{'case':32} {'k/n':>5} min_k  errored runs")
    for name, entry in cases.items():
        errors = sum(1 for r in results[name] if r.errored)
        print(f"{name:32} {entry['k']}/{entry['n']:<3} min_k {entry['min_k']} errors {errors}")
    problems = evals_check.check(root)
    if problems:
        print(f"recorded {RECORD_REL}, but evals_check reports problems (k below min_k is recorded as it is):")
        print("\n".join(problems))
        return 3
    print(f"recorded {RECORD_REL}; evals_check passes")
    return 0


def _positive_finite(text: str) -> float:
    try:
        value = float(text)
    except ValueError:
        raise argparse.ArgumentTypeError(f"{text!r} is not a number") from None
    if not math.isfinite(value) or value <= 0:
        raise argparse.ArgumentTypeError(f"{text!r} must be a finite number greater than 0")
    return value


def _parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="evals_record.py",
        description="Run the behaviour evals on a real agent (paid usage) and write evals/record.json.",
    )
    parser.add_argument("--root", type=Path, default=ROOT, metavar="DIR", help="repository root")
    parser.add_argument(
        "--agent-cmd", default=os.environ.get(AGENT_CMD_ENV, DEFAULT_AGENT_CMD), metavar="CMD",
        help=f"agent executable (default: ${AGENT_CMD_ENV} or {DEFAULT_AGENT_CMD})",
    )
    parser.add_argument("--runs", type=int, default=DEFAULT_RUNS, help=f"runs per case, at least {MIN_N}")
    parser.add_argument(
        "--max-cost-usd", type=_positive_finite, default=DEFAULT_MAX_COST_USD, metavar="USD",
        help=f"cost ceiling passed to the agent (default {DEFAULT_MAX_COST_USD:g})",
    )
    return parser.parse_args(argv)


def main(argv: list[str], *, today=None) -> int:
    args = _parse_args(argv)
    try:
        return record(
            args.root, agent_cmd=args.agent_cmd, runs=args.runs,
            max_cost_usd=args.max_cost_usd, today=today,
        )
    except RecordError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    except Interrupted:
        print("interrupted: the agent run was stopped; nothing was recorded", file=sys.stderr)
        return 130


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
