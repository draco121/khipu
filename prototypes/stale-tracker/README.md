# Stale-result tracker (prototype)

Question: after an edit, can a coding harness tell which earlier command results
are still true, without asking the model? Linux and Python 3.12+ only.

`stale.py` runs a command under `strace` and records the files it read, looked
for and listed. `recorder/` adds which Python functions ran. After an edit, a
result is stale if something it depended on changed. Four levels:

| Mode | A result goes stale when |
|---|---|
| `file` | any file it read changed |
| `format` | same, ignoring comments and layout |
| `symbol` | a function that ran changed, or any module-level code, signature or docstring did |
| `relaxed` | as `symbol`, but signatures count per function, and new functions nothing could have called are ignored |

## Results (29 December 2026)

Five projects: attrs, click, flask, jinja, packaging. One test file is one unit.
Cells show units skipped. A miss is a unit called valid whose outcomes changed.

| Edits | n | Units that really changed | file | format | symbol | relaxed | Misses |
|---|---|---|---|---|---|---|---|
| Random one-spot edits, first set | 50 | 214 | 29% | 29% | 82% | 82% | 0 |
| Random one-spot edits, fresh set | 78 | 319 | 16% | 16% | 76% | 76% | 0 |
| Real commits | 36 | 26 | 5% | 5% | 12% | 24% | 0 |

The first run had 3 misses, all in flask: Python loaded cached `.pyc` files and
never opened the source. That was fixed, flask was re-run, and the fresh set was
chosen afterwards with cached files present. The other first-set and commit rows
come from the original run.

- Tracing made test runs about 21% slower.
- 24 of 36 real commits allowed no skipping in `relaxed`: 15 changed module-level
  code, 5 changed, added or removed a function in a way that could be observed,
  3 changed `pyproject.toml`, and 1 changed a function every test ran.

`tree_cost.py` on the same projects (427 files, 139k lines): parse all 1.2 s,
reparse after one edit 0.26 ms median, keeping all trees 127 MiB.

## Limits

- Random edits change function bodies only, so they mainly test the tracer.
  Neither set is a sample of real agent edits.
- "0 misses" is not proof. Outcomes cluster by edit, and all five projects are
  small, pure-Python libraries with fast tests.
- Not detected: network, time, databases, environment variables, files outside
  the repository, and code read as text (for example `inspect.getsource`).
- `relaxed` can miss code that checks whether an attribute exists, or that reads
  docstrings or signatures of undecorated functions it never calls.
- Other languages' build caches need the same treatment as `.pyc`.

## Run it

```bash
pip install -r requirements.txt && pytest
python evaluate.py replay REPO REPO_VENV/bin/python out.jsonl -n 8
python evaluate.py mutate REPO REPO_VENV/bin/python out.jsonl -n 20 --seed 11
python report.py -v out.jsonl
```

`evaluate.py` checks out commits and edits files in `REPO`, then restores them.
Use a throwaway clone.
