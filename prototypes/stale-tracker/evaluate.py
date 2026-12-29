"""Measure the tracker on a real project.

  replay  each recent source commit against its parent (real edits)
  mutate  one small random change per run (agent-sized edits)

A test file is one unit. A MISS is a unit the tracker called valid whose
per-test outcomes nevertheless changed.
"""
from __future__ import annotations

import argparse
import json
import os
import random
import re
import shutil
import subprocess
import tempfile
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from stale import _PARSER, MODES, _outer_functions, trace

ap = argparse.ArgumentParser()
ap.add_argument("kind", choices=["replay", "mutate"])
ap.add_argument("repo")
ap.add_argument("python")
ap.add_argument("out")
ap.add_argument("-n", type=int, default=12)
ap.add_argument("--seed", type=int, default=7)
ap.add_argument("-j", type=int, default=4)
args = ap.parse_args()
REPO = os.path.realpath(args.repo)
SKIP = re.compile(r"test_(pyright|mypy)")  # external type checkers, not unit tests
ENV = {**os.environ, "PYTHONHASHSEED": "0", "PYTHONDONTWRITEBYTECODE": "1", "GIT_PAGER": "cat"}


def git(*a, binary=False):
    r = subprocess.run(["git", "-C", REPO, *a], capture_output=True)
    if r.returncode:
        return None
    return r.stdout if binary else r.stdout.decode()


def units():
    return [f for f in git("ls-files", "tests").splitlines()
            if re.search(r"(^|/)test_[^/]*\.py$", f) and not SKIP.search(f)]


def outcomes(xml):
    try:
        root = ET.parse(xml).getroot()
    except (OSError, ET.ParseError):
        return {"<crashed>": "error"}
    res = {}
    for c in root.iter("testcase"):
        kinds = {k.tag for k in c} & {"failure", "error", "skipped"}
        res[f"{c.get('classname')}::{c.get('name')}"] = "+".join(sorted(kinds)) or "pass"
    return res


def run(unit, traced=False, fail_fast=False):
    work = tempfile.mkdtemp(prefix="stale-")
    try:
        xml = f"{work}/r.xml"
        cmd = [args.python, "-m", "pytest", "-q", "-p", "no:cacheprovider", f"--junitxml={xml}",
               f"--basetemp={work}/tmp", unit] + (["-x"] if fail_fast else [])
        env = {**ENV, "HYPOTHESIS_STORAGE_DIRECTORY": f"{work}/hyp"}
        if "hypothesis" in PLUGINS:
            cmd.append("--hypothesis-seed=0")
        t, deps, os_dir = time.time(), None, f"{work}/trace"
        if traced:
            os.mkdir(os_dir)
            _, deps = trace(cmd, REPO, env, os_dir)
        else:
            subprocess.run(cmd, cwd=REPO, env=env, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=600)
        return outcomes(xml), deps, time.time() - t
    finally:
        shutil.rmtree(work, ignore_errors=True)


def run_all(names, **kw):
    return dict(zip(names, POOL.map(lambda u: run(u, **kw), names)))


def judge(base, head, cost, changed, before, after):
    """Compare every mode's verdicts with what really happened."""
    really = {u for u in base if head[u][0] != base[u][0]}
    row = {"units": len(base), "seconds": sum(cost.values()), "affected": sorted(really)}
    for mode in MODES:
        why = {u: base[u][1].stale(mode, before, after, changed) for u in base}
        valid = {u for u, w in why.items() if w is None}
        row[mode] = {"skipped": len(valid), "skipped_s": sum(cost[u] for u in valid),
                     "missed": sorted(valid & really)}
        row[mode]["why"] = sorted({w for w in why.values() if w})[:4]
    return row


def replay():
    commits = git("log", "--no-merges", "--format=%H", f"-{args.n}", "--", "src/*.py").split()
    start = git("rev-parse", "HEAD").strip()
    try:
        for c in commits:
            git("checkout", "-q", "--detach", f"{c}^")
            base = run_all(units(), traced=True)
            base = {u: r for u, r in base.items() if r[0] and "<crashed>" not in r[0]}
            git("checkout", "-q", "--detach", c)
            alive = [u for u in base if os.path.exists(f"{REPO}/{u}")]
            base = {u: base[u] for u in alive}
            head = run_all(alive)
            for u in alive:  # ignore flaky units: outcome must differ twice
                if head[u][0] != base[u][0]:
                    again = run(u)
                    if again[0] != head[u][0]:
                        head[u] = base[u]
            files = [f for f in git("diff", "--name-only", "--no-renames", f"{c}^", c).splitlines()]
            show = lambda rev: lambda p: git("show", f"{rev}:{p}", binary=True)
            cost = {u: head[u][2] for u in alive}
            yield {"edit": git("log", "-1", "--format=%h %s", c).strip(), "files": len(files),
                   "traced_s": sum(r[2] for r in base.values()),
                   **judge(base, head, cost, files, show(f"{c}^"), show(c))}
    finally:
        git("checkout", "-q", "--detach", start)


SWAPS = {b"==": b"!=", b"!=": b"==", b"<": b">=", b">": b"<=", b"<=": b">", b">=": b"<", b"is": b"is not",
         b"and": b"or", b"or": b"and", b"True": b"False", b"False": b"True", b"+": b"-", b"not": b"bool"}


def mutants(rng):
    """Endless (path, new source, label), uniform over functions in src/."""
    spots = []
    for path in git("ls-files", "src").splitlines():
        if path.endswith(".py"):
            src = Path(REPO, path).read_bytes()
            for name, node, _ in _outer_functions(_PARSER.parse(src).root_node):
                spots.append((path, src, name, node.child_by_field_name("body")))
    while True:
        path, src, name, body = rng.choice(spots)
        cand, stack = [], [body]
        while stack:
            n = stack.pop()
            if n.type in ("string", "type", "comment"):
                continue
            if n.type == "return_statement" and n.child_count > 1:
                cand.append((n, b"return None"))
            elif not n.children and n.text in SWAPS and n.text != b"not":
                cand.append((n, SWAPS[n.text]))
            elif n.type == "integer":
                cand.append((n, n.text + b" + 1"))
            stack.extend(n.children)
        if cand:
            n, new = rng.choice(cand)
            yield (path, src[:n.start_byte] + new + src[n.end_byte:],
                   f"{path}:{n.start_point[0] + 1} {name}: {n.text.decode()[:40]!r} -> {new.decode()}")


def mutate():
    base = run_all(units(), traced=True)
    base = {u: r for u, r in base.items() if r[0] and "<crashed>" not in r[0]}
    cost = {u: r[2] for u, r in base.items()}
    gen = mutants(random.Random(args.seed))
    for _ in range(args.n):
        path, new, label = next(gen)
        file, old = Path(REPO, path), Path(REPO, path).read_bytes()
        try:
            compile(new, path, "exec")
        except SyntaxError:
            continue
        try:
            file.write_bytes(new)
            # Units called valid run in full, since they could expose a miss.
            head = {}
            verdict = {u: base[u][1].stale("symbol", lambda p: old, lambda p: new, [path]) for u in base}
            head |= run_all([u for u in base if verdict[u] is None])
            for u, r in run_all([u for u in base if verdict[u]], fail_fast=True).items():
                bad = any(o in ("failure", "error") and base[u][0].get(t) != o for t, o in r[0].items())
                head[u] = r if bad else base[u]
        finally:
            file.write_bytes(old)
        yield {"edit": label, "files": 1, **judge(base, head, cost, [path], lambda p: old, lambda p: new)}


PLUGINS = subprocess.run([args.python, "-c", "import importlib.util as u; print([m for m in ['hypothesis'] if u.find_spec(m)])"],
                         capture_output=True, text=True).stdout
assert not git("status", "--porcelain", "--untracked-files=no").strip(), "repo must be clean"
POOL = ThreadPoolExecutor(args.j)
with open(args.out, "w") as f:
    for row in (replay if args.kind == "replay" else mutate)():
        f.write(json.dumps({"kind": args.kind, "repo": Path(REPO).name, **row}) + "\n")
        f.flush()
