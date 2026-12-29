import os
import subprocess
import sys

import pytest
from stale import parse_module, trace

LIB = b'''import os
LIMIT = 3

def used(x):
    """Doc."""
    return x + LIMIT  # note

def unused(x):
    return x - 1
'''


@pytest.fixture
def run(tmp_path):
    root = tmp_path / "repo"
    root.mkdir()
    (root / "lib.py").write_bytes(LIB)
    (root / "other.py").write_text("A = 1\n")
    (root / "data.txt").write_text("hi")

    def go(code):
        work = tmp_path / "work"
        work.mkdir()
        (root / "main.py").write_text("import sys; sys.path.insert(0, '.')\n" + code)
        rc, deps = trace([sys.executable, "main.py"], str(root), dict(os.environ), str(work))
        assert rc == 0

        def check(mode, path, new):
            before = lambda p: (root / p).read_bytes() if (root / p).exists() else None
            return deps.stale(mode, before, lambda p: new, [path])
        return deps, check
    return go


def test_levels(run):
    _, check = run("import lib; lib.used(1); open('data.txt').read()")
    comment, unused, used = (LIB.replace(b"# note", b"# other"), LIB.replace(b"x - 1", b"x - 2"),
                             LIB.replace(b"x + LIMIT", b"x * LIMIT"))
    assert [bool(check(m, "lib.py", comment)) for m in ("file", "format", "symbol")] == [True, False, False]
    assert [bool(check(m, "lib.py", unused)) for m in ("file", "format", "symbol")] == [True, True, False]
    assert "used changed" in check("symbol", "lib.py", used)
    assert "module-level" in check("symbol", "lib.py", LIB.replace(b"= 3", b"= 4"))
    assert "module-level" in check("symbol", "lib.py", LIB.replace(b'"Doc."', b'"New."'))
    assert check("symbol", "data.txt", b"bye")
    assert check("symbol", "other.py", b"A = 2\n") is None


def test_missing_file_is_a_dependency(run):
    _, check = run("import os; os.path.exists('config.toml')")
    assert "new file" in check("symbol", "config.toml", b"")


def test_child_process_is_recorded(run):
    deps, check = run("import subprocess; subprocess.check_call([sys.executable, '-c', 'import lib; lib.used(1)'])")
    assert not deps.blind and "used changed" in check("symbol", "lib.py", LIB.replace(b"x + L", b"x * L"))


def test_unrecorded_child_falls_back_to_whole_file(run):
    deps, check = run("import subprocess; subprocess.check_call([sys.executable, '-c', 'import lib'], env={})")
    assert deps.blind and check("symbol", "lib.py", LIB.replace(b"x - 1", b"x - 2"))


def test_fork_and_hard_exit(run):
    _, check = run("import lib\npid = os.fork() if (os := __import__('os')) else 0\n"
                   "if pid == 0:\n    lib.used(1); os._exit(0)\nos.waitpid(pid, 0)")
    assert "used changed" in check("symbol", "lib.py", LIB.replace(b"x + L", b"x * L"))


def test_indentation_is_semantic():
    a = parse_module(b"def f(x):\n    if x:\n        a()\n        b()\n")
    b = parse_module(b"def f(x):\n    if x:\n        a()\n    b()\n")
    assert a.funcs["f#0"].digest != b.funcs["f#0"].digest
    assert parse_module(b"x = 'a\\nb'\n").whole != parse_module(b"x = 'a\\tb'\n").whole


def test_relaxed_mode(run):
    _, check = run("import lib; lib.used(1)")
    r = lambda new: check("relaxed", "lib.py", new)
    assert r(LIB + b"\ndef brand_new():\n    pass\n") is None
    assert r(LIB.replace(b"unused(x)", b"unused(x, y=1)")) is None
    assert r(LIB.replace(b'"Doc."', b'"New."')) is None
    assert "used#0 signature" in r(LIB.replace(b"def used(x)", b"def used(x, y=1)"))
    assert "added" in r(LIB + b"\n@print\ndef brand_new():\n    pass\n")
    assert "module-level" in r(LIB + b"\nclass K:\n    pass\n")
    assert "removed" in r(LIB.split(b"def unused")[0])
    assert "module-level" in r(LIB.replace(b"= 3", b"= 4"))


def test_relaxed_mode_catches_new_override(run):
    base = b"class A:\n    def go(self):\n        return 1\n\nclass B(A):\n    def x(self):\n        pass\n"
    _, check = run(f"open('m2.py', 'wb').write({base!r})\nimport m2; m2.B().go()")
    assert "B.go#0 added" in check("relaxed", "m2.py", base + b"    def go(self):\n        return 2\n")
    assert check("relaxed", "m2.py", base + b"    def other(self):\n        return 2\n") is None


def test_cached_bytecode_counts_as_its_source(run, tmp_path):
    subprocess.check_call([sys.executable, "-m", "compileall", "-q", str(tmp_path / "repo")])
    assert list((tmp_path / "repo/__pycache__").glob("lib.*.pyc"))
    _, check = run("import lib; lib.used(1)")
    assert check("file", "lib.py", LIB.replace(b"x + L", b"x * L"))
    assert "used changed" in check("symbol", "lib.py", LIB.replace(b"x + L", b"x * L"))
