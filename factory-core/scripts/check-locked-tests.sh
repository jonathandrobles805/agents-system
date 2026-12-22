#!/usr/bin/env bash
# Guardrail G5: a locked test may not change. test/LOCKED holds "sha256  path" lines, written when a tester locks a test.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -s test/LOCKED ] || { echo "no locked tests"; exit 0; }
sha256sum --check --quiet test/LOCKED && echo "locked tests unchanged"
