"""PTY journeys for the full and terminal-only binaries. Requires pexpect and pyte."""

import base64
import os
import re
import shutil
import signal
import socket
import sys
import tempfile
import termios
import time
from pathlib import Path

import pexpect
import pyte
from pyte.screens import wcwidth

binary = str(Path(sys.argv[1]).resolve())
terminal_only = "--only" in sys.argv
fixtures = Path(__file__).resolve().parents[1] / "fixtures"


class Session:
    def __init__(self, path, width=105, height=28, args=None):
        self.p = pexpect.spawn(
            binary,
            args or [],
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
        screen = None
        while time.monotonic() < deadline:
            try:
                data = self.p.read_nonblocking(65536, timeout=0.1)
                self.output += data
                self.stream.feed(data)
            except pexpect.TIMEOUT:
                pass
            screen = self.rendered()
            if screen is not None and needle in screen:
                return
        # The deadline still bounds a wait; an unrenderable screen reports the raw tail instead.
        detail = screen if screen is not None else "screen unrenderable; last output:\n" + self.output[-2000:]
        raise AssertionError(f"No {needle!r}:\n" + detail)

    def rendered(self):
        # pyte 0.8.2 cannot render an empty cell that a partially overwritten wide character leaves behind (the
        # fixture has 東京 and 👩‍💻), and nothing redraws it before the next key, so an empty cell that does not
        # continue a wide character is filled as the blank it stands for.
        try:
            return "\n".join(self.screen.display)
        except IndexError:
            for row in self.screen.buffer.values():
                for x in sorted(row):
                    previous = row[x - 1].data if x else ""
                    if row[x].data == "" and not (previous and wcwidth(previous[0]) == 2):
                        row[x] = row[x]._replace(data=" ")
            try:
                return "\n".join(self.screen.display)
            except IndexError:
                return None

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


handoff = "--browser" in sys.argv and not terminal_only
if handoff:
    workspace = tempfile.TemporaryDirectory()
    sample = shutil.copytree(fixtures, Path(workspace.name) / "notes")
    (sample / "Graph.md").write_text("# Connected note\n\n[[README]]")
    (sample / "Scroll.md").write_text(
        "# Scrolling\n\n" + "".join(f"Passage {i:03d} with a little extra text to wrap on small screens.\n\n" for i in range(100)) + '![waiting](https://slow.invalid/image.png)'
    )
s = Session(sample, args=["tui", "--no-open"]) if handoff else Session(fixtures)
s.wait("Field guide")
assert "# Field guide" not in "\n".join(s.screen.display)
s.wait("═")
if handoff:
    s.key("\x10", "/README.md")
    origin = re.search(r"http://127\.0\.0\.1:(\d+)", "\n".join(s.screen.display))
    assert origin
    browser = pexpect.spawn("node", ["tests/sync.mjs", origin[0]], encoding="utf-8", timeout=12)
    try:
        for _ in range(2):
            s.wait("Second target")
            s.key("\x7f", "Field guide")
        browser.expect_exact("Ready for terminal link")
        s.key("]\r", "Second target")
        browser.expect_exact("Heading synchronized")
        s.wait("This Café")
        s.wait("Field guide")
        browser.expect_exact("Navigation synchronized")
        browser.sendline("continue")
        browser.expect_exact("Browser scrolled")
        s.wait("Passage 050")
        assert "Passage 050" in "\n".join(s.screen.display[:4])
        s.key("\033[B" * 10, "Passage 066")
        browser.expect_exact("Terminal scrolled")
        s.key("\033[F", "Passage 099")
        browser.expect_exact("At bottom")
        s.key("\033[H", "Passage 000")
        browser.expect_exact("Search ready")
        s.key("\x06Passage 070", "Scroll.md  ·")
        s.key("\r", "Passage 070 with")
        browser.expect_exact("Search synchronized")
        s.key("\x7f", "Passage 000")
        browser.expect_exact("Browser search synchronized")
        s.wait("Passage 035")
        browser.sendline("continue")
        browser.expect_exact("Graph synchronized")
        s.wait("Field guide")
        s.key("g", "Link graph")
        s.key("/Graph", "Graph.md · incoming")
        s.key("\r\r", "Connected note")
        browser.expect(pexpect.EOF)
        assert "Scroll synchronized" in browser.before, browser.before
        s.key("\x7f", "Field guide")
    finally:
        browser.close()
        if browser.exitstatus:
            print(browser.before)
s.key("]", "Enter → notes/Guide.md#setup-1")
s.key("\r", "Second target")
if handoff:
    s.key("\x10", origin[0] + "/notes/Guide.md?sync#setup-1")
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
assert ("Ctrl+P      Open in browser" in "\n".join(s.screen.display)) != terminal_only
s.key("\033", "Second target")
s.close()
if handoff:
    with socket.socket() as sock:
        assert sock.connect_ex(("127.0.0.1", int(origin[1]))) != 0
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
        s.key("g", "Link graph")
        s.wait("Guide.md · both")
        s.key("d", "Incoming")
        s.key("/missing", "No matches")
        s.key("\033", "Guide.md · both")
        s.mouse("Guide.md", "125%", 64)
        s.mouse("Link graph", "100%", 65)
        s.mouse("Link graph", "80%", 65)
        s.key("0", "100%")
        s.key("/Guide", "Filter: Guide")
        s.mouse("Link graph", "125%", 64)
        assert "Filter: Guide " in "\n".join(s.screen.display)
        s.key("\033", "Guide.md · both")
        s.key("\r", "Second target")
        s.key("\x7f", "Field guide")
        s.mouse("[Graph]", "Link graph")
        s.mouse("[Close]", "Field guide")
        s.close()
        s = Session(d, width)
        s.wait("Field guide")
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
    s.key("\033OQ", "# Clean")
    s.wait("Raw Markdown")
    assert danger not in s.output
    s.key("\033[1;1:3Q", "Tab panes")
    assert "# Clean" not in "\n".join(s.screen.display)
    s.key("\033OQ", "# Clean")
    s.key("\033", "Tab panes")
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
    s.key("\033", "Tab panes")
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

with tempfile.TemporaryDirectory() as d:
    note = Path(d, "README.md")
    note.write_bytes(b"# Original\r\n\r\nTail")
    s = Session(d, args=["tui", "--edit"])
    s.wait("Original")
    s.key("e", "Editing README.md")
    s.wait("Preview")
    assert "Original" in "\n".join(row[53:] for row in s.screen.display)
    s.key("q", "q# Original")
    def preview_contains(value):
        deadline = time.monotonic() + 4
        while time.monotonic() < deadline:
            s.wait("Editing README.md")
            if value in "\n".join(row[53:] for row in s.screen.display):
                return
        raise AssertionError("\n".join(s.screen.display))
    preview_contains("q# Original")
    s.key("\x1a", "1 # Original")
    preview_contains("Original")
    s.key("\x19", "q# Original")
    s.key("\033", "Discard changes?")
    s.key("y", "e edit")
    assert note.read_bytes() == b"# Original\r\n\r\nTail"
    s.key("e", "Editing README.md")
    s.key("\033[200~## Café\n\n\033[201~", "## Café")
    preview_contains("Café")
    assert note.read_bytes() == b"# Original\r\n\r\nTail"
    s.key("\033OQ", "Preview README.md")
    s.p.setwinsize(25, 82)
    s.key("\033", "Editing README.md")
    assert "Preview" not in s.screen.display[0]
    s.key("\x13", "e edit")
    assert note.read_bytes() == "## Café\r\n\r\n# Original\r\n\r\nTail".encode()
    s.key("e", "Editing README.md")
    s.key("X", "X## Café")
    note.write_text("# Changed externally")
    s.key("\x13", "Conflict")
    s.key("\033", "Discard changes?")
    s.key("y", "Changed externally")
    s.close()
    assert note.read_text() == "# Changed externally"

if handoff:
    with tempfile.TemporaryDirectory() as d:
        note = Path(d, "README.md")
        note.write_text("# Start\n\n[[Other]]")
        Path(d, "Other.md").write_text("# Other note")
        s = Session(d, args=["tui", "--edit", "--no-open"])
        s.wait("Start")
        s.key("\x10", "/README.md")
        origin = re.search(r"http://127\.0\.0\.1:(\d+)", "\n".join(s.screen.display))
        browser = pexpect.spawn("node", ["tests/edit.mjs", origin[0]], encoding="utf-8", timeout=12)
        try:
            browser.expect_exact("Browser saved")
            s.wait("From browser")
            s.key("e", "Editing README.md")
            s.key("\033[200~# From terminal\n\n[[Other]]\n\n\033[201~", "From terminal")
            s.key("\x13", "e edit")
            browser.expect_exact("Draft open")
            s.key("]\r", "Other note")
            browser.expect_exact("Followed after discard")
            browser.expect(pexpect.EOF)
            assert note.read_text().startswith("# From terminal")
            s.close()
        finally:
            browser.close(force=True)
