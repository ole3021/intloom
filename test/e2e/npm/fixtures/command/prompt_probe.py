"""Each Clack reply is text, a list of key presses (then Enter), or null for Ctrl+C."""
import fcntl
import json
import os
import select
import struct
import subprocess
import sys
import termios
import time


def control_terminal():
    os.setsid()
    fcntl.ioctl(0, termios.TIOCSCTTY, 0)


answers = iter(json.loads(sys.argv[1]))
out, out_tty = os.openpty()
err, in_err_tty = os.openpty()
for fd in (out_tty, in_err_tty):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 30, 96, 0, 0))
with subprocess.Popen(sys.argv[2:], stdin=in_err_tty, stdout=out_tty, stderr=in_err_tty,
                      preexec_fn=control_terminal) as cli:
    try:
        until = time.monotonic() + 10
        streams = {out: bytearray(), err: bytearray()}
        prompts = 0
        keys = []
        while True:
            if time.monotonic() > until:
                raise TimeoutError(f"CLI did not exit after {prompts} prompts: {streams[err][-500:]!r}")
            ready = select.select([out, err], [], [], 0.03)[0]
            received = False
            for fd in ready:
                data = os.read(fd, 8192)
                if not data:
                    continue
                received = True
                streams[fd].extend(data)
                # Clack hides the cursor once per prompt, after enabling raw mode.
                if fd == err and streams[fd].count(b"\x1b[?25l") > prompts:
                    prompts += 1
                    reply = next(answers)
                    if reply is None:
                        keys = ["\x03"]
                    else:
                        keys = (reply if isinstance(reply, list) else [reply]) + ["\r"]
            # Let the frame redraw between keys. A pasted Tab can be treated as text.
            if not received and keys:
                os.write(err, keys.pop(0).encode())
            if not received and cli.poll() is not None:
                break
        assert not keys and not list(answers), "Too few prompts"
        print(json.dumps(dict(code=cli.returncode, stdout=streams[out].decode(),
                              stderr=streams[err].decode())))
    finally:
        if cli.poll() is None:
            cli.kill()
        for fd in (out, out_tty, err, in_err_tty):
            os.close(fd)
