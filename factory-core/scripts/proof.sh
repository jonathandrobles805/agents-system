#!/usr/bin/env bash
# Proof for each /zi-map fix: its locked test fails on the code before the fix and passes on the fix.
# Usage: scripts/proof.sh   (from factory-core). Reads the task list below; no network.
set -uo pipefail
cd "$(dirname "$0")/.."
repo="$(git rev-parse --show-toplevel)"
# task  test file  fix commit
tasks="M1 test/zi-map-m1-overlap.test.js 179433c
M2 test/zi-map-m2-deps.test.js e65a5e3
M3 test/zi-map-m3-migrations.test.js 0dc0067
T2 test/triage-lanes.test.js a0b2cd8
L3 test/locate-focus.test.js f2d68e0
I1 test/intake-assumed.test.js eece4da
M7 test/zi-map-m7-review-cap.test.js 499aed8"
while read -r task file fix; do
  for rev in "$fix^" "$fix"; do
    wt="$(mktemp -d)"; git -C "$repo" worktree add -q --detach "$wt" "$rev"
    cp "$file" "$wt/factory-core/$file"; ln -s "$PWD/node_modules" "$wt/factory-core/node_modules" 2>/dev/null   # the locked test, run against that revision's code
    r=$(cd "$wt/factory-core" && node --test --test-timeout=60000 "$file" 2>&1 | grep -E '^# (pass|fail)' | tr '\n' ' ')
    echo "$task at $(git -C "$repo" rev-parse --short "$rev"): $r"
    git -C "$repo" worktree remove --force "$wt"
  done
done <<< "$tasks"
