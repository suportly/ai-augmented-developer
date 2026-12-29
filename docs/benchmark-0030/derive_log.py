#!/usr/bin/env python3
"""Derive a review-log from the real subagent transcripts of one run.

One row per verdict: a reviewer resumed for the re-review keeps one transcript with several verdicts, and
keeping only the last one hid the first-pass rejection.
"""
import glob, json, os, re, sys
run = sys.argv[1]
meta = json.load(open(f"{run}/meta.json"))
sid = meta["session_id"]
base = os.path.dirname(meta["transcript"])
rows = []


def verdict_of(text):
    head = text.strip().upper()
    if "CHANGES_REQUESTED" in head[:200] or "ISSUES_FOUND" in head[:200] or re.match(r"^\W*ISSUES", head):
        return "CHANGES_REQUESTED"
    return "APPROVED" if "APPROVED" in head[:200] else "UNKNOWN"


for mp in sorted(glob.glob(f"{base}/{sid}/subagents/**/agent-*.meta.json", recursive=True)):
    m = json.load(open(mp))
    if m.get("agentType") != "code-reviewer":
        continue
    texts = [("", "")]  # (timestamp, text) of every assistant message with text
    for line in open(mp.replace(".meta.json", ".jsonl")):
        try:
            d = json.loads(line)
        except ValueError:
            continue
        msg = d.get("message") or {}
        c = msg.get("content")
        if msg.get("role") == "assistant" and isinstance(c, list):
            t = "".join(b.get("text", "") for b in c if b.get("type") == "text")
            if t.strip():
                texts.append((d.get("timestamp", ""), t))
    tid = re.search(r"\b(T\d+|B\d+)\b", m.get("description", ""))  # "B1": batch named without task ids
    for ts, t in [x for x in texts if verdict_of(x[1]) != "UNKNOWN"] or texts[-1:]:
        rows.append({"timestamp": ts, "reviewer": "code-reviewer", "verdict": verdict_of(t),
                     "has_why_no_issues_block": "WHY NO ISSUES" in t.upper(),
                     "task_id": tid.group(1) if tid else "branch-review", "description": m.get("description")})
rows.sort(key=lambda r: r["timestamp"])
with open(f"{run}/derived-review-log.jsonl", "w") as f:
    for r in rows:
        f.write(json.dumps(r) + "\n")
print(run, len(rows), {v: sum(1 for r in rows if r["verdict"] == v) for v in ("APPROVED", "CHANGES_REQUESTED", "UNKNOWN")})
