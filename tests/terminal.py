"""PTY journeys for the full and terminal-only binaries. Requires pexpect and pyte."""

import base64
import os
import signal
import sys
import tempfile
import termios
import time
from pathlib import Path
import pexpect
import pyte

binary = str(Path(sys.argv[1]).resolve())
terminal_only = "--only" in sys.argv
fixtures = Path(__file__).resolve().parents[1] / "fixtures"


class Session:
    def __init__(self, path, width=105, height=28):
        self.p = pexpect.spawn(
            binary,
            [] if terminal_only else ["tui"],
            cwd=str(path),
            dimensions=(height, width),
            env=dict(os.environ, TERM="xterm-256color", NO_COLOR="1"),
            encoding="utf-8",
            timeout=4,
        )
        self.screen = pyte.Screen(width, height)
        self.stream = pyte.Stream(self.screen)
        self.output = ""

    def wait(self, needle):
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            try:
                data = self.p.read_nonblocking(65536, timeout=0.1)
                self.output += data
                self.stream.feed(data)
            except pexpect.TIMEOUT:
                pass
            if needle in "\n".join(self.screen.display):
                return
        raise AssertionError(f"No {needle!r}:\n" + "\n".join(self.screen.display))

    def key(self, text, expect):
        self.p.send(text)
        self.wait(expect)

    def mouse(self, label, expect, button=0):
        self.wait(label)
        y, x = next(
            (i + 1, line.index(label) + 2)
            for i, line in enumerate(self.screen.display)
            if label in line
        )
        press = f"\033[<{button};{x};{y}M"
        self.key(press + (f"\033[<0;{x};{y}m" if button == 0 else ""), expect)

    def drag(self, label):
        self.wait(label)
        y, x = next(
            (i + 1, line.index(label) + 1)
            for i, line in enumerate(self.screen.display)
            if label in line
        )
        end = x + len(label) - 1
        self.key(
            f"\033[<0;{x};{y}M\033[<32;{end};{y}M\033[<0;{end};{y}m",
            "[Copy]",
        )

    def close(self, key="q"):
        if key:
            self.p.send(key)
        self.p.expect(pexpect.EOF, timeout=3)
        assert "\033[?1006l" in self.p.before, "mouse capture was not released"
        assert "\033[?1049l" in self.p.before, "alternate screen was not restored"
        assert termios.tcgetattr(self.p.child_fd)[3] & termios.ICANON
        self.p.close()
        assert self.p.exitstatus == 0


s = Session(fixtures)
s.wait("Field guide")
assert "# Field guide" not in "\n".join(s.screen.display)
s.wait("═")
s.key("]", "Enter → notes/Guide.md#setup-1")
s.key("\r", "Second target")
s.key("b", "Backlinks")
s.key("\033", "Second target")
s.key("o", "On this page")
s.key("\033", "Second target")
s.key("\x7f", "Field guide")
s.key("/q/", "q/")
s.key("\033", "Field guide")
s.key("\x06follow", "README.md  ·")
s.key("\r", "follow a link")
s.key("\x7f", "▸ Tip")
s.key("\x06special", "notes/Guide.md  ·")
s.key("\r", "Second target")
s.screen.resize(18, 42)
s.p.setwinsize(18, 42)
s.wait("Second target")
s.key("\t", "README.md")
s.key("\t", "Second target")
s.key("?", "md-explorer")
assert ("Open in browser" in "\n".join(s.screen.display)) != terminal_only
s.key("\033", "Second target")
s.close()
if "--launcher" in sys.argv:
    print("Packed terminal streams passed")
    sys.exit(0)
with tempfile.TemporaryDirectory() as d:
    Path(d, "README.md").write_bytes((fixtures / "README.md").read_bytes())
    Path(d, "notes").mkdir()
    Path(d, "notes/Guide.md").write_text(
        "# Setup\n\nFirst target\n\n## Setup\n\nSecond target\n\n[Return home](../README.md)"
    )
    for width in (105, 42):
        s = Session(d, width)
        s.wait("Field guide")
        assert "\033[?1006h" in s.output
        s.drag("the second setup")
        assert "\033]52;" not in s.output
        if width < 80:
            s.key("\x03", "Sent to terminal")
        else:
            s.mouse("[Copy]", "Sent to terminal")
        assert "\033]52;c;" + base64.b64encode(b"the second setup").decode() in s.output
        s.drag("Field guide")
        s.key("\033", "Tab panes")
        assert s.output.count("\033]52;") == 1
        if width < 80:
            s.mouse("[Files]", "[Read]")
        s.mouse("▸ notes", "Guide.md")
        s.mouse("Guide.md", "Second target")
        s.mouse("[Back]", "Field guide")
        s.mouse("the second setup", "Second target")
        s.mouse("Return home", "Field guide")
        s.mouse("A short tip", "follow a link")
        s.mouse("[Find]", "notes/Guide.md")
        s.mouse("[Close]", "Field guide")
        s.mouse("[Find]", "notes/Guide.md")
        s.mouse("notes/Guide.md", "Second target")
        s.mouse("Setup", "Reading   4/", 65)
        s.mouse("Second target", "Reading   1/", 64)
        s.close()

with tempfile.TemporaryDirectory() as d:
    Path(d, "README.md").write_text(
        "# Example\n\n```mermaid\nflowchart LR\nA[Start] --> B[Finish]\n```"
    )
    s = Session(d, 72, 19)
    s.wait("Finish")
    s.wait("▸")
    assert "flowchart LR" not in "\n".join(s.screen.display)
    s.key("m", "flowchart LR")
    s.key("m", "▸")
    s.close()
with tempfile.TemporaryDirectory() as d:
    danger = "\x1b]52;c;SGVsbG8=\x07"
    Path(d, "README.md").write_text(
        "# Clean\n\n" + danger + "\n\n```\n" + danger + "\n```"
    )
    s = Session(d, 50, 16)
    s.wait("Clean")
    assert danger not in s.output
    Path(d, "Next.md").write_text("# Replacement")
    Path(d, "README.md").unlink()
    s.key("r", "Replacement")
    Path(d, "README.md").write_text("# Clean")
    os.kill(s.p.pid, signal.SIGTSTP)
    s.p.expect_exact("\033[?1049l")
    time.sleep(0.15)
    assert termios.tcgetattr(s.p.child_fd)[3] & termios.ICANON
    os.kill(s.p.pid, signal.SIGCONT)
    s.p.expect_exact("\033[?1049h")
    s.p.expect_exact("Replacement")
    os.kill(s.p.pid, signal.SIGTERM)
    s.close(None)
    for i in range(600):
        Path(d, f"{i}.md").write_text("Text **across spans**. " * 300)
    s = Session(d)
    s.wait("Clean")
    s.key("\x06across", "Search contents")
    s.p.send("\033")
    s.close()

with tempfile.TemporaryDirectory() as d:
    Path(d, "README.md").write_text("# Images\n\n![[icon.svg]]")
    for folder in ("one", "two"):
        Path(d, folder).mkdir()
        Path(d, folder, "icon.svg").write_text(
            '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><rect width="12" height="12"/></svg>'
        )
    s = Session(d)
    s.wait("[choose]")
    s.key("]\r", "one/icon.svg")
    s.key("\r", "█")
    s.key("\x7f", "[choose]")
    s.close()
print("PTY navigation, images, resize, filtering, shutdown and cancellation passed")
