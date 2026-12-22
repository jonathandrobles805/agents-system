#!/usr/bin/env bash
# Fetch each pinned repo in test/outcome-repos.json once, as a plain snapshot (no history) under $OUTCOME_CACHE.
# The outcome test only reads these snapshots, so it never uses the network.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
cache="${OUTCOME_CACHE:-$HOME/.cache/factory-outcome}"
mkdir -p "$cache"
node -e 'for (const r of require(process.argv[1]).repos) console.log(r.name, r.url, r.sha)' "$here/test/outcome-repos.json" |
while read -r name url sha; do
  dest="$cache/$name-$sha"
  [ -d "$dest" ] && continue
  tmp="$(mktemp -d)"
  git -C "$tmp" init -q && git -C "$tmp" fetch -q --depth 1 "$url" "$sha"
  mkdir -p "$dest.part" && git -C "$tmp" archive FETCH_HEAD | tar -x -C "$dest.part" 2>/dev/null
  mv "$dest.part" "$dest" && rm -rf "$tmp"
  echo "fetched $name $sha"
done
