"""claims.json + the saved sources → report.md that keeps only the claims whose quote is proven.

Usage: python3 check.py <run-folder>
A claim stays only if its quote is found word for word in its saved copy and every number in the
claim appears in the quote. A failed claim is removed and listed, never reworded.
Exit codes: 0 every claim passed · 1 some claims or unknowns failed (listed, report still written)
· 2 a required file is missing or broken (named in the message).
"""
import hashlib
import json
import re
import sys
from pathlib import Path

MIN_QUOTE_WORDS = 5  # a shorter quote matches almost any page, so it proves nothing


def norm(text):
    return " ".join(text.split())


def numbers(text):
    return {n.replace(",", "") for n in re.findall(r"\d+(?:[.,]\d+)*", text)}


def load(path):
    if not path.exists():
        print(f"Missing {path}. Create it as SKILL.md step 5 shows, then run again.", file=sys.stderr)
        sys.exit(2)
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as problem:
        print(f"{path} is not valid JSON ({problem}). Fix it, then run again.", file=sys.stderr)
        sys.exit(2)


def check_claim(claim, sources, run_folder):
    for field in ("id", "text", "quote", "source"):
        if not str(claim.get(field, "")).strip():
            return f"missing field '{field}'"
    source = sources.get(claim["source"])
    if source is None:
        return f"source {claim['source']} was never saved; save it with source.py first"
    file = run_folder / source["file"]
    if not file.exists():
        return f"saved copy {source['file']} is missing; save the page again"
    page = file.read_text(encoding="utf-8")
    if hashlib.sha256(page.encode("utf-8")).hexdigest() != source["sha256"]:
        return f"saved copy {source['file']} was changed after saving; save the page again"
    if len(claim["quote"].split()) < MIN_QUOTE_WORDS:
        return f"quote is shorter than {MIN_QUOTE_WORDS} words"
    if norm(claim["quote"]) not in norm(page):
        return "quote not found word for word in the saved copy"
    missing = numbers(claim["text"]) - numbers(claim["quote"])
    if missing:
        return "numbers in the claim but not in the quote: " + ", ".join(sorted(missing))
    return None


def write_report(run_folder, question, passed, removed, unknown, sources):
    status = "unknown" if not passed else ("partly answered" if unknown else "answered")
    lines = [
        "# Research report", "",
        f"**Question:** {question}",
        f"**Status:** {status}",
        f"**Claims checked:** {len(passed) + len(removed)} · kept {len(passed)} · removed {len(removed)}",
        "", "## Answer", "",
    ]
    lines += [f"- {c['text']} [{c['id']}]" for c in passed] or ["No claim could be proven."]
    if unknown:
        lines += ["", "## Still unknown", ""]
        lines += [f"- {u.get('what', '')}. Would settle it: {u.get('would_settle_it', '')}" for u in unknown]
    if passed:
        lines += ["", "## Evidence", ""]
        for c in passed:
            s = sources[c["source"]]
            lines += [f"**{c['id']}**", "", f"> {norm(c['quote'])}", "",
                      f"Source: {s['url']} (saved as {c['source']}, sha256 {s['sha256'][:12]}, {s['fetched_at']})", ""]
    if removed:
        lines += ["", "## Removed claims", ""]
        lines += [f"- {c.get('id', '?')}: {c.get('text', '')} (reason: {why})" for c, why in removed]
    (run_folder / "report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def main():
    if len(sys.argv) != 2:
        print("Usage: python3 check.py <run-folder>", file=sys.stderr)
        sys.exit(2)
    run_folder = Path(sys.argv[1])
    claims_file = load(run_folder / "claims.json")
    sources = load(run_folder / "sources.json") if (run_folder / "sources.json").exists() else {}
    passed, removed, problems = [], [], []
    for claim in claims_file.get("claims", []):
        why = check_claim(claim, sources, run_folder)
        if why:
            removed.append((claim, why))
            problems.append(f"{claim.get('id', '?')}: {why}")
        else:
            passed.append(claim)
    unknown = claims_file.get("unknown", [])
    for item in unknown:
        if not str(item.get("what", "")).strip() or not str(item.get("would_settle_it", "")).strip():
            problems.append("an unknown entry needs both 'what' and 'would_settle_it'")
    if not passed and not unknown:
        problems.append("no claim was proven and nothing is listed as unknown; add an unknown entry with what would settle it")
    write_report(run_folder, claims_file.get("question", ""), passed, removed, unknown, sources)
    if problems:
        print("\n".join(problems), file=sys.stderr)
        sys.exit(1)
    print(f"PASS: {len(passed)} claims kept, report.md written")


if __name__ == "__main__":
    main()
