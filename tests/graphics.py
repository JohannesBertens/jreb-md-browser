"""Simulate terminal capability replies and check the actual graphics byte stream."""
import base64
import os
import re
import sys
import tempfile
from pathlib import Path

import pexpect

binary = str(Path(sys.argv[1]).resolve())
kitty = b"\x1b_Gi=31;OK\x1b\\"
sixel = b"\x1b[?64;4c"
cells = b"\x1b[6;16;8t\x1b[0n"
place = b"\x1b_Ga=p,"
delete = b"\x1b_Ga=d,d=I,"
with tempfile.TemporaryDirectory() as folder:
    Path(folder, "README.md").write_text("![Test](test.svg)\n\nEnd of image")
    Path(folder, "test.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800">'
        '<rect width="1600" height="800" fill="orange"/>'
        '<text x="20" y="130" font-family="Arial, DejaVu Sans, Liberation Sans, sans-serif" '
        'font-size="90">Search → result</text></svg>'
    )
    first_render = True
    for program, reply, marker in [
        ("herdr", kitty, place),
        ("herdr", kitty + b"\x1b[?62;22c\x1b[0n", place),
        ("ghostty", kitty, place),
        ("kitty", kitty, place),
        ("iTerm.app", b"", b"\x1b]1337;File="),
        ("WezTerm", b"", b"\x1b]1337;File="),
        ("foot", sixel, b"\x1bP"),
        ("Windows_Terminal", sixel, b"\x1bP"),
        ("unknown", b"", "▀".encode()),
    ]:
        env = dict(os.environ, TERM="xterm-256color", TERM_PROGRAM=program)
        for key in ["TMUX", "NO_COLOR", "LC_TERMINAL", "WEZTERM_EXECUTABLE"]:
            env.pop(key, None)
        with pexpect.spawn(binary, cwd=folder, env=env, dimensions=(12, 63),
                           timeout=30, maxread=8192, searchwindowsize=8448) as p:
            # A terminal answers immediately. Do not spend the probe deadline in pexpect.
            p.delaybeforesend = None
            # The high-density upload is several MiB in small PTY reads.
            p.delayafterread = None
            p.expect_exact(b"\x1b[5n")
            unmeasured = reply.endswith(b"\x1b[0n")
            p.send(reply if unmeasured else reply + cells)
            # Cold system font loading for the first SVG can take over 30 s
            # on Intel macOS runners. Keep later interactions on the normal deadline.
            p.expect_exact(marker, timeout=120 if first_render else -1)
            first_render = False
            if unmeasured:
                assert b"s=1200,v=600," in p.before
            elif marker == place:
                data = p.before
                assert b"a=t,f=32,i=1,s=480,v=240," in data
                chunks = re.findall(rb"m=[01];([a-zA-Z0-9+/=]+)\x1b\\", data)
                assert max(map(len, chunks)) == 4096
                raw = base64.b64decode(b"".join(chunks))
                assert len(raw) == 480 * 240 * 4 and raw[:4] == bytes([255,165,0,255])
                assert min(raw[0::4]) < 100, "SVG text was omitted"
                p.expect_exact(b"y=0,h=144,c=60,r=9")
                p.send(b"\x1b[B")
                p.expect_exact(b"y=16,h=144,c=60,r=9")
                assert b"a=t," not in p.before
                p.setwinsize(12, 43)
                p.expect_exact(delete)
                p.expect_exact(b"s=320,v=160,")
                p.expect_exact(place)
                p.send(b"?")
                p.expect_exact(delete)
                p.send(b"?")
                p.expect_exact(place)
            elif reply == sixel or program in ("iTerm.app", "WezTerm"):
                p.send(b"\x1b[F")
                p.expect_exact(b"End of image")
                p.setwinsize(15, 43)
                p.expect_exact(marker)
            p.send(b"q")
            p.expect(pexpect.EOF)
            if marker == place:
                assert delete in p.before
            p.close()
            assert p.exitstatus == 0
            print(program, "passed", flush=True)
