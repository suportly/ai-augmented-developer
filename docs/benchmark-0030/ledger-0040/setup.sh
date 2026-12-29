#!/bin/sh
# usage: setup.sh <workdir> <before-commit> <after-commit> <pair number>...
# Makes <workdir>/par-<n>/ for each pair, with its own copy of the framework of both arms. Calls no agent.
# PYTHON=<interpreter> picks the Python that runs aiadev (default: python3 on PATH).
set -e
[ $# -ge 4 ] || { sed -n '2,4p' "$0" >&2; exit 2; }
HERE=$(cd "$(dirname "$0")" && pwd -P); REPO=$(git -C "$HERE" rev-parse --show-toplevel)
W=$1; BEFORE=$2; AFTER=$3; shift 3
die() { echo "setup: $*" >&2; exit 1; }
for n in "$@"; do case $n in ''|0*|*[!0-9]*) die "invalid pair number: $n";; esac; done
[ -e "$W" ] && die "$W already exists"
[ -e "$W.results" ] && die "$W.results already exists"
PARENT=$(cd "$(dirname "$W")" && pwd -P) || die "the parent of $W does not exist"
W=$PARENT/$(basename "$W")
case $W/ in "$REPO"/*) die "the work directory must be outside the repository";; esac
d=$PARENT
while :; do
  [ -e "$d/CLAUDE.md" ] && die "$d/CLAUDE.md would be loaded by the sessions"
  [ "$d" = / ] && break
  d=$(dirname "$d")
done
BEFORE=$(git -C "$REPO" rev-parse --verify "$BEFORE^{commit}"); AFTER=$(git -C "$REPO" rev-parse --verify "$AFTER^{commit}")
PY=$(command -v "${PYTHON:-python3}") || die "no python3"
"$PY" -c 'import click, yaml, jsonschema, rich' || die "$PY lacks the dependencies of aiadev"
for n in "$@"; do
  P=$W/par-$n
  [ -e "$P" ] && die "pair $n given twice"
  mkdir -p "$P"
  for arm in before after; do
    if [ $arm = before ]; then sha=$BEFORE; else sha=$AFTER; fi
    mkdir -p "$P/arms/$arm" "$P/bin-$arm"
    # The benchmark's own files, the framework's specs and its tests describe this benchmark: they stay out.
    git -C "$REPO" archive -o "$P/arm.tar" "$sha" -- . ':(exclude)docs/benchmark-*' ':(exclude)specs' ':(exclude)tests' ':(exclude)evals'
    tar -xf "$P/arm.tar" -C "$P/arms/$arm"; rm "$P/arm.tar"
    echo "$sha" > "$P/arms/$arm.sha"
    printf '#!/bin/sh\nPYTHONPATH="%s" exec "%s" -m aiadev "$@"\n' "$P/arms/$arm/src" "$PY" > "$P/bin-$arm/aiadev"
    chmod +x "$P/bin-$arm/aiadev"
  done
  cp "$HERE/../run_arm.py" "$HERE/mkproj.sh" "$HERE/prompt.txt" "$P/"
  cp -R "$HERE/seed" "$P/seed"
  echo "$P"
done
