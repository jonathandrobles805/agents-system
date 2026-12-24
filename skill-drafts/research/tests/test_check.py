import hashlib
import json
import subprocess
import sys
from pathlib import Path

SCRIPT = Path(__file__).parent.parent / "scripts" / "check.py"
PAGE = "The TCP port the server listens on; 5432 by default."


def make_run(folder, claims, unknown=()):
    (folder / "sources").mkdir()
    (folder / "sources" / "S1.txt").write_text(PAGE, encoding="utf-8")
    sha = hashlib.sha256(PAGE.encode("utf-8")).hexdigest()
    (folder / "sources.json").write_text(json.dumps({"S1": {
        "url": "https://www.postgresql.org/docs/current/runtime-config-connection.html",
        "sha256": sha, "file": "sources/S1.txt", "fetched_at": "2026-12-23T00:00:00+00:00"}}))
    (folder / "claims.json").write_text(json.dumps({
        "question": "What is the default PostgreSQL port?", "claims": claims, "unknown": list(unknown)}))


def run(folder):
    r = subprocess.run([sys.executable, str(SCRIPT), str(folder)], capture_output=True, text=True)
    report = (folder / "report.md").read_text(encoding="utf-8") if (folder / "report.md").exists() else ""
    return r.returncode, r.stdout + r.stderr, report


def test_normal_proven_claim_is_kept(tmp_path):
    """Catches a correct, quoted claim being dropped from the answer."""
    make_run(tmp_path, [{"id": "C1", "text": "PostgreSQL listens on port 5432 by default.",
                         "quote": "The TCP port the server listens on; 5432 by default.", "source": "S1"}])
    code, out, report = run(tmp_path)
    assert code == 0 and "PASS" in out
    assert "- PostgreSQL listens on port 5432 by default. [C1]" in report


def test_bad_quote_or_number_is_removed(tmp_path):
    """Catches an invented quote or a claim whose number is not in its quote."""
    make_run(tmp_path, [
        {"id": "C1", "text": "The port is 5432.", "quote": "PostgreSQL always uses port 5432 everywhere.", "source": "S1"},
        {"id": "C2", "text": "The default port is 5433.", "quote": "The TCP port the server listens on; 5432 by default.", "source": "S1"},
    ])
    code, out, report = run(tmp_path)
    assert code == 1
    assert "C1: quote not found word for word" in out
    assert "C2: numbers in the claim but not in the quote: 5433" in out
    assert "No claim could be proven." in report and "## Removed claims" in report


def test_edge_unknown_needs_what_would_settle_it(tmp_path):
    """Catches an empty answer passing, and an 'unknown' with no way to settle it."""
    make_run(tmp_path, [])
    code, out, _ = run(tmp_path)
    assert code == 1 and "nothing is listed as unknown" in out
    (tmp_path / "claims.json").write_text(json.dumps({"question": "q", "claims": [],
        "unknown": [{"what": "Visitor count on 2026-12-20", "would_settle_it": "the site's own analytics"}]}))
    code, out, report = run(tmp_path)
    assert code == 0 and "**Status:** unknown" in report
