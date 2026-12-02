#!/usr/bin/env python3
"""figi-research: the fixed work, so no step relies on memory. Python stdlib only.

Run from the repository root:
  python3 .claude/skills/figi-research/scripts/figi.py <command> ...

Commands
  questions            raw arguments on stdin -> JSON: name, lane or topic, questions
  lookup               one question on stdin -> JSON: reuse | reverify | new
  fetch <url> <slug>   save a page's text to research/.sources/<slug>/, print the path
  check <file> [--expect-commit <sha>]
                       verify headers, tags and every citation; JSON summary on success
  index-add <file> [--keywords a,b,c,d,e] [--lane <lane>]
                       check, refuse uncommitted citations, then write the INDEX row
  roadmap-set <lane> <status>
  keep <slug> / restore <slug>
                       save research/<slug>.md before a re-verify, write it back after a failure
  hook-pre / hook-stop the figi-researcher agent's PreToolUse and SubagentStop hooks

Every error prints '<what failed>. Fix: <what to do>' and exits non-zero.
"""
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from html.parser import HTMLParser

SCRIPT = ".claude/skills/figi-research/scripts/figi.py"
MAX_GIVEN = 4
MAX_SPEC = 8
MAX_RANGE = 40
SLUG_MAX = 40
HEADERS = ["Answer", "Findings", "What I could not verify"]
INDEX_HEAD = "# Research index\n\n| Question | Slug | Keywords | Files | Commit |\n|---|---|---|---|---|\n"

CODE_RE = re.compile(r"\[code:\s*([^\]\s]+?):(\d+)(?:-(\d+))?\s*\]")
DOCS_RE = re.compile(r"\[docs:\s*(https?://[^\]\s]+)\s*\]")
UNK_RE = re.compile(r"\[unknown\]", re.I)
RESOLVE_RE = re.compile(r"Resolve by:\s*(.+)$", re.I | re.S)
ITEM_RE = re.compile(r"^(?:\d+[.)]|[-*])\s+")
CODE_Q_RE = re.compile(r"^\s*>\s*`(.+)`\s*$")
DOCS_Q_RE = re.compile(r'^\s*>\s*"(.+)"\s*$')


class Fail(Exception):
    pass


def die(what, fix, code=1):
    print(f"{what}. Fix: {fix}", file=sys.stderr)
    sys.exit(code)


def git(*args, check=True):
    p = subprocess.run(["git", *args], capture_output=True, text=True)
    if check and p.returncode != 0:
        die(f"git {' '.join(args)} failed: {p.stderr.strip()}", "run figi.py from inside the repository, at its root")
    return p


def root():
    p = git("rev-parse", "--show-toplevel", check=False)
    if p.returncode != 0:
        die("Not inside a git repository", "run figi.py from the repository root")
    r = p.stdout.strip()
    if os.path.realpath(os.getcwd()) != os.path.realpath(r):
        die(f"figi.py was run from {os.getcwd()}, not the repository root {r}", f"cd to {r} first")
    return r


def norm(s):
    s = s.replace("\u00a0", " ").replace("\u2019", "'").replace("\u2018", "'")
    s = s.replace("\u201c", '"').replace("\u201d", '"')
    return re.sub(r"\s+", " ", s).strip()


def norm_q(q):
    return re.sub(r"\s+", " ", q).strip()


def slugify(q):
    words = re.sub(r"[^a-z0-9]+", " ", q.lower()).split()
    stop = {"the", "a", "an", "of", "in", "and", "or", "to", "does", "do", "is", "what", "which",
            "how", "with", "it", "its", "for", "on", "by", "that", "this", "are", "must", "be"}
    keep = [w for w in words if w not in stop] or words or ["question"]
    s = ""
    for w in keep:
        nxt = f"{s}-{w}" if s else w
        if len(nxt) > SLUG_MAX - 2:  # room for -2 / -3
            break
        s = nxt
    return s or keep[0][: SLUG_MAX - 2]


# ---------------------------------------------------------------- questions

def split_questions(rest):
    out, i, n = [], 0, len(rest)
    while i < n:
        while i < n and rest[i] in " \t\n;":
            i += 1
        if i >= n:
            break
        if rest[i] == "'":
            m = re.compile(r"'\s*(;|$)").search(rest, i + 1)
            if not m:
                die("A quoted question has no closing quote", "close it with ' before the next ;")
            out.append(rest[i + 1 : m.start()].strip())
            i = m.end()
        else:
            j = rest.find(";", i)
            j = n if j < 0 else j
            out.append(rest[i:j].strip())
            i = j + 1
    return [norm_q(q) for q in out if q.strip()]


def spec_unknowns(path):
    qs = []
    for line in open(path, encoding="utf-8"):
        if not UNK_RE.search(line):
            continue
        t = UNK_RE.split(line, 1)[1]
        t = re.sub(r"^[\s:\-–—]+", "", t)
        rb = None
        m = re.search(r"Resolve by:", t, re.I)
        if m:
            rb = t[m.end():].strip() or None
            t = t[: m.start()]
        t = re.sub(r"[\s\-–—(]+$", "", t).strip()
        if t:
            qs.append({"question": norm_q(t), "resolve_by": rb})
    return qs


def cmd_questions(argv):
    r = root()
    raw = sys.stdin.read().strip()
    if not raw:
        die("No arguments given", "run /figi-research <name> ['question 1'; 'question 2']")
    m = re.match(r"(\S+?);?(?:\s+|;|$)(.*)", raw, re.S)
    name, rest = m.group(1), m.group(2)
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", name):
        die(f"'{name}' is not a valid lane or topic name", "use letters, digits, '.', '_' and '-', e.g. /figi-research my-topic 'question'")
    goal = f"goals/{name}.md"
    spec = f"specs/{name}.md"
    is_lane = os.path.isfile(os.path.join(r, goal))
    has_spec = os.path.isfile(os.path.join(r, spec))
    given = split_questions(rest)
    res = {"name": name, "mode": "lane" if is_lane else "topic",
           "goal": goal if is_lane else None, "spec": spec if has_spec else None}
    if given:
        if len(given) > MAX_GIVEN:
            die(f"{len(given)} questions given (max {MAX_GIVEN})",
                f"split them into runs of at most {MAX_GIVEN}: /figi-research {name} 'q1'; 'q2'; 'q3'; 'q4', then the rest")
        res.update(source="args", questions=[{"question": q, "resolve_by": None} for q in given])
    elif has_spec and spec_unknowns(os.path.join(r, spec)):
        qs = spec_unknowns(os.path.join(r, spec))
        if len(qs) > MAX_SPEC:
            die(f"{spec} has {len(qs)} [unknown] lines (max {MAX_SPEC})",
                f"cut the spec down to at most {MAX_SPEC} [unknown] lines, or pass the questions directly")
        res.update(source="spec", questions=qs)
    elif is_lane:
        res.update(source="derive", questions=[])
    else:
        die(f"'{name}' has no questions, no {goal} and no {spec} [unknown] lines",
            f"give the questions: /figi-research {name} 'question 1'; 'question 2'")
    print(json.dumps(res, indent=2))


# ---------------------------------------------------------------- index

def split_row(line):
    cells, cur, esc = [], "", False
    body = line.strip()
    if body.startswith("|"):
        body = body[1:]
    if body.endswith("|") and not body.endswith("\\|"):
        body = body[:-1]
    i = 0
    while i < len(body):
        c = body[i]
        if c == "\\" and i + 1 < len(body) and body[i + 1] == "|":
            cur += "|"
            i += 2
            continue
        if c == "|":
            cells.append(cur.strip())
            cur = ""
        else:
            cur += c
        i += 1
    cells.append(cur.strip())
    return cells


def esc(s):
    return s.replace("|", "\\|")


def read_index(r):
    p = os.path.join(r, "research", "INDEX.md")
    rows = []
    if not os.path.isfile(p):
        return rows
    for ln, line in enumerate(open(p, encoding="utf-8"), 1):
        if not line.startswith("|") or line.startswith("|---") or line.startswith("| Question |"):
            continue
        c = split_row(line)
        if len(c) != 5:
            die(f"research/INDEX.md line {ln} has {len(c)} cells, not 5",
                "repair that row to | Question | Slug | Keywords | Files | Commit |")
        rows.append({"question": c[0], "slug": c[1],
                     "keywords": [k.strip() for k in c[2].split(",") if k.strip()],
                     "files": [f.strip() for f in c[3].split(",") if f.strip()],
                     "commit": c[4]})
    return rows


def write_index(r, rows):
    p = os.path.join(r, "research", "INDEX.md")
    os.makedirs(os.path.dirname(p), exist_ok=True)
    out = INDEX_HEAD + "".join(
        f"| {esc(x['question'])} | {x['slug']} | {', '.join(x['keywords'])} | {', '.join(x['files'])} | {x['commit']} |\n"
        for x in rows)
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(out)
    os.replace(tmp, p)


# ---------------------------------------------------------------- fetch

class _Text(HTMLParser):
    BLOCK = {"p", "div", "li", "ul", "ol", "tr", "td", "th", "table", "br", "h1", "h2", "h3", "h4",
             "h5", "h6", "pre", "section", "article", "header", "footer", "blockquote", "dt", "dd", "hr"}
    SKIP = {"script", "style", "noscript", "svg", "template"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.skip = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        elif tag in self.BLOCK:
            self.out.append("\n")

    def handle_endtag(self, tag):
        if tag in self.SKIP:
            self.skip = max(0, self.skip - 1)
        elif tag in self.BLOCK:
            self.out.append("\n")

    def handle_data(self, d):
        if not self.skip:
            self.out.append(d)


def page_text(url):
    req = urllib.request.Request(url, headers={"User-Agent": "figi-research/1.0 (python urllib)"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = resp.read(8_000_000)
            ctype = resp.headers.get("Content-Type", "")
            charset = resp.headers.get_content_charset() or "utf-8"
    except urllib.error.HTTPError as e:
        die(f"Fetching {url} returned HTTP {e.code}", "check the URL, or cite a page that is publicly readable")
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        die(f"Fetching {url} failed: {getattr(e, 'reason', e)}", "check the network and the URL, then run the fetch again")
    text = body.decode(charset, errors="replace")
    if "html" in ctype or text.lstrip()[:15].lower().startswith(("<!doctype", "<html")):
        p = _Text()
        p.feed(text)
        text = "".join(p.out)
    lines = [re.sub(r"[ \t\r\f\v\u00a0]+", " ", l).strip() for l in html.unescape(text).split("\n")]
    out, blank = [], False
    for l in lines:
        if l:
            out.append(l)
            blank = False
        elif not blank and out:
            out.append("")
            blank = True
    return "\n".join(out).strip() + "\n"


def source_path(r, slug, url):
    return os.path.join(r, "research", ".sources", slug, hashlib.sha1(url.encode()).hexdigest()[:16] + ".txt")


def cmd_fetch(argv):
    if len(argv) != 2:
        die("fetch needs a URL and a slug", f"run python3 {SCRIPT} fetch <url> <slug>")
    url, slug = argv
    r = root()
    if not re.fullmatch(r"https?://\S+", url):
        die(f"'{url}' is not an http(s) URL", "pass the full page URL, starting with https://")
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug) or len(slug) > SLUG_MAX:
        die(f"'{slug}' is not a kebab-case slug of at most {SLUG_MAX} characters", "pass the slug you were given")
    text = page_text(url)
    p = source_path(r, slug, url)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f:
        f.write(text)
    mp = os.path.join(os.path.dirname(p), "sources.json")
    m = json.load(open(mp)) if os.path.isfile(mp) else {}
    m[url] = os.path.basename(p)
    json.dump(m, open(mp, "w"), indent=2)
    print(os.path.relpath(p, r))


# ---------------------------------------------------------------- check

def sections(text):
    hdr, secs, cur = {}, {}, None
    for line in text.split("\n"):
        m = re.match(r"^##\s+(.+?)\s*$", line)
        if m:
            cur = m.group(1)
            secs[cur] = []
            continue
        if cur is None:
            m = re.match(r"^(Question|Date|Commit):\s*(.*?)\s*$", line)
            if m:
                hdr[m.group(1)] = m.group(2)
        else:
            secs[cur].append(line)
    return hdr, secs


def items(lines):
    """Top-level list items; continuation lines (indented, or blockquotes) belong to the item before."""
    its, stray = [], []
    for line in lines:
        if not line.strip():
            continue
        if ITEM_RE.match(line):
            its.append([line])
        elif its and (line[:1] in " \t" or line.lstrip().startswith(">")):
            its[-1].append(line)
        else:
            stray.append(line.strip())
    return its, stray


def unknown_parts(text):
    m = RESOLVE_RE.search(text)
    rb = norm(m.group(1)) if m else ""
    item = text[: m.start()] if m else text
    item = ITEM_RE.sub("", item.strip())
    item = UNK_RE.sub("", item)
    item = re.sub(r"^\s*U\d+\s*[:.)-]\s*", "", item)
    item = norm(item).rstrip(" .;,-")
    return item, rb.rstrip()


def check_file(r, path, expect_commit=None):
    fails = []

    def f(what, fix):
        fails.append(f"{what}. Fix: {fix}")

    rel = os.path.relpath(os.path.abspath(path), r)
    if not re.fullmatch(r"research/[a-z0-9]+(?:-[a-z0-9]+)*\.md", rel) or rel == "research/INDEX.md":
        raise Fail(f"{rel} is not a research file. Fix: pass research/<slug>.md")
    if not os.path.isfile(path):
        raise Fail(f"{rel} does not exist. Fix: write the file, or pass the right path")
    slug = os.path.basename(rel)[:-3]
    text = open(path, encoding="utf-8").read()
    hdr, secs = sections(text)

    for h in ("Question", "Date", "Commit"):
        if not hdr.get(h):
            f(f"{rel} has no '{h}:' header line", f"add '{h}: ...' above the first ## section")
    for h in HEADERS:
        if h not in secs:
            f(f"{rel} has no '## {h}' section", f"add '## {h}'")
    if hdr.get("Date") and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", hdr["Date"]):
        f(f"Date '{hdr['Date']}' is not YYYY-MM-DD", "write the date as YYYY-MM-DD")
    commit = hdr.get("Commit", "")
    if commit:
        if not re.fullmatch(r"[0-9a-f]{7,40}", commit) or git("cat-file", "-e", f"{commit}^{{commit}}", check=False).returncode:
            f(f"Commit '{commit}' is not a commit in this repository", "use the commit you were given (git rev-parse --short HEAD)")
        elif expect_commit and git("rev-parse", commit, check=False).stdout.strip() != git("rev-parse", expect_commit, check=False).stdout.strip():
            f(f"Commit is {commit}, expected {expect_commit}", f"set 'Commit: {expect_commit}'")
    if "Answer" in secs and not "".join(secs["Answer"]).strip():
        f("## Answer is empty", "write the answer, pointing at the findings that support it")

    files, urls, unknowns, cache = [], [], [], {}

    def lines_of(p):
        if p not in cache:
            cache[p] = open(os.path.join(r, p), encoding="utf-8", errors="replace").read().split("\n")
        return cache[p]

    def check_item(sec, n, item):
        body = "\n".join(item)
        label = f"{sec} item {n}"
        codes = [(m.group(1), int(m.group(2)), int(m.group(3) or m.group(2))) for m in CODE_RE.finditer(body)]
        docs = DOCS_RE.findall(body)
        unk = bool(UNK_RE.search(body))
        if sec == "What I could not verify":
            if not unk and not re.fullmatch(r"(?i)\W*none\W*", ITEM_RE.sub("", body.strip())):
                f(f"{label} is not tagged [unknown]", "tag it '[unknown] ... Resolve by: <method>', or write '- None'")
        elif not (codes or docs or unk):
            f(f"{label} has no evidence tag", "tag it [code: path:line], [docs: URL], or [unknown] with 'Resolve by: <method>'")
        if unk:
            it, rb = unknown_parts(body)
            if not rb:
                f(f"{label} is [unknown] with no 'Resolve by: <method>'", "add 'Resolve by: <how someone can settle it>'")
            else:
                unknowns.append({"item": it, "resolve_by": rb})
        cq = [norm(m.group(1)) for l in item for m in [CODE_Q_RE.match(l)] if m]
        dq = [norm(m.group(1)) for l in item for m in [DOCS_Q_RE.match(l)] if m]
        good_ranges = []
        for p, a, b in codes:
            tag = f"[code: {p}:{a}{'-' + str(b) if b != a else ''}]"
            full = os.path.realpath(os.path.join(r, p))
            if p.startswith("/") or not full.startswith(os.path.realpath(r) + os.sep) or not os.path.isfile(full):
                f(f"{label}: {tag} names a file that does not exist", "cite a repository path relative to the root")
                continue
            if p not in files:
                files.append(p)
            L = lines_of(p)
            if a < 1 or b < a or b > len(L):
                f(f"{label}: {tag} is outside {p}, which has {len(L)} lines", "cite lines that exist")
                continue
            if b - a + 1 > MAX_RANGE:
                f(f"{label}: {tag} spans {b - a + 1} lines (max {MAX_RANGE})", "cite the specific lines that hold the evidence")
                continue
            rng = [norm(x) for x in L[a - 1 : b]]
            good_ranges.append((p, a, rng))
            if not any(q and any(q in x for x in rng) for q in cq):
                f(f"{label}: {tag} has no quoted line found at {p}:{a}{'-' + str(b) if b != a else ''}",
                  "under the finding, add a line > `exact code` copied from the cited lines")
        for q in cq:
            if len(q.replace(" ", "")) < 6:
                f(f"{label}: quoted code `{q}` is too short to identify a line", "quote a longer piece of the line")
                continue
            if good_ranges and not any(q in x for _, _, rng in good_ranges for x in rng):
                where = []
                for p, _, _ in good_ranges:
                    where += [f"{p}:{i}" for i, x in enumerate(lines_of(p), 1) if q in norm(x)]
                f(f"{label}: quoted code `{q}` is not in the cited lines" + (f" (it is at {', '.join(where[:5])})" if where else " nor anywhere in the cited file"),
                  "fix the line numbers in the tag, or quote the code exactly as it is in the file")
        if cq and not codes:
            f(f"{label} quotes code but has no [code: path:line] tag", "add the tag for the quoted lines")
        for u in docs:
            if u not in urls:
                urls.append(u)
            sp = source_path(r, slug, u)
            if not os.path.isfile(sp):
                f(f"{label}: no saved copy of {u}", f"run python3 {SCRIPT} fetch {u} {slug}, then quote from the saved copy")
            elif not dq:
                f(f"{label}: [docs: {u}] has no quote", 'under the finding, add a line > "exact words" copied from the saved copy')
        if docs and dq:
            saved = [norm(open(source_path(r, slug, u), encoding="utf-8").read()) for u in docs if os.path.isfile(source_path(r, slug, u))]
            for q in dq:
                if len(q) < 15:
                    f(f'{label}: quote "{q}" is too short to check', "quote at least a full phrase")
                elif saved and not any(q in s for s in saved):
                    f(f'{label}: quote "{q[:80]}" is not in the saved copy of {", ".join(docs)}',
                      "copy the words exactly from the saved copy under research/.sources/")
        if dq and not docs:
            f(f"{label} has a quote but no [docs: URL] tag", "add the tag for the page it comes from")

    for sec in ("Findings", "What I could not verify"):
        if sec not in secs:
            continue
        its, stray = items(secs[sec])
        for s in stray:
            f(f"{sec} has untagged text outside a list item: '{s[:60]}'", "make it a list item with an evidence tag, or remove it")
        if sec == "Findings" and not its:
            f("## Findings has no items", "add numbered findings, each with an evidence tag")
        for n, it in enumerate(its, 1):
            check_item(sec, n, it)
    if fails:
        raise Fail("\n".join(fails))
    return {"ok": True, "file": rel, "slug": slug, "question": hdr.get("Question"), "commit": commit,
            "files": files, "urls": urls,
            "unknowns": [{"id": f"U{i}", **u} for i, u in enumerate(unknowns, 1)]}


def cmd_check(argv):
    r = root()
    exp = None
    if "--expect-commit" in argv:
        i = argv.index("--expect-commit")
        exp = argv[i + 1] if i + 1 < len(argv) else die("--expect-commit needs a commit", "pass --expect-commit <sha>")
        argv = argv[:i] + argv[i + 2 :]
    if len(argv) != 1:
        die("check needs one file", f"run python3 {SCRIPT} check research/<slug>.md")
    try:
        print(json.dumps(check_file(r, os.path.join(r, argv[0]), exp), indent=2))
    except Fail as e:
        print(str(e), file=sys.stderr)
        sys.exit(1)


# ---------------------------------------------------------------- lookup

def cmd_lookup(argv):
    r = root()
    q = norm_q(" ".join(argv) if argv else sys.stdin.read())
    if q.startswith("'") and q.endswith("'") and len(q) > 1:
        q = q[1:-1].strip()
    if not q:
        die("No question given", f"pass the question on stdin to python3 {SCRIPT} lookup")
    rows = read_index(r)
    row = next((x for x in rows if norm_q(x["question"]) == q), None)
    taken = {x["slug"] for x in rows} | {n[:-3] for n in os.listdir(os.path.join(r, "research")) if n.endswith(".md")} \
        if os.path.isdir(os.path.join(r, "research")) else {x["slug"] for x in rows}
    res = {"question": q, "status": "new", "row": row}
    if row:
        fp = os.path.join(r, "research", row["slug"] + ".md")
        if not os.path.isfile(fp):
            die(f"INDEX row '{row['slug']}' has no file research/{row['slug']}.md",
                "restore the file, or delete its row from research/INDEX.md and run again")
        if git("cat-file", "-e", f"{row['commit']}^{{commit}}", check=False).returncode:
            die(f"INDEX row '{row['slug']}' names commit {row['commit']}, which is not in this repository",
                "delete the row from research/INDEX.md so the question is researched again")
        stale_files = []
        if row["files"]:
            stale_files = [x for x in git("diff", "--name-only", row["commit"], "HEAD", "--", *row["files"]).stdout.split("\n") if x]
        _, secs = sections(open(fp, encoding="utf-8").read())
        urls = sorted(set(DOCS_RE.findall("\n".join(sum(secs.values(), [])))))
        stale_pages = []
        for u in urls:
            sp = source_path(r, row["slug"], u)
            if not os.path.isfile(sp) or open(sp, encoding="utf-8").read() != page_text(u):
                stale_pages.append(u)
        res.update(status="reverify" if stale_files or stale_pages else "reuse",
                   stale_files=stale_files, stale_pages=stale_pages)
    else:
        orphan = None
        d = os.path.join(r, "research")
        indexed = {x["slug"] for x in rows}
        if os.path.isdir(d):
            for n in sorted(os.listdir(d)):
                if n.endswith(".md") and n != "INDEX.md" and n[:-3] not in indexed:
                    hdr, _ = sections(open(os.path.join(d, n), encoding="utf-8").read())
                    if norm_q(hdr.get("Question", "")) == q:
                        orphan = f"research/{n}"
                        break
        res["recovered"] = orphan
        if orphan:
            res["slug"] = os.path.basename(orphan)[:-3]
        else:
            base = slugify(q)
            slug = base
            for k in (2, 3):
                if slug not in taken:
                    break
                slug = f"{base}-{k}"
            if slug in taken:
                die(f"Slugs {base}, {base}-2 and {base}-3 are all taken", "pick another kebab-case slug of at most 40 characters")
            res["slug"] = slug
    print(json.dumps(res, indent=2))


# ---------------------------------------------------------------- index-add, roadmap, keep

def cmd_index_add(argv):
    r = root()
    kw, lane, rest = None, None, []
    i = 0
    while i < len(argv):
        if argv[i] in ("--keywords", "--lane") and i + 1 < len(argv):
            if argv[i] == "--keywords":
                kw = [k.strip().lower() for k in argv[i + 1].split(",") if k.strip()]
            else:
                lane = argv[i + 1].strip().lower()
            i += 2
        else:
            rest.append(argv[i])
            i += 1
    if len(rest) != 1:
        die("index-add needs one research file", f"run python3 {SCRIPT} index-add research/<slug>.md --keywords a,b,c,d,e [--lane <lane>]")
    try:
        info = check_file(r, os.path.join(r, rest[0]))
    except Fail as e:
        die(f"{rest[0]} fails its check, so it is not indexed", f"fix only these, then add it again:\n{e}")
    if info["files"]:
        dirty = git("status", "--porcelain", "--", *info["files"]).stdout.strip()
        if dirty:
            die(f"{info['file']} cites uncommitted changes ({', '.join(l[3:] for l in dirty.split(chr(10)))})",
                "commit those files, then run /figi-research again")
    rows = read_index(r)
    old = next((x for x in rows if x["slug"] == info["slug"]), None)
    if kw is None:
        if not old:
            die(f"{info['slug']} has no INDEX row yet, so it needs keywords", "pass --keywords with 5 to 8 words")
        kw = old["keywords"]
    for k in kw:
        if not re.fullmatch(r"[a-z0-9][a-z0-9._-]*", k):
            die(f"Keyword '{k}' is not one lowercase word", "use lowercase words or kebab-case, comma-separated")
    kw = list(dict.fromkeys(kw))
    if lane and lane not in kw:
        if len(kw) >= 8:
            kw = kw[:7]
        kw.append(lane)
    if not 5 <= len(kw) <= 8:
        die(f"{len(kw)} keywords given (need 5 to 8, lane included)", "pass --keywords with 5 to 8 words")
    clash = next((x for x in rows if norm_q(x["question"]) == norm_q(info["question"]) and x["slug"] != info["slug"]), None)
    if clash:
        die(f"The question is already indexed as {clash['slug']}", "re-run /figi-research with the question so it is reused, or delete that row first")
    row = {"question": norm_q(info["question"]), "slug": info["slug"], "keywords": kw, "files": info["files"], "commit": info["commit"]}
    rows = [row if x["slug"] == info["slug"] else x for x in rows] if old else rows + [row]
    write_index(r, rows)
    print(json.dumps({"indexed": info["slug"], "row": row}, indent=2))


def cmd_roadmap_set(argv):
    r = root()
    if len(argv) != 2:
        die("roadmap-set needs a lane and a status", f"run python3 {SCRIPT} roadmap-set <lane> researching")
    lane, status = argv
    p = os.path.join(r, "roadmap.md")
    if not os.path.isfile(p):
        die("roadmap.md does not exist", f"create roadmap.md with a table '| Lane | Status |' and a row for {lane}")
    lines = open(p, encoding="utf-8").read().split("\n")
    head = next((i for i, l in enumerate(lines) if l.startswith("|") and "status" in [c.lower() for c in split_row(l)]), None)
    if head is None:
        die("roadmap.md has no table with a Status column", "add a table '| Lane | Status |' to roadmap.md")
    cols = [c.lower() for c in split_row(lines[head])]
    si = cols.index("status")
    hits = [i for i, l in enumerate(lines) if i > head + 1 and l.startswith("|") and split_row(l)[0].strip("` ") == lane]
    if len(hits) != 1:
        die(f"roadmap.md has {len(hits)} rows for lane '{lane}'", f"keep exactly one row whose first cell is {lane}")
    c = split_row(lines[hits[0]])
    while len(c) <= si:
        c.append("")
    old = c[si]
    c[si] = status
    lines[hits[0]] = "| " + " | ".join(esc(x) for x in c) + " |"
    open(p, "w", encoding="utf-8").write("\n".join(lines))
    print(json.dumps({"lane": lane, "status": status, "was": old}))


def cmd_keep(argv, restore=False):
    r = root()
    if len(argv) != 1 or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", argv[0]):
        die("keep/restore needs one slug", f"run python3 {SCRIPT} {'restore' if restore else 'keep'} <slug>")
    live = os.path.join(r, "research", argv[0] + ".md")
    kept = os.path.join(r, "research", ".kept", argv[0] + ".md")
    src, dst = (kept, live) if restore else (live, kept)
    if not os.path.isfile(src):
        die(f"{os.path.relpath(src, r)} does not exist", "keep the file before restoring it" if restore else "pass the slug of an existing research file")
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copyfile(src, dst)
    print(os.path.relpath(dst, r))


# ---------------------------------------------------------------- hooks (figi-researcher)

FETCH_CMD = re.compile(r"python3 (?:\S*/)?\.claude/skills/figi-research/scripts/figi\.py fetch (https?://[^\s;&|`$<>()'\"]+) ([a-z0-9]+(?:-[a-z0-9]+)*)")


def hook_pre():
    d = json.load(sys.stdin)
    tool, ti = d.get("tool_name"), d.get("tool_input") or {}
    reason = None
    if tool == "Bash":
        if not FETCH_CMD.fullmatch((ti.get("command") or "").strip()):
            reason = f"figi-researcher may run only: python3 {SCRIPT} fetch <url> <slug>. Use Read, Grep and Glob for everything else."
    elif tool in ("Write", "Edit"):
        r = d.get("cwd") or os.getcwd()
        rel = os.path.relpath(os.path.abspath(os.path.join(r, ti.get("file_path", ""))), r)
        if not re.fullmatch(r"research/[a-z0-9]+(?:-[a-z0-9]+)*\.md", rel) or rel == "research/INDEX.md":
            reason = f"figi-researcher writes only its own research/<slug>.md, never {rel}."
    if reason:
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse",
                                                 "permissionDecision": "deny", "permissionDecisionReason": reason}}))


def hook_stop():
    d = json.load(sys.stdin)
    if d.get("stop_hook_active"):
        return  # one fix round here; the orchestrator re-checks and respawns
    os.chdir(d.get("cwd") or os.getcwd())
    path = None
    m = re.findall(r"research/[a-z0-9]+(?:-[a-z0-9]+)*\.md", d.get("last_assistant_message") or "")
    if m:
        path = m[-1]
    tp = d.get("agent_transcript_path") or ""
    if not path and os.path.isfile(tp):
        for line in open(tp, encoding="utf-8"):
            for fp in re.findall(r'"file_path":\s*"([^"]*research/[a-z0-9-]+\.md)"', line):
                path = os.path.relpath(fp) if os.path.isabs(fp) else fp
    if not path:
        print("No research file was written. Fix: write research/<slug>.md, then end with 'Wrote research/<slug>.md'", file=sys.stderr)
        sys.exit(2)
    r = root()
    try:
        check_file(r, os.path.join(r, path))
    except Fail as e:
        print(f"{path} fails figi.py check. Fix only these, then stop:\n{e}", file=sys.stderr)
        sys.exit(2)


def main():
    if len(sys.argv) < 2:
        die("No command given", "run one of: questions, lookup, fetch, check, index-add, roadmap-set, keep, restore")
    c, a = sys.argv[1], sys.argv[2:]
    cmds = {"questions": cmd_questions, "lookup": cmd_lookup, "fetch": cmd_fetch, "check": cmd_check,
            "index-add": cmd_index_add, "roadmap-set": cmd_roadmap_set,
            "keep": cmd_keep, "restore": lambda x: cmd_keep(x, restore=True),
            "hook-pre": lambda x: hook_pre(), "hook-stop": lambda x: hook_stop()}
    if c not in cmds:
        die(f"Unknown command '{c}'", "run one of: " + ", ".join(cmds))
    cmds[c](a)


if __name__ == "__main__":
    main()
