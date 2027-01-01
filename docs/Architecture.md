# One Markdown library, two readers and a plugin

Run `md-explorer web` or `md-explorer tui` from the directory you want to read. Both commands open a Rust `Workspace` rooted at the current directory. Each reader calls the same library directly. You can use the terminal over SSH without a browser or a running server. The same core runs a third way: compiled to WebAssembly behind a small C ABI, it powers [Markdown libraries](https://github.com/JohannesBertens/jreb-md-browser/tree/main/plugin), a Pi Roam plugin for reading and editing notes on a machine the Pi reaches, with nothing installed there.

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
    Wasm[md-wasm, WebAssembly] --> Core
    Plugin[plugin md-explorer, Pi Roam] --> Wasm
    Plugin --> Remote[Markdown on a machine the Pi reaches]
    Plugin --> Page[Pi Roam's page]
```

| Crate | Responsibilities | Main files under `crates/<crate>/src` |
| --- | --- | --- |
| `md-explorer` | Select a mode, open the workspace, start the chosen reader and connect browser handoff | `main.rs` |
| `reader-core` | File access behind the `Source` trait (the local folder, or entries and texts a host feeds it), catalog, Markdown syntax, link targets, outline, the HTML and JSON forms of a document, search and backlinks | `workspace.rs`, `source.rs`, `native.rs`, `snapshot.rs`, `parse.rs`, `document.rs`, `render.rs`, `tree.rs`, `resolve.rs`, `index.rs` |
| `md-wasm` | The C ABI over the core for WebAssembly: JSON in and out through `mdx_call`, one handle per library, built without the `native` feature | `lib.rs` |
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

## The wasm module and the Pi Roam plugin

The core runs a third way: compiled to WebAssembly behind a small C ABI and driven by the server of a Pi Roam plugin, so a folder of notes on a machine the Pi reaches is read in Pi Roam's page with nothing installed on that machine. `crates/md-wasm` is the ABI and `plugin/` the plugin; the standalone readers are untouched by either. [Releasing](Releasing.md) says how a release builds and publishes them.

### The ABI (`crates/md-wasm`)

A `cdylib` (and an `rlib`, for the native tests) over `reader-core` built without its `native` feature, so each `Workspace` sits on a `SnapshotSource` that a host feeds. JSON in, JSON out, no glue code: the host allocates with `mdx_alloc`, writes a method name and its arguments, calls `mdx_call` and frees the answer, a JSON buffer with a trailing NUL whose length comes back through a cell of the host's. One handle is one instance, holding one library. The methods are `load` (the listing: each entry's folder, name, kind, size and modification time; the core answers the catalog and `need`, the notes whose text it lacks), `texts` (the notes' texts, or the ones that failed to read), `document`, `catalog`, `files`, `search`, `graph`, `resolve`, `draft`, `preview`, `check_save` and `version`; the table at the top of `crates/md-wasm/src/lib.rs` is the reference, and every span is a byte offset into the note's UTF-8.

The host declares a library writable at `load` and performs every write itself: the core's editing rules run (`draft`, `preview`, the `check_save` comparison of the tag against the note on disk) while the atomic save stays the host's. A `load` whose listing changed an entry drops that note's held text: the note returns in `need` and `document` answers `need_text` until the host supplies it again. A re-list is thus the one way a change on disk is seen.

`wasm32-unknown-unknown` aborts on a panic. `catch_unwind` answers `panic` as JSON only where the target unwinds (the native tests); on the real module a panic is a trap (a `WebAssembly.RuntimeError` in Node) that takes the handle it ran on and no other, because an instance leaves the handle table while the core runs. The plugin's host maps the trap to `panic`, drops the reader and opens a fresh one for the next call.

The module is built with the workspace's `[profile.wasm]` Cargo profile (`inherits = "release"`, `lto = true`, `codegen-units = 1`, `opt-level = "s"`; `[profile.release]` stays the native one), then tuned with `wasm-opt -Oz -all` (`-all` lets binaryen at rustc's bulk-memory instructions), and must stay under 1.2 MiB (it is about 815 KiB). `packaging/wasm.sh` does all of it locally: build, tune, write `plugin/vendor/wasm.json` (the core's version, the ABI's, the module's SHA-256 and size) and `NOTICES.txt` (the Rust crates linked in, with their license texts), then run `crates/md-wasm/tools/smoke.mjs`, which loads the module in plain Node and checks it against `fixtures/`. The CI `wasm` job runs the same script and uploads `plugin/vendor/*` as an artifact; a release vendors that artifact into the plugin rather than a local build.

### The plugin (`plugin/`)

Pi Roam loads `md-explorer` from `plugin/` (npm: `jreb-md-explorer`). It depends on `pi.environments`, `pi.files` and `pi.sign-in`. The contract in `plugin/contract.ts` defines one kind, `md-explorer.library`. Editors can create a library, Viewers can read it and Participants can also edit notes. The server checks machine access on each call. Use allows any folder; Read alone restricts people to the place’s folders. Agents need Work on the machine. See the [library reference](https://github.com/JohannesBertens/jreb-md-browser/blob/main/plugin/docs/libraries.md) for permissions and response fields.

**Loading.** `Engine` compiles `vendor/md_wasm.wasm` once per server generation. `Readers` keeps a reader per library for ten minutes after its last use. The next request after 30 seconds triggers a new listing; `refresh` forces one immediately. The server walks with `listDir` eight directories at a time because it needs size and modification time to invalidate cached text. It passes entries to `load`, reads requested notes eight at a time and supplies them via `texts`. The index budget is 64 MiB, newest notes first. If a page needs text outside the budget, the server fetches that note and retries `document`.

In a local test of plugin 0.1 with 2,001 synthetic notes (3.7 MiB in ten folders), the first page took 701 ms from a cold start. The first search took 130 ms and subsequent searches took 12–18 ms. These measurements include the worker, server and core, not browser rendering or remote-machine latency.

**Reading position.** `plugin/library/last-read.ts` uses a stored Pi Roam page slot keyed by library ID. The browser keeps the note path and the heading marked by Contents per person and device. An open without a target waits for the slot, then replaces the current history entry with the resolved note address. Back can therefore return to that visit instead of following a newer bookmark. Pi Roam restores the scroller when possible; an in-memory heading per history entry provides a fallback.

**Editing.** The 0.2 editor (`plugin/library/editor.tsx`) requests `draft` and stores the original text, version tag and working copy in a browser page slot keyed by library and note (`drafts.ts`). The live preview calls `preview` and renders the resulting tree without writing the note. The page never loads the WebAssembly module.

On `save`, `plugin/server.ts` refreshes the snapshot and calls `check_save` to validate the tag and draft. A conflict leaves the draft in the browser. Unchanged text needs no write. For changed text, `writeText` in `plugin/own.server.ts` writes and flushes a temporary file in the library root, renames it over the note, then flushes the root directory. The server refreshes the snapshot again. This is a host write, not the native `Workspace::save`: `check_save` returns a verdict, not the core’s newline-adjusted bytes. For a CRLF note, the server restores CRLF from the validated LF draft before writing it.

Pictures are served by the plugin's own route, `/x/md-explorer/asset/<workspace>/<library>/<path>`: the page sets no cookie (a reader is signed in by a token the link carries), so the view asks the kind's `asset`, which checks the caller's reach and what the core cataloged and answers the route's address signed for the reader's sign-in for an hour (`pi.sign-in`'s URL tokens), with the core's MIME type. The route holds the library as the person the request is signed in as, applies the same admission and lookup (403 without Read, 404 for anything that is not the library's), reaches the machine as the server reaches it, and opens the file without following its last component; the answer carries `Content-Security-Policy: default-src 'none'` and serves ranges. The page's CSP keeps remote pictures out; a note shows a remote picture's description instead.

The page facet (`plugin/web.tsx`, `plugin/library/`) draws a library from the kind's `page`, `search` and `graph` answers; the worker facet (`plugin/worker.ts`) gives the agents six tools over the kind, which use only Read methods.

### The plugin's tests

The tests build a copy of the plugin without its `node_modules` (`plugin/test/subject.ts` for the server, worker and hot-swap tests, `plugin/test/page.ts` for the page's component tests): built in place, the plugin would find the API's published contract files under its own `node_modules`, where the build takes no source file from, while a copy beside it takes them from the running Pi Roam, as a Pi that installs the plugin does. The hot-swap test and the page tests need Chromium, as the repository's browser tests do. `./scripts/check.sh` runs the plugin's `npm run check` (TypeScript, Biome and `pi-roam plugin check`), `npm test` and `npm run test:page` after the standalone suite; `./scripts/setup.sh` installs the plugin's dependencies.

## Testing and distribution

Run the [development checks](../README.md#development) after changing the shared library. The [fixture folder](../fixtures/README.md) exercises duplicate headings, links, search ranges, properties, diagrams and a formula. Its document tree is checked against `fixtures/expected-tree.json`, on the local source and on the snapshot source alike (`crates/reader-core/tests/contract.rs`), and the ABI is checked natively against the same fixture (`cargo test -p md-wasm`) and as a module in Node (`crates/md-wasm/tools/smoke.mjs`). Playwright checks the native browser. HTTP tests cover both API versions. The pseudo-terminal tests exercise both builds, including navigation, selection, clipboard output, resizing and shutdown.

On a local Linux x64 release build, 20 synthetic documents took 69 ms to open through the first page response and 3 ms for the first search. For 2,000 files the corresponding times were 99 ms and 66 ms. Repeat search took 16 ms and server RSS after indexing was 18 MiB for the larger set. These are single runs. Reproduce with `node tests/benchmark.mjs 2000` on Linux.

Run `./scripts/check.sh` locally before committing and pushing. The [CI workflow](https://github.com/JohannesBertens/jreb-md-browser/blob/main/.github/workflows/native.yml) checks Linux on pull requests and main pushes that affect code: the native build, and a `wasm` job that tests the ABI natively, lints the core and the ABI for the wasm target, and builds, tunes, vendors and smoke-tests the module. Documentation-only changes skip both. Tags and manual runs build the full binary on Linux x64 with glibc, macOS on Intel and Apple silicon, and Windows x64. Both run native pseudo-terminal tests on Linux and macOS. Manual runs also provide terminal-only previews. A manual run on main warms dependency caches for those platforms.

`npm run stage` creates the platform package in `dist/native` and the matching launcher in `dist/launcher`. The launcher selects an exact-version package for the platform. Registry publication remains a separate release step. Publish and verify the platform packages first, then the staged launcher. The GitHub launcher selects release tarballs by URL. The npm launcher uses the same files and exact registry versions. The plugin is packed from `plugin/` with the CI-built module and published to npm by the same gated job. See [Releasing](Releasing.md) for checksums, Homebrew, npm setup and the plugin.
