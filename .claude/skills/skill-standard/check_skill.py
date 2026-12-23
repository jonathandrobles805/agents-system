#!/usr/bin/env python3
"""Check a skill against the skill-standard rules.

  python3 check_skill.py <skill folder>           check the parts built so far
  python3 check_skill.py --final <skill folder>   check that the whole skill is finished
  python3 check_skill.py --hook                   run by Claude Code (JSON on stdin)
"""
import ast
import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
from pathlib import Path

TEST_LIMIT = 60  # seconds, for all script tests of one skill together
MANIFEST = ".claude-plugin/plugin.json"
DRAFTS = "skill-drafts"  # skills are built here; the user installs them in .claude/skills
KINDS = ("normal", "edge", "must-not")
GRADERS = ("regex", "tool_used", "tool_order", "file_exists", "llm", "baseline")
VAGUE = re.compile(
    r"\b(good|better|best|nice|clean|professional|proper|properly|appropriate|"
    r"high[- ]quality|user[- ]friendly)\b", re.I)
SECTIONS = ("Goal", "Level", "Must do", "Must never", "Unknowns", "Allowed files")
PROOF_RUNS = 3  # one run is too noisy to trust; 3 is the eval command's own default
CARD = ("Input", "Output", "Hands to", "Done when", "Script or instructions",
        "Tools and packages", "Script tests", "Evals", "Must never", "Your role")
HEADINGS = ("Goal", "Steps", "Must do", "Must never", "Tools", "Example", "Final check")
FINAL = ("all-parts", "on-direct", "on-reworded", "off-unrelated")
IGNORED = {"__pycache__", ".pytest_cache", ".DS_Store", ".git"}
EVAL = re.compile(r"evals/part(\d+)-(normal|edge|must-not)/(prompt\.md|graders/[^/]+\.md)")
FINAL_EVAL = re.compile(rf"evals/({'|'.join(FINAL)})/(prompt\.md|graders/[^/]+\.md)")


# ---------- reading ----------

def project_of(skill):
    """The project folder that holds skill-drafts/<skill> or .claude/skills/<skill>."""
    return skill.parent.parent if skill.parent.name == DRAFTS else skill.parent.parent.parent


def read(path):
    return path.read_text(encoding="utf-8-sig", errors="replace")


def files_in(skill):
    """Every file as a relative path, without caches and eval results."""
    found = []
    for p in sorted(skill.rglob("*")):
        rel = p.relative_to(skill)
        if (p.is_file() or p.is_symlink()) and not IGNORED & set(rel.parts) \
                and rel.parts[:2] != ("evals", "results"):
            found.append(rel.as_posix())
    return found


def frontmatter(text):
    """Return (fields, body), or (None, text) when there is no frontmatter."""
    m = re.match(r"---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n(.*))?$", text, re.S)
    if not m:
        return None, text
    fields, key = {}, None
    for line in m[1].splitlines():
        k = re.match(r"([\w-]+):\s*(.*)$", line)
        if k:
            key = k[1]
            fields[key] = "" if re.fullmatch(r"[>|][+-]?", k[2]) else k[2].strip()
        elif key and line.strip():
            fields[key] = (fields[key] + " " + line.strip()).strip()
    return fields, m[2] or ""


def placeholder(text):
    return bool(re.fullmatch(r"\W*\[[^\]]*\]\W*", text)) or "TODO" in text


def open_questions(skill):
    """Lines under "What I don't know yet" in plans/<skill>/GOAL.md, if that file exists."""
    goal = project_of(skill) / "plans" / skill.name / "GOAL.md"
    if not goal.is_file():
        return []
    m = re.search(r"^#+ What I don.t know yet[ \t]*\n(.*?)(?=^#|\Z)", read(goal), re.S | re.M | re.I)
    lines = [x.strip(" \t-*") for x in (m[1] if m else "").splitlines()]
    return [x for x in lines if x and not re.fullmatch(r"(none|nothing)\W*", x, re.I)]


def read_spec(skill):
    """Return (problems, allowed file paths, part numbers)."""
    bad, allowed, parts = [], set(), []
    path = skill / "SPEC.md"
    if not path.is_file():
        return ["SPEC.md is missing. Write it first."], allowed, parts
    sections, name = {}, None
    for line in read(path).splitlines():
        h = re.match(r"#{1,3}\s+(.+?)\s*$", line)
        if h:
            name = h[1].lower()
            sections[name] = []
        elif name and line.strip():
            sections[name].append(line.strip())
    for s in SECTIONS:
        if not sections.get(s.lower()):
            bad.append(f'SPEC.md: section "# {s}" is missing or empty. Fill it in.')

    goal = " ".join(sections.get("goal", []))
    if goal:
        if placeholder(goal) or not re.search(r"→|->", goal):
            bad.append("SPEC.md: Goal must be written as input → output.")
        if len(re.findall(r"[.!?](?:\s|$)", goal)) > 1:
            bad.append("SPEC.md: Goal must be one sentence. Shorten it.")

    def bullets(section):
        items = []
        for line in sections.get(section, []):
            m = re.match(r"[-*]\s+(.*)", line)
            if m:
                items.append(m[1])
            elif items:
                items[-1] += " " + line
        if sections.get(section) and not items:
            bad.append(f'SPEC.md: "{section}" must be a list. Start each line with "- ".')
        return items

    checked = [("Goal", goal)]
    for item in bullets("must do"):
        checked.append(("Must do", item))
        if placeholder(item):
            bad.append(f"SPEC.md: Must do still has template text: {item}")
    for item in bullets("must never"):
        checked.append(("Must never", item))
        m = re.match(r"(.+?)\s*(?:→|->)\s*stopped by:\s*(.+)$", item, re.I)
        if not m or not re.match(r"\W*(hook|script|eval)s?\b", m[2], re.I) \
                or placeholder(m[1]) or placeholder(m[2]):
            bad.append(f'SPEC.md: Must never needs "→ stopped by: hook, script or eval": {item}')
    answered = [i for i in bullets("unknowns") if not re.fullmatch(r"none\W*", i, re.I)]
    for item in answered:
        m = re.match(r"(.+?)\s*(?:→|->)\s*(.+?),?\s*decided by:\s*(\S.*)$", item, re.I)
        if not m or any(map(placeholder, m.groups())):
            bad.append(f'SPEC.md: Unknowns needs "→ [answer], decided by: [user or evidence]": {item}')
    asked = open_questions(skill)
    if len(answered) < len(asked):
        bad.append(f"SPEC.md: GOAL.md has {len(asked)} unknown(s) but only {len(answered)} "
                   "answered under Unknowns. Get an answer for each one.")
    for item in bullets("allowed files"):
        if re.fullmatch(r"none\W*", item, re.I):
            continue
        m = re.match(r"`?([^`:]+?)`?\s*:\s*(\S.*)$", item)
        if not m or placeholder(m[2]):
            bad.append(f"SPEC.md: Allowed files needs `path`: why it is needed. Got: {item}")
        elif re.search(r"[*?]|\.\.|^/|/$", m[1]):
            bad.append(f"SPEC.md: Allowed files needs an exact path inside the skill: {m[1]}")
        else:
            allowed.add(m[1][2:] if m[1].startswith("./") else m[1])

    cards = [(int(m[1]), m[2], lines) for m, lines in (
        (re.fullmatch(r"part (\d+):\s*(.*)", name), lines) for name, lines in sections.items()) if m]
    if not cards:
        bad.append('SPEC.md: no part cards. Add "# Part 1: [one job]" (page 3).')
    for n, (number, title, lines) in enumerate(cards, 1):
        parts.append(n)
        if number != n:
            bad.append(f"SPEC.md: part {number} should be part {n}. Number parts 1, 2, 3.")
        if not title or placeholder(title):
            bad.append(f"SPEC.md: part {n} has no name.")
        if re.search(r"\band\b|&", title):
            bad.append(f'SPEC.md: part {n} "{title}" does two jobs. Split it.')
        card = {m[1].lower(): m[2].strip() for m in
                (re.match(r"[-*]\s+([^:]+):(.*)$", line) for line in lines) if m}
        for field in CARD:
            text = card.get(field.lower(), "")
            if not text or re.search(r"\[[^\]]*\]", text):
                bad.append(f'SPEC.md: part {n} card needs "{field}". Fill it in, or write '
                           '"not needed, because ...".')
            elif re.match(r"(not needed|none|n/a)\b", text, re.I) \
                    and not re.match(r"not needed, because \w", text, re.I):
                bad.append(f'SPEC.md: part {n} "{field}" must say "not needed, because ...".')
        source = card.get("input", "")
        used = [int(x) for x in re.findall(r"\bpart\s+(\d+)", source, re.I)]
        if source and (not (used or re.search(r"\boriginal\b", source, re.I))
                       or any(u >= n or u < 1 for u in used)):
            bad.append(f'SPEC.md: part {n} input must be "original input" or '
                       '"part X output" from an earlier part.')
        how = card.get("script or instructions", "")
        if how and not re.match(r"(script|instructions|both)\b.*\bbecause\b", how, re.I):
            bad.append(f'SPEC.md: part {n} must say "script, because ..." or '
                       '"instructions, because ...".')
        checked.append((f"part {n} Done when", card.get("done when", "")))
    level = " ".join(sections.get("level", []))
    if level and not re.match(r"(easy|hard), because \w", level, re.I):
        bad.append('SPEC.md: Level must say "easy, because ..." or "hard, because ...".')
    elif level.lower().startswith("easy") and len(parts) >= 3:
        bad.append(f"SPEC.md: {len(parts)} parts makes this a hard skill. Change Level to hard.")
    if level.lower().startswith("hard"):
        bad += check_hard_plan(skill)
    for where, text in checked:
        m = VAGUE.search(text)
        if m:
            bad.append(f'SPEC.md: {where} uses the vague word "{m[0]}". '
                       "Write something you can check.")
    return bad, allowed, parts


# ---------- checks ----------

def plan_file(skill, name):
    """Text of plans/<skill>/<name> in the project folder, or "" if there is none."""
    path = project_of(skill) / "plans" / skill.name / name
    return read(path) if path.is_file() else ""


def check_hard_plan(skill):
    """Research, design and progress must exist before a hard skill's plan passes."""
    bad, where = [], f"plans/{skill.name}/"
    text = plan_file(skill, "RESEARCH.md")
    answers = re.split(r"^## ", text, flags=re.M)[1:]
    if not answers:
        bad.append(f"{where}RESEARCH.md is missing or empty. Do hard page 1.")
    elif not any(a.lower().startswith("what do others use") for a in answers):
        bad.append(f'{where}RESEARCH.md does not answer "What do others use, and does it fit us?".')
    for a in answers:
        if not re.search(r"^- Source:\s*[^\s\[]", a, re.M):
            bad.append(f'{where}RESEARCH.md: "{a.splitlines()[0]}" has no source.')
    text = plan_file(skill, "ARCHITECTURE.md")
    summary = re.search(r"^\|\s*Layer\s*\|\s*How we do it\s*\|\s*What you see\s*\|\s*It passes when\s*\|"
                        r"\s*\n\|[-:| ]+\n((?:\|.*\n?)+)", text, re.M | re.I)
    rows = [[c.strip() for c in r.strip().strip("|").split("|")]
            for r in (summary[1].splitlines() if summary else [])]
    if not rows or any(len(r) != 4 or not all(r) or any(map(placeholder, r)) for r in rows):
        bad.append(f"{where}ARCHITECTURE.md needs a full summary table: "
                   "Layer, How we do it, What you see, It passes when.")
    phases = re.split(r"^## (?=Phase \d)", text, flags=re.M)[1:]
    if not phases:
        bad.append(f"{where}ARCHITECTURE.md has no phases. Do hard page 2.")
    for p in phases:
        if not re.search(r"^```mermaid\s*\n\s*\S.*?^```", p, re.M | re.S):
            bad.append(f'{where}ARCHITECTURE.md: "{p.splitlines()[0]}" has no diagram.')
    if not re.search(r"^# Next\s*\n+- [^\[\s]", plan_file(skill, "PROGRESS.md"), re.M):
        bad.append(f'{where}PROGRESS.md needs a "# Next" line, so a new chat can continue.')
    return bad


def plan_check_missing(skill):
    """Why building a hard skill can't start yet, or None."""
    if not re.search(r"^# Level\s*\n+hard", read(skill / "SPEC.md"), re.I | re.M) or \
            re.search(r"^Verdict: PASS\s*$", plan_file(skill, "PLAN-CHECK.md"), re.M):
        return None
    return (f"plans/{skill.name}/PLAN-CHECK.md has no \"Verdict: PASS\". "
            "Another AI must check the plan first (hard page 3).")

def started_parts(files):
    return sorted({int(m[1]) for m in map(EVAL.fullmatch, files) if m})


def part_evals(part):
    return [f"part{part}-{kind}" for kind in KINDS]


def check_evals(skill, names):
    bad = []
    for name in names:
        rel = f"evals/{name}"
        prompt = skill / rel / "prompt.md"
        if not prompt.is_file():
            bad.append(f"{rel}/prompt.md is missing. Write this eval.")
        else:
            fields, body = frontmatter(read(prompt))
            limit = (fields or {}).get("timeout_seconds", "")
            if not limit.isdigit() or not 1 <= int(limit) <= 3600:
                bad.append(f"{rel}/prompt.md: add timeout_seconds from 1 to 3600.")
            if not body.strip() or placeholder(body.strip()):
                bad.append(f"{rel}/prompt.md: write what a real user would type.")
        graders = sorted((skill / rel / "graders").glob("*.md"))
        if not graders:
            bad.append(f"{rel}/graders/ has no grader. Add one, such as result.md.")
        for g in graders:
            where = f"{rel}/graders/{g.name}"
            fields, body = frontmatter(read(g))
            fields = fields or {}
            kind_of = fields.get("type", "").strip("\"'")
            if kind_of not in GRADERS:
                bad.append(f"{where}: type must be one of {', '.join(GRADERS)}.")
            elif kind_of == "regex" and not (fields.get("pattern") or body.strip()):
                bad.append(f"{where}: add a pattern.")
            elif kind_of == "file_exists" and not fields.get("path"):
                bad.append(f"{where}: add a path.")
            elif kind_of == "tool_used" and not fields.get("tool"):
                bad.append(f"{where}: add a tool.")
            elif kind_of == "llm" and not all(
                    re.search(rf"^\W*{w} if\s+(?!\[)\S", body, re.M) for w in ("PASS", "FAIL")):
                bad.append(f'{where}: write a "PASS if ..." line and a "FAIL if ..." line.')
        if name in FINAL[1:] or name.endswith("-normal"):
            wanted = [f for f in map(frontmatter, map(read, graders)) if f[0]
                      and f[0].get("type") == "tool_used" and f[0].get("tool") == "Skill"]
            off = name.startswith("off")
            if not any((f[0].get("max") == "0" and f[0].get("min") == "0") == off for f in wanted):
                bad.append(f"{rel}: needs a tool_used grader for the Skill tool"
                           + (" with min: 0 and max: 0." if off else "."))
    return bad


def has_passing_result(skill, name):
    """True if a saved eval run passed this case after the last change to the skill."""
    changed = max((skill / f).stat().st_mtime for f in files_in(skill)
                  if f != "SPEC.md" and (skill / f).is_file())
    for path in (skill / "evals" / "results").glob("*/aggregate-result.json"):
        if path.stat().st_mtime < changed:
            continue
        try:
            data = json.loads(read(path))
            for case in data["cases"]:
                runs = case["arms"]["with"]
                if case["name"] == name and len(runs) >= PROOF_RUNS and all(
                        r["score"] >= 1 and not r.get("error")
                        and all(g["passed"] for g in r.get("graders", [])) for r in runs):
                    return True
        except (ValueError, KeyError, TypeError, AttributeError):
            continue
    return False


def check_skill_md(skill):
    path = skill / "SKILL.md"
    if not path.is_file():
        return ["SKILL.md is missing. Write it."]
    bad, text = [], read(path)
    fields, body = frontmatter(text)
    if fields is None:
        return ["SKILL.md: must start with --- and have a name and a description."]
    name = fields.get("name", "").strip("\"'")
    if name != skill.name or not re.fullmatch(r"[a-z0-9-]{1,64}", name):
        bad.append(f'SKILL.md: name is "{name}". It must match the folder "{skill.name}" '
                   "and use only a-z, 0-9 and -.")
    desc = fields.get("description", "")
    if not desc.strip("\"' ") or placeholder(desc):
        bad.append("SKILL.md: description is missing. Say what it does and when to use it.")
    elif len(desc) > 1024:
        bad.append("SKILL.md: description is over 1024 characters. Shorten it.")
    elif desc[0] not in "\"'" and re.search(r"^description:\s*[^\s>|].*:\s", text, re.M):
        bad.append('SKILL.md: description contains ": ", which breaks YAML. Put it in quotes.')
    elif not re.search(r"\buse\b", desc, re.I):
        bad.append('SKILL.md: description must say when to use it. Add "Use when ...".')
    if re.search("claude|anthropic", name):
        bad.append('SKILL.md: name can\'t contain "claude" or "anthropic".')
    # Headings inside ``` blocks are examples, not sections.
    plain = re.sub(r"^(```+).*?^\1", "text", body, flags=re.S | re.M)
    chunks = re.split(r"^#{1,2}[ \t]+(.+?)[ \t]*$", plain, flags=re.M)
    found = {h.lower(): c.strip() for h, c in zip(chunks[1::2], chunks[2::2])}
    for h in HEADINGS:
        if not found.get(h.lower()):
            bad.append(f'SKILL.md: heading "# {h}" is missing or empty.')
    order = [h for h in found if h in [x.lower() for x in HEADINGS]]
    if order != [h.lower() for h in HEADINGS if h.lower() in found]:
        bad.append("SKILL.md: headings must be in this order: " + ", ".join(HEADINGS) + ".")
    lines = len(text.splitlines())
    if lines >= 500:
        bad.append(f"SKILL.md: {lines} lines. Keep it under 500.")
    mentioned = re.findall(
        r"(?<![\w/.~}-])(?:\./)?((?:scripts|references|assets|templates|tests|hooks)/"
        r"[\w./-]*\w\.\w+)", body)
    mentioned += re.findall(r"\]\((?!\w+:|#|/)([^)\s#]+)", body)
    for f in sorted(set(mentioned)):
        if not (skill / f).exists():
            bad.append(f"SKILL.md mentions {f}, but it does not exist. Create it or remove it.")
    return bad


def check_script_tests(skill, files):
    bad = []
    for f in files:
        if not re.fullmatch(r"scripts/.+\.(py|sh|js|ts|rb)", f):
            continue
        test = f"tests/test_{Path(f).stem}.py"
        if test not in files:
            bad.append(f"{f} has no test. Write {test}.")
            continue
        try:
            tree = ast.parse(read(skill / test))
        except SyntaxError as e:
            bad.append(f"{test}: line {e.lineno} has a syntax error. Fix it.")
            continue
        tests = [n for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))
                 and n.name.startswith("test")]
        for case in ("normal", "bad", "edge"):
            if not any(case in t.name for t in tests):
                bad.append(f'{test}: no test with "{case}" in its name. Add one.')
        for t in tests:
            if not ast.get_docstring(t):
                bad.append(f"{test}: {t.name} has no docstring. Name the failure it catches.")
    return bad


def run_tests(skill):
    if not (skill / "tests").is_dir():
        return []
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    has = subprocess.run([sys.executable, "-c", "import pytest"], capture_output=True)
    pytest = [sys.executable, "-m", "pytest"] if not has.returncode else [shutil.which("pytest")]
    if not pytest[0]:
        return ["pytest is not installed, so the tests did not run. On a Mac, run: "
                "brew install pytest. Elsewhere: python3 -m pip install pytest"]
    p = subprocess.Popen(
        [*pytest, "tests/", "-x", "-q", "-p", "no:cacheprovider"],
        cwd=skill, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT, text=True, errors="replace", start_new_session=True)
    try:
        out, _ = p.communicate(timeout=TEST_LIMIT)
    except subprocess.TimeoutExpired:
        if os.name == "posix":
            os.killpg(p.pid, signal.SIGKILL)
        else:
            p.kill()
        p.communicate()
        return [f"tests/ took over {TEST_LIMIT} seconds and was stopped. Make the tests faster."]
    return [f"tests/ failed. Fix one cause and rerun:\n{out[-1500:].strip()}"] if p.returncode else []


def check(skill, final=False):
    """Return (problems, summary). Only the parts started so far are checked."""
    bad, allowed, parts = read_spec(skill)
    files = files_in(skill)
    started = started_parts(files)
    if files == ["SPEC.md"]:
        return bad, "SPEC.md only, waiting for approval"
    unchecked = plan_check_missing(skill) if (skill / "SPEC.md").is_file() else None
    if unchecked:
        bad.append(unchecked)
    for f in files:
        m = EVAL.fullmatch(f)
        if f not in allowed | {"SPEC.md", "SKILL.md", MANIFEST} and \
                not (m and int(m[1]) in parts) and not FINAL_EVAL.fullmatch(f):
            bad.append(f"{f} is not in Allowed files. Remove it, or ask the user to add it.")
    if not started:
        bad.append("No evals yet. Write the 3 evals for part 1.")
    for n in range(1, max(started, default=0) + 1):
        bad += check_evals(skill, part_evals(n))
    finishing = any(map(FINAL_EVAL.fullmatch, files))
    if finishing or final:
        bad += check_evals(skill, FINAL)
    if (finishing or final) and parts and max(started, default=0) < parts[-1]:
        bad.append(f"Only {max(started, default=0)} of {len(parts)} parts are built.")
    bad += check_skill_md(skill)
    if parts and started and max(started) >= parts[-1]:
        bad += [f"{f} is in Allowed files but does not exist. Create it, or ask to remove it."
                for f in sorted(allowed) if f not in files]
    bad += check_script_tests(skill, files)
    if not bad:
        bad += run_tests(skill)
    if final and not bad:
        for name in [e for n in parts for e in part_evals(n)] + list(FINAL):
            if not has_passing_result(skill, name):
                bad.append(f"{name}: no pass in {PROOF_RUNS} runs since the last change. Run the evals.")
    summary = f"part {max(started, default=0)} of {len(parts)}"
    return bad, "FINISHED" if final and not bad else summary


# ---------- hook ----------

def locate(path):
    """Return (skill folder, path inside it) for a file in skill-drafts/ or .claude/skills/."""
    path = Path(os.path.realpath(path))
    p = path.parts
    for i in range(len(p) - 3, 0, -1):
        if p[i] == DRAFTS:
            return Path(*p[:i + 2]), "/".join(p[i + 2:])
        if p[i - 1:i + 1] == (".claude", "skills"):
            return Path(*p[:i + 2]), "/".join(p[i + 2:])
    return None, None


def part_status(skill, n):
    missing = [e for e in part_evals(n) if not has_passing_result(skill, e)]
    if missing:
        return (f"WARNING: part {n} of {skill.name} has no passing eval result for "
                f"{', '.join(missing)}. The checker passes.")
    return f"Part {n} of {skill.name} passes the checker and its evals."


def before_write(path):
    """Return (decision, reason) for one Write or Edit, or None to stay out of it."""
    if re.search(r"/\.claude/settings(\.local)?\.json$", Path(path).as_posix()):
        return "ask", "This changes the settings that hold the skill-standard hook. Allow it?"
    skill, rel = locate(path)
    if not skill:
        return None
    if skill.name == "skill-standard":
        return "ask", "This changes the skill-standard rules or checker. Allow it?"
    has_spec = (skill / "SPEC.md").is_file()
    if skill.parent.name != DRAFTS:
        if (skill / "SKILL.md").is_file() and not has_spec:
            return None  # an installed skill older than these rules
        return "deny", (f"Build and change skills in {DRAFTS}/{skill.name}/. "
                        "The user installs the finished skill.")
    if not has_spec:
        if rel == "SPEC.md" or (skill / "SKILL.md").is_file():
            return None  # first step of a new skill, or a skill older than these rules
        return "deny", "Write SPEC.md first, then stop until the user approves it."
    files = files_in(skill)
    if rel == "SPEC.md":
        return None if files == ["SPEC.md"] else \
            ("ask", "This changes SPEC.md after you approved it. Allow it?")
    bad, allowed, parts = read_spec(skill)
    if bad:
        return "deny", "Fix SPEC.md first:\n- " + "\n- ".join(bad)
    m = EVAL.fullmatch(rel)
    if m:
        n = int(m[1])
        started = started_parts(files)
        if n not in parts:
            return "deny", f"SPEC.md has no part {n}."
        if rel in files:
            return "ask", f"This changes the existing eval {rel}. Allow it?"
        if n in started:
            return None
        if n != max(started, default=0) + 1:
            return "deny", f"Build one part at a time. Part {max(started, default=0) + 1} is next."
        unchecked = plan_check_missing(skill)
        if unchecked:
            return "deny", unchecked
        if n == 1:
            return "ask", f"Start building {skill.name}? Say yes only if you approve its SPEC.md."
        problems, _ = check(skill)
        if problems:
            return "deny", f"Part {n - 1} does not pass yet:\n- " + "\n- ".join(problems)
        return "ask", part_status(skill, n - 1) + f" Start part {n}?"
    if FINAL_EVAL.fullmatch(rel):
        started = started_parts(files)
        if rel in files:
            return "ask", f"This changes the existing eval {rel}. Allow it?"
        if any(map(FINAL_EVAL.fullmatch, files)):
            return None
        problems, _ = check(skill)
        if max(started, default=0) < parts[-1]:
            problems.insert(0, f"Part {max(started, default=0) + 1} is not built yet.")
        if problems:
            return "deny", "Finish every part before page 10:\n- " + "\n- ".join(problems)
        return "ask", part_status(skill, parts[-1]) + " Start the whole-skill check?"
    if rel not in allowed | {"SKILL.md", MANIFEST}:
        return "deny", f"{rel} is not in Allowed files in SPEC.md. Ask the user first."
    started = started_parts(files)
    problems = check_evals(skill, part_evals(max(started))) if started else ["No evals yet."]
    if problems:
        return "deny", "Write the 3 evals for this part before building it:\n- " \
            + "\n- ".join(problems)
    return None


def before_bash(command, cwd):
    """Ask when a shell command looks like it changes files in a skill folder."""
    where = command + " " + Path(cwd).as_posix()
    if ".claude/skills" not in where and DRAFTS not in where:
        return None
    plain = re.sub(r"[\d&]*>+\s*(&\d|/dev/null)", " ", command)
    if re.search(r">|\b(tee|cp|mv|rm|ln|touch|install|rsync|patch|truncate|dd|unzip|tar)\b"
                 r"|\b(sed|perl)\b.*\s-\w*i", plain):
        return "ask", "This command may change skill files without the step-by-step checks. Allow it?"
    return None


def fingerprint(skill):
    h = hashlib.sha256()
    for f in files_in(skill):
        p = skill / f
        h.update(f.encode() + b"\0" + (p.read_bytes() if p.is_file() else b"") + b"\0")
    return h.hexdigest()


def before_stop(event):
    root = Path(os.environ.get("CLAUDE_PROJECT_DIR") or event.get("cwd") or ".")
    block, tell = [], []
    for spec in sorted((root / DRAFTS).glob("*/SPEC.md")):
        skill = spec.parent.resolve()
        memo = Path(tempfile.gettempdir()) / (
            "skill-standard-" + hashlib.sha256(str(skill).encode()).hexdigest()[:16] + ".json")
        try:
            last = json.loads(memo.read_text())
        except (OSError, ValueError):
            last = {}
        now = fingerprint(skill)
        same_files = last.get("files") == now
        if same_files and not last.get("bad"):
            continue  # nothing changed since the last PASS
        bad, _ = check(skill)
        try:
            memo.write_text(json.dumps({"files": now, "bad": bad}))
        except OSError:
            pass
        if not bad:
            continue
        text = f"{skill.name} FAILS skill-standard:\n- " + "\n- ".join(bad)
        # Second time with no progress: let Claude stop, but tell the user.
        stuck = same_files or (event.get("stop_hook_active") and last.get("bad") == bad)
        (tell if stuck else block).append(text)
    out = {}
    if block:
        out = {"decision": "block", "reason": "\n\n".join(block)}
    if tell:
        out["systemMessage"] = "NOT DONE. " + "\n\n".join(tell)
    return out


def hook():
    event = {}
    try:
        event = json.load(sys.stdin)
        if event.get("hook_event_name") == "Stop":
            return before_stop(event)
        given = event.get("tool_input", {})
        cwd = event.get("cwd") or "."
        if event.get("tool_name") == "Bash":
            answer = before_bash(given.get("command", ""), cwd)
        else:
            path = given.get("file_path") or given.get("notebook_path")
            answer = before_write(os.path.join(cwd, path)) if path else None
    except Exception as e:  # never fail silently
        note = f"skill-standard checker crashed, so nothing was checked: {e!r}"
        if event.get("hook_event_name") != "PreToolUse":
            return {"systemMessage": note}
        answer = "ask", note
    if not answer:
        return {}
    return {"hookSpecificOutput": {"hookEventName": "PreToolUse",
                                   "permissionDecision": answer[0],
                                   "permissionDecisionReason": answer[1]}}


def main():
    if sys.argv[1:] == ["--hook"]:
        out = hook()
        if out:
            print(json.dumps(out))
        return 0
    final = "--final" in sys.argv[1:]
    args = [a for a in sys.argv[1:] if a != "--final"]
    if len(args) != 1 or not Path(args[0]).is_dir():
        print("Usage: python3 check_skill.py [--final] <skill folder>")
        return 2
    skill = Path(args[0]).resolve()
    bad, summary = check(skill, final)
    print(f"{'FAIL' if bad else 'PASS'}: {skill.name} ({summary})")
    for b in bad:
        print(f"- {b}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
