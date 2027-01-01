#!/usr/bin/python3
"""How long the terminal this runs in takes to process a MiB of output (docs/PERFORMANCE.md, #335).

    scripts/terminal-drain.py <vtebench>/benchmarks [MiB] [rounds]

Each round sends the text and then asks where the cursor is, which a terminal answers only once it
has processed everything before the question. vtebench times its own writes instead, and a terminal
that queues output takes those long before it has done anything with them.
"""
import os
import statistics
import subprocess
import sys
import termios
import time
import tty

benchmarks = sys.argv[1]
mib = int(sys.argv[2]) if len(sys.argv) > 2 else 8
rounds = int(sys.argv[3]) if len(sys.argv) > 3 else 3


def send(data):
    left = memoryview(data)
    while left:
        left = left[os.write(1, left[:65536]):]


def settled():
    send(b"\x1b[6n")
    said = b""
    while not said.endswith(b"R"):
        said += os.read(0, 1)


def printed(path):
    env = dict(os.environ, TERM="xterm-256color")
    return subprocess.run([path], capture_output=True, env=env).stdout if os.path.exists(path) else b""


LINE = b"2027-01-01 12:00:00 INFO compiling module number 1234 of the project, nothing unusual to report here ok\r\n"
cases = {"build log lines": (b"", LINE)}
for name in sorted(os.listdir(benchmarks)):
    cases[name] = (printed(f"{benchmarks}/{name}/setup"), printed(f"{benchmarks}/{name}/benchmark"))

size, before, rows = os.get_terminal_size(), termios.tcgetattr(0), []
tty.setraw(0)
try:
    for name, (setup, text) in cases.items():
        if not text:
            continue
        data, took = text * (mib * 1048576 // len(text) + 1), []
        for _ in range(rounds):
            send(b"\x1bc" + setup)
            settled()
            start = time.perf_counter()
            send(data)
            settled()
            took.append((time.perf_counter() - start) * 1000 / (len(data) / 1048576))
        rows.append(f"{name:32}{statistics.median(took):8.1f} ms a MiB")
finally:
    send(b"\x1bc")
    termios.tcsetattr(0, termios.TCSANOW, before)
print(f"{size.columns}x{size.lines}", *rows, sep="\n")
