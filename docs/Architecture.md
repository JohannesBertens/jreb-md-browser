# One Markdown library, two readers

Run `md-explorer web` or `md-explorer tui` from the directory you want to read. Both commands open a Rust `Workspace` rooted at the current directory. Each reader calls the same library directly. You can use the terminal over SSH without a browser or a running server.

[Build instructions](../README.md#getting-started) · [Research and next steps](Next%20steps.md) · [Source repository](https://github.com/JohannesBertens/jreb-md-browser)

## What runs where

```mermaid
flowchart TD
    CLI[md-explorer] --> Core[reader-core]
    CLI --> Web[reader-web]
    CLI --> TUI[reader-tui]
    Web --> Core
    TUI --> Core
    Core --> Files[Local Markdown and assets]
    Web --> Browser[Paperback in the browser]
    TUI --> Terminal[Terminal screen]
```

| Crate | Responsibilities | Main files under `crates/<crate>/src` |
| --- | --- | --- |
| `md-explorer` | Select a mode, open the workspace, start the chosen reader and connect browser handoff | `main.rs` |
| `reader-core` | File access behind the `Source` trait (the local folder, or entries and texts a host feeds it), catalog, Markdown syntax, link targets, outline, the HTML and JSON forms of a document, search and backlinks | `workspace.rs`, `source.rs`, `native.rs`, `snapshot.rs`, `parse.rs`, `document.rs`, `render.rs`, `tree.rs`, `resolve.rs`, `index.rs` |
| `reader-web` | HTTP routes and embedded browser assets | `lib.rs` |
| `reader-tui` | Terminal lifecycle, background work, layout, navigation, selection and media | `lib.rs`, `worker.rs`, `app.rs`, `layout.rs`, `selection.rs`, `diagram.rs`, `media.rs` |

The default Cargo feature `web` includes both adapters. The full command defaults to the TUI when both standard input and output are terminals. Redirected streams, `--lan` or `--no-open` select web mode unless a mode is explicit. With `--no-default-features`, the executable starts in the terminal and excludes the web adapter and browser assets. Both builds accept `tui`. Only web mode accepts `--lan`. The full build also supports `tui --no-open` for manual pairing. Both builds accept `--edit` locally.

The executable owns an `Arc<Workspace>`. In the full build it connects the two readers through the terminal’s `Browser` interface. Pressing Ctrl+P (or `w`) starts a loopback service on first use and opens the current file and section. Later handoffs reuse the same service and workspace. Quitting the terminal stops the service. Neither adapter imports the other.

## Shared behavior

### From disk to a document

1. `Workspace::open` opens the folder through a `Source` (the local filesystem, or a snapshot a host feeds entries and texts) and catalogs Markdown paths under the chosen root. Hidden paths, symbolic links and `node_modules` are skipped. A root README takes priority. The catalog records the initial file, sorted paths, file stamps and revision.
2. `Workspace::read` reads a document against a catalog snapshot. The parser converts pulldown-cmark events into typed nodes with source byte ranges. It handles front matter, callouts, wiki references, bare URLs, HTML conversion and heading IDs. Markdown files over 32 MiB and nesting beyond 128 levels are rejected. The syntax cache holds up to 32 files of at most 256 KiB each.
3. The resolver turns references into local destinations, external URLs, choices or unresolved targets. For example, `[[guides/Deployment#Rollback|Undo a release]]` supplies a label and a section target. Duplicate headings receive distinct IDs. URL escaping belongs to the web adapter and cell positions belong to the terminal.
4. Both adapters use `Workspace::asset` for local images. The browser receives image bytes over HTTP. The terminal decodes a bounded preview.

### Editing and preview

`reader-core/src/workspace/edit.rs` controls access to existing Markdown files. The TUI edits a local buffer. The browser loads `web/edit.js` in editing sessions and sends drafts to the loopback server. Both use `Workspace::preview` to parse and resolve the draft without updating the index. The TUI renders a page after a 130 ms pause. The browser waits 180 ms, cancels superseded requests and sanitizes the returned HTML.

`reader-web/src/edit.rs` handles preview with POST and save with PUT at `/~/v2/edit/<path>`. Both require the expected host, origin and session header. Saves require the original version in `If-Match`. A stale version returns 412. The shared writer serializes saves and checks the version again before replacing the file. A save counter lets each reader refresh clean views while editors retain private drafts. See [local editing](Editing.md) for limits and recovery.

### Search and refresh

Filename search uses the catalog. Content search and backlinks use a lazy in-memory index of document text, source ranges and original link targets. A search refreshes the catalog first. Unchanged files keep their indexed text across additions, moves and deletions. Backlink queries resolve stored targets against the latest catalog. Search results list files skipped because of read or parse errors.

A single producer builds the index. It checks for cancellation between files and discards a superseded revision. Memory use grows with indexed text. No index or settings file is written into the folder. Refresh the browser or press `r` in the terminal to reload changes.

### Link graph

The search index resolves each cached Markdown and wiki reference against the current catalog. It builds directed adjacency lists only when the graph opens. A catalog change invalidates both the adjacency lists and the last layout. Repeated links, attachments, external URLs, ambiguous names, self-links and unreadable notes do not create edges.

`reader-core/src/graph.rs` ranks neighbors by degree and filters by path before limiting a view to 16 neighbors or 32 expanded notes plus the current file. A deterministic force-directed layout fixes the active note at the center. A spanning forest keeps dense connected groups visible while focus reveals extra links. The TUI worker and the read-only `/~/v2/graph` route use the same positions. Ratatui draws a terminal canvas and the browser loads a local SVG module on demand. Graph selections use normal document navigation, so pairing requires no extra messages.

## Web reader

Axum runs on a separate Tokio runtime with blocking filesystem work off the request loop. The service binds to loopback by default. With `--lan` it listens on all IPv4 interfaces and prints reachable addresses. Anyone who can reach that port can read the exposed files.

| Native route | Response |
| --- | --- |
| `/~/v2/index` | Folder, paths, initial file, revision and sync availability |
| `/~/v2/page/<path>` | Rendered HTML, outline and revision |
| `/~/v2/files?q=...` | Ranked filename matches |
| `/~/v2/search?q=...` | Text matches with excerpts and source ranges |
| `/~/v2/search?backlinks=...` | Incoming references to a file |
| `/~/v2/navigation` | Paired mode only. GET streams destinations and same-origin POST announces a page, heading or scroll position. |

The server started by Ctrl+P shares the latest Markdown path, fragment and optional byte offset through a Tokio watch channel. The terminal checks for browser changes in its event loop and publishes local changes after a successful read. The browser subscribes through server-sent events. It reuses normal page rendering for different files and scrolls in place for heading changes. A temporary `?sync` marker suppresses the return notification on a mirrored load. Each tab closes its stream on page hide and reconnects on history restoration. Standalone web and LAN sessions have no navigation channel.

The terminal shares the source offset of the top row. The browser maps visible Markdown blocks to their source offsets, interpolates between them and rebuilds the map after layout changes. The start and end of the document align both viewports at their limits. Browser scroll updates are limited to one every 50 ms. Each tab ignores its own updates and records the result of programmatic scrolling to prevent echoes. Scroll messages for a previous file or heading are ignored.

The browser code in `web/` sanitizes HTML with DOMPurify, highlights code with Highlight.js and renders Mermaid as SVG. It owns the Paperback layout, browser history, fragment scrolling, focus and responsive index. Browser assets are bundled into the full binary. Remote image URLs can still contact external hosts.

The browser uses the v2 API. Earlier HTTP response shapes remain available under `/~/`. A leading `~/` in a file path is encoded as `%7E/` to keep it separate from API routes. Search results carry a revision and byte range. The server marks the selected text only when the revision still matches.

## Terminal reader

Ratatui draws the screen and Crossterm handles input. The UI thread owns focus, history, scroll position and expanded folders. A background worker processes reads, search and media with one replaceable pending job. The screen guard restores the cursor, raw mode, alternate screen and mouse capture on exit. Unix suspend and resume also restore and redraw the screen.

At 80 columns or more the tree and article share the screen. Narrower panes show one at a time. Layout wraps graphemes by cell width, stacks tables when needed and pans wide code and diagrams. Source anchors keep the reading position through reflow.

Mouse targets come from the rendered controls, visible list rows and article. A click follows a link on release. Dragging highlights visible article cells, including wrapped lines and wide characters. **Copy**, `y` or Ctrl+C sends the selected text through OSC 52 to the outer terminal. The clipboard requires terminal support. Escape cancels the selection. See [terminal controls](../README.md#terminal-controls).

The terminal reader prepares media in its worker. [mermaid-text](https://github.com/leboiko/markdown-reader/tree/master/crates/mermaid-text) handles box drawing and routing. The terminal adapter adds compact sequences, schedules, C4 relationships, Kanban boards, radar plots and multi-series charts. The dependency is pinned to a revision with optional Gantt support so its unmaintained date dependency can be excluded. The reader uses `time` for calendar dates. Press `m` to see the original syntax. Unsupported diagrams and inputs above 32 KiB or 500 lines fall back to source.

Local images pass through the same workspace access checks as browser assets. The worker disables external SVG dependencies and caps native previews at 2048 pixels per side. Native pages budget 32 MiB for decoded media and another 32 MiB of RGBA pixels for placements before protocol encoding. Unicode previews use a 160 × 100 thumbnail and an 8 MiB page budget.

At startup `graphics.rs` probes terminal capabilities before keyboard polling begins. It fits images to physical cells, pads the last cell and reserves document rows for scrolling. With no pixel metrics, Kitty and OSC 1337 use a nominal 20 × 40 pixel cell and let the terminal scale the result. Kitty uploads each visible image once and moves a cropped placement on scroll. Hidden placements are deleted. The other protocols use slices from `ratatui-image`. Text-only terminals render two pixels per cell with Unicode half blocks and shades in monochrome mode. It never fetches remote images. The full build offers Ctrl+P to open the current section on a loopback server. The terminal-only build needs no browser or listening port.

## Testing and distribution

Run the [development checks](../README.md#development) after changing the shared library. The [fixture folder](../fixtures/README.md) exercises duplicate headings, links, search ranges, properties, diagrams and a formula. Its document tree is checked against `fixtures/expected-tree.json`. Playwright checks the native browser. HTTP tests cover both API versions. The pseudo-terminal tests exercise both builds, including navigation, selection, clipboard output, resizing and shutdown.

On a local Linux x64 release build, 20 synthetic documents took 69 ms to open through the first page response and 3 ms for the first search. For 2,000 files the corresponding times were 99 ms and 66 ms. Repeat search took 16 ms and server RSS after indexing was 18 MiB for the larger set. These are single runs. Reproduce with `node tests/benchmark.mjs 2000` on Linux.

Run `./scripts/check.sh` locally before committing and pushing. The [CI workflow](https://github.com/JohannesBertens/jreb-md-browser/blob/main/.github/workflows/native.yml) checks Linux on pull requests and main pushes that affect code. Documentation-only changes skip native builds. Tags and manual runs build the full binary on Linux x64 with glibc, macOS on Intel and Apple silicon, and Windows x64. Both run native pseudo-terminal tests on Linux and macOS. Manual runs also provide terminal-only previews. A manual run on main warms dependency caches for those platforms.

`npm run stage` creates the platform package in `dist/native` and the matching launcher in `dist/launcher`. The launcher selects an exact-version package for the platform. Registry publication remains a separate release step. Publish and verify the platform packages first, then the staged launcher. The GitHub launcher selects release tarballs by URL. The npm launcher uses the same files and exact registry versions. See [Releasing](Releasing.md) for checksums, Homebrew and npm setup.
