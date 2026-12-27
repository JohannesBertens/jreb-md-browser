# jreb-md-browser

Use **md-explorer** to browse project documentation or personal notes in your browser or terminal. Both native readers use the same Rust library to parse Markdown, follow links, search text and find backlinks. Documents stay on disk. The browser can load remote images.

The [architecture guide](docs/Architecture.md) shows how `reader-core` supplies documents to `reader-web` and `reader-tui`. The [field guide](fixtures/README.md) is a small example you can open in either reader.

## Getting started

### Install a prebuilt reader

Download the archive for your computer from [GitHub Releases](https://github.com/JohannesBertens/jreb-md-browser/releases/latest). Choose `darwin-arm64` for Apple silicon, `darwin-x64` for Intel Macs, `linux-x64-gnu` for x64 Linux with glibc or `win32-x64` for Windows. Compare its SHA-256 with the entry in `SHA256SUMS`, extract it and place `md-explorer` (Windows uses `md-explorer.exe`) on your PATH. The binary includes both readers and needs neither Node.js nor Cargo.

On macOS or x64 Linux you can also use Homebrew. Review the [formula](https://github.com/JohannesBertens/jreb-md-browser/blob/main/Formula/md-explorer.rb) first. Skip the trust command if your Homebrew version does not support it.

```sh
brew tap johannesbertens/md-explorer https://github.com/JohannesBertens/jreb-md-browser
# For Homebrew versions that require trust, review the formula before trusting it.
brew trust --formula johannesbertens/md-explorer/md-explorer
brew install johannesbertens/md-explorer/md-explorer
```

With Node.js 22 or newer and npm 11 you can run the GitHub launcher in any folder. It uses prebuilt GitHub Release packages, with no compilation or install scripts.

```sh
npx --yes github:JohannesBertens/jreb-md-browser#v0.5.0
```

If Git fetching is unavailable, use `npx --yes https://codeload.github.com/JohannesBertens/jreb-md-browser/tar.gz/refs/tags/v0.5.0`. Keep optional dependencies enabled. Add `tui` for terminal mode or `--no-open` to print the local URL.

After [npm publication](docs/Releasing.md), the registry equivalents are `npx jreb-md-browser` and `npm install -g jreb-md-browser`.

### Usage

Change into any folder of Markdown files. The current source build opens the terminal reader in Herdr and other interactive terminals. Run `md-explorer web` to go straight to the browser.

| Command | What opens |
| --- | --- |
| `md-explorer` | Terminal reader when stdin and stdout are terminals, otherwise web mode |
| `md-explorer web` | Browser and a local URL |
| `md-explorer web --no-open` | Local URL only |
| `md-explorer tui` | Interactive terminal reader |

The executable embeds the browser assets. Copy it to a directory on your PATH to use it without Node or the checkout. Press **Ctrl+C** to stop the server.

### Terminal controls

| Keys | Action |
| --- | --- |
| Tab, arrows, Enter | Switch between the tree and document, move, select |
| `/`, Ctrl+F | Find a file or search document text |
| `[`, `]`, Enter | Select the previous or next link or disclosure and activate it |
| `o`, `b`, Backspace | Show headings, show backlinks, go back |
| `m` | Switch between rendered Mermaid diagrams and their source |
| ←, → | Pan a wide diagram or code block |
| Ctrl+P or `w` | Start the local server and open the current section in the browser without leaving the TUI |
| Escape, `r`, `?`, `q` | Close a prompt, refresh, show help, quit |

In mouse-enabled terminals, including Herdr, click folders to expand or collapse them and click a file, search result, link or callout to open it. Scroll the wheel over the document or a list. Use **Files** and **Read** to switch panes, **Find** to search filenames and **Back** to return to the previous page.

**Copy text** by dragging across the visible article, then clicking **Copy** or pressing `y` or Ctrl+C. Escape clears the selection. With no selection Ctrl+C quits. Copy preserves visible line breaks and excludes the file tree. Herdr forwards the OSC 52 request to your outer terminal, which must allow clipboard writes.

On narrow terminals Tab switches between full-width panes. Headings, links, lists, tables and inline code use terminal styling. Mermaid diagrams use Unicode lines, arrows, and charts. Some details differ from the browser, including simplified C4 relationships and pie slices shown as proportional bars. If a diagram cannot render, its source stays readable. Try the [sample diagram](#example-diagram).

The terminal shows local PNG, JPEG, GIF, WebP, BMP, ICO and basic SVG images inline. Images fit the reading pane and scroll with the text. The reader chooses a graphics protocol at startup.

| Terminal | Image rendering |
| --- | --- |
| Kitty, Ghostty, Herdr with a compatible outer terminal | Kitty graphics |
| iTerm2, WezTerm | Inline images (OSC 1337) |
| foot, Windows Terminal with SIXEL enabled | SIXEL when the terminal reports its cell size |
| Other terminals, tmux and screen | Unicode half blocks |

Set `NO_COLOR=1` for monochrome shading. Remote images are never fetched in the terminal. Unsupported images and files that exceed the memory budget show a caption.

### Read in both windows

Press **Ctrl+P** to open the current section in your browser. Open a Markdown page or follow a heading in either window and the other follows. Vertical scrolling also follows in both directions across the terminal and browser tabs on that server. The readers match positions in the Markdown source, so wrapping and diagrams can shift the exact line. Horizontal scrolling, text selection and search prompts stay local. Press Ctrl+P again to reopen the browser on the same server. Quitting the TUI stops the server.

For an independent browser session run `md-explorer web`. Passing `--lan` or `--no-open` on the command line also selects standalone web mode.

## Reading files

The reader opens the root README first, falling back to the first Markdown file. Select a file in the index or follow a [link to another document](PRODUCT.md#product-purpose). External HTTP and HTTPS links open in a separate tab without sending a referrer. Use your browser’s Back and Forward buttons to retrace your steps. Refresh to see changes on disk.

| Content | Support |
| --- | --- |
| Documents | .md, .markdown and .mdown |
| GitHub Flavored Markdown | Tables, task lists, strikethrough and fenced code |
| Images | Local paths in both readers, remote URLs in the browser |
| Diagrams | Fenced Mermaid blocks |

### Example diagram

```mermaid
flowchart LR
  Folder --> Core[reader-core]
  Core --> Web[reader-web]
  Core --> TUI[reader-tui]
  Web --> Browser
  TUI --> Terminal
```

## Finding a page in the browser

Press `/` to focus the file finder. Type a filename or part of its path. Use the arrow keys to select a result, Enter to open it and Escape to return. **Contents** searches the text of the documents and shows up to 200 matches with excerpts. Use your browser’s Find shortcut within the current page.

**On this page** lists the headings of longer documents. Select a heading to get a bookmarkable URL. Expand **Backlinks** at the bottom of a page to see where other files link to it. Select a content result to jump to the match. The reader reports skipped documents, including invalid UTF-8 and Markdown over 32 MiB. The first content search or backlink request builds an in-memory index. Further requests check for changes. No index files are written.

## Reading notes

Wiki links can name a document, a heading or an image. For example, a folder containing a deployment guide might use the following references.

```markdown
[[Deployment]]
[[guides/Deployment#Rollback|Undo a release]]
![[images/topology.png|480]]
```

The reader tries the current folder and then the root. A unique filename also works across folders. If a name is ambiguous, choose a path. Escape a literal hash in a filename with `\#`. Recursive note embeds are outside the current scope.

A YAML mapping between `---` lines at the start of a file opens as **Properties**. The reader accepts up to 16,384 UTF-16 code units using a restricted YAML schema. Note, tip and warning callouts support nested Markdown. Append `-` for a collapsed callout or `+` for an expanded one.

> [!TIP]- Keyboard navigation
> In the browser, press **Tab** to focus a folder, the page outline or a callout, then **Enter** to toggle it. In the terminal, press **Tab** to switch panes and `]` to select the next link or disclosure.

## Local access

By default the read-only server listens on 127.0.0.1. Use a folder you trust. Other local processes can read its Markdown and supported images while the server runs. Hidden paths, symbolic links and node_modules are skipped. Scripts and unsafe HTML are filtered. Remote images can contact external hosts.

For a trusted network, add `--lan` to bind to 0.0.0.0 and print IPv4 URLs. Anyone who can reach the port can read the served files without authentication.

## Development

Build from a checkout with current stable Rust and Node.js 22 or newer.

```sh
npm ci
cargo build --release --locked -p md-explorer
export PATH="$PWD/target/release:$PATH"
```

For a **terminal-only** executable, Rust alone is enough. Run the following in the repository. This smaller build opens the terminal by default and has no HTTP server.

```sh
cargo build --release --locked -p md-explorer --no-default-features --target-dir target/tui-only
target/tui-only/release/md-explorer
```

After `npm ci`, run `npm start` to build and launch the native reader. Browser tests use the release executable by default. Set `MD_BINARY` to test another build.

```sh
cargo test --locked --workspace
cargo build --release --locked -p md-explorer
npx playwright install chromium
npm test
```

On Linux, install `pexpect` and `pyte` in a Python virtual environment. With both release builds above available, run the terminal and packaging checks.

```sh
python3 tests/graphics.py target/release/md-explorer
python3 tests/terminal.py target/release/md-explorer
python3 tests/terminal.py target/tui-only/release/md-explorer --only
npm run stage
MD_TEST_PTY=1 npm run test:package
```

See [Architecture](docs/Architecture.md) for shared behavior, adapter responsibilities, benchmarks and release checks. [Next steps](docs/Next%20steps.md) connects the original feature research to both readers and lists release checks.
