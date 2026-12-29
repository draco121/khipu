"""Summarise evaluate.py output. usage: report.py [-v] FILE..."""
import json
import sys
from collections import defaultdict

from stale import MODES

rows = [json.loads(l) for f in sys.argv[1:] if f != "-v" for l in open(f)]
groups = defaultdict(list)
for r in rows:
    if "-v" in sys.argv:
        print(r["repo"], r["edit"][:80], "| affected", len(r["affected"]), "of", r["units"], "| skipped",
              *(f"{m}={r[m]['skipped']}" for m in MODES), "| missed", {m: r[m]["missed"] for m in MODES if r[m]["missed"]},
              "\n      ", *r["relaxed"]["why"][:3])
    groups[r["kind"], r["repo"]].append(r)
    groups[r["kind"], "ALL"].append(r)
print(f"{'kind':8}{'repo':11}{'edits':>6}{'affected':>9} " + "".join(f"{m + ' skip/time/miss':>26}" for m in MODES))
for (kind, repo), rs in sorted(groups.items()):
    n, s = sum(r["units"] for r in rs), sum(r["seconds"] for r in rs)
    cells = "".join(f"{sum(r[m]['skipped'] for r in rs) / n:>14.0%}{sum(r[m]['skipped_s'] for r in rs) / s:>7.0%}"
                    f"{sum(len(r[m]['missed']) for r in rs):>5}" for m in MODES)
    print(f"{kind:8}{repo:11}{len(rs):>6}{sum(len(r['affected']) for r in rs):>9} {cells}")
