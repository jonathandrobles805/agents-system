import importlib.util
import json
import subprocess
import sys
from pathlib import Path

SCRIPT = Path(__file__).parent.parent / "scripts" / "source.py"
spec = importlib.util.spec_from_file_location("source", SCRIPT)
source = importlib.util.module_from_spec(spec)
spec.loader.exec_module(source)


def run(*args):
    r = subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr


def test_normal_saves_readable_text(tmp_path):
    """Catches scripts, styles or tags leaking into the saved text, or a wrong hash in sources.json."""
    page = "<html><head><title>x</title></head><body><script>bad()</script><p>Port is 5432 by default.</p></body></html>"
    saved = source.save(tmp_path, "https://example.org/docs", source.html_to_text(page))
    text = Path(saved["file"]).read_text(encoding="utf-8")
    assert text == "Port is 5432 by default."
    index = json.loads((tmp_path / "sources.json").read_text(encoding="utf-8"))
    assert index[saved["source"]]["url"] == "https://example.org/docs"


def test_bad_http_is_blocked(tmp_path):
    """Catches a page fetched over plain http."""
    code, text = run(str(tmp_path), "http://example.org/")
    assert code == 1 and "not https" in text


def test_edge_internal_addresses_are_blocked(tmp_path):
    """Catches a fetch to loopback, private or cloud-metadata addresses."""
    for url in ("https://127.0.0.1/", "https://10.0.0.1/", "https://169.254.169.254/latest/"):
        code, text = run(str(tmp_path), url)
        assert code == 1 and "internal address" in text, url
    assert not (tmp_path / "sources.json").exists()
