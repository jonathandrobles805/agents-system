#!/usr/bin/env python3
"""summarize.py <run_dir> <t0> <t1> <clone>: timing.json, outputs/ snapshot, tool-call log, figi checks."""
import glob, json, os, shutil, subprocess, sys

rd, t0, t1, cl = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
out = os.path.join(rd, "outputs")
FIGI = "/Users/jonathanrobles/Documents/agents-system-skill-test/.claude/skills/figi-research/scripts/figi.py"

result, calls = None, []
for line in open(os.path.join(rd, "transcript.jsonl"), encoding="utf-8"):
    try:
        e = json.loads(line)
    except ValueError:
        continue
    if e.get("type") == "result":
        result = e
    if e.get("type") == "assistant":
        who = "worker" if e.get("parent_tool_use_id") else "main"
        for c in e.get("message", {}).get("content", []):
            if c.get("type") == "tool_use":
                i = c.get("input", {})
                desc = i.get("command") or i.get("file_path") or i.get("pattern") or i.get("skill") \
                    or i.get("subagent_type") or i.get("url") or i.get("query") or ""
                if c["name"] == "Agent":
                    desc = f"subagent_type={i.get('subagent_type')} :: {(i.get('prompt') or '')[:300]}"
                if c["name"] == "Skill":
                    desc = f"skill={i.get('skill')} args={i.get('args')}"
                calls.append(f"[{who}] {c['name']}: {str(desc)[:400]}")

tok = 0
mu = (result or {}).get("modelUsage") or {}
for m in mu.values():
    tok += sum(m.get(k, 0) for k in ("inputTokens", "outputTokens", "cacheReadInputTokens", "cacheCreationInputTokens"))
if not mu and result:
    u = result.get("usage", {})
    tok = sum(u.get(k, 0) for k in ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"))
dur = int((t1 - t0) * 1000)  # wall clock: background workers make claude -p emit several partial result events
json.dump({"total_tokens": tok, "duration_ms": dur, "total_duration_seconds": round(dur / 1000, 1),
           "wall_seconds": round(t1 - t0, 1), "num_turns": (result or {}).get("num_turns"),
           "cost_usd": (result or {}).get("total_cost_usd"), "model_usage": mu},
          open(os.path.join(rd, "timing.json"), "w"), indent=2)

open(os.path.join(out, "final_message.md"), "w").write((result or {}).get("result") or "(no final result event; see stderr.txt)")
open(os.path.join(out, "tool_calls.txt"), "w").write("\n".join(calls) + "\n")

# snapshot of what the run left behind
for p in ["roadmap.md"]:
    if os.path.isfile(os.path.join(cl, p)):
        shutil.copy(os.path.join(cl, p), os.path.join(out, p))
if os.path.isdir(os.path.join(cl, "research")):
    os.makedirs(os.path.join(out, "research"), exist_ok=True)
    for f in glob.glob(os.path.join(cl, "research", "*.md")):
        shutil.copy(f, os.path.join(out, "research", os.path.basename(f)))
    src = os.path.join(cl, "research", ".sources")
    if os.path.isdir(src):
        open(os.path.join(out, "research", "sources_list.txt"), "w").write(
            "\n".join(sorted(os.path.relpath(x, cl) for x in glob.glob(src + "/*/*"))) + "\n")

g = lambda *a: subprocess.run(["git", *a], cwd=cl, capture_output=True, text=True).stdout
state = ["## git log -4", g("log", "--oneline", "-4"), "## git status --porcelain", g("status", "--porcelain"),
         "## HEAD", g("rev-parse", "--short", "HEAD")]
checks = []
for f in sorted(glob.glob(os.path.join(cl, "research", "*.md"))):
    if f.endswith("INDEX.md"):
        continue
    rel = os.path.relpath(f, cl)
    p = subprocess.run(["python3", FIGI, "check", rel], cwd=cl, capture_output=True, text=True)
    checks.append(f"## figi.py check {rel} -> exit {p.returncode}\n{p.stdout}{p.stderr}")
open(os.path.join(out, "repo_state.txt"), "w").write("\n".join(state) + "\n" + "\n".join(checks))
print("summarized", rd, tok, dur)
