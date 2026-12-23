#!/usr/bin/env python3
"""ledger — the ONLY writer of a research run's ledger.

The ledger is an append-only event log (one JSON object per line). Rows are never
edited: a change of status is a new event that points to the row it updates.
Every write takes a file lock with a timeout (assets/limits.json → ledger.lock_timeout_seconds).

Usage:
  ledger.py init    <run_dir>                         create an empty ledger
  ledger.py add     <run_dir> <json>                  add a new row, prints its id
  ledger.py set     <run_dir> <row_id> <status> [--reason CODE] [--by rule|model]
                                                      record a status change for a row
  ledger.py show    <run_dir> [--subq ID]             current state of every row (JSON lines)
  ledger.py counts  <run_dir> [--subq ID]             counts per status + whether they add up

Exit codes: 0 ok · 1 rule violation (message says what is wrong and what is allowed)
            2 usage error or missing input (message names it)
"""
import fcntl
import json
import os
import sys
import time
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
LIMITS = os.path.join(HERE, "..", "assets", "limits.json")
LEDGER_NAME = "ledger.jsonl"

ARMS = {"A", "B", "previous"}
TIERS = {0, 1, 2, 3, None}
# status → statuses it may move to (forward only)
FLOW = {
    "identified":    {"removed", "screened_in", "excluded"},
    "screened_in":   {"retrieved", "not_retrieved", "not_needed", "excluded"},
    "retrieved":     {"included", "excluded"},
    "not_retrieved": set(),
    "not_needed":    set(),
    "removed":       set(),
    "excluded":      set(),
    "included":      set(),
}
NEEDS_REASON = {"removed", "excluded", "not_retrieved"}
REQUIRED_FIELDS = {"subq": str, "arm": str, "source": str}


def fail(code, msg):
    print(msg, file=sys.stderr)
    sys.exit(code)


def limits():
    if not os.path.exists(LIMITS):
        fail(2, f"missing file: {LIMITS} — restore assets/limits.json")
    with open(LIMITS) as f:
        return json.load(f)


def ledger_path(run_dir):
    return os.path.join(run_dir, LEDGER_NAME)


class Locked:
    """Exclusive lock on <run_dir>/ledger.lock with a timeout."""

    def __init__(self, run_dir):
        self.path = os.path.join(run_dir, "ledger.lock")
        self.timeout = limits()["ledger"]["lock_timeout_seconds"]

    def __enter__(self):
        self.fh = open(self.path, "a")
        start = time.monotonic()
        while True:
            try:
                fcntl.flock(self.fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
                return self
            except BlockingIOError:
                if time.monotonic() - start > self.timeout:
                    fail(1, f"ledger is locked for more than {self.timeout}s — another writer is stuck;"
                            " check running agents, then retry")
                time.sleep(0.05)

    def __exit__(self, *exc):
        fcntl.flock(self.fh, fcntl.LOCK_UN)
        self.fh.close()


def read_events(run_dir):
    p = ledger_path(run_dir)
    if not os.path.exists(p):
        fail(2, f"missing file: {p} — run `ledger.py init {run_dir}` first")
    events = []
    with open(p) as f:
        for n, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                events.append(json.loads(line))
            except json.JSONDecodeError:
                fail(1, f"ledger line {n} is not valid JSON — the ledger was edited by hand; restore it")
    return events


def state(events):
    """Replay events → current rows by id."""
    rows = {}
    for e in events:
        if e["event"] == "add":
            rows[e["row"]["id"]] = dict(e["row"])
        elif e["event"] == "set":
            r = rows[e["id"]]
            r["status"] = e["status"]
            if e.get("reason"):
                r["reason"] = e["reason"]
            if e.get("by"):
                r["by"] = e["by"]
    return rows


def append(run_dir, event):
    event["ts"] = time.time()
    with open(ledger_path(run_dir), "a") as f:
        f.write(json.dumps(event, sort_keys=True) + "\n")
        f.flush()
        os.fsync(f.fileno())


def cmd_init(run_dir):
    os.makedirs(run_dir, exist_ok=True)
    p = ledger_path(run_dir)
    if os.path.exists(p):
        fail(1, f"ledger already exists: {p} — use it, or start a new run directory")
    open(p, "w").close()
    print(p)


def cmd_add(run_dir, raw):
    try:
        row = json.loads(raw)
    except json.JSONDecodeError:
        fail(2, "row must be a JSON object, e.g. '{\"subq\":\"q1\",\"arm\":\"A\",\"source\":\"https://…\"}'")
    if not isinstance(row, dict):
        fail(2, "row must be a JSON object")
    for k, t in REQUIRED_FIELDS.items():
        if not isinstance(row.get(k), t) or not row.get(k):
            fail(1, f"missing or empty field '{k}' — required: {sorted(REQUIRED_FIELDS)}")
    if row["arm"] not in ARMS:
        fail(1, f"arm '{row['arm']}' not allowed — allowed: {sorted(ARMS)}")
    if row.get("tier") not in TIERS:
        fail(1, f"tier '{row.get('tier')}' not allowed — allowed: 0, 1, 2, 3 (or omit)")
    for k in ("id", "status"):
        if k in row:
            fail(1, f"field '{k}' is set by the ledger, not by the caller — remove it")
    row["id"] = "r_" + uuid.uuid4().hex[:12]
    row["status"] = "identified"
    with Locked(run_dir):
        read_events(run_dir)  # confirms the ledger exists and is valid
        append(run_dir, {"event": "add", "row": row})
    print(row["id"])


def cmd_set(run_dir, row_id, status, reason=None, by=None):
    if status not in FLOW:
        fail(1, f"status '{status}' not allowed — allowed: {sorted(FLOW)}")
    if status in NEEDS_REASON and not reason:
        fail(1, f"status '{status}' needs --reason CODE (from assets/reason_codes.json)")
    if by not in (None, "rule", "model"):
        fail(1, "--by must be 'rule' or 'model'")
    with Locked(run_dir):
        rows = state(read_events(run_dir))
        if row_id not in rows:
            fail(1, f"no row '{row_id}' — list rows with `ledger.py show {run_dir}`")
        cur = rows[row_id]["status"]
        if status not in FLOW[cur]:
            allowed = sorted(FLOW[cur]) or ["nothing (final status)"]
            fail(1, f"row {row_id} is '{cur}'; it can only move to: {', '.join(allowed)}")
        append(run_dir, {"event": "set", "id": row_id, "status": status, "reason": reason, "by": by})
    print(f"{row_id} {cur} -> {status}")


def filtered(rows, subq):
    return [r for r in rows.values() if subq is None or r["subq"] == subq]


def cmd_show(run_dir, subq=None):
    for r in filtered(state(read_events(run_dir)), subq):
        print(json.dumps(r, sort_keys=True))


def cmd_counts(run_dir, subq=None):
    rows = filtered(state(read_events(run_dir)), subq)
    c = {s: 0 for s in FLOW}
    for r in rows:
        c[r["status"]] += 1
    total = len(rows)
    final = c["removed"] + c["excluded"] + c["not_retrieved"] + c["not_needed"] + c["included"]
    open_rows = total - final
    out = {"total": total, **c, "still_open": open_rows,
           "adds_up": open_rows == 0}
    print(json.dumps(out, sort_keys=True))
    if open_rows:
        sys.exit(1)


def main(argv):
    if len(argv) < 3:
        fail(2, __doc__)
    cmd, run_dir, rest = argv[1], argv[2], argv[3:]

    def opt(name):
        if name in rest:
            i = rest.index(name)
            if i + 1 >= len(rest):
                fail(2, f"{name} needs a value")
            v = rest[i + 1]
            del rest[i:i + 2]
            return v
        return None

    if cmd == "init" and not rest:
        cmd_init(run_dir)
    elif cmd == "add" and len(rest) == 1:
        cmd_add(run_dir, rest[0])
    elif cmd == "set":
        reason, by = opt("--reason"), opt("--by")
        if len(rest) != 2:
            fail(2, "usage: ledger.py set <run_dir> <row_id> <status> [--reason CODE] [--by rule|model]")
        cmd_set(run_dir, rest[0], rest[1], reason, by)
    elif cmd == "show":
        subq = opt("--subq")
        cmd_show(run_dir, subq)
    elif cmd == "counts":
        subq = opt("--subq")
        cmd_counts(run_dir, subq)
    else:
        fail(2, __doc__)


if __name__ == "__main__":
    main(sys.argv)
