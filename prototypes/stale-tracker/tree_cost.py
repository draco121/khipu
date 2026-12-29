"""What does a lossless tree cost, and how much smaller is a symbol read?

usage: tree_cost.py REPO...   (reads committed files at origin/HEAD)
"""
import statistics as st
import subprocess
import sys
import time

import tree_sitter_python
from tree_sitter import Language, Parser

from stale import _outer_functions

parser = Parser(Language(tree_sitter_python.language()))


def rss_mib():
    return next(int(l.split()[1]) for l in open("/proc/self/status") if l.startswith("VmRSS")) / 1024


def git(repo, *a):
    return subprocess.run(["git", "-C", repo, *a], capture_output=True, check=True).stdout


files = []
for repo in sys.argv[1:]:
    for p in git(repo, "ls-tree", "-r", "--name-only", "origin/HEAD").decode().splitlines():
        if p.endswith(".py"):
            files.append((p, git(repo, "show", f"origin/HEAD:{p}")))

m0, t0 = rss_mib(), time.perf_counter()
trees = [parser.parse(src) for _, src in files]
full, m1 = time.perf_counter() - t0, rss_mib()

# Edit one byte in the middle of each file, then reparse incrementally.
inc, ratio, broken = [], [], sum(t.root_node.has_error for t in trees)
for (path, src), tree in zip(files, trees):
    if not src:
        continue
    k = len(src) // 2
    row, col = src.count(b"\n", 0, k), k - (src.rfind(b"\n", 0, k) + 1)
    new = src[:k] + b" " + src[k:]
    old = tree.copy()
    old.edit(k, k, k + 1, (row, col), (row, col), (row, col + 1))
    t = time.perf_counter()
    parser.parse(new, old)
    inc.append((time.perf_counter() - t) * 1000)
    if path.startswith("src/"):
        for _, _, node in _outer_functions(tree.root_node):
            ratio.append((len(src), node.end_byte - node.start_byte))

size = sum(len(s) for _, s in files)
print(f"files {len(files)}, {size / 1e6:.2f} MB, {sum(s.count(b'\n') for _, s in files)} lines, {broken} with syntax errors")
print(f"parse everything: {full * 1000:.0f} ms ({full * 1000 / len(files):.2f} ms/file)")
print(f"keep every tree in memory: {m1 - m0:.0f} MiB ({(m1 - m0) * 1048576 / size:.0f}x source size)")
print(f"reparse after one edit: median {st.median(inc):.3f} ms, max {max(inc):.2f} ms")
print(f"functions in src/: {len(ratio)}; median file {st.median(f for f, _ in ratio) / 1024:.1f} KB, "
      f"median function {st.median(f for _, f in ratio) / 1024:.2f} KB")
