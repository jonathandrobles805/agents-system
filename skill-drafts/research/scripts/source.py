"""A public https URL → a saved text copy of the page, its sha256, and a row in sources.json.

Usage: python3 source.py <run-folder> <https-url>
Prints one JSON line: {"source": "<id>", "file": "<path>", "url": "<url>"}.
Exit codes: 0 saved · 1 blocked or failed (the message says why and what to do) · 2 usage error.
Known limit: the address is checked before fetching, not pinned, so a host that changes its
DNS answer between the check and the fetch is not caught (planned for a later stage).
"""
import datetime
import hashlib
import ipaddress
import json
import socket
import sys
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

MAX_BYTES = 5_000_000  # 5 MB: bigger responses are downloads, not pages worth quoting
TIMEOUT_SECONDS = 20  # most pages load in a few seconds; 20 allows for slow docs sites
SKIP_TAGS = {"script", "style", "noscript", "svg", "head", "template"}
BLOCK_TAGS = {
    "p", "div", "br", "li", "tr", "td", "th", "pre", "section", "article", "table",
    "dd", "dt", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6", "header", "footer",
}


class Blocked(Exception):
    """The URL or page may not be saved. The message says why and what to do."""


def check_url(url):
    parts = urllib.parse.urlsplit(url)
    if parts.scheme != "https":
        raise Blocked(f"{url} is not https. Use the https address of the page.")
    host = parts.hostname
    if not host:
        raise Blocked(f"{url} has no host name. Check the address.")
    try:
        answers = socket.getaddrinfo(host, parts.port or 443, proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        raise Blocked(f"Cannot find the host {host}. Check the address.")
    for answer in answers:
        ip = ipaddress.ip_address(answer[4][0])
        if ip.version == 6 and ip.ipv4_mapped:
            ip = ip.ipv4_mapped
        if not ip.is_global:
            raise Blocked(f"{host} points to an internal address ({ip}). Only public pages can be saved.")


class CheckedRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_url(newurl)  # a redirect must pass the same check as the first address
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class TextOnly(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.skipping = 0

    def handle_starttag(self, tag, attrs):
        if tag in SKIP_TAGS:
            self.skipping += 1
        elif tag in BLOCK_TAGS:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in SKIP_TAGS:
            self.skipping = max(0, self.skipping - 1)
        elif tag in BLOCK_TAGS:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.skipping:
            self.parts.append(data)


def html_to_text(page):
    parser = TextOnly()
    parser.feed(page)
    lines = (" ".join(line.split()) for line in "".join(parser.parts).splitlines())
    return "\n".join(line for line in lines if line)


def fetch(url):
    check_url(url)
    opener = urllib.request.build_opener(CheckedRedirect)
    request = urllib.request.Request(url, headers={"User-Agent": "research-skill/1.0"})
    with opener.open(request, timeout=TIMEOUT_SECONDS) as response:
        kind = response.headers.get_content_type()
        if kind not in ("text/html", "text/plain"):
            raise Blocked(f"{url} is {kind}, not a text page. Use another source.")
        body = response.read(MAX_BYTES + 1)
        if len(body) > MAX_BYTES:
            raise Blocked(f"{url} is larger than {MAX_BYTES} bytes. Use a smaller page.")
        page = body.decode(response.headers.get_content_charset() or "utf-8", errors="replace")
    text = html_to_text(page) if kind == "text/html" else page.strip()
    if not text:
        raise Blocked(f"{url} has no readable text (it may need JavaScript). Use another source.")
    return text


def save(run_folder, url, text):
    run_folder = Path(run_folder)
    sha = hashlib.sha256(text.encode("utf-8")).hexdigest()
    source_id = "S" + sha[:10]
    (run_folder / "sources").mkdir(parents=True, exist_ok=True)
    file = run_folder / "sources" / f"{source_id}.txt"
    file.write_text(text, encoding="utf-8")
    index_file = run_folder / "sources.json"
    index = json.loads(index_file.read_text(encoding="utf-8")) if index_file.exists() else {}
    index[source_id] = {
        "url": url,
        "sha256": sha,
        "file": f"sources/{source_id}.txt",
        "fetched_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
    }
    index_file.write_text(json.dumps(index, indent=2), encoding="utf-8")
    return {"source": source_id, "file": str(file), "url": url}


def main():
    if len(sys.argv) != 3:
        print("Usage: python3 source.py <run-folder> <https-url>", file=sys.stderr)
        sys.exit(2)
    run_folder, url = sys.argv[1], sys.argv[2]
    try:
        print(json.dumps(save(run_folder, url, fetch(url))))
    except Blocked as problem:
        print(problem, file=sys.stderr)
        sys.exit(1)
    except (urllib.error.URLError, TimeoutError, OSError) as problem:
        print(f"Could not fetch {url}: {problem}. Try again once, then use another source.", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
