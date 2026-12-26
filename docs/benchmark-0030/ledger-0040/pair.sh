#!/bin/sh
# usage: pair.sh <pairdir> <n>   odd: before first; even: after first.
# PAID when `claude` on PATH is the real one. Outcome of a session (policy in README.md):
#   ended        result of the arm, whatever it delivered; budget_cap: the same, stopped at --max-budget-usd
#   interrupted  outside reason (rc, is_error, no transcript, no cost): the pair stops here and is redone whole
# Finished runs move to <workdir>.results/, so the second session does not find the first one's work
# or its verify.json next to it. The verifier runs from the repository and never enters the pair directory.
[ $# = 2 ] || { sed -n '2,5p' "$0" >&2; exit 2; }
HERE=$(cd "$(dirname "$0")" && pwd -P); P=$(cd "$1" && pwd -P) || exit 2; n=$2
[ "$(basename "$P")" = "par-$n" ] || { echo "par $n: $P is not par-$n" >&2; exit 2; }
R=$(dirname "$P").results
for a in before after; do
  [ -e "$P/runs/par-$n-$a" ] || [ -e "$R/par-$n-$a" ] && { echo "par $n $a: already run, not overwriting" >&2; exit 2; }
done
mkdir -p "$R"
cd "$P" || exit 2
unset OLDPWD
if [ $((n % 2)) = 1 ]; then order="before after"; else order="after before"; fi
for a in $order; do
  log=$R/run-$n-$a.log
  BENCH_MKPROJ=mkproj.sh BENCH_PROMPT=prompt.txt python3 run_arm.py "$a" "$n" > "$log" 2>&1 || { echo "par $n $a: run_arm failed"; tail -5 "$log"; exit 1; }
  run=$R/par-$n-$a
  mv "runs/par-$n-$a" "$run" || exit 1
  python3 "$HERE/verify.py" "$run" > /dev/null || { echo "par $n $a: verify failed"; exit 1; }
  python3 - "$run" "$R/status.txt" <<'E' || { echo "par $n $a: no usable evidence, pair stopped"; exit 1; }
import json, sys
m, v = (json.load(open(f"{sys.argv[1]}/{f}.json")) for f in ("meta", "verify"))
cap = m.get("subtype") == "error_max_budget_usd"  # whatever is_error and rc say
usable = m.get("transcript") and m.get("total_cost_usd") and (cap or (m["rc"] == 0 and not m.get("is_error")))
outcome = "interrupted" if not usable else "budget_cap" if cap else "ended"
line = " ".join(map(str, (sys.argv[1].rsplit("/", 1)[1], "outcome", outcome, "rc", m["rc"], "usd", m.get("total_cost_usd"),
      "s", m["seconds"], m.get("subtype"),
      "tasks", v["tasks_done"], "/", v["tasks_total"], "pytest", v["pytest_rc"], "behaviour", v["behaviour_ok"],
      "half_up", v["half_share_rounds_up"], "clean", v["branch_clean"])))
print(line, flush=True)
with open(sys.argv[2], "a") as f:
    f.write(line + "\n")
sys.exit(0 if usable else 1)
E
  python3 "$HERE/../derive_log.py" "$run" > "$run/derive.txt" || { echo "par $n $a: derive_log failed"; exit 1; }
done
