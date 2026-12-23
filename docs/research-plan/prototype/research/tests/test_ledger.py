"""Tests for scripts/ledger.py — run: python3 -m pytest -q tests/"""
import json
import os
import subprocess
import sys
import threading

import pytest

LEDGER = os.path.join(os.path.dirname(__file__), "..", "scripts", "ledger.py")


def run(*args):
    p = subprocess.run([sys.executable, LEDGER, *args], capture_output=True, text=True)
    return p.returncode, p.stdout.strip(), p.stderr.strip()


@pytest.fixture
def rd(tmp_path):
    d = str(tmp_path / "run1")
    assert run("init", d)[0] == 0
    return d


def add(rd, subq="q1", arm="A", source="https://example.com/a", **extra):
    code, out, err = run("add", rd, json.dumps({"subq": subq, "arm": arm, "source": source, **extra}))
    assert code == 0, err
    return out


def test_add_and_show(rd):
    rid = add(rd, tier=1)
    code, out, _ = run("show", rd)
    row = json.loads(out)
    assert code == 0 and row["id"] == rid and row["status"] == "identified" and row["tier"] == 1


def test_missing_ledger_exit_2(tmp_path):
    code, _, err = run("show", str(tmp_path / "nope"))
    assert code == 2 and "missing file" in err and "init" in err


def test_init_twice_refused(rd):
    code, _, err = run("init", rd)
    assert code == 1 and "already exists" in err


def test_required_fields(rd):
    code, _, err = run("add", rd, json.dumps({"subq": "q1", "arm": "A"}))
    assert code == 1 and "source" in err


def test_bad_arm_and_tier(rd):
    assert run("add", rd, json.dumps({"subq": "q", "arm": "Z", "source": "s"}))[0] == 1
    assert run("add", rd, json.dumps({"subq": "q", "arm": "A", "source": "s", "tier": 5}))[0] == 1


def test_caller_cannot_set_id_or_status(rd):
    code, _, err = run("add", rd, json.dumps({"subq": "q", "arm": "A", "source": "s", "status": "included"}))
    assert code == 1 and "set by the ledger" in err


def test_forward_only(rd):
    rid = add(rd)
    assert run("set", rd, rid, "screened_in")[0] == 0
    code, _, err = run("set", rd, rid, "identified")
    assert code == 1 and "can only move to" in err


def test_exclusion_needs_reason(rd):
    rid = add(rd)
    code, _, err = run("set", rd, rid, "excluded")
    assert code == 1 and "--reason" in err
    assert run("set", rd, rid, "excluded", "--reason", "off_topic", "--by", "model")[0] == 0


def test_append_only_history_kept(rd):
    rid = add(rd)
    run("set", rd, rid, "screened_in")
    run("set", rd, rid, "retrieved")
    lines = open(os.path.join(rd, "ledger.jsonl")).read().strip().split("\n")
    assert len(lines) == 3  # add + 2 changes, nothing rewritten


def test_counts_add_up_with_not_needed(rd):
    a, b = add(rd), add(rd, source="https://example.com/b")
    for r in (a, b):
        run("set", rd, r, "screened_in")
    run("set", rd, a, "retrieved")
    run("set", rd, a, "included")
    run("set", rd, b, "not_needed")  # level 1: screened in, not fetched
    code, out, _ = run("counts", rd)
    c = json.loads(out)
    assert code == 0 and c["adds_up"] and c["included"] == 1 and c["not_needed"] == 1


def test_counts_flag_open_rows(rd):
    add(rd)
    code, out, _ = run("counts", rd)
    assert code == 1 and json.loads(out)["still_open"] == 1


def test_hand_edited_ledger_detected(rd):
    add(rd)
    with open(os.path.join(rd, "ledger.jsonl"), "a") as f:
        f.write("not json\n")
    code, _, err = run("show", rd)
    assert code == 1 and "edited by hand" in err


def test_parallel_writers_no_lost_rows(rd):
    ids, errs = [], []

    def worker(i):
        code, out, err = run("add", rd, json.dumps({"subq": f"q{i % 3}", "arm": "A", "source": f"s{i}"}))
        (ids if code == 0 else errs).append(out or err)

    ts = [threading.Thread(target=worker, args=(i,)) for i in range(20)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert not errs and len(set(ids)) == 20
    code, out, _ = run("show", rd)
    assert len(out.split("\n")) == 20
