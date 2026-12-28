"""``aiadev review`` — record review answers and decisions (spec 0041, ADR-2).

``review log`` writes the verdict to ``.review-log.jsonl`` and the findings to
``.review-findings.jsonl`` of the named feature. Everything is validated before
either file is touched. A new finding that repeats the file and text of one a
person already decided is recorded and reported, never blocked.

``review mark`` records a person's decision about one finding and never touches
the review log.
"""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

import click

from ..review_findings import (
    Batch,
    Finding,
    FindingsError,
    append_events,
    mark,
    plan_events,
    read_findings,
)
from ..review_log import append_review_entry
from ..tasks_status import TasksMdError, parse
from .tasks import _fail, _git_ok, _GitError

_OTHER_TARGETS = ("branch-review", "doc-review")


def _describe(item: Finding) -> str:
    where = item.file if item.line is None else f"{item.file}:{item.line}"
    return f"{where} — {item.text}"


def _locate(feature: str) -> tuple[Path, Path]:
    """Return the repository root and ``specs/<feature>``, or abort."""
    if feature in ("", ".") or "/" in feature or "\\" in feature or ".." in feature:
        raise click.UsageError(f"invalid --feature slug: {feature!r}")
    try:
        repo = Path(_git_ok(Path.cwd(), "rev-parse", "--show-toplevel").strip()).resolve()
    except (_GitError, OSError) as exc:
        _fail(str(exc))
    feature_dir = repo / "specs" / feature
    if not feature_dir.is_dir():
        _fail(f"specs/{feature} not found")
    return repo, feature_dir


@click.group("review", help="Review records for specs/<slug>/.")
def review_command() -> None:
    """Group; subcommands do the work."""


@review_command.command("log")
@click.option("--feature", required=True, help="Feature slug under specs/.")
@click.option("--task", "task_id", required=True, help="<TID>, branch-review or doc-review.")
@click.option(
    "--verdict", required=True, type=click.Choice(["APPROVED", "CHANGES_REQUESTED"])
)
@click.option("--why-block", is_flag=True, help="The answer had a 'Why no issues' block.")
@click.option("--reviewer", help="Default: code-reviewer. Required for doc-review.")
@click.option("--note", help="Free text stored in the log line.")
@click.option("--defer", "deferred", multiple=True, help="'file:line — text'.")
@click.option("--fixed", multiple=True, help="Finding id, e.g. F001.")
@click.option("--withdrawn", multiple=True, help="'file:line — text'.")
@click.option("--kept", multiple=True, help="'file:line — text'.")
def log_command(
    feature: str,
    task_id: str,
    verdict: str,
    why_block: bool,
    reviewer: str | None,
    note: str | None,
    deferred: tuple[str, ...],
    fixed: tuple[str, ...],
    withdrawn: tuple[str, ...],
    kept: tuple[str, ...],
) -> None:
    """Record one reviewer answer."""
    if task_id == "doc-review" and not reviewer:
        raise click.UsageError("--task doc-review requires --reviewer")
    repo, feature_dir = _locate(feature)

    try:
        if task_id not in _OTHER_TARGETS:
            tasks_md = feature_dir / "tasks.md"
            if not tasks_md.is_file():
                _fail(f"specs/{feature}/tasks.md not found")
            if all(row.id != task_id for row in parse(tasks_md)):
                _fail(f"task {task_id} not found in specs/{feature}/tasks.md")
        events = plan_events(
            feature_dir, task_id, Batch(deferred, fixed, withdrawn, kept)
        )
    except (FindingsError, TasksMdError, OSError, UnicodeDecodeError) as exc:
        _fail(str(exc))

    entry = {
        "timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "reviewer": reviewer or "code-reviewer",
        "verdict": verdict,
        "has_why_no_issues_block": why_block,
        "task_id": task_id,
    }
    if note is not None:
        entry["note"] = note

    # Findings first: a verdict without its findings would count as reviewed and
    # lose them silently, while findings without a verdict only ask for a rerun.
    try:
        append_events(feature_dir, events)
    except OSError as exc:
        _fail(f"review log NOT written; writing the findings record failed: {exc}")
    try:
        append_review_entry(repo, entry, feature=feature)
    except OSError as exc:
        recorded = (
            "findings were recorded (rerun without --fixed)"
            if events
            else "no new findings were recorded"
        )
        _fail(f"review log NOT written: {exc}; {recorded}")

    click.echo(f"logged {verdict} for {task_id} in specs/{feature}")
    try:
        findings = read_findings(feature_dir)
    except (FindingsError, OSError) as exc:
        _fail(f"recorded, but the findings record cannot be listed: {exc}")
    for item in findings:
        if item.task_id == task_id and item.kind == "deferred" and item.state == "open":
            click.echo(f"{item.id} {_describe(item)}")
    # Contested ones decided by this call: `review mark` needs their ids.
    touched = {e["id"] for e in events if e.get("state") in ("withdrawn", "kept")}
    for item in findings:
        if item.id in touched:
            click.echo(f"{item.id} {item.state} — {_describe(item)}")
    for event in events:
        if "kind" not in event:
            continue
        earlier = [
            f for f in findings
            if f.by == "person" and (f.file, f.text) == (event["file"], event["text"])
        ]
        if earlier:
            click.echo(
                f"{event['id']} repeats {earlier[-1].id}, "
                f"which the person already marked {earlier[-1].state}"
            )


@review_command.command("mark")
@click.argument("finding_id", metavar="ID")
@click.option("--feature", required=True, help="Feature slug under specs/.")
@click.option(
    "--as", "state", required=True,
    type=click.Choice(["fixed", "discarded", "withdrawn", "kept"]),
)
def mark_command(finding_id: str, feature: str, state: str) -> None:
    """Record a person's decision about one finding."""
    _, feature_dir = _locate(feature)
    try:
        mark(feature_dir, finding_id, state)
        item = next(f for f in read_findings(feature_dir) if f.id == finding_id)
    except (FindingsError, OSError) as exc:
        _fail(str(exc))
    click.echo(f"{item.id} {item.state} — {_describe(item)}")
