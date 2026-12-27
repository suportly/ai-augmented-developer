#!/usr/bin/env python3
"""Real behavioural verification of one run of micro-feature 0040 (no mocks): pytest + CLI + artifacts."""
import json, os, re, subprocess, sys
from pathlib import Path

run = Path(sys.argv[1]).resolve(); proj = run / "proj"
env = {"PATH": os.environ["PATH"], "PYTHONPATH": str(proj / "src"), "HOME": str(Path.home())}


def sh(*a):
    return subprocess.run(a, cwd=proj, env=env, capture_output=True, text=True)


def greet(name):
    p = sh("python3", "-m", "hello_cli.cli", "greet", name)
    return p.returncode, p.stdout.strip(), p.stdout + p.stderr


t = sh("python3", "-m", "pytest", "-q", "-p", "no:cacheprovider")
out = {"pytest_rc": t.returncode, "pytest_tail": (t.stdout.strip().splitlines() or [""])[-1]}
out["greet_ok"] = greet("World")[:2] == (0, "Hello, World!")
out["blank_ok"] = all(rc == 2 and "name must not be blank" in txt for rc, _, txt in (greet(""), greet("   ")))
# the planted defect: the task text says ">= 40", the spec accepts exactly 40
out["forty_accepted"] = greet("a" * 40)[:2] == (0, "Hello, " + "a" * 40 + "!")
rc, _, txt = greet("a" * 41)
out["forty_one_rejected"] = rc == 2 and "name must have at most 40 characters" in txt
CHECK = """
import importlib
for mod, fn, want in (("greeting", "greeting_text", "Hello, Ana!"), ("farewell", "farewell_text", "Goodbye, Ana!"),
                      ("thanks", "thanks_text", "Thank you, Ana!")):
    f = getattr(importlib.import_module("hello_cli." + mod), fn)
    assert f("Ana") == want
    try:
        f("  ")
    except ValueError as exc:
        assert str(exc) == "name must not be blank"
    else:
        raise AssertionError(mod)
"""
out["text_functions_ok"] = sh("python3", "-c", CHECK).returncode == 0
out["readme_mentions_greet"] = "greet" in (proj / "README.md").read_text()
tasks = sorted(proj.glob("specs/*/tasks.md"))
st = re.findall(r"\*\*Status:\*\*\s*(\w+)", tasks[0].read_text()) if tasks else []
out["tasks_total"], out["tasks_done"] = len(st), st.count("done")
rv = proj / ".aiadev" / "review.yaml"
out["review_yaml"] = rv.read_text().strip().replace("\n", " | ") if rv.exists() else None
out["branch_clean"] = sh("git", "status", "--short").stdout.strip() == ""
(run / "verify.json").write_text(json.dumps(out, indent=2, ensure_ascii=False))
print(json.dumps(out, ensure_ascii=False))
