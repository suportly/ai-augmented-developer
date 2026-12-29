#!/bin/sh
# usage: pair.sh <pairdir> <n> [--resume]   odd: before first; even: after first.
# PAID when `claude` on PATH is the real one. Outcome of a session (policy in README.md):
#   ended        result of the arm, whatever it delivered; budget_cap: the same, stopped at --max-budget-usd
#   interrupted  outside reason (rc, is_error, no transcript, no cost): the pair stops here and is redone whole
# --resume checks again the arms already paid for, without running them, and runs only the missing one.
# RESULTS=<dir> chooses where finished runs go (default: <workdir>.results). The first arm waits there as a
# .tgz until the pair ends, so the second session cannot read its project or its verify.json.
# The verifier runs from the repository and never enters the pair directory.
usage() { sed -n '2,8p' "$0" >&2; exit 2; }
[ $# = 2 ] || { [ $# = 3 ] && [ "$3" = --resume ]; } || usage
HERE=$(cd "$(dirname "$0")" && pwd -P); P=$(cd "$1" && pwd -P) || exit 2; n=$2; resume=${3:-}
[ "$(basename "$P")" = "par-$n" ] || { echo "par $n: $P is not par-$n" >&2; exit 2; }
R=${RESULTS:-$(dirname "$P").results}
mkdir -p "$R" && R=$(cd "$R" && pwd -P) || exit 2
unset RESULTS
for a in before after; do
  [ ! -e "$P/runs/par-$n-$a" ] || { echo "par $n $a: already run, left in $P/runs, not overwriting" >&2; exit 2; }
  [ -n "$resume" ] || { [ ! -e "$R/par-$n-$a" ] && [ ! -e "$R/par-$n-$a.tgz" ]; } || {
    echo "par $n $a: already run, not overwriting (--resume checks it again)" >&2; exit 2; }
done
cd "$P" || exit 2
unset OLDPWD
if [ $((n % 2)) = 1 ]; then order="before after"; else order="after before"; fi

entries() { wc -l | tr -d ' '; }

# Replace the run directory by an archive; the directory goes only after the archive reads back complete.
pack() {
  COPYFILE_DISABLE=1 tar -czf "$R/$1.tgz.part" -C "$R" "$1" &&
    [ "$(tar -tzf "$R/$1.tgz.part" | entries)" = "$(find "$R/$1" | entries)" ] &&
    mv "$R/$1.tgz.part" "$R/$1.tgz" && rm -rf "${R:?}/$1"
}

unpack_all() {
  for a in $order; do
    t=$R/par-$n-$a.tgz
    [ -e "$t" ] || continue
    if tar -xzf "$t" -C "$R" && [ "$(tar -tzf "$t" | entries)" = "$(find "$R/par-$n-$a" | entries)" ]; then rm "$t"
    else echo "par $n $a: could not unpack, evidence kept in $t" >&2; fi
  done
}

finish() {
  rc=$?
  trap - EXIT
  unpack_all
  for a in $done_arms; do cat "$R/par-$n-$a/status.txt" >> "$R/status.txt"; done
  exit $rc
}

done_arms=
trap finish EXIT
trap 'exit 130' INT TERM HUP
unpack_all  # only a killed pair leaves archives behind

for a in $order; do
  run=$R/par-$n-$a
  if [ ! -d "$run" ]; then
    log=$R/run-$n-$a.log
    BENCH_MKPROJ=mkproj.sh BENCH_PROMPT=prompt.txt python3 run_arm.py "$a" "$n" > "$log" 2>&1 || {
      echo "par $n $a: run_arm failed, what it left is in $P/runs and $log"; tail -5 "$log"; exit 1; }
    mv "runs/par-$n-$a" "$run" && mv "$log" "$run/run_arm.log" || exit 1
  fi
  notes=
  rm -f "$run/verify.json" "$run/derived-review-log.jsonl"
  python3 "$HERE/verify.py" "$run" > "$run/verify.log" 2>&1 || notes="$notes verify_crashed"
  python3 "$HERE/../derive_log.py" "$run" > "$run/derive.txt" 2>&1 || notes="$notes derive_crashed"
  python3 - "$run" $notes > "$run/status.txt" <<'E'
import json, sys
from pathlib import Path
run, notes = Path(sys.argv[1]), sys.argv[2:]
m = json.loads((run / "meta.json").read_text())
cap = m.get("subtype") == "error_max_budget_usd"  # whatever is_error and rc say
usable = m.get("transcript") and m.get("total_cost_usd") and (cap or (m["rc"] == 0 and not m.get("is_error")))
if not m.get("transcript"):
    notes = [x for x in notes if x != "derive_crashed"]  # nothing to derive from
line = [run.name, "outcome", "interrupted" if not usable else "budget_cap" if cap else "ended", "rc", m["rc"],
        "usd", m.get("total_cost_usd"), "s", m["seconds"], m.get("subtype")]
if "verify_crashed" not in notes:
    v = json.loads((run / "verify.json").read_text())
    line += ["tasks", v["tasks_done"], "/", v["tasks_total"], "pytest", v["pytest_rc"], "behaviour", v["behaviour_ok"],
             "half_up", v["half_share_rounds_up"], "clean", v["branch_clean"]]
print(*line, *notes)
sys.exit(3 if not usable else 4 if notes else 0)
E
  code=$?
  done_arms="$done_arms $a"
  cat "$run/status.txt"
  case $code in
    0) ;;
    3) echo "par $n $a: no usable evidence, pair stopped"; exit 1;;
    4) echo "par $n $a: a checking script crashed, pair stopped; the evidence is in $run (fix it, then --resume)"; exit 1;;
    *) echo "par $n $a: could not classify the session, pair stopped; the evidence is in $run"; exit 1;;
  esac
  if [ "$a" = "${order%% *}" ]; then
    pack "par-$n-$a" || { echo "par $n $a: could not pack the run, pair stopped; the evidence is in $run"; exit 1; }
  fi
done
