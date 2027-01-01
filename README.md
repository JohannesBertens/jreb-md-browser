# md-explorer

Read and edit Markdown files in place. Use the terminal and browser separately or pair them to follow the same passage in both. In **Pi Roam**, open a folder as a Markdown library and explore it with an agent. All three use the same Rust core for search, wiki links, backlinks and the link graph.

[Documentation](https://johannesbertens.github.io/jreb-md-browser/) · [Standalone install](#getting-started) · [Pi Roam plugin](#pi-roam-plugin) · [Run](#usage) · [Editing](#edit-an-existing-note) · [Terminal controls](#terminal-controls) · [Browser](#finding-a-page-in-the-browser) · [Build from source](#build-from-source) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

## Getting started

**The standalone download includes both readers.** You don’t need Rust, Cargo, Node.js or a running web service to use it.

### Quick install

On **macOS or Linux**, run the following in a terminal with `curl` and `tar`.

```sh
curl -fsSL https://johannesbertens.github.io/jreb-md-browser/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
md-explorer --version
```

On **Windows x64**, open PowerShell and run the following.

```powershell
Invoke-RestMethod https://johannesbertens.github.io/jreb-md-browser/install.ps1 | Invoke-Expression
$env:Path = "$env:LOCALAPPDATA\Programs\md-explorer;$env:Path"
md-explorer --version
```

Review the [shell installer](https://github.com/JohannesBertens/jreb-md-browser/blob/main/install.sh) or [PowerShell installer](https://github.com/JohannesBertens/jreb-md-browser/blob/main/install.ps1) before running downloaded code. Both download the latest [GitHub release](https://github.com/JohannesBertens/jreb-md-browser/releases/latest), check its SHA-256 digest and replace the executable in your user directory. They leave shell startup files and the permanent PATH unchanged.

- **Make it permanent** by adding the export line to `~/.zshrc` or `~/.bashrc`. On Windows, add `%LOCALAPPDATA%\Programs\md-explorer` to your user Path in Environment Variables.
- **Change the location** by setting `MD_EXPLORER_INSTALL_DIR` to an absolute directory before running the installer.
- **Update** by closing the reader and rerunning the installer. To pin a release, download the script first and run `sh install.sh v0.7.0` or `.\install.ps1 -Tag v0.7.0`.
- **Uninstall** by deleting the installed `md-explorer` or `md-explorer.exe`. Homebrew users can run `brew uninstall md-explorer`.

### Homebrew on macOS and Linux

Use Homebrew on Apple silicon, Intel Macs or x64 Linux with glibc. Review the [formula](https://github.com/JohannesBertens/jreb-md-browser/blob/main/Formula/md-explorer.rb) before trusting it. Older Homebrew versions may omit the `trust` command.

```sh
brew tap johannesbertens/md-explorer https://github.com/JohannesBertens/jreb-md-browser
brew trust --formula johannesbertens/md-explorer/md-explorer
brew install johannesbertens/md-explorer/md-explorer
md-explorer --version
```

To update later, run `brew update` followed by `brew upgrade johannesbertens/md-explorer/md-explorer`.

### Standalone download

If you download manually, choose the archive for your system and get `SHA256SUMS` from the **same release**. The `.tgz` files are npm packages, not standalone downloads.

| System | Archive ending |
| --- | --- |
| macOS, Apple silicon | `darwin-arm64.tar.gz` |
| macOS, Intel | `darwin-x64.tar.gz` |
| Linux, x86-64 with glibc | `linux-x64-gnu.tar.gz` |
| Windows, x64 | `win32-x64.zip` |

On **macOS and Linux**, compare the output of `shasum -a 256` (macOS) or `sha256sum` (Linux) for the archive with its entry in `SHA256SUMS`. After a match, extract it, then run these commands from the extracted folder.

```sh
mkdir -p "$HOME/.local/bin"
install -m 755 md-explorer "$HOME/.local/bin/md-explorer"
export PATH="$HOME/.local/bin:$PATH"
md-explorer --version
```

**Windows** — Save the ZIP and `SHA256SUMS` in the same folder. Open PowerShell there and run the following. The checksum must match before extraction.

```powershell
$zip = Get-ChildItem -File 'md-explorer-v*-win32-x64.zip' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
$hash = (Get-FileHash $zip.FullName -Algorithm SHA256).Hash
if ((Get-Content .\SHA256SUMS) -notcontains "$hash  $($zip.Name)") {
    throw 'Checksum mismatch. Check that both files came from the same release.'
}
$bin = Join-Path $env:LOCALAPPDATA 'Programs\md-explorer'
Expand-Archive -LiteralPath $zip.FullName -DestinationPath $bin -Force
$env:Path = "$bin;$env:Path"
md-explorer --version
```

For future PowerShell windows, add `%LOCALAPPDATA%\Programs\md-explorer` to your user **Path** in Windows Environment Variables.

### Run once with npx

With Node.js 22 or newer and npm 11, run this from your notes folder. The GitHub launcher downloads the matching prebuilt package. Keep npm optional dependencies enabled.

```sh
npx --yes github:JohannesBertens/jreb-md-browser#v0.7.0 tui
```

If Git fetching is unavailable, use the [source archive](https://codeload.github.com/JohannesBertens/jreb-md-browser/tar.gz/refs/tags/v0.7.0) directly.

```sh
npx --yes https://codeload.github.com/JohannesBertens/jreb-md-browser/tar.gz/refs/tags/v0.7.0 tui
```

### Preview builds

To try unreleased changes without a compiler, sign in to GitHub and open a successful [native build](https://github.com/JohannesBertens/jreb-md-browser/actions/workflows/native.yml). Routine builds provide Linux packages. Choose a manual run for all four platforms and terminal-only previews. These temporary builds expire. For a stable installation use the release archives above.

1. Under **Artifacts**, download the full build for your system. Choose `md-explorer-macos-15` for Apple silicon, `md-explorer-macos-15-intel` for Intel Macs, `md-explorer-ubuntu-24.04` for Linux x64 or `md-explorer-windows-2025` for Windows x64. The smaller `terminal-*` artifacts omit browser support.
2. Unzip the artifact. Extract the **platform-specific** archive inside it, for example `tar -xzf jreb-md-browser-darwin-arm64-0.7.0.tgz` on Apple silicon.
3. On macOS or Linux, run `chmod +x package/md-explorer` and `./package/md-explorer --version`. On Windows, run `.\package\md-explorer.exe --version`. Move the executable to a folder on your PATH.

## Usage

Start in the directory you want to read. The reader uses your **current working directory** as the root. It opens the root README or the first Markdown file it finds.

```sh
cd ~/Documents/notes
md-explorer tui
```

The following controls describe **v0.7.0**. Run `md-explorer --help` for the options in your build.

| Command | Behavior |
| --- | --- |
| `md-explorer` | Starts the terminal reader in an interactive shell, including Herdr. Redirected input or output selects web mode. |
| `md-explorer tui` | Opens the terminal reader explicitly. Requires an interactive terminal. |
| `md-explorer tui --no-open` | Ctrl+P prints the paired URL without launching the system browser. |
| `md-explorer web` | Starts an independent local server and opens the browser. |
| `md-explorer web --no-open` | Prints the local address without launching a browser. |
| `md-explorer tui --edit` | Enables the built-in editor and editing in the paired browser. |
| `md-explorer web --edit` | Enables the browser editor on loopback. |
| `md-explorer web --lan --no-open` | Prints network addresses. Anyone who can reach the port can read the files. See [Local access](#local-access). |

### Read in both windows

1. Open a note in the terminal and press **Ctrl+P** or **w**. The first press starts a local server and opens your current section in the browser.
2. Follow a link, choose a heading or scroll vertically in either window. The other reader and tabs connected to that server follow the same passage. Different line wrapping and diagram sizes can shift the exact line.
3. Press **Ctrl+P** again to reopen the browser on the same server. Press **q** in the terminal to quit and stop the server.

Search prompts, horizontal scrolling and text selection stay local. For a separate reading session, run `md-explorer web` in another shell. Stop that server with **Ctrl+C**.

### Explore the link graph

Open **Graph** in the browser header or press **g** in the terminal. The current note sits in the center. A `README.md` node shows its containing folder’s name. Arrows in the list show notes that link to it (↙), notes it links to (↗) and links in both directions (↔). Gray dots represent other notes. Open a note from the plot or list to navigate in both paired readers. **Esc** returns to the article.

| Action | Browser | Terminal |
| --- | --- | --- |
| Open a note | Click its dot or path | Use arrows and Enter, or click a label |
| Explore farther | Click + next to a path, then − to collapse | Space on the selected note |
| Change scope | Choose nearby, incoming, outgoing or the whole folder | Press `d` to cycle |
| Filter by path | Type in the filter | Press `/`, type, then Enter to finish or Esc to clear |
| Zoom | Wheel up to zoom in, down to zoom out. Drag to pan, Fit to reset | Wheel up to zoom in, down to zoom out. + and − also work, 0 resets |

The graph starts with up to 16 neighbors, ranked by connection count. Expanding branches or choosing **Whole folder** shows up to 32 other notes. Use the folder view and filter to find a hidden or unlinked file. Dense graphs hide secondary connections until you hover, focus or select a note. Only resolved Markdown and wiki links between readable notes count. Repeated links and heading fragments share one connection.

### Edit an existing note

Start in a trusted folder. Run `md-explorer tui --edit` and press **e**, or run `md-explorer web --edit` and click **Edit**. Wide screens show source on the left and a live preview on the right. Use **Ctrl+S** to save or **Esc** to cancel. Editing is local and opt-in. See [editing, conflicts and file limits](docs/Editing.md). Press **Ctrl+P** from an editing session to pair the browser. Both readers can save, and each keeps its own draft.

### View raw Markdown

Hold **F2** while reading to see the original Markdown. Release to return to the rendered page. In terminals without key-release reporting, press **Esc** to return. The terminal preview supports up to 250,000 lines. In the browser, click **Raw** at the top right to keep the source visible and click it again to return. This view is read-only. The other reader keeps its own display mode.

### Terminal controls

| Keys | Action |
| --- | --- |
| `e` | Edit the current note when started with `--edit` |
| Tab, arrows, Enter | Switch between the tree and document, move, select |
| Page Up, Page Down or Space | Scroll up a page or down a page |
| Home, End | Jump to the beginning or end |
| `/`, Ctrl+F | Find a file or search document text |
| `[`, `]`, Enter | Select the previous or next link or disclosure and activate it |
| `o`, `b`, Backspace | Show headings, show backlinks, go back |
| `g` | Open the [link graph](#explore-the-link-graph) |
| `m` | Switch between rendered Mermaid diagrams and their source |
| ←, → | Pan a wide diagram or code block |
| Ctrl+P or `w` | Start the local server and open the current section in the browser without leaving the TUI |
| Escape, `r`, `?`, `q` | Close a prompt, refresh, show help, quit |

In mouse-enabled terminals, including Herdr, click folders to expand or collapse them and click a file, search result, link or callout to open it. Scroll the wheel over the document or a list. Use **Files** and **Read** to switch panes, **Find** to search filenames and **Back** to return to the previous page.

**Copy text** by dragging across the visible article, then clicking **Copy** or pressing `y` or Ctrl+C. Escape clears the selection. With no selection Ctrl+C quits. Copy preserves visible line breaks and excludes the file tree. Herdr forwards the OSC 52 request to your outer terminal, which must allow clipboard writes.

On narrow terminals Tab switches between full-width panes. Headings, links, lists, tables and inline code use terminal styling. Mermaid diagrams use Unicode lines, arrows, and charts. Some details differ from the browser, including simplified C4 relationships and pie slices shown as proportional bars. If a diagram cannot render, its source stays readable. Try the [sample diagram](#example-diagram).

### Terminal images

The terminal shows local PNG, JPEG, GIF, WebP, BMP, ICO and SVG images inline. Images fit the reading pane and scroll with the text. The reader chooses a graphics protocol at startup. SVG text uses installed system fonts. A missing font can change the appearance of labels.

| Terminal | Image rendering |
| --- | --- |
| Kitty, Ghostty, Herdr with a compatible outer terminal | Kitty graphics |
| iTerm2, WezTerm | Inline images (OSC 1337) |
| foot, Windows Terminal with SIXEL enabled | SIXEL when the terminal reports its cell size |
| Other terminals, tmux and screen | Unicode half blocks |

Set `NO_COLOR=1` for monochrome shading. Remote images are never fetched in the terminal. Unsupported images and files that exceed the memory budget show a caption.

## Reading files

Select a file in the tree or follow a link such as the [field guide](fixtures/README.md). In the browser, local documents and headings open in the current tab. External HTTP and HTTPS links open in a new tab without an opener or referrer. Email links use your configured mail handler. Refresh the browser or press `r` in the terminal to see changes on disk.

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
  Core --> WASM[md-wasm]
  WASM --> Pi[Pi Roam server]
  Pi --> Library[Markdown library]
  Pi --> Agents[Agent tools]
```

## Finding a page in the browser

Press `/` to focus the file finder. Type a filename or part of its path. Use the arrow keys to select a result, Enter to open it and Escape to return. **Contents** searches the text of the documents and shows up to 200 matches with excerpts. Use your browser’s Find shortcut within the current page.

The filename, **On this page**, **Graph** and **Raw** stay at the top as you scroll. **On this page** lists the headings of longer documents. Select a heading to get a bookmarkable URL. Expand **Backlinks** at the bottom of a page to see where other files link to it. Select a content result to jump to the match. The reader reports skipped documents, including invalid UTF-8 and Markdown over 32 MiB. The first content search or backlink request builds an in-memory index. Further requests check for changes. No index files are written.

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

The server listens on 127.0.0.1 and stays read-only by default. With `--edit`, other local processes can also request writes. Keep this port private. The server rejects `--edit` with `--lan`. Use a folder you trust. Other local processes can read its Markdown and supported images while the server runs. Dot-prefixed paths, symbolic links and `node_modules` are skipped. Scripts and unsafe HTML are filtered. Remote images can contact external hosts.

The Ctrl+P session stays on this computer. To share the standalone web reader on a trusted network, add `--lan` to bind to 0.0.0.0 and print IPv4 URLs. Anyone who can reach the port can read the served files without authentication.

## Build from source

Use this route to build the latest changes on `main`. Install [Git](https://git-scm.com/downloads), [stable Rust with Cargo](https://rustup.rs/) and [Node.js](https://nodejs.org/) 22 or newer with npm. The build embeds the browser assets in the executable. Once installed, the reader runs without those tools.

```sh
git clone https://github.com/JohannesBertens/jreb-md-browser.git
cd jreb-md-browser
npm ci --omit=optional
cargo build --release --locked -p md-explorer
```

On macOS or Linux, install the resulting binary and try the included notes.

```sh
mkdir -p "$HOME/.local/bin"
install -m 755 target/release/md-explorer "$HOME/.local/bin/md-explorer"
export PATH="$HOME/.local/bin:$PATH"
md-explorer --version
(cd fixtures && md-explorer)
```

On Windows, copy `target\release\md-explorer.exe` to a directory on your user Path. To try it from the checkout first, run `.\target\release\md-explorer.exe tui`.

### Terminal-only build

This build needs only Rust and the platform build tools. It has no web server or Ctrl+P pairing. Run these commands from the repository root.

```sh
cargo build --release --locked -p md-explorer --no-default-features --target-dir target/tui-only
target/tui-only/release/md-explorer
```

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Command not found | Run `command -v md-explorer` on macOS or Linux, or `Get-Command md-explorer` in PowerShell. Check your PATH and reopen the terminal. |
| The browser opens instead of the terminal | Check `md-explorer --version`. Use `md-explorer tui` to force terminal mode. The terminal reader needs interactive input and output. |
| Ctrl+P does nothing | Use the full v0.7.0 build. Try `w` if your terminal intercepts Ctrl+P. If the browser stays closed, open the URL in the status line. |
| Edit is missing or disabled | For standalone readers, use `--edit` and check [file limits and permissions](docs/Editing.md#file-and-security-limits). In [Pi Roam](#pi-roam-plugin), check your role. |
| A save conflicts with a change on disk | Copy the draft before reloading. Compare it with the current file and reapply your changes. |
| Images look like blocks | Check the [terminal graphics table](#terminal-images), unset `NO_COLOR` and restart the reader. Try the browser for full detail. |
| A note is missing | Check the working directory, extension and [access rules](#local-access). Save the file as UTF-8 and refresh. |

## Pi Roam plugin

Install **Markdown libraries** separately on your Pi. The plugin has its own version (0.2.0), independent of the standalone readers (v0.7.0). The plugin runs the Markdown core as WebAssembly on the Pi Roam server. You don’t need the standalone executable on the machine that holds your notes.

```sh
pi-roam plugin install npm:jreb-md-explorer
```

1. As an Editor, choose **+ New → Markdown library** in a project. Accept the project folder or pick a machine and a folder with at least one Markdown note.
2. Open a note. Use **Find** to search, **Contents** to jump to a heading or **Graph** to explore links. To try the sample notes, select this repository’s `fixtures/` folder and follow **the second setup** from the field guide.
3. With Edit access (Participant or higher), choose **Edit** beside **Source**. Preview your changes and press **Ctrl+S** or **Cmd+S** to save. Pi Roam permissions replace the standalone `--edit` flag.
4. In a conversation, mention the library with `@` and ask, “Which notes link to `notes/Guide.md`? Open its second Setup heading.” Choose **Open in library** on the response card to see the passage beside the conversation. The library tools don’t write files.

**In the current checkout:** Each library automatically resumes your last note and heading on this device. Back returns to the passage you left. This is not included in the 0.2.0 npm package.

See the [plugin overview](https://github.com/JohannesBertens/jreb-md-browser/blob/main/plugin/README.md) for requirements and the [library reference](https://github.com/JohannesBertens/jreb-md-browser/blob/main/plugin/docs/libraries.md) for machine access, index limits, draft recovery and agent tools.

## Development

See [Contributing](CONTRIBUTING.md) for the project layout, coding agent guidance and pull request checklist.

Before committing or pushing, run the local suite on macOS, Linux or WSL. Install Rust via rustup, Node.js 26.15.1+ (required by the plugin) with npm, Python 3 with venv and pip, actionlint and ShellCheck. See [AGENTS.md](https://github.com/JohannesBertens/jreb-md-browser/blob/main/AGENTS.md) for the full checklist.

```sh
./scripts/setup.sh  # First checkout and dependency changes
./scripts/check.sh  # Before commit and push
```

The check script builds both variants with shared Cargo dependencies and leaves the full reader in `target/release`. It runs Rust, browser, sync, terminal and offline installation tests, then the Pi Roam plugin's checks and tests (`plugin/`). Use `npm start` to rebuild and run the full reader during development.

See [Architecture](docs/Architecture.md) for parsing, rendering and performance, [Next steps](docs/Next%20steps.md) for feature plans and [Releasing](docs/Releasing.md) for distribution checks.

## License

MIT. See [LICENSE](https://github.com/JohannesBertens/jreb-md-browser/blob/main/LICENSE). The Pi Roam plugin in `plugin/` is published under the same license (`plugin/LICENSE`).
