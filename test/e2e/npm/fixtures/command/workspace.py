"""Drive an installed IntLoom workspace on a real terminal, including resize and teardown."""
import fcntl
import json
import os
import re
import select
import signal
import struct
import subprocess
import sys
import termios
import time
import unicodedata


steps, cli, *args = sys.argv[1:]
master, slave = os.openpty()
before = termios.tcgetattr(slave)
output = bytearray()
paints = bytearray()
ansi = re.compile(rb"\033\[[0-?]*[ -/]*[@-~]")
style = re.compile(rb"\033\[[0-9;:]*m")
write_at = re.compile(rb"\033\[(\d+);(\d+)H([^\033\r\n]+)")


def size(cols, rows):
    paints.clear()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))


def screen():
    # OpenTUI repaints only changed cells at absolute cursor positions.
    # Match the composed rows as well as ordinary line-mode prompt output.
    rows = {}
    for row, col, span in write_at.findall(style.sub(b"", paints)):
        line = rows.setdefault(int(row), [])
        start = int(col) - 1
        cells = []
        for char in span.decode("utf8", "replace"):
            cells.append(char)
            if unicodedata.east_asian_width(char) in "WF":
                cells.append("")
        line.extend([" "] * (start - len(line)))
        line[start:start + len(cells)] = cells
    raw = ansi.sub(b"", bytes(output)).decode("utf8", "replace")
    return raw + "\n" + "\n".join("".join(line).rstrip() for line in rows.values())


def pump(duration, text=None):
    deadline = time.monotonic() + duration
    while time.monotonic() < deadline:
        if select.select([master], [], [], 0.025)[0]:
            chunk = os.read(master, 65536)
            output.extend(chunk)
            paints.extend(chunk)
            if text is not None and text in screen():
                output.clear()
                return
        elif child.poll() is not None:
            break
    if text is not None:
        raise AssertionError(f"Missing {text!r} in {screen()[-1800:]!r}")


initial, *actions = json.loads(steps)
size(*initial)
child = subprocess.Popen(
    [cli, *args], stdin=slave, stdout=slave, stderr=slave, start_new_session=True
)
try:
    status = 0
    for action in actions:
        if isinstance(action, str):
            pump(12, action)
        elif "keys" in action:
            pump(0.12)
            os.write(master, action["keys"].encode())
        elif "resize" in action:
            size(*action["resize"])
            os.killpg(child.pid, signal.SIGWINCH)
        elif "terminate" in action:
            child.terminate()
            status = 143
    pump(6)
    assert child.wait(timeout=1) == status, (child.returncode, screen()[-1800:])
    mask = termios.ECHO | termios.ICANON | termios.ISIG
    assert termios.tcgetattr(slave)[3] & mask == before[3] & mask
    assert b"\x1b[?25h" in output, "Cursor was not restored"
    assert b"\x1b[?1049l" in output, "Alternate screen still active"
finally:
    if child.poll() is None:
        os.killpg(child.pid, signal.SIGKILL)
        child.wait()
    os.close(master)
    os.close(slave)
