"""Decide whether an earlier command result is still valid after an edit.

trace()  runs a command and records what it depended on.
Deps.stale(mode, before, after)  returns a reason, or None if still valid.
"""
from __future__ import annotations

import hashlib
import os
import re
import subprocess
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import tree_sitter_python
from tree_sitter import Language, Parser

MODES = ("file", "format", "symbol", "relaxed")
RECORDER = Path(__file__).parent / "recorder"
_PARSER = Parser(Language(tree_sitter_python.language()))


# ---------- lossless tree: fingerprints that ignore comments and layout ----------

@dataclass(frozen=True)
class Func:
    start: int  # 1-based first line, decorators included (== co_firstlineno)
    end: int
    digest: str
    header: str      # decorators, signature, defaults (and docstring if decorated)
    decorated: bool  # decorators run at import, whether or not the function is called


@dataclass(frozen=True)
class Module:
    whole: str              # every token in the file
    residue: str            # all but function bodies: imports, signatures, constants, docstrings
    outline: str            # residue without functions and standalone docstrings
    funcs: dict = field(hash=False)  # "Class.method#n" -> Func

    def func_at(self, line: int):
        return next((k for k, f in self.funcs.items() if f.start <= line <= f.end), None)


def _tokens(node, src: bytes, out: list, holes=None):
    """Append structure plus all non-layout source text under `node`."""
    if node.type == "comment":
        return
    if holes and node.id in holes:
        out.append(holes[node.id])
        return
    if node.type == "string" or not node.children:
        out.append(src[node.start_byte:node.end_byte])
        return
    out.append(b"(" + node.type.encode())
    pos = node.start_byte
    for child in node.children:
        gap = src[pos:child.start_byte].strip(b" \t\r\n\\\f")
        if gap:
            out.append(gap)
        _tokens(child, src, out, holes)
        pos = max(pos, child.end_byte)
    out.append(b")")


def _digest(parts: list) -> str:
    h = hashlib.sha256()
    for p in parts:
        h.update(len(p).to_bytes(4, "big") + p)
    return h.hexdigest()


def _outer_functions(node, scope=()):
    """Yield (qualified name, function node, node including decorators)."""
    for child in node.children:
        first, target = child, child
        if child.type == "decorated_definition":
            target = child.child_by_field_name("definition")
        if target.type == "function_definition":
            name = target.child_by_field_name("name").text.decode()
            yield ".".join((*scope, name)), target, first
        elif target.type == "class_definition":
            name = target.child_by_field_name("name").text.decode()
            yield from _outer_functions(target, (*scope, name))
        else:
            yield from _outer_functions(target, scope)


def _has_yield(node) -> bool:
    if node.type in ("yield", "await"):
        return True
    return any(_has_yield(c) for c in node.children
               if c.type not in ("function_definition", "lambda", "class_definition"))


@lru_cache(maxsize=4096)
def parse_module(src: bytes):
    """Return a Module, or None when the source has syntax errors."""
    root = _PARSER.parse(src).root_node
    if root.has_error:
        return None
    funcs, holes, cut, seen = {}, {}, {}, {}
    for name, node, full in _outer_functions(root):
        n = seen[name] = seen.get(name, -1) + 1
        body, out = node.child_by_field_name("body"), []
        # Visible without running the function, so they belong to the module.
        stmts = [c for c in body.children if c.type != "comment"]
        doc = stmts[0].text if stmts and stmts[0].type in ("string", "expression_statement") \
            and stmts[0].text.lstrip(b"rRuUbB")[:1] in (b'"', b"'") else b""
        _tokens(body, src, out, {stmts[0].id: b"<doc>"} if doc else None)
        holes[body.id] = b"<body>" + doc + (b"<gen>" if _has_yield(body) else b"")
        decorated, header = full.type == "decorated_definition", []
        _tokens(full, src, header, holes if decorated else {body.id: b""})
        funcs[f"{name}#{n}"] = Func(full.start_point[0] + 1, node.end_point[0] + 1,
                                    _digest(out), _digest(header), decorated)
        cut[full.id] = b""
    stack = [root]
    while stack:  # standalone strings outside functions are documentation
        node = stack.pop()
        if node.type == "expression_statement" and [c.type for c in node.children] == ["string"]:
            cut[node.id] = b""
        elif node.id not in cut:
            stack.extend(node.children)
    whole, residue, outline = [], [], []
    _tokens(root, src, whole)
    _tokens(root, src, residue, holes)
    _tokens(root, src, outline, cut)
    # Emptied slots vanish, so adding a function does not disturb the outline.
    return Module(_digest(whole), _digest(residue), _digest([t for t in outline if t]), funcs)


# ---------- dependency record ----------

@dataclass
class Deps:
    read: set = field(default_factory=set)      # repo-relative files opened for reading
    probed: set = field(default_factory=set)    # looked for and not found
    listed: set = field(default_factory=set)    # directories enumerated
    ran: dict = field(default_factory=dict)     # .py file -> {first line of code that ran}
    names: set = field(default_factory=set)     # names of every function that ran
    blind: bool = False  # a Python process escaped the recorder: use whole files

    def stale(self, mode: str, before, after, changed):
        """`before`/`after`: path -> bytes or None. `changed`: candidate paths."""
        for path in sorted(changed):
            old, new = before(path), after(path)
            if old == new:
                continue
            if old is None:
                if path in self.probed or os.path.dirname(path) in self.listed:
                    return f"{path}: new file where this command looked"
                continue
            if new is None:
                if path in self.read or os.path.dirname(path) in self.listed:
                    return f"{path}: deleted"
                continue
            if path not in self.read:
                continue
            why = f"{path}: changed"
            if mode == "file" or not path.endswith(".py"):
                return why
            a, b = parse_module(old), parse_module(new)
            if a is None or b is None:
                return why + " (not parseable)"
            if a.whole == b.whole:
                continue
            if mode == "format":
                return why
            lines = self.ran.get(path)
            if self.blind or not lines:
                return why + " (read, but execution not recorded)"
            ran = {a.func_at(n) for n in lines} - {None}
            if mode == "relaxed":
                if why := self._relaxed(a, b, ran):
                    return f"{path}: {why}"
            elif a.residue != b.residue:
                return f"{path}: module-level code or a signature changed"
            for key in ran:
                if a.funcs[key].digest != b.funcs[key].digest:
                    return f"{path}: {key.split('#')[0]} changed"
        return None

    def _relaxed(self, a: Module, b: Module, ran: set):
        """Header changes count only where they can plausibly be observed."""
        if a.outline != b.outline:
            return "module-level code changed"
        for key, f in a.funcs.items():
            g = b.funcs.get(key)
            if g is None:
                return f"{key} removed"
            if f.header != g.header and (key in ran or f.decorated or g.decorated):
                return f"{key} signature changed"
        for key in b.funcs.keys() - a.funcs.keys():
            name = key.split("#")[0].split(".")[-1]
            # It may override something this command called.
            if b.funcs[key].decorated or name in self.names or name.startswith("__") or not key.endswith("#0"):
                return f"{key} added"
        return None


_CALL = re.compile(r'^(\d+)\s+(\w+)\((.*)$')
_OK_PATH = re.compile(r'= \d+<(.*)>$')
_ARGS = re.compile(r'^(?:AT_FDCWD|\d+)<([^>]*)>, "([^"]*)"')
_PLAIN = re.compile(r'^"([^"]*)"')


def _parse_strace(text: str, root: str, deps: Deps, pythons: set):
    # Old-style calls log relative paths without a base. Resolving them against
    # every directory the command visited can only over-report dependencies.
    prefix, pending, cwds, relative = root + "/", {}, {root}, set()

    def rel(p):
        p = os.path.normpath(p)
        return p[len(prefix):] if p.startswith(prefix) else ("" if p == root else None)

    for line in text.splitlines():
        pid = line.split(None, 1)[0]
        if line.endswith("<unfinished ...>"):
            pending[pid] = line[:-len("<unfinished ...>")]
            continue
        if "resumed>" in line and pid in pending:
            line = pending.pop(pid) + line.split("resumed>", 1)[1]
        m = _CALL.match(line)
        if not m:
            continue
        call, rest = m[2], m[3]
        if call == "execve":
            exe = _PLAIN.match(rest)
            if exe and rest.endswith("= 0") and "python" in os.path.basename(exe[1]):
                pythons.add(pid)
        elif call.startswith("getdents"):
            d = re.match(r'\d+<([^>]*)>', rest)
            if d and (p := rel(d[1])) is not None:
                deps.listed.add(p)
        elif "ENOENT" in rest or "ENOTDIR" in rest:
            if a := _ARGS.match(rest):
                p = os.path.join(a[1], a[2])
            elif a := _PLAIN.match(rest):
                p = a[1]
                if not p.startswith("/"):
                    relative.add(p)
                    continue
            else:
                continue
            if p := rel(p):
                deps.probed.add(p)
        elif call == "chdir" and (d := _PLAIN.match(rest)):
            cwds |= {os.path.normpath(os.path.join(c, d[1])) for c in cwds}
        elif call == "fchdir" and (d := re.match(r"\d+<([^>]*)>", rest)):
            cwds.add(d[1])
        elif call.startswith("open"):
            ok = _OK_PATH.search(rest)
            if ok and "O_WRONLY" not in rest and "O_DIRECTORY" not in rest and (p := rel(ok[1])):
                deps.read.add(p)
                folder, name = os.path.split(p)
                if name.endswith(".pyc") and os.path.basename(folder) == "__pycache__":
                    # A cached build product stands in for its source, which
                    # Python then never opens.
                    deps.read.add(os.path.join(os.path.dirname(folder), name.split(".")[0] + ".py"))
    deps.probed |= {p for c in cwds for r in relative if (p := rel(os.path.join(c, r)))}


def trace(cmd: list, root: str, env: dict, workdir: str, timeout=600):
    """Run `cmd` in `root`; return (returncode, Deps). `workdir` must be empty."""
    root, log = os.path.realpath(root), f"{workdir}/strace.log"
    env = {**env, "STALE_OUT": workdir, "STALE_ROOT": root,
           "PYTHONPATH": str(RECORDER), "PYTHONDONTWRITEBYTECODE": "1"}
    calls = "open,openat,stat,lstat,newfstatat,statx,access,faccessat2,readlink,readlinkat,getdents64,execve,chdir,fchdir"
    proc = subprocess.run(["strace", "-f", "--seccomp-bpf", "-y", "-qq", "-e", f"trace={calls}",
                           "-e", "signal=none", "-o", log, *cmd],
                          cwd=root, env=env, timeout=timeout,
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    deps, pythons = Deps(), set()
    _parse_strace(Path(log).read_text(errors="replace"), root, deps, pythons)
    recorded = set()
    for rec in Path(workdir).glob("*.rec"):
        recorded.add(rec.stem)
        for line in rec.read_text().splitlines():
            name, first, func = line.split("\t")
            deps.names.add(func)
            deps.ran.setdefault(os.path.relpath(name, root), set()).add(int(first))
    deps.blind = bool(pythons - recorded)
    return proc.returncode, deps
