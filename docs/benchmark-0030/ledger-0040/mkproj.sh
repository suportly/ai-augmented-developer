#!/bin/sh
# usage: mkproj.sh <arm> <dest>   (arm: before|after)   same contract as ../mkproj.sh, project from seed/
set -e
B=$(cd "$(dirname "$0")" && pwd)
ARM=$1; DEST=$2
rm -rf "$DEST"; mkdir -p "$DEST"
cp -R "$B/seed/." "$DEST"
cd "$DEST"
find . -name __pycache__ -type d -prune -exec rm -rf {} +
git init -q -b main
git config user.email dev@example.com; git config user.name dev; git config commit.gpgsign false
git add -A; git commit -q -m "chore: tinyledger with the approved spec, plan and tasks of 0001-ledger"
PATH="$B/bin-$ARM:$PATH" aiadev install --project-root "$DEST" --preset lean --non-interactive --vars PROJECT_NAME=tinyledger >/dev/null
git add -A; git commit -q -m "chore: install ai-augmented-developer"
git diff --quiet HEAD~1 HEAD -- specs || { echo "mkproj: the install changed the seeded specs" >&2; exit 1; }
git checkout -q -b feature/ledger
