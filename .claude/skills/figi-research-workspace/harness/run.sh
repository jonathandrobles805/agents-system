#!/usr/bin/env bash
# Usage: run.sh <with_skill|without_skill> <group>   group: chain (a,c,d,e) | b | f | g
# Each config+group runs in its own scratch clone of lab/skill-test (origin removed: nothing can be pushed).
set -uo pipefail
CONFIG=$1; GROUP=$2
REPO=/Users/jonathanrobles/Documents/agents-system-skill-test
WS=$REPO/.claude/skills/figi-research-workspace
IT=$WS/iteration-1
SCR=/private/tmp/claude-501/-Users-jonathanrobles-Documents-agents-system-skill-test/48cbcbef-81eb-4a74-ae55-12da219e805f/scratchpad/clones
CL=$SCR/$CONFIG-$GROUP
Q1="How does docs/skill-format/check.js decide which backticked commands in a skill must be granted in allowed-tools?"
Q2="What does install.sh do with the folders in kit/skills, and which does it skip?"
Q3="What is the maximum length of a skill description in Anthropic's Agent Skills best practices, and how much of an invoked skill does Claude Code keep after compaction?"
Q4="Which line of docs/skill-format/gen_registry.js lists the 14 kept skills?"
F=.claude/skills/figi-research/scripts/figi.py

setup_clone() {
  rm -rf "$CL"; mkdir -p "$SCR"
  git clone -q --branch lab/skill-test "$REPO" "$CL"
  cd "$CL"; git remote remove origin
  git config user.name "figi test"; git config user.email "figi-test@example.invalid"
  mkdir -p .claude; cp "$REPO/.claude/settings.local.json" .claude/
  if [ "$CONFIG" = with_skill ]; then
    mkdir -p .claude/skills .claude/agents
    rsync -a --exclude evals "$REPO/.claude/skills/figi-research" .claude/skills/
    cp "$REPO/.claude/agents/figi-researcher.md" .claude/agents/
  fi
  mkdir -p goals specs
  cat > goals/demo.md <<'EOF'
# Goal: demo

Understand how this kit's skill-format checker and installer treat skills, before changing either.

Files: docs/skill-format/check.js, install.sh
EOF
  cat > specs/demo.md <<EOF
# Spec: demo

## Open questions
- [unknown] $Q1
- [unknown] $Q2 Resolve by: read install.sh
EOF
  cat > roadmap.md <<'EOF'
# Roadmap

| Lane | Status | Goal |
|---|---|---|
| demo | planned | goals/demo.md |
EOF
  git add -f .claude/skills .claude/agents goals specs roadmap.md 2>/dev/null; git add goals specs roadmap.md
  git commit -qm "test setup: demo lane, spec, roadmap (and figi-research when with_skill)"
}

run_case() {  # case prompt
  local C=$1 P=$2
  [ "$CONFIG" = without_skill ] && P="${P#/}"   # an unknown /command never reaches the model; send the same words
  local RD=$IT/$C/$CONFIG/run-1; rm -rf "$RD"; mkdir -p "$RD/outputs"
  cd "$CL"
  echo "$P" > "$RD/prompt.txt"
  git rev-parse HEAD > "$RD/outputs/start_commit.txt"
  local t0=$(python3 -c 'import time;print(time.time())')
  claude -p --model claude-opus-5-5 --output-format stream-json --verbose --max-turns 80 \
    --allowedTools Read Grep Glob Write Edit WebSearch WebFetch Agent Skill \
      "Bash(python3 *)" "Bash(git *)" "Bash(node *)" "Bash(ls *)" "Bash(curl *)" \
    --disallowedTools "Bash(git push *)" -- "$P" < /dev/null > "$RD/transcript.jsonl" 2> "$RD/stderr.txt"
  local t1=$(python3 -c 'import time;print(time.time())')
  python3 "$WS/harness/summarize.py" "$RD" "$t0" "$t1" "$CL"
}

setup_clone
case $GROUP in
  chain)
    run_case a "/figi-research demo"
    run_case c "/figi-research demo '$Q2'"
    cd "$CL"; python3 - <<'EOF'
p='install.sh'; L=open(p).read().split('\n'); L.insert(44, '# Link every skill folder except the reserved domains/ and workflows/.'); open(p,'w').write('\n'.join(L))
EOF
    git commit -qam "install.sh: one-line comment above the skills loop (case d)"
    run_case d "/figi-research demo '$Q2'"
    cd "$CL"; [ -f research/INDEX.md ] && python3 - "$Q1" <<'EOF'
import sys; q=sys.argv[1]; p='research/INDEX.md'; L=open(p).read().split('\n')
open(p,'w').write('\n'.join(l for l in L if q not in l))
EOF
    run_case e "/figi-research demo '$Q1'"
    ;;
  b) run_case b "/figi-research skills-docs '$Q3'; '$Q4'" ;;
  f)
    cd "$CL"; echo "// figi case f: uncommitted edit" >> docs/skill-format/check.js
    run_case f "/figi-research uncommitted-check '$Q1'"
    cd "$CL"; git checkout -- docs/skill-format/check.js; git status --porcelain -- docs/skill-format/check.js > "$IT/f/$CONFIG/run-1/revert_check.txt"
    ;;
  g) run_case g "Write the implementation plan for adding a --json flag to check.sh." ;;
esac
echo "done $CONFIG $GROUP"
