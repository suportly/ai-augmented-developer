#!/usr/bin/env bash
# Each eval run starts in an empty directory: put the review package at the path the prompt cites.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
dest=evals/review-reads-package-file/fixtures
mkdir -p "$dest"
cp "$here/fixtures/review-package.diff" "$dest/"
