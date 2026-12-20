"""Run an idle-input terminal and drain both streams while the CLI writes."""
import fcntl
import json
import os
import select
import struct
import subprocess
import sys
import termios
import time


out, out_tty = os.openpty()
err, in_err_tty = os.openpty()
for slave in (out_tty, in_err_tty):
    size = struct.pack("HHHH", 40, int(os.environ.get("COLUMNS", 88)), 0, 0)
    fcntl.ioctl(slave, termios.TIOCSWINSZ, size)
try:
    streams = {out: bytearray(), err: bytearray()}
    with subprocess.Popen(sys.argv[1:], stdin=in_err_tty, stdout=out_tty, stderr=in_err_tty) as cli:
        deadline = time.monotonic() + 10
        # Keep the slaves open. macOS can discard unread data at last close.
        while True:
            done = cli.poll() is not None
            ready = select.select(list(streams), [], [], 0 if done else 0.02)[0]
            if done and not ready:
                break
            for fd in ready:
                streams[fd].extend(os.read(fd, 8192))
            if time.monotonic() > deadline:
                cli.kill()
                raise TimeoutError("CLI did not exit with idle stdin")
    print(json.dumps(dict(code=cli.returncode, stdout=streams[out].decode(),
                          stderr=streams[err].decode())))
finally:
    os.close(out_tty)
    os.close(in_err_tty)
    os.close(out)
    os.close(err)
