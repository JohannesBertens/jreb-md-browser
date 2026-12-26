# One Markdown library, two readers

**Native implementation · distribution candidate**

The [Rust workspace](https://github.com/JohannesBertens/jreb-md-browser/blob/main/Cargo.toml) implements the two readers. The Node browser stays available for regression tests and GitHub installs until native packages can be released. See [Getting started](../README.md#getting-started) for build instructions.

### Implementation notes

- The parser uses pulldown-cmark events and byte offsets. The shared layer adds wiki resolution, callouts, front matter, bare URLs, safe HTML conversion and heading IDs. The browser uses DOMPurify, bundled Highlight.js and Mermaid. The terminal styles Markdown, renders Mermaid as a Unicode grid, and scales local images to colored cells.
- The HTTP adapter runs Axum on an independent Tokio runtime. Blocking filesystem work runs on a bounded worker pool. The terminal uses Ratatui and Crossterm with one background reader and a replaceable pending job. Its standalone build excludes the HTTP dependencies.
- A catalog snapshot carries membership and file stamps. Refresh computes a new revision on change. Index updates compare snapshots internally. Reads reject Markdown above 32 MiB and nesting beyond 128 levels. The syntax cache retains up to 32 files of at most 256 KiB each. Index memory grows with searchable text.
- The native browser uses `/~/v2/`. Run with `MD_EXPLORER_LEGACY=1` to exercise the original response shapes. Both clients use the same [fixture folder](../fixtures/README.md).
- On a local Linux x64 release build, 20 synthetic documents took 69 ms to open through the first page response and 3 ms for the first search. For 2,000 files the corresponding times were 99 ms and 66 ms. Repeat search took 16 ms and server RSS after indexing was 18 MiB for the larger set. These are single runs. Reproduce with `MD_TEST_ENGINE=rust MD_BINARY=target/release/md-explorer node tests/benchmark.mjs 2000` on Linux.
- `npm run stage` creates a standalone platform package in `dist/native` and an exact-version npm launcher in `dist/launcher`. The [build matrix](https://github.com/JohannesBertens/jreb-md-browser/blob/main/.github/workflows/native.yml) targets Linux x64 with glibc, macOS on Intel and Apple silicon, and Windows x64. Publication and clean registry installs are separate release steps. Publish platform tarballs first, then the staged launcher. Keep the root package for the GitHub fallback.


Keep the Paperback web interface and the existing launch workflow. Build a Rust terminal reader that works over SSH with no browser, Node installation or listening port. Both readers should agree on which files exist, what a link means, which heading it targets and what a search returns.

## Decision

Use an in-process Rust library for the shared behavior. Put a small Rust HTTP adapter in front of the current browser UI. Link the terminal application directly to the library. Ship one native executable, `md-explorer`, and a thin npm launcher.

### Names and commands

The native executable, Cargo binary target and sole npm bin are named `md-explorer`. The repository and npm package keep the name `jreb-md-browser`. The source checkout retains the Node web entry point for compatibility.

| Command | Full build | Terminal-only build |
| --- | --- | --- |
| `md-explorer` | Start the web reader in the working folder | Open the terminal reader |
| `md-explorer web` | Bind to loopback, print the URL and try the default browser | Explain that web support is unavailable and exit with an error |
| `md-explorer web --no-open` | Serve without opening a browser | Reject web flags |
| `md-explorer web --lan` | Explicitly expose the folder to the network with a warning | Reject web flags |
| `md-explorer tui` | Open the terminal reader directly | Same behavior |

Accept `--no-open` and `--lan` without a subcommand in the full build for compatibility. Reject them with `tui` in every build. Preserve the [GitHub launch command](../README.md#getting-started). After registry publication, `npx jreb-md-browser` and `npx jreb-md-browser tui` select the full build through the package’s single bin. The explicit form is `npx --package=jreb-md-browser md-explorer tui`.

```mermaid
flowchart TD
    Files[Local Markdown and images] --> Library[Workspace and file policy]
    Library --> Parser[Markdown document model]
    Parser --> Resolver[Resolve links and headings]
    Resolver --> Index[Search and backlinks]
    Resolver --> Reader[Reader operations]
    Index --> Reader
    Reader --> Web[HTTP and HTML adapter]
    Reader --> TUI[Terminal adapter]
    Web --> Browser[Existing browser UI]
    TUI --> Terminal[Terminal screen]
```

Arrows show data flow. Search is built on demand. Opening a document does not require indexing the folder. Each running process owns its own in-memory workspace. Separate invocations share code and source files, with independent caches and reading positions.

## Responsibility map

| Concern | Shared Rust library | Web implementation | Terminal implementation |
| --- | --- | --- | --- |
| Folder | Root boundary, allowed types, traversal, exclusions, sort order, README selection | URL decoding, HTTP responses, image MIME types | Open working folder, present tree and filesystem errors |
| Documents | Markdown blocks and inline spans, GFM, footnotes, properties, callouts, heading IDs | HTML rendering, sanitization, typography, CSS, syntax colors | Styled text, Unicode cell widths, wrapping, table layout, syntax colors |
| Links | Resolve relative links, wiki links, aliases, fragments, ambiguous paths and missing targets | Real anchors, URL encoding, browser history and external links | Link selection, jump history, candidate picker, explicit external open |
| Finding files | Exact, prefix and path ranking, stable tie-breaking | Search field, keyboard focus, touch, matching rows | Search prompt, keybindings, selection and scrolling |
| Content | Plain text extraction, match locations, excerpts, resolved backlink graph, invalidation | Fetch results and render safe text | Run work off the input loop, ignore stale results |
| Navigation | Ordered outline, stable document and section targets, source ranges | Fragment URLs, DOM focus, browser Back, restore scroll after media loads | Section picker, back stack, restore logical location after resizing |
| Media | Local asset lookup, alt text, requested width, diagram language and source | Responsive pictures, Mermaid SVG, offline browser assets | Local previews, Unicode diagrams, source toggle, explicit browser handoff |
| State | Catalog revision, cached documents and derived index | Session storage, expanded folders, scroll pixels, disclosure state | Active pane, cursor, scroll rows, terminal size, disclosure state |
| Safety | Read-only access, allowed paths, bounded parsing, typed failures | Host validation, CSP, HTML sanitization, safe SVG serving, LAN opt-in | Neutralize terminal control sequences, restore screen and input mode on exit |

**Boundary test.** Given a reference such as `[[guides/Deployment#Rollback|Undo a release]]`, the shared library returns the label, document identity and heading target. The browser creates a clickable URL. The terminal creates a selectable text span. Search records the same destination even when neither UI has drawn the page.

## Where the current code moves

| Current code | Destination |
| --- | --- |
| [cli.js](https://github.com/JohannesBertens/jreb-md-browser/blob/main/cli.js) | Keep npm argument forwarding. Move mode selection, server lifecycle and opening the browser to the native command. |
| [server.js](https://github.com/JohannesBertens/jreb-md-browser/blob/main/server.js) | Move the directory walk and file checks into the shared workspace. Move routes, headers, host checks and static assets into the web adapter. |
| [markdown.js](https://github.com/JohannesBertens/jreb-md-browser/blob/main/markdown.js) | Move parsing, heading IDs, catalog lookup and wiki resolution into the library. HTML emission and highlighting belong to the web adapter. |
| [search.js](https://github.com/JohannesBertens/jreb-md-browser/blob/main/search.js) | Replace HTML extraction with a traversal of document nodes. Preserve lazy refresh, bounded work and escaped excerpts at the display boundary. |
| [web/reader.js](https://github.com/JohannesBertens/jreb-md-browser/blob/main/web/reader.js) | Move initial-file selection, filename ranking and outline generation to the library. Keep DOM events, Mermaid, focus, history and display state here. |
| [web/index.html](https://github.com/JohannesBertens/jreb-md-browser/blob/main/web/index.html) and [web/style.css](https://github.com/JohannesBertens/jreb-md-browser/blob/main/web/style.css) | Retain the current browser layout and visual system. |
| [test.js](https://github.com/JohannesBertens/jreb-md-browser/blob/main/test.js) and [roadmap.test.js](https://github.com/JohannesBertens/jreb-md-browser/blob/main/roadmap.test.js) | Keep Playwright coverage. Extract shared cases into fixture folders and expected data that both languages can read. |

The original Node content index renders HTML and parses it again for text and links. That couples search results to presentation details such as the CSS class used for ambiguous choices. Removing this dependency is the most important part of the rewrite.

## Repository layout

```text
Cargo.toml                     Rust workspace
crates/
  reader-core/src/
    workspace.rs               Root, catalog, file access, refresh
    document.rs                Owned blocks, spans and source ranges
    parse.rs                   Markdown dialect and extension handling
    resolve.rs                 Links, assets, heading destinations
    index.rs                   Search, excerpts and reverse links
    lib.rs                     Shared public interface
  reader-web/src/              HTTP routes, HTML renderer, packaged assets
  reader-tui/src/              Screen state, commands, layout, terminal renderer
  md-explorer/src/             Native entry point and mode selection
web/                           Existing HTML, CSS and JavaScript
packaging/                     Platform selection, npm launcher and staging
cli.js                         Node browser fallback
fixtures/                      Read-only Markdown, images and expected results
tests/                         Cross-adapter, terminal and packaging tests
```

Start with modules inside one core crate. Both adapters depend on the core. Neither adapter depends on the other. The executable wires them together. Its default Cargo feature `web` enables the optional `reader-web` dependency, HTTP runtime and asset packaging. The TUI and core compile without that feature. Put browser build steps inside the web package so the terminal-only build never runs npm. Keep the existing Node implementation runnable alongside the new workspace until the browser and distribution gates pass.

## Shared contract

Use ordinary Rust types internally. Keep parser-specific nodes private so a parser upgrade does not force both UIs to change. These operation names illustrate the boundary.

| Operation | Result |
| --- | --- |
| `open_workspace(root)` | Catalog revision, display name, sorted document identities and initial selection |
| `read_document(id)` | Owned document, properties, blocks, headings and resolved references |
| `read_asset(id)` | Validated local image handle and format |
| `find_files(query)` | Ranked document identities with disambiguating paths |
| `search(query, limit)` | Document, source range and plain-text excerpt per match, with truncation status |
| `backlinks(id)` | Incoming references with source location and context |
| `refresh()` | Updated revision and added, changed and removed identities |

A document identity is a validated root-relative path, independent of URL encoding. An asset identity is a separate type. Keep absolute host paths out of browser responses. Decode transport paths exactly once at the web boundary. Parse wiki escapes separately in the core. Preserve the original spelling of filesystem identities and use normalized strings only for lookup. A reference resolves to a document with an optional fragment, an image, an external URL, a choice of candidates or a missing target. Keep the original label and target for diagnostics.

### Document and search semantics

- **Rendering.** Represent headings, paragraphs, lists, task states, aligned tables, quotes, callouts, code fences, rules, footnotes and properties explicitly. Inline nodes carry text, emphasis, links, images, code and breaks. Preserve Mermaid as a language-tagged code block. Convert supported HTML anchors, definition lists, inline formatting and linked pictures to typed nodes. Keep readable text from other safe elements and omit script, style and template content. Neither adapter executes document markup.
- **Compatibility.** Match the current two-space footnote continuations without touching fenced code. Accept initial YAML mappings up to the existing 16,384 UTF-16 code-unit limit with aliases disabled and a restricted schema. Keep malformed input visible. Test this limit with non-ASCII text.
- **Targets.** Generate public heading slugs and duplicate suffixes once per parsed document. Preserve named anchors. The browser alone handles DOM collisions such as `links` and `images` and maps sanitized IDs back to public fragments. A resolved link carries a file and requested fragment. Validate the fragment when the destination opens, so following a reference requires no recursive parsing. A missing fragment opens the document with a visible warning.
- **Search locations.** Record half-open UTF-8 byte ranges in the original document, qualified by document revision. Map ranges of normalized search text back to contributing spans, including entities, image alt text, inline formatting and case conversions that change length. Fall back to the containing block for generated labels. Keep block boundaries distinct. Revalidate stale locations on navigation.
- **Results.** Rank exact filenames and stems first, then prefixes, then path matches, with catalog order breaking ties. Return non-overlapping content matches in catalog and document order, capped at 200 for the existing API. Keep the first incoming reference from each other source document. Exclude self-links, unresolved choices, absent files and external destinations. Return plain text for both adapters to escape at display time.

### Workspace and refresh

1. **Open safely.** Start with a handle to the selected root. Use one root-relative access routine for metadata, documents and assets. Reject escaping paths, hidden components, `node_modules`, symlinks at any depth and non-regular files. Validate and read the same opened handle. Test replacing a parent directory or file with a symlink between discovery and open, including nested images.
2. **Refresh on demand.** Refresh on workspace open, index or document request, content search, backlink lookup and explicit terminal refresh. Rank filenames against the loaded snapshot while typing. Coalesce concurrent scans. A request after an edit, rename or removal must observe the change without a process restart.
3. **Keep syntax separate from resolution.** Cache syntax by document identity and file stamp. Track a workspace revision covering both membership and changed content. Resolve against one immutable snapshot. Try the current folder, root and unique basename for wiki links, preferring exact spelling and using NFC and case folding as fallbacks. Ordinary relative links keep path semantics.
4. **Build the index lazily.** On the first content search or backlink request, use bounded workers to derive text, source mappings and edges. Keep the parsed-tree cache separately bounded. Do not retain HTML for indexing.
5. **Publish consistently.** Drop deleted entries and replace changed ones. When membership changes, re-resolve references in unchanged documents and regenerate affected text and edges. A new duplicate can turn a link into a choice. Start with full re-resolution on membership changes. Publish complete snapshots atomically. Discard superseded work and accept results only for the current request ID and workspace revision.

## Adapter decisions

### Web

Keep public paths and bookmarks stable. First run the unchanged frontend against the existing API on both servers.

| Existing route or behavior | Compatibility requirement |
| --- | --- |
| `/~/index` | JSON object with folder and sorted Markdown file paths. Images stay out of the list. |
| `/~/page/<path>` | JSON string containing HTML. Missing or excluded files return 404. |
| `/~/search?q=…` and `/~/search?backlinks=…` | Arrays of file and excerpt pairs with the existing result limits and ordering. |
| Document paths | Serve the HTML shell even for a missing Markdown path so the reader can display its recovery UI. |
| Assets and images | Preserve encoded paths, MIME types, sandboxed SVG responses and the reserved static asset namespace. |
| Server policy | Loopback and a free port by default. Keep host checks, HTTP 403 for disallowed hosts or methods, CSP, no-referrer and the explicit LAN warning. |

Introduce a separate `/~/v2/` API for the migrated frontend. Return revision and initial selection with the catalog, HTML and outline with a document, ranked filename matches from a dedicated query, and result envelopes with truncation status and revision for search. Keep the old response shapes intact for the compatibility run. Ship the new UI and server together. Retain the old Node server and its matching UI as a pinned rollback pair.

The web adapter emits HTML. The browser retains DOMPurify, Mermaid, layout, focus and history. Supply language metadata to a bundled highlighter. Package fonts, scripts and styles offline. Test fragment jumps after pictures and diagrams settle, including both legacy bookmarks and sanitized outline links.

### Terminal

Use a native event loop. Keep rendering and input on the UI thread. Submit reads, parsing, indexing and search to a bounded queue. Coalesce keystrokes, prioritize opening the selected document over background indexing and cancel stale work. Keep quit responsive during a cold scan. A worker reports data or typed failures, never writes to the terminal.

| Context | Bindings |
| --- | --- |
| Navigation | Tab switches panes. Arrows move. Enter selects, follows or toggles. Backspace returns. |
| Reading | `]` and `[` select the next and previous link or disclosure. `o` opens the outline and `b` lists backlinks. |
| Search | `/` finds files. Ctrl+F searches contents. Arrows select, Enter opens, Escape restores the previous focus. |
| Global | `r` refreshes and `q` quits in navigation mode. Text prompts consume printable keys first, including `q` and `/`. |

Show tree and article side by side when space allows. Switch panes on narrow terminals. Track the viewport’s source anchor separately from the focused link. Wrap by grapheme and terminal cell width, keep links selectable across styled lines, scroll wide code horizontally and stack table rows when columns cannot fit. Expand collapsed parents on a jump. Preserve position through resize even when no link is selected. Provide a color-independent display.

The terminal reader prepares media in its worker. [mermaid-text](https://github.com/leboiko/markdown-reader/tree/master/crates/mermaid-text) handles box drawing and routing. The terminal adapter adds compact sequences, schedules, C4 relationships, Kanban boards, radar plots and multi-series charts. The dependency is pinned to a revision with optional Gantt support so its unmaintained date dependency can be excluded. The reader uses `time` for calendar dates. Press `m` to see the original syntax. Unsupported diagrams and inputs above 32 KiB or 500 lines fall back to source.

Local images pass through the same workspace access checks as browser assets. The worker decodes bounded thumbnails and disables external SVG dependencies. The terminal renders two pixels per cell with Unicode half blocks and shades in monochrome mode. It never fetches remote images. The full build offers `w` to open the current section on a loopback server. The terminal-only build needs no browser or listening port.

Check for an interactive terminal before raw mode. Filter control characters and escape sequences in every untrusted display string before layout, including filenames, code, excerpts, prompts and errors. Only the renderer emits terminal commands. Open external HTTP or HTTPS links only on explicit request, without shell interpolation. Use a cleanup guard for normal exit, errors and panic unwinding. Handle interrupts, termination and supported suspend/resume events by restoring terminal state and redrawing on return.

## Migration and release checks

| Stage | Work | Exit condition |
| --- | --- | --- |
| 0. Capture behavior | Extract shared fixture folders, semantic expectations and HTTP response fixtures. Introduce a browser-test launcher returning a URL and teardown callback. | Current Node passes. Keep Node-only parser imports separate from portable browser tests. Record a known-good Node commit and packed CLI behavior. |
| 1. Prove the boundary | Compare Rust parser candidates with the fixtures. Show a document in the terminal, follow a wiki link to the second of two equal headings and find the backlink. | The slice runs offline without HTTP. The existing browser passes the same journey. Record parser gaps before selecting a parser. |
| 2. Complete shared behavior | Implement workspace, dialect, resolver, outline, lazy index, invalidation and errors. | Compare semantic outputs with Node. Pass the file and index cases below. Re-run the [20 and 2,000 file benchmarks](Next%20steps.md#local-performance-check). |
| 3. Ship a terminal preview | Build terminal navigation, search, history, resizing, text fallbacks and cleanup. Keep the site on Node. | Run `cargo build --locked -p md-explorer --no-default-features` without Node or web assets. Pass terminal tests and check the folder remains unchanged. |
| 4. Qualify the web adapter | Run the unchanged browser and HTTP fixtures against both servers. Then switch a candidate browser build to the new API and test that pair separately. | Both legacy runs pass before migration. The new pair passes offline, visual, keyboard and bookmark checks at desktop and phone widths. |
| 5. Switch distribution | Release native packages and switch the launcher in the order below. | Every advertised platform passes clean-install checks. Verify rollback before removing duplicate production code. |

### Required regression cases

- **Files and index.** Exercise hidden files, nested symlink swaps, spaces, Unicode normalization, exact-case matches, escaped wiki delimiters and literal hashes. Rename or delete a target, add a duplicate, edit a heading without renaming the file and repeat a link in one source. Check generated labels, mixed bullets, footnotes, entities, matches across inline spans and Unicode case expansion.
- **Terminal.** Use buffer snapshots for narrow, wide and colorless layouts. Cover combining marks, emoji, CJK, links spanning styles and resize without selection. Drive keyboard journeys in a pseudo-terminal, including typing and quitting during indexing, delayed responses, hostile control characters, interrupts, suspend/resume and screen restoration. Verify a non-interactive launch fails cleanly.
- **Web.** Exercise the wire contracts above, offline assets, image and Mermaid sizing, headings with reserved names, stale search requests and Back after a delayed layout. Verify ordinary and wiki links land on the same destinations as in the TUI.

### Packaging and rollback

1. Pin the current Node implementation and matching browser as the rollback baseline. Today that is [57f1809](https://github.com/JohannesBertens/jreb-md-browser/commit/57f1809616a7cfd1eade23c1ba05ea2375da9112). Test `npx --yes github:JohannesBertens/jreb-md-browser#57f1809616a7cfd1eade23c1ba05ea2375da9112 --no-open` from an unrelated folder. Record a newer verified baseline if the Node reader changes.
2. Build standalone downloads and full native packages in CI. Publish and verify the exact-version platform packages before merging any launcher that requires them. Cover OS, CPU and Linux libc selection. Missing or unsupported binaries must give a clear recovery message without compiling Rust or downloading code at launch.
3. Test a candidate GitHub commit by SHA and a packed launcher with only `md-explorer` in the npm bin map. Use unrelated working directories and fresh caches. Verify arguments, working directory, terminal streams, exit status, interrupts and offline operation after installation.
4. Test a registry prerelease before promoting it. Verify short and explicit npm commands and the GitHub default-branch command after merge. If a release fails, restore the pinned Node pair for GitHub installs and point users to the pinned command. Revert the npm tag only when an earlier working published version exists.

### Alternatives considered

| Option | Benefit | Cost |
| --- | --- | --- |
| Keep Node as a service for both clients | Fastest reuse of existing behavior | Terminal use requires Node and managing a local service. The current HTML response still needs a semantic alternative. |
| Keep Node HTTP and bind Rust through a native addon | Preserves the HTTP code | Adds a native bridge and two runtimes to the browser distribution. |
| Independent Node and Rust readers | Each reader can ship independently | Two parsers, two resolvers and two indexes can diverge on the same folder. |
| Shared Rust library with two native adapters | Standalone terminal, one behavior model and one distribution pipeline | Largest initial migration and a platform-specific binary release process. |

The proposed default assumes a standalone terminal is important. If keeping a JavaScript-only web installation becomes a hard constraint, revisit the web adapter decision before stage 4. The fixture suite and terminal work remain useful either way.
