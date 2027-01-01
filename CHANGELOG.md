# Changelog

## Unreleased

- Pi Roam libraries automatically reopen at the last note and heading you read. Back restores the passage you left on that visit. Each library keeps a separate place per person and device.
- Fixed the Pi Roam editor converting CRLF line endings to LF when saving changes.
- Added [Markdown libraries](https://github.com/JohannesBertens/jreb-md-browser/blob/main/plugin/README.md), a separately versioned Pi Roam plugin (`jreb-md-explorer` on npm). Browse, search and graph notes on a machine your Pi can reach. Mention a library with `@` and open a note beside the conversation from an agent’s tool card.
- Plugin 0.2.0 adds a live editor for Participants and higher. Save explicitly, resume a draft after navigating away, or copy it before reloading a conflicting file. The six library tools remain read-only.
- The repository's suite covers the plugin: `./scripts/setup.sh` installs its dependencies and `./scripts/check.sh` runs its checks, its server, worker and hot-swap tests and its page tests.
- Licensed under MIT (`LICENSE`); the plugin ships a copy as `plugin/LICENSE`.
- Internal: the core builds for wasm32. File access sits behind a `Source` trait with a local-folder and a host-fed
  snapshot implementation, the document tree serializes to JSON, `$…$` and `$$…$$` become math nodes (shown as the
  TeX as written), and the web reader's HTML rendering lives in the core. A C ABI over the core (`crates/md-wasm`)
  builds to `plugin/vendor/md_wasm.wasm` in CI and with `packaging/wasm.sh`, checked by a Node smoke test. The terminal
  and browser readers behave as before.
- Internal: the pseudo-terminal tests keep reading through pyte's error on a partially overwritten wide cell, so the
  paired journey no longer fails about one run in five. Node's default test discovery no longer reaches the plugin's
  tests: the standalone suite names its four test files.

## [v0.7.0](https://github.com/JohannesBertens/jreb-md-browser/releases/tag/v0.7.0) — 2026-12-28

- Edit Markdown on the left with a live preview on the right in wide terminals and browsers. Narrow screens retain a full-width preview toggle.
- Opt into a built-in terminal and browser Markdown editor with `--edit`. Preview changes, save explicitly and keep conflicting drafts open.

## [v0.6.0](https://github.com/JohannesBertens/jreb-md-browser/releases/tag/v0.6.0) — 2026-12-27

- Graph nodes for `README.md` show the containing folder’s name, including the root folder. Use the scroll wheel to zoom in either reader.
- Explore incoming and outgoing links with **Graph** in the browser or **g** in the terminal. Filter by path, expand connected notes or browse the whole folder. Open a node to navigate in both paired readers.
- The web reader keeps the filename, page outline and view controls visible while scrolling.
- Hold **F2** to preview Markdown source. Click **Raw** to keep it visible in the browser. Use **Esc** to leave the preview in terminals without key release events.
- Use `md-explorer tui --no-open` to pair a browser manually.
- Run the full development suite locally with `./scripts/check.sh`. Routine GitHub checks now focus on Linux, with all four native builds retained for releases.

## [v0.5.0](https://github.com/JohannesBertens/jreb-md-browser/releases/tag/v0.5.0) — 2026-12-27

- Added a searchable GitHub Pages manual, contributor guide and checksum-verified installers for macOS, Linux and Windows.
- Improved terminal SVG text rendering and added native graphics using Kitty, iTerm2 and SIXEL protocols where supported. Images scale with the terminal, use bounded memory and fall back to Unicode.
- Widened the web reader. External HTTP and HTTPS links open in a separate tab with opener and referrer protection.
- Interactive terminals now start in the TUI. Press **Ctrl+P** or **w** to open a paired browser and synchronize documents, headings and scrolling.

## [v0.3.0](https://github.com/JohannesBertens/jreb-md-browser/releases/tag/v0.3.0) — 2026-12-27

- Published standalone binaries for Apple silicon, Intel Macs, Linux x64 and Windows x64, with Homebrew and GitHub-based npx installation.
- Added a terminal reader with keyboard and mouse navigation, folder selection and clipboard support.
- Introduced browser reading, filename and text search, wiki links, heading outlines, backlinks, YAML properties, callouts, images and Mermaid diagrams.
