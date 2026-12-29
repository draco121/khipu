"""Loaded by every traced Python process (via PYTHONPATH).

Appends one line per distinct code object that starts running, so records
survive os._exit() and crashes. Each location reports once, then is disabled.
"""
import os
import sys

_out, _root = os.environ.get("STALE_OUT"), os.environ.get("STALE_ROOT")
if _out and _root and hasattr(sys, "monitoring"):
    import fcntl

    _mon, _tool, _prefix = sys.monitoring, 4, _root + os.sep
    _state = {"pid": None, "fd": -1}

    def _write(line):
        pid = os.getpid()
        for _ in range(2):
            if _state["pid"] != pid:  # first use, or we are a forked child
                fd = os.open(f"{_out}/{pid}.rec", os.O_WRONLY | os.O_CREAT | os.O_APPEND)
                _state["fd"] = fcntl.fcntl(fd, fcntl.F_DUPFD_CLOEXEC, 500)
                os.close(fd)
                _state["pid"] = pid
            try:
                os.write(_state["fd"], line.encode())
                return
            except OSError:  # a test closed our descriptor
                _state["pid"] = None

    def _on_start(code, _offset):
        name = code.co_filename
        if name.startswith(_prefix):
            _write(f"{name}\t{code.co_firstlineno}\t{code.co_name}\n")
        return _mon.DISABLE

    _write("")  # presence marker: this process is being recorded
    os.register_at_fork(after_in_child=lambda: _write(""))
    _mon.use_tool_id(_tool, "stale-tracker")
    _mon.register_callback(_tool, _mon.events.PY_START, _on_start)
    _mon.set_events(_tool, _mon.events.PY_START)
