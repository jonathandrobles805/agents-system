#!/usr/bin/env bash
# Usage: run_scenario.sh <name> <mutation-script>
# Makes a git worktree of the kit at HEAD, applies the mutation, runs every check the kit has, writes results/<name>.txt
set -u
NAME="$1"; MUT="$2"
REPO="${REPO:-$(git rev-parse --show-toplevel)}"
OUT="${OUT:-$PWD/results}"; mkdir -p "$OUT"
WT=/tmp/exp-$NAME
rm -rf "$WT"; git -C "$REPO" worktree prune
git -C "$REPO" worktree add -q --detach "$WT" HEAD
cd "$WT"
R="$OUT/$NAME.txt"; : > "$R"
log(){ echo "$*" >> "$R"; }

log "### mutation"; bash "$MUT" >> "$R" 2>&1; log "mutation exit $?"
git add -A >/dev/null 2>&1; git -c user.name=x -c user.email=x@x commit -qm "exp $NAME" >/dev/null 2>&1

log "### npm test"
timeout 1500 node --test kit/scripts/tests/*.test.js > /tmp/$NAME.test.txt 2>&1; log "exit $?"
grep -E "^# (tests|pass|fail)" /tmp/$NAME.test.txt >> "$R"
grep -E "^not ok|^\s+not ok" /tmp/$NAME.test.txt | sed 's/^ *//' | head -30 >> "$R"

log "### architecture problems (fresh build)"
node kit/scripts/arch_manifest.js --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const m=JSON.parse(s);for(const p of m.problems)console.log(p.severity,p.id,p.component,"|",p.message.slice(0,160))}catch(e){console.log("could not parse:",e.message)}})' >> "$R"
log "### architecture:check (saved snapshot)"
node kit/scripts/arch_manifest.js --check kit/architecture.json > /tmp/$NAME.arch.txt 2>&1; log "exit $?"; head -5 /tmp/$NAME.arch.txt >> "$R"

log "### planted faults"
timeout 1500 node planted-faults/run.js > /tmp/$NAME.pf.txt 2>&1; log "exit $?"
tail -3 /tmp/$NAME.pf.txt >> "$R"; grep -E "FAIL|✗|not caught" /tmp/$NAME.pf.txt | head -10 >> "$R"

log "### audit"
node audit/boards.js > /tmp/$NAME.audit.txt 2>&1; log "exit $?"; grep -iE "error|fail|missing" /tmp/$NAME.audit.txt | head -8 >> "$R"

log "### CI: install.sh twice in a temp home (kit.yml:61-70)"
( export CLAUDE_HOME="$(mktemp -d)"; ./install.sh >/dev/null 2>&1 && ./install.sh >/dev/null 2>&1; echo "install exit $?"
  test -f "$CLAUDE_HOME/skills/zi-run/SKILL.md" && test -f "$CLAUDE_HOME/skills/zi-plan/SKILL.md"; echo "zi-run+zi-plan present: $?"
  test "$(ls "$CLAUDE_HOME/skills" | wc -l)" -eq "$(ls -d kit/skills/*/ | grep -cv -e /domains/ -e /workflows/)"; echo "skill count matches: $?" ) >> "$R" 2>&1

log "### eval self-check (fixture runner, offline)"
timeout 900 node kit/eval/harness.js run --set smoke > /tmp/$NAME.eval.txt 2>&1; log "exit $?"; tail -3 /tmp/$NAME.eval.txt >> "$R"

cd /; git -C "$REPO" worktree remove --force "$WT" >/dev/null 2>&1
log "### done"
