#!/usr/bin/env bash
# Run before every push: bash docs/skill-format/check.sh [base]
# base defaults to the remote branch tip, so it checks the commits about to be pushed.
# Fails when a skill changed but its records did not:
#   - registry.md is not current (regenerated from the repo)
#   - context.md has no new close line for that skill:
#       - <date> · <skill> · Done: <what> · affected: <files> · fixed: <what|none> · future: <items|none>
#   - the close line names future items but future.md did not change
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
D=docs/skill-format
base="${1:-$(git rev-parse --verify -q origin/docs/skill-format || git rev-parse HEAD~1)}"
changed="$(git diff --name-only "$base" HEAD)"
fail=0

node "$D/gen_registry.js" --check || fail=1

skills="$(grep -oE '^kit/skills/[^/]+/' <<<"$changed" | cut -d/ -f3 | sort -u)"
added="$(git diff "$base" HEAD -- "$D/context.md" | grep -E '^\+- ' | cut -c2-)"
for s in $skills; do
  line="$(grep -F " · $s · Done:" <<<"$added" | tail -1)"
  if [[ -z "$line" ]]; then
    echo "FAIL $s: changed, but context.md has no new '· $s · Done:' close line"; fail=1; continue
  fi
  for f in affected: fixed: future:; do
    grep -qF "$f" <<<"$line" || { echo "FAIL $s: close line has no '$f'"; fail=1; }
  done
  fut="$(sed -n 's/.*future: *//p' <<<"$line")"
  if [[ -n "$fut" && "$fut" != none* ]] && ! grep -qx "$D/future.md" <<<"$changed"; then
    echo "FAIL $s: close line names future items but future.md did not change"; fail=1
  fi
done

[[ $fail -eq 0 ]] && echo "check: OK (${skills:-no skills changed})"
exit $fail
